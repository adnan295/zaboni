import { literalSearchPattern, applyRestaurantSearchOptions, compareRestaurantDistance, isRestaurantSearchRequest } from "../lib/restaurantSearch";
import { drinksLast } from "../lib/menuOrder";
import { getDamascusNow, computeIsOpenFromHours, getHoursForRestaurants } from "../lib/restaurantHours";
import { Router, type IRouter, type Request } from "express";
import { db, restaurantsTable, menuItemsTable, restaurantHoursTable, promoBannersTable, restaurantCategoriesTable, restaurantCategorySortOrdersTable, homeSectionItemsTable, categoryRestaurantExclusionsTable, flashDealsTable, menuItemOptionGroupsTable, menuItemOptionsTable } from "@workspace/db";
import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, notInArray, or, sql } from "drizzle-orm";
import { getActiveCoverageAreas, areaIdsContaining, pointInAllowedArea } from "../lib/coverage";
import { makeFeeCalculator } from "../lib/deliveryZones";
import { roadKmManyTo } from "../lib/roadDistance";
import { getLearnedTimes, restaurantDeliveryRange } from "../lib/deliveryEstimates";

const router: IRouter = Router();

function resolveImageUrl(imageUrl: string | null | undefined, req: Request): string | null | undefined {
  if (!imageUrl || imageUrl.startsWith("http")) return imageUrl;
  const domains = process.env.REPLIT_DOMAINS;
  if (domains) {
    const primary = domains.split(",")[0].trim();
    return `https://${primary}${imageUrl}`;
  }
  const proto = req.get("x-forwarded-proto") ?? req.protocol;
  const host = req.get("x-forwarded-host") ?? req.get("host") ?? "localhost";
  return `${proto}://${host}${imageUrl}`;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

router.get("/restaurants", async (req, res) => {
  const search = typeof req.query["search"] === "string" ? req.query["search"].trim() : "";
  const category = typeof req.query["category"] === "string" ? req.query["category"].trim() : "";
  const categoryId = typeof req.query["categoryId"] === "string" ? req.query["categoryId"].trim() : "";
  const lat = typeof req.query["lat"] === "string" ? parseFloat(req.query["lat"]) : null;
  const lon = typeof req.query["lon"] === "string" ? parseFloat(req.query["lon"]) : null;
  const hasLocation = lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const hasCategoryId = categoryId && categoryId !== "all";

  let query = db.select().from(restaurantsTable).$dynamic();

  // Kitchens of the pre-order section are never listed as restaurants.
  const conditions = [sql`${restaurantsTable.kind} <> 'kitchen'`];
  if (search) {
    const pattern = literalSearchPattern(search);
    conditions.push(
      sql`(${restaurantsTable.name} ILIKE ${pattern} OR ${restaurantsTable.nameAr} ILIKE ${pattern} OR ${restaurantsTable.category} ILIKE ${pattern} OR ${restaurantsTable.categoryAr} ILIKE ${pattern} OR EXISTS (SELECT 1 FROM ${menuItemsTable} WHERE ${menuItemsTable.restaurantId} = ${restaurantsTable.id} AND ${menuItemsTable.isAvailable} = true AND (${menuItemsTable.nameAr} ILIKE ${pattern} OR ${menuItemsTable.name} ILIKE ${pattern})))`
    );
  }
  if (category) {
    conditions.push(
      sql`(${restaurantsTable.category} ILIKE ${literalSearchPattern(category)} OR ${restaurantsTable.categoryAr} ILIKE ${literalSearchPattern(category)})`
    );
  }


  // Filter out restaurants excluded from this category
  if (hasCategoryId) {
    const excluded = await db
      .select({ restaurantId: categoryRestaurantExclusionsTable.restaurantId })
      .from(categoryRestaurantExclusionsTable)
      .where(eq(categoryRestaurantExclusionsTable.categoryId, categoryId));
    if (excluded.length > 0) {
      const excludedIds = excluded.map((e) => e.restaurantId);
      conditions.push(notInArray(restaurantsTable.id, excludedIds));
    }
  }

  if (conditions.length > 0) query = query.where(and(...conditions));
  let rows = await query;

  // Geographic scoping: when coverage areas (regions/cities) are configured and
  // the customer's location is known, only show restaurants that sit in the same
  // area as the customer — so e.g. Homs restaurants never appear to an Aleppo
  // customer. With no areas configured, nothing is filtered (backward compatible).
  if (hasLocation) {
    const areas = await getActiveCoverageAreas();
    if (areas.length > 0) {
      const customerAreaIds = areaIdsContaining(lat!, lon!, areas);
      rows =
        customerAreaIds.size === 0
          ? []
          : rows.filter(
              (r) =>
                r.lat != null &&
                r.lon != null &&
                pointInAllowedArea(r.lat, r.lon, areas, customerAreaIds),
            );
    }
  }

  let categorySortMap = new Map<string, number>();
  if (hasCategoryId) {
    const catSortRows = await db
      .select()
      .from(restaurantCategorySortOrdersTable)
      .where(eq(restaurantCategorySortOrdersTable.categoryId, categoryId));
    for (const r of catSortRows) {
      categorySortMap.set(r.restaurantId, r.sortOrder);
    }
  }

  const { dayOfWeek, prevDayOfWeek, nowMinutes } = getDamascusNow();
  const hoursMap = await getHoursForRestaurants(rows.map((r) => r.id), [dayOfWeek, prevDayOfWeek]);

  const now = new Date();
  const activeFlashDealRows = rows.length > 0
    ? await db
        .select({
          restaurantId: flashDealsTable.restaurantId,
          discountType: flashDealsTable.discountType,
          discountValue: flashDealsTable.discountValue,
        })
        .from(flashDealsTable)
        .where(
          and(
            eq(flashDealsTable.isActive, true),
            lte(flashDealsTable.startsAt, now),
            gt(flashDealsTable.endsAt, now),
            inArray(flashDealsTable.restaurantId, rows.map((r) => r.id)),
            or(isNull(flashDealsTable.maxUses), lt(flashDealsTable.usedCount, flashDealsTable.maxUses))
          )
        )
    : [];
  const flashDealRestaurantIds = new Set(activeFlashDealRows.map((f) => f.restaurantId));
  // Build max flash-deal percent per restaurant (percent-type flash deals only)
  const flashMaxPercentMap = new Map<string, number>();
  for (const f of activeFlashDealRows) {
    if (f.discountType === "percent" && f.discountValue > 0) {
      const existing = flashMaxPercentMap.get(f.restaurantId) ?? 0;
      if (f.discountValue > existing) flashMaxPercentMap.set(f.restaurantId, f.discountValue);
    }
  }

  const dealItemRows = rows.length > 0
    ? await db
        .select({
          restaurantId: menuItemsTable.restaurantId,
          price: menuItemsTable.price,
          dealPrice: menuItemsTable.dealPrice,
          dealDiscountPercent: menuItemsTable.dealDiscountPercent,
        })
        .from(menuItemsTable)
        .innerJoin(restaurantsTable, eq(restaurantsTable.id, menuItemsTable.restaurantId))
        .where(
          and(
            eq(menuItemsTable.isDeal, true),
            eq(restaurantsTable.offersEnabled, true),
            inArray(menuItemsTable.restaurantId, rows.map((r) => r.id))
          )
        )
    : [];
  const maxDealPercentMap = new Map<string, number>();
  for (const d of dealItemRows) {
    const pct = d.dealDiscountPercent != null
      ? d.dealDiscountPercent
      : (d.dealPrice != null && d.price > 0)
        ? Math.round((1 - d.dealPrice / d.price) * 100)
        : null;
    if (pct != null && pct > 0) {
      const existing = maxDealPercentMap.get(d.restaurantId) ?? 0;
      if (pct > existing) maxDealPercentMap.set(d.restaurantId, pct);
    }
  }

  // Price every restaurant with the SAME distance-based calculator the checkout
  // uses, so the fee shown in the list matches what the customer pays — no more
  // "list said 80, checkout said 150" surprise. Falls back to the stored fee when
  // we can't measure distance (no customer location / no restaurant coords).
  const feeForKm = hasLocation ? await makeFeeCalculator() : null;
  // Road km from each restaurant to the customer: one OSRM call for the whole list,
  // the same measure (and cache) the restaurant page and checkout use.
  const roadById = new Map<string, number | null>();
  if (hasLocation) {
    const located = rows.filter((r) => r.lat != null && r.lon != null);
    const kms = await roadKmManyTo(located.map((r) => ({ lat: r.lat!, lon: r.lon! })), { lat: lat!, lon: lon! });
    located.forEach((r, i) => roadById.set(r.id, kms[i] ?? null));
  }

  const result = rows.map((r) => {
    const byDay = hoursMap.get(r.id);
    const distanceKm =
      hasLocation && r.lat != null && r.lon != null
        ? haversineKm(lat!, lon!, r.lat, r.lon)
        : null;
    return {
      ...r,
      deliveryFee: distanceKm != null && feeForKm ? feeForKm(distanceKm, roadById.get(r.id)) : r.deliveryFee,
      isOpen: computeIsOpenFromHours(byDay?.get(dayOfWeek), byDay?.get(prevDayOfWeek), nowMinutes, r.isOpen),
      distanceKm,
      categorySortOrder: hasCategoryId ? (categorySortMap.get(r.id) ?? null) : null,
      hasFlashDeal: flashDealRestaurantIds.has(r.id),
      maxDealPercent: Math.max(maxDealPercentMap.get(r.id) ?? 0, flashMaxPercentMap.get(r.id) ?? 0) || null,
    };
  });

  // Search results go nearest-first; the home feed keeps the manual ranking.
  const nearestFirst = hasLocation && isRestaurantSearchRequest(req.query);
  result.sort((a, b) => {
    // Explicit search sorting (rating/fee/fastest) is applied after this order.
    if (nearestFirst) {
      const distanceOrder = compareRestaurantDistance(a, b);
      if (distanceOrder !== 0) return distanceOrder;
    }
    // Preserve open-first/manual ranking for ties or when location is unavailable.
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    if (hasCategoryId) {
      // 1. category-specific order (nulls last)
      const aCs = a.categorySortOrder ?? null;
      const bCs = b.categorySortOrder ?? null;
      if (aCs !== null && bCs !== null) return aCs - bCs;
      if (aCs !== null) return -1;
      if (bCs !== null) return 1;
      // 2. global sortOrder fallback (nulls last)
      const aSo = a.sortOrder ?? null;
      const bSo = b.sortOrder ?? null;
      if (aSo !== null && bSo !== null) return aSo - bSo;
      if (aSo !== null) return -1;
      if (bSo !== null) return 1;
      // 3. rating desc
      return b.rating - a.rating;
    } else {
      // global mode: sortOrder (nulls last) → distance → rating
      const aPriority = a.sortOrder ?? null;
      const bPriority = b.sortOrder ?? null;
      if (aPriority !== null && bPriority !== null) return aPriority - bPriority;
      if (aPriority !== null) return -1;
      if (bPriority !== null) return 1;



      return b.rating - a.rating;
    }
  });

  // Show how long deliveries from each restaurant really take; restaurants without
  // enough history keep the text entered in the dashboard.
  const learned = await getLearnedTimes();
  const withRealTimes = result.map((r) => ({ ...r, deliveryTime: restaurantDeliveryRange(r.id, learned) ?? r.deliveryTime }));

  res.json(applyRestaurantSearchOptions(withRealTimes, req.query));
});

router.get("/restaurants/food-categories", async (_req, res) => {
  const rows = await db
    .selectDistinct({ categoryAr: restaurantsTable.categoryAr })
    .from(restaurantsTable)
    .orderBy(asc(restaurantsTable.categoryAr));
  const filtered = rows
    .map((r) => r.categoryAr?.trim())
    .filter((v): v is string => !!v);
  const unique = [...new Set(filtered)];
  res.json(unique.map((v) => ({ categoryAr: v })));
});

router.get("/restaurants/:id", async (req, res) => {
  const { id } = req.params;
  const rows = await db
    .select()
    .from(restaurantsTable)
    .where(eq(restaurantsTable.id, id));
  if (rows.length === 0) {
    res.status(404).json({ error: "Restaurant not found" });
    return;
  }

  const restaurant = rows[0]!;
  const { dayOfWeek, prevDayOfWeek, nowMinutes } = getDamascusNow();
  const hoursMap = await getHoursForRestaurants([restaurant.id], [dayOfWeek, prevDayOfWeek]);
  const byDay = hoursMap.get(restaurant.id);
  const isOpen = computeIsOpenFromHours(byDay?.get(dayOfWeek), byDay?.get(prevDayOfWeek), nowMinutes, restaurant.isOpen);

  const deliveryTime = restaurantDeliveryRange(restaurant.id, await getLearnedTimes()) ?? restaurant.deliveryTime;
  res.json({ ...restaurant, isOpen, deliveryTime });
});

router.get("/restaurants/:id/flash-deal", async (req, res) => {
  const { id } = req.params;
  const now = new Date();
  const [deal] = await db
    .select()
    .from(flashDealsTable)
    .where(
      and(
        eq(flashDealsTable.restaurantId, id),
        eq(flashDealsTable.isActive, true),
        lte(flashDealsTable.startsAt, now),
        gt(flashDealsTable.endsAt, now),
        or(isNull(flashDealsTable.maxUses), lt(flashDealsTable.usedCount, flashDealsTable.maxUses))
      )
    )
    .limit(1);
  res.json(deal ?? null);
});

router.get("/restaurants/:id/menu", async (req, res) => {
  const { id } = req.params;
  const items = await db
    .select()
    .from(menuItemsTable)
    .where(eq(menuItemsTable.restaurantId, id));

  if (items.length === 0) {
    res.json([]);
    return;
  }

  // When the restaurant's offers section is switched off in admin, hide its
  // deal items from customers (they stay in the DB, ready to relaunch).
  const [rest] = await db
    .select({ offersEnabled: restaurantsTable.offersEnabled })
    .from(restaurantsTable)
    .where(eq(restaurantsTable.id, id))
    .limit(1);
  // Drinks after the food (lib/menuOrder.ts): the app lists sections in this order.
  const visibleItems = drinksLast(rest && rest.offersEnabled === false
    ? items.filter((i) => !i.isDeal)
    : items);

  if (visibleItems.length === 0) {
    res.json([]);
    return;
  }

  const itemIds = visibleItems.map((i) => i.id);
  const groupRows = await db
    .select({
      groupId: menuItemOptionGroupsTable.id,
      groupNameAr: menuItemOptionGroupsTable.nameAr,
      groupSortOrder: menuItemOptionGroupsTable.sortOrder,
      menuItemId: menuItemOptionGroupsTable.menuItemId,
      optionId: menuItemOptionsTable.id,
      optionNameAr: menuItemOptionsTable.nameAr,
      optionExtraPrice: menuItemOptionsTable.extraPrice,
      optionIsDefault: menuItemOptionsTable.isDefault,
      optionSortOrder: menuItemOptionsTable.sortOrder,
    })
    .from(menuItemOptionGroupsTable)
    .leftJoin(menuItemOptionsTable, eq(menuItemOptionsTable.groupId, menuItemOptionGroupsTable.id))
    .where(inArray(menuItemOptionGroupsTable.menuItemId, itemIds))
    .orderBy(menuItemOptionGroupsTable.sortOrder, menuItemOptionsTable.sortOrder);

  type OptionGroup = {
    id: string;
    nameAr: string;
    sortOrder: number;
    options: { id: string; nameAr: string; extraPrice: number; isDefault: boolean; sortOrder: number }[];
  };
  const groupsByItemId = new Map<string, Map<string, OptionGroup>>();
  for (const row of groupRows) {
    if (!groupsByItemId.has(row.menuItemId)) groupsByItemId.set(row.menuItemId, new Map());
    const groupMap = groupsByItemId.get(row.menuItemId)!;
    if (!groupMap.has(row.groupId)) {
      groupMap.set(row.groupId, { id: row.groupId, nameAr: row.groupNameAr, sortOrder: row.groupSortOrder, options: [] });
    }
    if (row.optionId) {
      groupMap.get(row.groupId)!.options.push({
        id: row.optionId,
        nameAr: row.optionNameAr!,
        extraPrice: row.optionExtraPrice!,
        isDefault: row.optionIsDefault!,
        sortOrder: row.optionSortOrder!,
      });
    }
  }

  const result = visibleItems.map((item) => {
    const groupMap = groupsByItemId.get(item.id);
    const optionGroups = groupMap ? Array.from(groupMap.values()) : [];
    return { ...item, optionGroups };
  });

  res.json(result);
});


router.get("/banners", async (_req, res) => {
  const rows = await db
    .select()
    .from(promoBannersTable)
    .where(eq(promoBannersTable.isActive, true))
    .orderBy(asc(promoBannersTable.sortOrder));
  res.json(rows);
});

router.get("/categories", async (req, res) => {
  const rows = await db
    .select()
    .from(restaurantCategoriesTable)
    .where(eq(restaurantCategoriesTable.isActive, true))
    .orderBy(asc(restaurantCategoriesTable.sortOrder));
  res.json(rows.map((r) => ({ ...r, imageUrl: resolveImageUrl(r.imageUrl, req) })));
});

router.get("/home-sections/:section", async (req, res) => {
  const section = String(req.params["section"]);
  if (section !== "popular" && section !== "deals") {
    res.status(400).json({ error: "Invalid section" });
    return;
  }

  const lat = typeof req.query["lat"] === "string" ? parseFloat(req.query["lat"]) : null;
  const lon = typeof req.query["lon"] === "string" ? parseFloat(req.query["lon"]) : null;
  const hasLocation = lat !== null && lon !== null && !isNaN(lat) && !isNaN(lon);

  const manualItems = await db
    .select({ restaurantId: homeSectionItemsTable.restaurantId })
    .from(homeSectionItemsTable)
    .where(eq(homeSectionItemsTable.section, section))
    .orderBy(asc(homeSectionItemsTable.sortOrder));

  let restaurantIds: string[] = manualItems.map((i) => i.restaurantId);

  const flashRestaurantIds = new Set<string>();
  const flashDealEndsAtMap = new Map<string, Date>();

  if (section === "deals") {
    const now = new Date();
    const [dealItems, flashItems] = await Promise.all([
      db
        .select({ restaurantId: menuItemsTable.restaurantId })
        .from(menuItemsTable)
        .innerJoin(restaurantsTable, eq(restaurantsTable.id, menuItemsTable.restaurantId))
        .where(and(eq(menuItemsTable.isDeal, true), eq(restaurantsTable.offersEnabled, true))),
      db
        .select({ restaurantId: flashDealsTable.restaurantId, endsAt: flashDealsTable.endsAt })
        .from(flashDealsTable)
        .where(
          and(
            eq(flashDealsTable.isActive, true),
            lte(flashDealsTable.startsAt, now),
            gt(flashDealsTable.endsAt, now),
            or(isNull(flashDealsTable.maxUses), lt(flashDealsTable.usedCount, flashDealsTable.maxUses))
          )
        ),
    ]);
    const dealRestaurantIds = [...new Set(dealItems.map((i) => i.restaurantId))];
    for (const f of flashItems) flashRestaurantIds.add(f.restaurantId);
    const combined = [...new Set([...restaurantIds, ...dealRestaurantIds, ...flashRestaurantIds])];
    restaurantIds = combined;
    for (const f of flashItems) {
      const existing = flashDealEndsAtMap.get(f.restaurantId);
      if (!existing || f.endsAt > existing) flashDealEndsAtMap.set(f.restaurantId, f.endsAt);
    }
  }

  if (restaurantIds.length === 0) {
    res.json([]);
    return;
  }

  const restaurants = await db
    .select()
    .from(restaurantsTable)
    .where(inArray(restaurantsTable.id, restaurantIds));

  // Same distance-based pricing as the main list, so carousel cards match checkout.
  const feeForKm = hasLocation ? await makeFeeCalculator() : null;
  const roadById = new Map<string, number | null>();
  if (hasLocation) {
    const located = restaurants.filter((r) => r.lat != null && r.lon != null);
    const kms = await roadKmManyTo(located.map((r) => ({ lat: r.lat!, lon: r.lon! })), { lat: lat!, lon: lon! });
    located.forEach((r, i) => roadById.set(r.id, kms[i] ?? null));
  }

  const map = new Map(restaurants.map((r) => [r.id, r]));
  const ordered = restaurantIds
    .map((id) => {
      const r = map.get(id);
      if (!r) return null;
      const endsAt = flashDealEndsAtMap.get(id);
      const distanceKm =
        hasLocation && r.lat != null && r.lon != null ? haversineKm(lat!, lon!, r.lat, r.lon) : null;
      return {
        ...r,
        deliveryFee: distanceKm != null && feeForKm ? feeForKm(distanceKm, roadById.get(r.id)) : r.deliveryFee,
        distanceKm,
        hasFlashDeal: flashRestaurantIds.has(id),
        flashDealEndsAt: endsAt ? endsAt.toISOString() : null,
      };
    })
    .filter(Boolean);
  res.json(ordered);
});

export default router;

