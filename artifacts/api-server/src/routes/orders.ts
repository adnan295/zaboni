import { requireCurrentApp, UPDATE_MESSAGE } from "../lib/appVersion";
import { maskCourierPhone } from "../lib/callBridge";
import { customerMayCancel, withStage } from "../lib/orderPrep";
import { APP_VERSION_HEADER, versionFromHeader } from "../lib/appVersion";
import { creationIdentity, previousOrderCreation, createOrderOnce, OrderCreationError } from "../lib/orderCreation";
import { getDamascusNow, computeIsOpenFromHours, getHoursForRestaurants } from "../lib/restaurantHours";
import { dispatchOrderNow } from "../lib/orderDispatch";
import { Router, type IRouter, type Request } from "express";
import { db, ordersTable, orderItemsTable, menuItemsTable, orderStatusHistoryTable, orderRatingsTable, restaurantsTable, promoCodesTable, promoUsesTable, promoTargetsTable, usersTable, flashDealsTable, loyaltyTransactionsTable, menuItemOptionsTable, menuItemOptionGroupsTable, orderItemOptionsTable, systemSettingsTable } from "@workspace/db";
import { and, avg, count, desc, eq, gt, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { notifyOrderUpdate, notifyRestaurantNewOrder } from "../orders/server";
import { haversineKm, getFeeForDistance, DEFAULT_DELIVERY_FEE_SYP, DAMASCUS_CENTER_LAT, DAMASCUS_CENTER_LON } from "../lib/deliveryZones";
import { roadKm } from "../lib/roadDistance";
import { checkCoverage, getActiveCoverageAreas, areaIdsContaining, pointInAllowedArea } from "../lib/coverage";
import { getLoyaltySettings, calculateRedeemDiscount, redeemPointsInTx, refundRedeemedPointsInTx, CUSTOMER_POINTS_ENABLED } from "../lib/loyalty";
import { claimCoupon, releaseCoupon, StampError } from "../lib/stamps";
import { checkAndAwardAchievements } from "../lib/achievements";
import { maybeIssueApologyPromo } from "../lib/searchWatch";
import { isUserSubscribed, getSubscriptionSettings } from "../lib/customerSubscription";
import { getLearnedTimes, estimateOrderMinutes, liveEtaMinutes } from "../lib/deliveryEstimates";
import { cancelScheduledOrder, KitchenError } from "../lib/kitchen";
import { getPlace as getDirectoryPlace } from "../lib/directory";
import { quoteFromPlace } from "./directory";

const router: IRouter = Router();

const orderItemInputSchema = z.object({
  menuItemId: z.string().min(1),
  qty: z.number().int().positive().max(99),
  note: z.string().max(200).optional(),
  selectedOptions: z.array(z.object({ optionId: z.string().min(1) })).optional(),
});

const createOrderSchema = z
  .object({
    orderText: z.string().min(1).optional(),
    restaurantName: z.string().default(""),
    address: z.string().default(""),
    promoCode: z.string().optional(),
    lat: z.number().min(-90).max(90).optional(),
    lon: z.number().min(-180).max(180).optional(),
    restaurantId: z.string().optional(),
    usePoints: z.boolean().optional(),
    /** A ready «اطلب واربح» coupon for this restaurant. */
    stampCouponId: z.string().max(40).optional(),
    items: z.array(orderItemInputSchema).max(100).optional(),
    flashDealId: z.string().optional(),
    orderType: z.enum(["restaurant", "errand"]).default("restaurant"),
    placeName: z.string().max(200).optional(),
    /** A free order from a place in the Homs directory: fee measured from that place. */
    directoryPlaceId: z.string().max(64).optional(),
    restaurantNote: z.string().max(500).optional(),
  })
  .refine(
    (d) =>
      (d.items != null && d.items.length > 0) ||
      (d.orderText != null && d.orderText.trim().length > 0) ||
      (d.orderType === "errand" && d.placeName != null && d.placeName.trim().length > 0) ||
      (d.orderType === "errand" && d.directoryPlaceId != null),
    { message: "items_or_orderText_required" },
  );

const DEFAULT_ERRAND_DELIVERY_FEE = 150;

// Errand ("free"/external) order delivery fee, read from the admin-editable
// settings (key: errand_delivery_fee) so the price can be changed from the
// dashboard WITHOUT publishing a new app build. Falls back to the default.
async function getErrandDeliveryFee(): Promise<number> {
  try {
    const [row] = await db
      .select({ value: systemSettingsTable.value })
      .from(systemSettingsTable)
      .where(eq(systemSettingsTable.key, "errand_delivery_fee"))
      .limit(1);
    const raw = parseInt(row?.value ?? "", 10);
    return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_ERRAND_DELIVERY_FEE;
  } catch {
    return DEFAULT_ERRAND_DELIVERY_FEE;
  }
}

type PromoContext = {
  userId: string;
  userPhone: string;
  deliveredCount: number;
  lastDeliveredAt: Date | null;
  deliveryFee: number;
  itemsTotal: number;
  restaurantId: string;
};

async function loadPromoContext(
  userId: string,
  deliveryFee: number,
  itemsTotal: number,
  restaurantId: string,
): Promise<PromoContext> {
  const [userRow] = await db
    .select({ phone: usersTable.phone })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  const [statsRow] = await db
    .select({ c: count(), last: sql<string | null>`max(${ordersTable.updatedAt})` })
    .from(ordersTable)
    .where(and(eq(ordersTable.userId, userId), eq(ordersTable.status, "delivered")));
  return {
    userId,
    userPhone: userRow?.phone ?? "",
    deliveredCount: Number(statsRow?.c ?? 0),
    lastDeliveredAt: statsRow?.last ? new Date(statsRow.last) : null,
    deliveryFee,
    itemsTotal,
    restaurantId,
  };
}

// Single source of truth for whether a promo applies to an order and how much it
// discounts. Shared by manual code redemption AND automatic promos, so the rules
// (window, limits, min order, first-order, audience, cap) live in one place.
async function evaluatePromo(
  promo: typeof promoCodesTable.$inferSelect,
  ctx: PromoContext,
): Promise<{ ok: false; error: string } | { ok: true; discountAmount: number; target: "food" | "delivery" }> {
  const now = new Date();
  if (!promo.isActive) return { ok: false, error: "invalid" };
  if (promo.startsAt && promo.startsAt > now) return { ok: false, error: "not_started" };
  if (promo.expiresAt && promo.expiresAt < now) return { ok: false, error: "expired" };
  if (promo.restaurantId != null && promo.restaurantId !== ctx.restaurantId) {
    return { ok: false, error: "wrong_restaurant" };
  }
  if (promo.minOrderValue != null && ctx.itemsTotal < promo.minOrderValue) {
    return { ok: false, error: "min_order" };
  }

  const [globalUseRow] = await db
    .select({ c: count() })
    .from(promoUsesTable)
    .where(eq(promoUsesTable.promoId, promo.id));
  if (promo.maxUses != null && Number(globalUseRow?.c ?? 0) >= promo.maxUses) {
    return { ok: false, error: "exhausted" };
  }
  const [userUseRow] = await db
    .select({ c: count() })
    .from(promoUsesTable)
    .where(and(eq(promoUsesTable.promoId, promo.id), eq(promoUsesTable.userId, ctx.userId)));
  if (Number(userUseRow?.c ?? 0) >= promo.maxUsesPerUser) {
    return { ok: false, error: "already_used" };
  }

  if (promo.firstOrderOnly && ctx.deliveredCount > 0) return { ok: false, error: "not_first_order" };

  if (promo.audience === "new" && ctx.deliveredCount > 0) return { ok: false, error: "not_eligible" };
  if (promo.audience === "inactive") {
    const days = promo.inactiveDays ?? 30;
    const cutoff = new Date(Date.now() - days * 86_400_000);
    if (ctx.lastDeliveredAt && ctx.lastDeliveredAt > cutoff) return { ok: false, error: "not_eligible" };
  }
  if (promo.audience === "specific") {
    if (!ctx.userPhone) return { ok: false, error: "not_eligible" };
    const [t] = await db
      .select({ id: promoTargetsTable.id })
      .from(promoTargetsTable)
      .where(and(eq(promoTargetsTable.promoId, promo.id), eq(promoTargetsTable.phone, ctx.userPhone)))
      .limit(1);
    if (!t) return { ok: false, error: "not_eligible" };
  }

  // "delivery" discounts the fee (courier is compensated by the caller); anything
  // else discounts the food. Free delivery = a 100% percent discount on delivery.
  const target: "food" | "delivery" = promo.appliesTo === "delivery" ? "delivery" : "food";
  const base = target === "delivery" ? ctx.deliveryFee : ctx.itemsTotal;
  if (base <= 0) return { ok: false, error: "not_applicable" };
  let discountAmount = promo.type === "percent"
    ? Math.round((base * promo.value) / 100)
    : Math.round(promo.value);
  if (promo.type === "percent" && promo.maxDiscount != null) {
    discountAmount = Math.min(discountAmount, promo.maxDiscount);
  }
  discountAmount = Math.max(0, Math.min(discountAmount, base));
  if (discountAmount <= 0) return { ok: false, error: "not_applicable" };

  return { ok: true, discountAmount, target };
}

async function validatePromoForUser(code: string, userId: string, deliveryFee?: number, itemsTotal?: number, restaurantId?: string): Promise<{
  valid: false; error: string;
} | {
  valid: true;
  promo: typeof promoCodesTable.$inferSelect;
  discountAmount: number;
  target: "food" | "delivery";
}> {
  const [promo] = await db
    .select()
    .from(promoCodesTable)
    .where(and(eq(promoCodesTable.code, code.toUpperCase()), eq(promoCodesTable.isActive, true)))
    .limit(1);
  if (!promo) return { valid: false, error: "invalid" };
  const ctx = await loadPromoContext(userId, deliveryFee ?? DEFAULT_DELIVERY_FEE_SYP, itemsTotal ?? 0, restaurantId ?? "");
  const result = await evaluatePromo(promo, ctx);
  if (!result.ok) return { valid: false, error: result.error };
  return { valid: true, promo, discountAmount: result.discountAmount, target: result.target };
}

// Best automatic promo for a user who did NOT enter a code (e.g. first-order free
// delivery). Returns the same shape a validated code produces so the order flow
// records it identically — no separate code path.
async function findAutoApplyPromo(
  userId: string,
  deliveryFee: number,
  itemsTotal: number,
  restaurantId: string,
): Promise<{ promo: typeof promoCodesTable.$inferSelect; discountAmount: number; target: "food" | "delivery" } | null> {
  const promos = await db
    .select()
    .from(promoCodesTable)
    .where(and(eq(promoCodesTable.isActive, true), eq(promoCodesTable.autoApply, true)));
  if (promos.length === 0) return null;
  const ctx = await loadPromoContext(userId, deliveryFee, itemsTotal, restaurantId);
  let best: { promo: typeof promoCodesTable.$inferSelect; discountAmount: number; target: "food" | "delivery" } | null = null;
  for (const promo of promos) {
    const r = await evaluatePromo(promo, ctx);
    if (r.ok && (!best || r.discountAmount > best.discountAmount)) {
      best = { promo, discountAmount: r.discountAmount, target: r.target };
    }
  }
  return best;
}

// Which auto-apply promos is THIS user eligible for right now, so the app can
// advertise them (e.g. "free delivery on your first order") BEFORE an order
// exists. Reuses evaluatePromo so what the banner promises never diverges from
// what the order flow actually charges. Authenticated (mounted after requireAuth).
router.get("/promos/eligible", async (req, res) => {
  const userId = req.auth!.userId;
  const restaurantId = String(req.query["restaurantId"] ?? "");
  const itemsTotalRaw = parseInt(String(req.query["itemsTotal"] ?? ""));
  const deliveryFeeRaw = parseInt(String(req.query["deliveryFee"] ?? ""));

  const promos = await db
    .select()
    .from(promoCodesTable)
    .where(and(eq(promoCodesTable.isActive, true), eq(promoCodesTable.autoApply, true)));
  if (promos.length === 0) {
    res.json({ promos: [] });
    return;
  }

  const out: Array<{
    id: string;
    titleAr: string | null;
    appliesTo: string;
    target: "food" | "delivery";
    type: string;
    value: number;
    maxDiscount: number | null;
    minOrderValue: number | null;
    restaurantId: string | null;
    firstOrderOnly: boolean;
    discountAmount: number;
  }> = [];

  for (const promo of promos) {
    // A restaurant-scoped promo only previews when the app is on that restaurant
    // (passes restaurantId); on the home screen (no restaurantId) only global
    // promos match, so we never advertise a restaurant deal in the wrong place.
    if (promo.restaurantId != null && promo.restaurantId !== restaurantId) continue;

    // Preview context: use the real cart when the app supplies it, otherwise
    // generous defaults so the promo's OWN gating (audience / first-order /
    // window / limits) decides visibility, not an absent cart.
    const previewItems = Number.isFinite(itemsTotalRaw) && itemsTotalRaw > 0
      ? itemsTotalRaw
      : Math.max(promo.minOrderValue ?? 0, 1);
    const previewFee = Number.isFinite(deliveryFeeRaw) && deliveryFeeRaw > 0
      ? deliveryFeeRaw
      : DEFAULT_DELIVERY_FEE_SYP;

    const ctx = await loadPromoContext(userId, previewFee, previewItems, restaurantId);
    const r = await evaluatePromo(promo, ctx);
    if (!r.ok) continue;

    out.push({
      id: promo.id,
      titleAr: promo.titleAr || null,
      appliesTo: promo.appliesTo,
      target: r.target,
      type: promo.type,
      value: promo.value,
      maxDiscount: promo.maxDiscount ?? null,
      minOrderValue: promo.minOrderValue ?? null,
      restaurantId: promo.restaurantId ?? null,
      firstOrderOnly: promo.firstOrderOnly,
      discountAmount: r.discountAmount,
    });
  }

  res.json({ promos: out });
});

router.get("/delivery-fee-preview", async (req, res) => {
  const latRaw = parseFloat(String(req.query["lat"] ?? ""));
  const lonRaw = parseFloat(String(req.query["lon"] ?? ""));
  const restaurantId = String(req.query["restaurantId"] ?? "");

  if (isNaN(latRaw) || isNaN(lonRaw)) {
    res.status(400).json({ error: "lat and lon query params required" });
    return;
  }

  let originLat = DAMASCUS_CENTER_LAT;
  let originLon = DAMASCUS_CENTER_LON;
  let fromRestaurant = false;

  if (restaurantId) {
    const restaurant = await db
      .select({ lat: restaurantsTable.lat, lon: restaurantsTable.lon })
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, restaurantId))
      .limit(1);
    const r = restaurant[0];
    if (r?.lat != null && r?.lon != null) {
      originLat = r.lat;
      originLon = r.lon;
      fromRestaurant = true;
    }
  }

  const distanceKm = haversineKm(originLat, originLon, latRaw, lonRaw);
  // Priced on the real ride from a restaurant; the old estimate without one.
  const road = fromRestaurant ? await roadKm({ lat: originLat, lon: originLon }, { lat: latRaw, lon: lonRaw }) : null;
  const feeResult = await getFeeForDistance(distanceKm, road);
  const { fee, zone } = feeResult;

  const coverage = await checkCoverage(latRaw, lonRaw);
  const outOfArea = coverage.hasCoverage ? !coverage.inside : feeResult.outOfRange;

  // The learned arrival time for this restaurant, this distance and this hour, so
  // checkout can say «بيوصلك خلال …» before the order is sent. Never blocks the fee.
  let etaMinutes: number | null = null;
  if (restaurantId) {
    try {
      etaMinutes = estimateOrderMinutes(distanceKm, restaurantId, await getLearnedTimes());
    } catch {
      etaMinutes = null;
    }
  }

  res.json({
    fee,
    etaMinutes,
    outOfRange: outOfArea,
    distanceKm: Number(distanceKm.toFixed(2)),
    zoneLabel: zone?.label ?? null,
    fromKm: zone?.fromKm ?? null,
    toKm: zone?.toKm ?? null,
  });
});

function resolveUserId(req: Request): string {
  return req.auth!.userId;
}

router.get("/orders", async (req, res) => {
  const userId = resolveUserId(req);
  const pageRaw = parseInt(String(req.query["page"] ?? "1"));
  const limitRaw = parseInt(String(req.query["limit"] ?? "20"));
  const page = Math.max(1, isNaN(pageRaw) ? 1 : pageRaw);
  const limit = Math.min(50, Math.max(1, isNaN(limitRaw) ? 20 : limitRaw));
  const offset = (page - 1) * limit;

  const [allRows, countRows] = await Promise.all([
    db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.userId, userId))
      .orderBy(desc(ordersTable.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: count() })
      .from(ordersTable)
      .where(eq(ordersTable.userId, userId)),
  ]);

  const total = Number(countRows[0]?.count ?? 0);
  const hasMore = offset + allRows.length < total;

  const orderIds = allRows.map((o) => o.id);
  const loyaltyTxs = orderIds.length > 0
    ? await db
        .select({ orderId: loyaltyTransactionsTable.orderId, type: loyaltyTransactionsTable.type, points: loyaltyTransactionsTable.points })
        .from(loyaltyTransactionsTable)
        .where(and(eq(loyaltyTransactionsTable.userId, userId), inArray(loyaltyTransactionsTable.orderId, orderIds)))
    : [];

  const pointsMap: Record<string, { pointsEarned: number; pointsRedeemed: number }> = {};
  for (const tx of loyaltyTxs) {
    if (!tx.orderId) continue;
    const entry = pointsMap[tx.orderId] ?? { pointsEarned: 0, pointsRedeemed: 0 };
    if (tx.type === "earn") entry.pointsEarned += tx.points;
    else if (tx.type === "redeem") entry.pointsRedeemed += tx.points;
    pointsMap[tx.orderId] = entry;
  }

  const itemRows = orderIds.length > 0
    ? await db.select().from(orderItemsTable).where(inArray(orderItemsTable.orderId, orderIds))
    : [];
  const itemsMap: Record<string, typeof itemRows> = {};
  for (const it of itemRows) {
    (itemsMap[it.orderId] ??= []).push(it);
  }

  // Live average rating per assigned courier, so lists show real stars, not the
  // 0 that was snapshotted on the order at accept time.
  const courierIds = [...new Set(allRows.map((o) => o.courierId).filter((c): c is string => !!c))];
  const courierRatingMap: Record<string, number> = {};
  if (courierIds.length > 0) {
    const rrows = await db
      .select({ courierId: orderRatingsTable.courierId, avg: avg(orderRatingsTable.courierStars) })
      .from(orderRatingsTable)
      .where(and(inArray(orderRatingsTable.courierId, courierIds), gt(orderRatingsTable.courierStars, 0)))
      .groupBy(orderRatingsTable.courierId);
    for (const r of rrows) {
      if (r.avg != null) courierRatingMap[r.courierId] = Math.round(Number(r.avg) * 10) / 10;
    }
  }

  const orders = allRows.map((o) => withStage(maskCourierPhone({
    ...o,
    courierRating: courierRatingMap[o.courierId] ?? o.courierRating,
    pointsEarned: pointsMap[o.id]?.pointsEarned ?? 0,
    pointsRedeemed: pointsMap[o.id]?.pointsRedeemed ?? 0,
    items: itemsMap[o.id] ?? [],
  })));

  res.json({ orders, total, hasMore, page, limit });
});

router.post("/orders/validate-promo", async (req, res) => {
  const userId = resolveUserId(req);
  const body = z.object({
    code: z.string().min(1),
    deliveryFee: z.number().positive().optional(),
    itemsTotal: z.number().nonnegative().optional(),
    lat: z.number().optional(),
    lon: z.number().optional(),
    restaurantId: z.string().optional(),
  }).safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "code required" });
    return;
  }
  let feeForPromo = body.data.deliveryFee;
  if (!feeForPromo && body.data.lat != null && body.data.lon != null) {
    let originLat = DAMASCUS_CENTER_LAT;
    let originLon = DAMASCUS_CENTER_LON;
    let promoFromRestaurant = false;
    if (body.data.restaurantId) {
      const [r] = await db
        .select({ lat: restaurantsTable.lat, lon: restaurantsTable.lon })
        .from(restaurantsTable)
        .where(eq(restaurantsTable.id, body.data.restaurantId))
        .limit(1);
      if (r?.lat != null && r?.lon != null) {
        originLat = r.lat;
        originLon = r.lon;
        promoFromRestaurant = true;
      }
    }
    const distKm = haversineKm(originLat, originLon, body.data.lat, body.data.lon);
    const promoRoad = promoFromRestaurant ? await roadKm({ lat: originLat, lon: originLon }, { lat: body.data.lat, lon: body.data.lon }) : null;
    const { fee } = await getFeeForDistance(distKm, promoRoad);
    feeForPromo = fee;
  }
  const result = await validatePromoForUser(body.data.code, userId, feeForPromo, body.data.itemsTotal, body.data.restaurantId);
  if (!result.valid) {
    res.status(422).json({ valid: false, error: result.error });
    return;
  }
  res.json({
    valid: true,
    type: result.promo.type,
    value: result.promo.value,
    discountAmount: result.discountAmount,
    target: result.target,
    code: result.promo.code,
  });
});

const MAX_OPEN_ORDERS = 3;
const MAX_ORDERS_PER_HOUR = 10;

async function orderFloodCheck(userId: string): Promise<{ error: string; message: string } | null> {
  const [row] = await db
    .select({
      open: sql<number>`COUNT(*) FILTER (WHERE ${ordersTable.status} NOT IN ('delivered', 'cancelled', 'scheduled'))`,
      lastHour: sql<number>`COUNT(*) FILTER (WHERE ${ordersTable.createdAt} > NOW() - INTERVAL '1 hour')`,
    })
    .from(ordersTable)
    .where(eq(ordersTable.userId, userId));
  if (Number(row?.open ?? 0) >= MAX_OPEN_ORDERS) {
    return { error: "too_many_open_orders", message: "عندك طلبات لسا ما خلصت. استنّى لحتى يوصل واحد منها قبل ما تطلب من جديد." };
  }
  if (Number(row?.lastHour ?? 0) >= MAX_ORDERS_PER_HOUR) {
    return { error: "too_many_orders", message: "طلبت كتير بآخر ساعة. جرّب بعد شوي." };
  }
  return null;
}

router.post("/orders", requireCurrentApp(UPDATE_MESSAGE, { customer: true }), async (req, res) => {
 try {
  const body = createOrderSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const userId = resolveUserId(req);
  const identity = creationIdentity(req.headers?.["idempotency-key"], body.data);
  const previous = await previousOrderCreation(userId, identity);
  if (previous) { res.status(201).json(previous); return; }

  // One account must not be able to flood every courier with order alerts
  // (fake accounts did exactly that). Normal customers never get near these.
  const flood = await orderFloodCheck(userId);
  if (flood) { res.status(429).json(flood); return; }

  // Require the customer's map location on every order. Without it the delivery
  // fee (distance-based) and the courier's navigation cannot be computed, so we
  // reject rather than silently falling back to a default city-center point.
  if (body.data.lat == null || body.data.lon == null) {
    res.status(400).json({ error: "location_required", message: "يرجى تحديد موقعك على الخريطة قبل إرسال الطلب." });
    return;
  }

  const id = `${Date.now()}${Math.random().toString(36).slice(2, 9)}`;

  // Errand (concierge) order. Typed place name: the admin-set errand fee, measured
  // from the city centre. A place picked from the Homs directory: its real
  // location is known, so the fee is the normal zone fee from that place.
  if (body.data.orderType === "errand") {
    const place = body.data.directoryPlaceId ? await getDirectoryPlace(body.data.directoryPlaceId).catch(() => null) : null;
    if (body.data.directoryPlaceId && !place) {
      res.status(404).json({ error: "directory_place_not_found", message: "هالمحل مو موجود بالدليل حالياً." });
      return;
    }
    const placeName = place?.nameAr ?? body.data.placeName?.trim() ?? "";
    const itemsText = body.data.orderText?.trim() ?? "";
    if (!placeName) {
      res.status(400).json({ error: "errand_place_name_required" });
      return;
    }
    const errandOrderText = itemsText ? `${placeName}: ${itemsText}` : placeName;
    const destLat = body.data.lat ?? DAMASCUS_CENTER_LAT;
    const destLon = body.data.lon ?? DAMASCUS_CENTER_LON;

    let errandDistanceKm: number;
    let errandDeliveryFee: number;
    if (place) {
      const quote = await quoteFromPlace(place, { lat: destLat, lon: destLon }, userId);
      if (quote.outOfArea) {
        res.status(422).json({
          error: "outside_delivery_area",
          message: "عذراً، موقعك خارج نطاق التوصيل المتاح حالياً، لا يمكن إتمام الطلب لهذا الموقع.",
        });
        return;
      }
      errandDistanceKm = quote.km;
      errandDeliveryFee = quote.fee;
    } else {
      // Reject errands whose destination is outside the delivery coverage area.
      // A drawn coverage polygon is authoritative; otherwise fall back to the
      // distance-based cutoff (measured from the city center, since an errand has
      // no restaurant origin).
      const errandCoverage = await checkCoverage(destLat, destLon);
      errandDistanceKm = haversineKm(DAMASCUS_CENTER_LAT, DAMASCUS_CENTER_LON, destLat, destLon);
      const errandFeeResult = await getFeeForDistance(errandDistanceKm);
      const errandOutOfArea = errandCoverage.hasCoverage
        ? !errandCoverage.inside
        : errandFeeResult.outOfRange;
      if (errandOutOfArea) {
        res.status(422).json({
          error: "outside_delivery_area",
          message: "عذراً، موقعك خارج نطاق التوصيل المتاح حالياً، لا يمكن إتمام الطلب لهذا الموقع.",
        });
        return;
      }
      errandDeliveryFee = await getErrandDeliveryFee();
    }
    const estimatedMinutes = estimateOrderMinutes(errandDistanceKm, null, await getLearnedTimes());

    const errandOrder = {
      id,
      userId,
      orderText: errandOrderText,
      restaurantName: "",
      // The courier calls the place ahead from the order screen.
      restaurantPhone: place?.phone ?? "",
      restaurantId: null as string | null,
      status: "searching" as const,
      courierName: "",
      courierPhone: "",
      courierRating: 0,
      courierId: "",
      address: body.data.address,
      destinationLat: destLat,
      destinationLon: destLon,
      deliveryFee: errandDeliveryFee,
      totalPrice: null as number | null,
      flashDealId: null as string | null,
      flashDealDiscount: null as number | null,
      estimatedMinutes,
      orderType: "errand",
      placeName,
      directoryPlaceId: place?.id ?? null,
      pickupLat: place?.lat ?? null,
      pickupLon: place?.lon ?? null,
    };
    const outcome = await createOrderOnce(userId, identity, async (tx) => {
      await tx.insert(ordersTable).values(errandOrder);
      await tx.insert(orderStatusHistoryTable).values({
        id: `${id}_searching`,
        orderId: id,
        status: "searching",
      });
      return { ...errandOrder, items: [] };
    });
    if (!outcome.replayed) void dispatchOrderNow(id);
    res.status(201).json(outcome.response);
    return;
  }

  // Structured cart: the server recomputes every line price from the DB.
  // Client-supplied prices are never trusted.
  const computedOrderItems: {
    id: string;
    orderId: string;
    menuItemId: string;
    nameAr: string;
    unitPrice: number;
    qty: number;
    lineTotal: number;
    note: string | null;
  }[] = [];
  // Options to insert after order items are saved
  const pendingItemOptions: {
    itemIdx: number;
    optionId: string;
    nameAr: string;
    extraPrice: number;
  }[] = [];
  let itemsTotal: number | null = null;
  let itemsRestaurantId: string | null = null;
  let resolvedOrderText = body.data.orderText?.trim() ?? "";

  if (body.data.items && body.data.items.length > 0) {
    const menuIds = body.data.items.map((i) => i.menuItemId);
    const menuRows = await db
      .select()
      .from(menuItemsTable)
      .where(inArray(menuItemsTable.id, menuIds));
    const byId = new Map(menuRows.map((m) => [m.id, m]));

    // Pre-fetch all requested option prices, joined with groups for ownership verification
    const allOptionIds = body.data.items
      .flatMap((i) => i.selectedOptions?.map((o) => o.optionId) ?? []);
    const optionsById = new Map<string, { nameAr: string; extraPrice: number; groupId: string; menuItemId: string }>();
    if (allOptionIds.length > 0) {
      const optionRows = await db
        .select({
          id: menuItemOptionsTable.id,
          nameAr: menuItemOptionsTable.nameAr,
          extraPrice: menuItemOptionsTable.extraPrice,
          groupId: menuItemOptionsTable.groupId,
          menuItemId: menuItemOptionGroupsTable.menuItemId,
        })
        .from(menuItemOptionsTable)
        .innerJoin(menuItemOptionGroupsTable, eq(menuItemOptionsTable.groupId, menuItemOptionGroupsTable.id))
        .where(inArray(menuItemOptionsTable.id, allOptionIds));
      for (const o of optionRows) optionsById.set(o.id, { nameAr: o.nameAr, extraPrice: o.extraPrice, groupId: o.groupId, menuItemId: o.menuItemId });
    }

    let total = 0;
    for (const it of body.data.items) {
      const menuItem = byId.get(it.menuItemId);
      if (!menuItem) {
        res.status(400).json({ error: "invalid_item", menuItemId: it.menuItemId });
        return;
      }
      if (body.data.restaurantId && menuItem.restaurantId !== body.data.restaurantId) {
        res.status(400).json({ error: "item_wrong_restaurant", menuItemId: it.menuItemId });
        return;
      }
      // Enforce a single-restaurant cart server-side, independent of any
      // client-supplied restaurantId, so mixed-restaurant carts are rejected.
      if (itemsRestaurantId === null) {
        itemsRestaurantId = menuItem.restaurantId;
      } else if (menuItem.restaurantId !== itemsRestaurantId) {
        res.status(400).json({ error: "items_cross_restaurant", menuItemId: it.menuItemId });
        return;
      }
      if (!menuItem.isAvailable) {
        res.status(409).json({ error: "item_unavailable", menuItemId: it.menuItemId });
        return;
      }
      const baseUnitPrice = Math.round(
        menuItem.isDeal && menuItem.dealPrice != null ? menuItem.dealPrice : menuItem.price,
      );
      // Compute extra price from selected options (server-side lookup)
      // Validate: option must belong to this menu item; enforce at most one per group
      let optionsExtra = 0;
      const itemIdx = computedOrderItems.length;
      const seenGroups = new Set<string>();
      for (const sel of it.selectedOptions ?? []) {
        const opt = optionsById.get(sel.optionId);
        if (!opt) {
          res.status(400).json({ error: "invalid_option", optionId: sel.optionId });
          return;
        }
        if (opt.menuItemId !== it.menuItemId) {
          res.status(400).json({ error: "option_wrong_item", optionId: sel.optionId });
          return;
        }
        if (seenGroups.has(opt.groupId)) {
          res.status(400).json({ error: "duplicate_option_group", groupId: opt.groupId });
          return;
        }
        seenGroups.add(opt.groupId);
        optionsExtra += opt.extraPrice;
        pendingItemOptions.push({ itemIdx, optionId: sel.optionId, nameAr: opt.nameAr, extraPrice: opt.extraPrice });
      }
      const unitPrice = baseUnitPrice + optionsExtra;
      const lineTotal = unitPrice * it.qty;
      total += lineTotal;
      computedOrderItems.push({
        id: `oi_${id}_${itemIdx}`,
        orderId: id,
        menuItemId: menuItem.id,
        nameAr: menuItem.nameAr,
        unitPrice,
        qty: it.qty,
        lineTotal,
        note: it.note ?? null,
      });
    }
    itemsTotal = total;
    const summary = computedOrderItems
      .map((ci) => {
        const base = ci.qty > 1 ? `${ci.nameAr} × ${ci.qty}` : ci.nameAr;
        return ci.note ? `${base} (${ci.note})` : base;
      })
      .join("، ");
    resolvedOrderText = body.data.restaurantName
      ? `${body.data.restaurantName}: ${summary}`
      : summary;
  }

  if (!resolvedOrderText) {
    res.status(400).json({ error: "empty_order" });
    return;
  }

  // Prefer the restaurant derived from the validated cart items; fall back to
  // the client-supplied id only for legacy free-text orders.
  const effectiveRestaurantId = itemsRestaurantId ?? body.data.restaurantId ?? null;

  const destLat = body.data.lat ?? DAMASCUS_CENTER_LAT;
  const destLon = body.data.lon ?? DAMASCUS_CENTER_LON;

  let originLat = DAMASCUS_CENTER_LAT;
  let originLon = DAMASCUS_CENTER_LON;
  let restaurantPhone = "";
  let restaurantHasCoords = false;
  if (effectiveRestaurantId) {
    const restaurant = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, effectiveRestaurantId))
      .limit(1);
    const r = restaurant[0];
    if (!r) { res.status(404).json({ error: "restaurant_not_found" }); return; }
    const { dayOfWeek, prevDayOfWeek, nowMinutes } = getDamascusNow();
    const hours = (await getHoursForRestaurants([r.id], [dayOfWeek, prevDayOfWeek])).get(r.id);
    if (!computeIsOpenFromHours(hours?.get(dayOfWeek), hours?.get(prevDayOfWeek), nowMinutes, r.isOpen)) {
      res.status(422).json({ error: "restaurant_closed", message: "المطعم مغلق حالياً، يرجى اختيار مطعم آخر." }); return;
    }
    // Kitchens cook to order for a set day: they are ordered through /kitchen/orders only.
    if (r.kind === "kitchen") {
      res.status(422).json({ error: "kitchen_preorder_only", message: "هالمطبخ بيشتغل بالطلب المسبق من قسم «بيتي وصحّي»." }); return;
    }
    if (r.minOrder > 0 && (itemsTotal == null || itemsTotal < r.minOrder)) {
      res.status(422).json({ error: "minimum_order_not_met", message: "قيمة الأصناف أقل من الحد الأدنى للطلب.", minimum: r.minOrder }); return;
    }

    if (r?.lat != null && r?.lon != null) {
      originLat = r.lat;
      originLon = r.lon;
      restaurantHasCoords = true;
    }
    if (r?.phone) {
      restaurantPhone = r.phone;
    }
  }

  const distanceKm = haversineKm(originLat, originLon, destLat, destLon);
  // Same road measure as the preview (cached), so the customer pays what they saw.
  const orderRoadKm = restaurantHasCoords ? await roadKm({ lat: originLat, lon: originLon }, { lat: destLat, lon: destLon }) : null;
  const feeResult = await getFeeForDistance(distanceKm, orderRoadKm);
  // Learned from real deliveries (wait + this restaurant's pickup + ride); falls
  // back to the distance-only formula until there is enough history.
  const estimatedMinutes = estimateOrderMinutes(distanceKm, effectiveRestaurantId, await getLearnedTimes());

  // Coverage gate. When coverage areas (regions/cities) are configured the
  // customer AND the restaurant must be in the SAME area — so a customer can't
  // order from a restaurant in another city. With no areas configured we fall
  // back to the distance-based cutoff.
  const coverageAreas = await getActiveCoverageAreas();
  if (coverageAreas.length > 0) {
    const customerAreaIds = areaIdsContaining(destLat, destLon, coverageAreas);
    if (customerAreaIds.size === 0) {
      res.status(422).json({
        error: "outside_delivery_area",
        message: "عذراً، موقعك خارج نطاق التوصيل المتاح حالياً، لا يمكن إتمام الطلب لهذا الموقع.",
      });
      return;
    }
    // The restaurant must sit in the customer's area. A restaurant with no
    // coordinates can't be verified, so it's blocked while scoping is active —
    // matching the listing, which hides un-located restaurants. (Errand orders
    // have no restaurant and skip this whole block.)
    if (effectiveRestaurantId && (!restaurantHasCoords || !pointInAllowedArea(originLat, originLon, coverageAreas, customerAreaIds))) {
      res.status(422).json({
        error: "restaurant_out_of_area",
        message: "عذراً، هذا المطعم لا يوصّل إلى منطقتك.",
      });
      return;
    }
  } else if (feeResult.outOfRange) {
    res.status(422).json({
      error: "outside_delivery_area",
      message: "عذراً، موقعك خارج نطاق التوصيل المتاح حالياً، لا يمكن إتمام الطلب لهذا الموقع.",
    });
    return;
  }
  const zoneFee = feeResult.fee;

  const [subscribed, subSettings] = await Promise.all([
    isUserSubscribed(userId),
    getSubscriptionSettings(),
  ]);
  const effectiveDeliveryFee = subscribed ? subSettings.subscriberDeliveryFee : zoneFee;

  let promoUseData: { promoId: string; discountAmount: number; target: "food" | "delivery" } | null = null;
  if (body.data.promoCode) {
    const promoResult = await validatePromoForUser(body.data.promoCode, userId, zoneFee, itemsTotal ?? undefined, effectiveRestaurantId ?? undefined);
    if (!promoResult.valid) {
      res.status(422).json({ error: "invalid_promo", reason: promoResult.error });
      return;
    }
    promoUseData = { promoId: promoResult.promo.id, discountAmount: promoResult.discountAmount, target: promoResult.target };
  }

  // No code entered → apply the best eligible AUTOMATIC promo (e.g. first-order
  // free delivery). Recorded the same way as a code so it respects usage limits.
  if (!promoUseData) {
    const auto = await findAutoApplyPromo(userId, zoneFee, itemsTotal ?? 0, effectiveRestaurantId ?? "");
    if (auto) {
      promoUseData = { promoId: auto.promo.id, discountAmount: auto.discountAmount, target: auto.target };
    }
  }

  let flashDealSnapshot: { id: string; discountType: string; discountValue: number } | null = null;
  if (effectiveRestaurantId) {
    const now = new Date();
    const [activeDeal] = await db
      .select({
        id: flashDealsTable.id,
        discountType: flashDealsTable.discountType,
        discountValue: flashDealsTable.discountValue,
      })
      .from(flashDealsTable)
      .where(
        and(
          eq(flashDealsTable.restaurantId, effectiveRestaurantId),
          eq(flashDealsTable.isActive, true),
          lte(flashDealsTable.startsAt, now),
          gt(flashDealsTable.endsAt, now),
          or(isNull(flashDealsTable.maxUses), lt(flashDealsTable.usedCount, flashDealsTable.maxUses)),
          body.data.flashDealId ? eq(flashDealsTable.id, body.data.flashDealId) : undefined
        )
      )
      .limit(1);
    if (activeDeal) {
      flashDealSnapshot = activeDeal;
    }
  }

  const newOrder = {
    id,
    userId,
    orderText: resolvedOrderText,
    restaurantName: body.data.restaurantName,
    restaurantPhone,
    restaurantId: effectiveRestaurantId,
    status: "searching" as const,
    courierName: "",
    courierPhone: "",
    courierRating: 0,
    courierId: "",
    address: body.data.address,
    destinationLat: destLat,
    destinationLon: destLon,
    deliveryFee: effectiveDeliveryFee,
    courierFeeDiscount: 0,
    totalPrice: itemsTotal ?? null,
    flashDealId: null as string | null,
    flashDealDiscount: null as number | null,
    estimatedMinutes,
    orderType: "restaurant",
    placeName: null as string | null,
    restaurantNote: body.data.restaurantNote ?? null,
  };

  let loyaltyRedeemData: { points: number; discountAmount: number } | null = null;
  let loyaltyPointValue = 0;
  if (body.data.usePoints && CUSTOMER_POINTS_ENABLED) {
    const [loyaltySettings, userRow] = await Promise.all([
      getLoyaltySettings(),
      db.select({ loyaltyPoints: usersTable.loyaltyPoints }).from(usersTable).where(eq(usersTable.id, userId)).limit(1),
    ]);
    const userPoints = userRow[0]?.loyaltyPoints ?? 0;
    loyaltyPointValue = loyaltySettings.pointValue;
    if (userPoints > 0 && loyaltySettings.pointValue > 0) {
      const fullDiscountAmount = calculateRedeemDiscount(userPoints, loyaltySettings.pointValue);
      // Cap discount at the actual payable delivery fee so we never over-redeem points.
      // A user with 5000 pts worth 5000 SYP on a 500 SYP delivery should only burn 500 pts.
      const cappedDiscountAmount = Math.min(fullDiscountAmount, effectiveDeliveryFee);
      if (cappedDiscountAmount > 0) {
        // Compute the minimum points that produce exactly the capped discount.
        const pointsToRedeem = Math.min(
          Math.ceil(cappedDiscountAmount / loyaltySettings.pointValue),
          userPoints
        );
        loyaltyRedeemData = { points: pointsToRedeem, discountAmount: cappedDiscountAmount };
      }
    }
  }

  // «اطلب واربح»: reserve the coupon for this order and work out its discount
  // (food only). It goes back to the customer if the order is not created.
  let stampCoupon: { id: string; discount: number; note: string } | null = null;
  if (body.data.stampCouponId) {
    try {
      const claimed = await claimCoupon({
        userId,
        couponId: body.data.stampCouponId,
        restaurantId: effectiveRestaurantId ?? null,
        orderId: id,
        items: computedOrderItems.map((ci) => ({ menuItemId: ci.menuItemId ?? null, unitPrice: ci.unitPrice })),
        itemsTotal: itemsTotal ?? 0,
      });
      stampCoupon = { id: body.data.stampCouponId, ...claimed };
    } catch (e) {
      if (e instanceof StampError) {
        res.status(e.status).json({ error: e.code, message: e.message });
        return;
      }
      throw e;
    }
  }

  const rows = await createOrderOnce(userId, identity, async (tx) => {
    let appliedFlashDeal: { id: string; discountAmount: number } | null = null;
    if (flashDealSnapshot) {
      const updated = await tx
        .update(flashDealsTable)
        .set({ usedCount: sql`used_count + 1` })
        .where(
          and(
            eq(flashDealsTable.id, flashDealSnapshot.id),
            or(isNull(flashDealsTable.maxUses), lt(flashDealsTable.usedCount, flashDealsTable.maxUses))
          )
        )
        .returning({ id: flashDealsTable.id });
      if (updated.length > 0) {
        const applyDiscount = (base: number) =>
          flashDealSnapshot!.discountType === "percent"
            ? Math.max(0, Math.min(Math.round((base * flashDealSnapshot!.discountValue) / 100), base))
            : Math.max(0, Math.min(Math.round(flashDealSnapshot!.discountValue), base));

        // Flash deals are the restaurant's own promotion, so they discount the
        // food only. The delivery fee — and therefore the courier's pay — is
        // never touched by a flash deal.
        const discountOnItems = itemsTotal !== null ? applyDiscount(itemsTotal) : 0;

        appliedFlashDeal = { id: flashDealSnapshot.id, discountAmount: discountOnItems };
        newOrder.flashDealId = flashDealSnapshot.id;
        newOrder.flashDealDiscount = discountOnItems;
        if (itemsTotal !== null) {
          newOrder.totalPrice = Math.max(0, itemsTotal - discountOnItems);
        }
      }
    }

    // Promo-code discount reduces the delivery fee. It's recorded separately in
    // promo_uses, but it must ALSO come off the stored fee — otherwise the
    // courier collects the full (undiscounted) amount. Cap at the fee left after
    // any flash-deal discount.
    if (promoUseData) {
      if (promoUseData.target === "food") {
        // Restaurant-funded code → discount the food; the courier's fee is untouched.
        const applied = newOrder.totalPrice != null
          ? Math.min(promoUseData.discountAmount, newOrder.totalPrice)
          : 0;
        if (newOrder.totalPrice != null) {
          newOrder.totalPrice = Math.max(0, newOrder.totalPrice - applied);
        }
        promoUseData.discountAmount = applied;
      } else {
        // Platform code → discount the delivery fee and compensate the courier.
        const applied = Math.min(promoUseData.discountAmount, newOrder.deliveryFee);
        newOrder.deliveryFee = Math.max(0, newOrder.deliveryFee - applied);
        promoUseData.discountAmount = applied;
        newOrder.courierFeeDiscount += applied;
      }
    }

    // Loyalty-points redemption also discounts the delivery fee. Same fix: the
    // points were being burned while the discount never came off the stored fee.
    // Cap at the remaining fee and re-derive the points actually spent so we
    // never burn more points than the discount granted.
    if (loyaltyRedeemData) {
      const applied = Math.min(loyaltyRedeemData.discountAmount, newOrder.deliveryFee);
      if (applied <= 0) {
        loyaltyRedeemData = null;
      } else {
        newOrder.deliveryFee = Math.max(0, newOrder.deliveryFee - applied);
        newOrder.courierFeeDiscount += applied;
        const pointsForApplied =
          loyaltyPointValue > 0
            ? Math.min(Math.ceil(applied / loyaltyPointValue), loyaltyRedeemData.points)
            : loyaltyRedeemData.points;
        loyaltyRedeemData = { points: pointsForApplied, discountAmount: applied };
      }
    }

    // The coupon comes off the food. The restaurant and the courier see it on the
    // order, so the bill is printed discounted and the courier pays that amount.
    if (stampCoupon) {
      const applied = newOrder.totalPrice != null ? Math.min(stampCoupon.discount, newOrder.totalPrice) : 0;
      if (newOrder.totalPrice != null) newOrder.totalPrice = Math.max(0, newOrder.totalPrice - applied);
      stampCoupon.discount = applied;
      newOrder.restaurantNote = [stampCoupon.note, newOrder.restaurantNote].filter(Boolean).join("\n");
    }

    const inserted = await tx.insert(ordersTable).values(newOrder).returning();
    if (computedOrderItems.length > 0) {
      await tx.insert(orderItemsTable).values(computedOrderItems);
      if (pendingItemOptions.length > 0) {
        const optionRows = pendingItemOptions.map((p) => ({
          id: `oio_${id}_${p.itemIdx}_${p.optionId}`,
          orderItemId: computedOrderItems[p.itemIdx]!.id,
          optionId: p.optionId,
          nameAr: p.nameAr,
          extraPrice: p.extraPrice,
        }));
        await tx.insert(orderItemOptionsTable).values(optionRows);
      }
    }
    await tx.insert(orderStatusHistoryTable).values({
      id: `${id}_searching`,
      orderId: id,
      status: "searching",
    });
    if (promoUseData) {
      await tx.insert(promoUsesTable).values({
        id: `pu_${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
        promoId: promoUseData.promoId,
        userId,
        orderId: id,
        discountAmount: promoUseData.discountAmount,
      });
    }
    if (loyaltyRedeemData) {
      await redeemPointsInTx(tx, userId, id, loyaltyRedeemData.points, { pointValue: loyaltyPointValue });
    }
    return {
      ...inserted[0],
      items: computedOrderItems.map((ci, idx) => ({
        menuItemId: ci.menuItemId,
        nameAr: ci.nameAr,
        unitPrice: ci.unitPrice,
        qty: ci.qty,
        lineTotal: ci.lineTotal,
        note: ci.note ?? null,
        options: pendingItemOptions
          .filter((p) => p.itemIdx === idx)
          .map((p) => ({ optionId: p.optionId, nameAr: p.nameAr, extraPrice: p.extraPrice })),
      })),
      appliedPromo: promoUseData ? true : false,
      appliedFlashDeal: appliedFlashDeal ? true : false,
      stampDiscount: stampCoupon?.discount ?? 0,
      pointsDiscount: loyaltyRedeemData?.discountAmount ?? 0,
      pointsRedeemed: loyaltyRedeemData?.points ?? 0,
      subscriberDiscount: subscribed,
    };
  }).catch(async (error: unknown) => {
    if (stampCoupon) await releaseCoupon(stampCoupon.id, id).catch(() => {});
    if (error instanceof Error && error.message === "Insufficient loyalty points") return null;
    throw error;
  });
  if (!rows) {
    res.status(409).json({ error: "loyalty_balance_changed", message: "تغيّر رصيد النقاط. يرجى مراجعة المبلغ وإعادة المحاولة." });
    return;
  }

  if (!rows.replayed) {
    void dispatchOrderNow(id);
    if (effectiveRestaurantId) notifyRestaurantNewOrder(effectiveRestaurantId, rows.response);
  }

  res.status(201).json(rows.response);
 } catch (error) {
  if (error instanceof OrderCreationError) { res.status(error.status).json({error:error.code}); return; }
  throw error;
 }
});

router.get("/orders/ratings", async (req, res) => {
  const userId = resolveUserId(req);
  const rows = await db
    .select()
    .from(orderRatingsTable)
    .where(eq(orderRatingsTable.userId, userId))
    .orderBy(orderRatingsTable.createdAt);
  res.json(rows);
});

router.get("/orders/:id", async (req, res) => {
  const userId = resolveUserId(req);
  const { id } = req.params;
  const rows = await db
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.id, id), eq(ordersTable.userId, userId)));
  if (rows.length === 0) {
    res.status(404).json({ error: "Order not found" });
    return;
  }
  const order = rows[0]!;

  // Show the courier's real, current average rating (not the value snapshotted on
  // the order at accept time, which was historically 0). Fixes ⭐ 0 on the
  // customer's tracking screen for in-progress orders too.
  let courierRating = order.courierRating;
  if (order.courierId) {
    const [cr] = await db
      .select({ avg: avg(orderRatingsTable.courierStars) })
      .from(orderRatingsTable)
      .where(and(eq(orderRatingsTable.courierId, order.courierId), gt(orderRatingsTable.courierStars, 0)));
    if (cr?.avg != null) courierRating = Math.round(Number(cr.avg) * 10) / 10;
  }

  const items = await db
    .select()
    .from(orderItemsTable)
    .where(eq(orderItemsTable.orderId, id));

  const loyaltyTxs = await db
    .select({ type: loyaltyTransactionsTable.type, points: loyaltyTransactionsTable.points })
    .from(loyaltyTransactionsTable)
    .where(and(eq(loyaltyTransactionsTable.orderId, id), eq(loyaltyTransactionsTable.userId, userId)));

  let pointsEarned = 0;
  let pointsRedeemed = 0;
  for (const tx of loyaltyTxs) {
    if (tx.type === "earn") pointsEarned += tx.points;
    else if (tx.type === "redeem") pointsRedeemed += tx.points;
  }

  const NOTE_STATUSES = ["cancelled", "searching"];
  if (NOTE_STATUSES.includes(order.status)) {
    const history = await db
      .select({ note: orderStatusHistoryTable.note })
      .from(orderStatusHistoryTable)
      .where(and(eq(orderStatusHistoryTable.orderId, id), eq(orderStatusHistoryTable.status, order.status)))
      .orderBy(desc(orderStatusHistoryTable.createdAt))
      .limit(1);
    const note = history[0]?.note ?? null;
    res.json(withStage(maskCourierPhone({ ...order, courierRating, cancelNote: note, pointsEarned, pointsRedeemed, items })));
    return;
  }
  res.json(withStage(maskCourierPhone({ ...order, courierRating, pointsEarned, pointsRedeemed, items })));
});

router.get("/orders/:id/courier-location", async (req, res) => {
  const userId = resolveUserId(req);
  const { id } = req.params;

  const orders = await db
    .select({
      courierId: ordersTable.courierId, status: ordersTable.status, restaurantId: ordersTable.restaurantId,
      destinationLat: ordersTable.destinationLat, destinationLon: ordersTable.destinationLon, updatedAt: ordersTable.updatedAt,
      pickupLat: ordersTable.pickupLat, pickupLon: ordersTable.pickupLon,
    })
    .from(ordersTable)
    .where(and(eq(ordersTable.id, id), eq(ordersTable.userId, userId)))
    .limit(1);

  if (orders.length === 0) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  const order = orders[0]!;
  // New apps ask only once the courier has the food (lib/orderPrep); older apps from acceptance.
  if (!["accepted", "picked_up", "on_way"].includes(order.status)) {
    res.status(404).json({ error: "Courier location is only available during an active delivery" });
    return;
  }
  if (!order.courierId) {
    res.status(404).json({ error: "No courier assigned yet" });
    return;
  }

  const couriers = await db
    .select({
      courierLat: usersTable.courierLat,
      courierLon: usersTable.courierLon,
      courierLocationUpdatedAt: usersTable.courierLocationUpdatedAt,
    })
    .from(usersTable)
    .where(eq(usersTable.id, order.courierId))
    .limit(1);

  const courier = couriers[0];
  if (!courier || courier.courierLat == null || courier.courierLon == null) {
    res.status(404).json({ error: "Courier location not available" });
    return;
  }

  // The app shows the age so a frozen dot (courier's phone asleep / offline) is
  // never mistaken for a live position.
  const updatedAt = courier.courierLocationUpdatedAt ?? new Date();
  const ageSeconds = Math.max(0, Math.round((Date.now() - updatedAt.getTime()) / 1000));
  const stale = ageSeconds > COURIER_LOCATION_STALE_SECONDS;

  // Minutes left, from how long this restaurant and our couriers really take.
  // Optional: the app falls back to its own distance guess when it is null.
  let etaMinutes: number | null = null;
  try {
    const restaurant = order.restaurantId
      ? (await db.select({ lat: restaurantsTable.lat, lon: restaurantsTable.lon }).from(restaurantsTable)
          .where(eq(restaurantsTable.id, order.restaurantId)).limit(1))[0]
      : undefined;
    etaMinutes = liveEtaMinutes({
      status: order.status,
      statusSince: order.updatedAt ?? new Date(),
      courier: { lat: courier.courierLat, lon: courier.courierLon },
      courierFresh: !stale,
      restaurant: restaurant?.lat != null && restaurant?.lon != null
        ? { lat: restaurant.lat, lon: restaurant.lon }
        : order.pickupLat != null && order.pickupLon != null ? { lat: order.pickupLat, lon: order.pickupLon } : null,
      destination: order.destinationLat != null && order.destinationLon != null ? { lat: order.destinationLat, lon: order.destinationLon } : null,
      restaurantId: order.restaurantId,
      courierId: order.courierId,
    }, await getLearnedTimes());
  } catch {
    etaMinutes = null;
  }

  res.json({
    lat: courier.courierLat,
    lon: courier.courierLon,
    updatedAt: updatedAt.toISOString(),
    ageSeconds,
    stale,
    etaMinutes,
  });
});

/** A courier pings every ~8 s while delivering; anything older than this is not "live". */
const COURIER_LOCATION_STALE_SECONDS = 60;

// Why a customer gave up on an order still searching for a courier. Optional:
// apps before 1.0.19 send no body.
const CANCEL_REASONS = ["too_slow", "changed_mind", "wrong_order", "found_elsewhere", "other"] as const;

router.delete("/orders/:id", async (req, res) => {
  const userId = resolveUserId(req);
  const { id } = req.params;
  const rawReason = (req.body as { reason?: unknown } | undefined)?.reason;
  const cancelReason = (CANCEL_REASONS as readonly string[]).includes(rawReason as string)
    ? (rawReason as string)
    : null;
  const rows = await db
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.id, id), eq(ordersTable.userId, userId)));
  if (rows.length === 0) {
    res.status(404).json({ error: "Order not found" });
    return;
  }
  const order = rows[0]!;
  // A pre-ordered meal: cancellable until that day's cutoff, and its portions go back on sale.
  if (order.status === "scheduled") {
    try {
      await cancelScheduledOrder(userId, id);
      const [fresh] = await db.select().from(ordersTable).where(eq(ordersTable.id, id)).limit(1);
      notifyOrderUpdate(userId, { ...fresh, cancelNote: null });
      res.json(fresh);
    } catch (err) {
      if (err instanceof KitchenError) res.status(err.status).json({ error: err.code, message: err.message });
      else throw err;
    }
    return;
  }
  if (order.status !== "searching") {
    res.status(409).json({ error: "Order can only be cancelled while searching for a courier" });
    return;
  }
  // After the first minute the restaurant is preparing it (lib/orderPrep). Apps from
  // before these stages keep the old rule, unless the admin already ordered it.
  const legacyApp = versionFromHeader(req.headers[APP_VERSION_HEADER]) == null;
  if (!customerMayCancel(order, legacyApp)) {
    res.status(409).json({ error: "preparing", message: "المطعم بلّش يجهّز طلبك، فما فيك تلغيه هلق" });
    return;
  }
  const updated = await db.transaction(async (tx) => {
    const changed = await tx.update(ordersTable)
      .set({ status: "cancelled", cancelReason, updatedAt: new Date() })
      .where(and(eq(ordersTable.id, id), eq(ordersTable.userId, userId), eq(ordersTable.status, "searching"), isNull(ordersTable.adminOrderedAt), ...(legacyApp ? [] : [isNull(ordersTable.prepStartedAt)])))
      .returning();
    if (!changed.length) return changed;
    await refundRedeemedPointsInTx(tx, userId, id);
    await tx.insert(orderStatusHistoryTable).values({ id: `${id}_cancelled_${Date.now()}`, orderId: id, status: "cancelled" });
    return changed;
  });
  if (!updated.length) { res.status(409).json({ error: "Order status changed, cannot cancel" }); return; }
  notifyOrderUpdate(userId, { ...updated[0], cancelNote: null });
  res.json(updated[0]);
  // Gave up waiting for a courier → apologise with free delivery next time (gated inside).
  void maybeIssueApologyPromo(userId, id, order.createdAt);
});

const rateOrderSchema = z.object({
  restaurantStars: z.number().int().min(1).max(5),
  courierStars: z.number().int().min(1).max(5),
  comment: z.string().max(500).default(""),
  restaurantName: z.string().default(""),
});

router.post("/orders/:id/rate", async (req, res) => {
  const userId = resolveUserId(req);
  const orderId = String(req.params["id"]);

  const order = await db
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.id, orderId), eq(ordersTable.userId, userId)));
  if (order.length === 0) {
    res.status(404).json({ error: "Order not found" });
    return;
  }
  if (order[0]!.status !== "delivered") {
    res.status(400).json({ error: "Order not yet delivered" });
    return;
  }

  const existing = await db
    .select()
    .from(orderRatingsTable)
    .where(and(eq(orderRatingsTable.orderId, orderId), eq(orderRatingsTable.userId, userId)));
  if (existing.length > 0) {
    res.status(409).json({ error: "Already rated" });
    return;
  }

  const body = rateOrderSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const o = order[0]!;
  const restaurantName = o.restaurantName || body.data.restaurantName;

  // Attribute the rating to the restaurant stored on the order itself. Matching
  // by name is unreliable (two restaurants can share a name, and a rename breaks
  // the link), so we trust the order's restaurantId and only fall back to a name
  // lookup for legacy orders saved before restaurantId was recorded.
  let restaurantId: string | null = o.restaurantId ?? null;
  if (!restaurantId && restaurantName) {
    const found = await db
      .select({ id: restaurantsTable.id })
      .from(restaurantsTable)
      .where(
        or(
          eq(restaurantsTable.name, restaurantName),
          eq(restaurantsTable.nameAr, restaurantName),
        ),
      )
      .limit(1);
    restaurantId = found[0]?.id ?? null;
  }

  const ratingId = `${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
  const rows = await db
    .insert(orderRatingsTable)
    .values({
      id: ratingId,
      orderId,
      userId,
      courierId: o.courierId,
      restaurantId,
      restaurantStars: body.data.restaurantStars,
      courierStars: body.data.courierStars,
      comment: body.data.comment,
      restaurantName,
    })
    .returning();

  // Roll the new rating up into the restaurant's displayed score. The list and
  // restaurant page read restaurantsTable.rating, so without this the star shown
  // to customers never reflects the ratings they actually leave. Best-effort:
  // a failure here must not fail the rating that was already saved.
  if (restaurantId) {
    try {
      const [agg] = await db
        .select({ avgStars: avg(orderRatingsTable.restaurantStars) })
        .from(orderRatingsTable)
        .where(eq(orderRatingsTable.restaurantId, restaurantId));
      const newAvg = Number(agg?.avgStars ?? 0);
      await db
        .update(restaurantsTable)
        .set({ rating: Math.round(newAvg * 10) / 10 })
        .where(eq(restaurantsTable.id, restaurantId));
    } catch {
      // ignore — rating is saved; restaurant aggregate will catch up next time
    }
  }

  void checkAndAwardAchievements(userId);

  res.status(201).json(rows[0]);
});

export default router;
