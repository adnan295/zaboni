// «غرفة البيانات»: the owner's page. Where Zaboni is weak and where it is strong,
// from data the system already stores, each block compared with the period before.
//
// Not live (that is the ops screen) and no lifetime totals: every number here is
// meant to change a decision. The delivery fee is the courier's, so it is shown
// only as context, never as revenue.

import { pool } from "@workspace/db";

export const OWNER_PERIODS = [7, 28, 90] as const;
export type OwnerPeriod = (typeof OWNER_PERIODS)[number];

export function parseOwnerPeriod(raw: unknown): OwnerPeriod {
  const n = Number(raw);
  return (OWNER_PERIODS as readonly number[]).includes(n) ? (n as OwnerPeriod) : 7;
}

/** Rows with fewer orders than this are hidden: small numbers make false alarms. */
export const MIN_ROW_ORDERS = 10;
const MAX_STEP_MINUTES = 180;
const TZ = "Asia/Damascus";

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

export interface LossCounts {
  noCourier: number;
  tooSlow: number;
  changedMind: number;
  wrongOrder: number;
  foundElsewhere: number;
  admin: number;
  other: number;
}

export interface FunnelNumbers {
  placed: number;
  accepted: number;
  pickedUp: number;
  delivered: number;
  cancelled: number;
  losses: LossCounts;
  /** Times a courier accepted and then let the order go. */
  courierDrops: number;
  /** Orders where staff had to step in (ordered from the restaurant, assigned, cancelled). */
  adminTouched: number;
}

export interface WeekTiming {
  /** 0 = the last 7 days, 1 = the 7 before, … */
  weeksAgo: number;
  orders: number;
  waitMinutes: number | null;
  pickupMinutes: number | null;
  rideMinutes: number | null;
  totalMinutes: number | null;
  /** Delivered no later than 5 minutes after the promise; null before promises were recorded. */
  onTimePercent: number | null;
}

export interface HourRow {
  hour: number;
  orders: number;
  ordersPerDay: number;
  waitMinutes: number | null;
  noCourierCancels: number;
  /** Average couriers who were sent an order in that hour, on days with orders. */
  activeCouriers: number | null;
}

export interface RestaurantRow {
  name: string;
  orders: number;
  deliveredPercent: number;
  pickupMinutes: number | null;
  stars: number | null;
  ratings: number;
  repeatPercent: number | null;
  flag: "strong" | "slow" | "low_rating" | "normal";
}

export interface CourierRow {
  id: string;
  name: string;
  offers: number;
  accepted: number;
  acceptPercent: number | null;
  drops: number;
  delivered: number;
  onTimePercent: number | null;
  subscriptionEndsAt: string | null;
  flag: "strong" | "weak" | "normal";
}

export interface CustomerNumbers {
  newCustomers: number;
  returningCustomers: number;
  cohortSize: number;
  repeat30Percent: number | null;
  repeatAfterGoodPercent: number | null;
  repeatAfterLatePercent: number | null;
  repeatAfterCancelPercent: number | null;
  goodFirst: number;
  lateFirst: number;
  cancelledFirst: number;
}

export interface MoneyNumbers {
  courierSubscriptions: number;
  customerSubscriptions: number;
  discounts: number;
  /** Context only: the courier's money. */
  deliveryFees: number;
  revenuePerDelivered: number | null;
}

export interface PeriodNumbers {
  funnel: FunnelNumbers;
  money: MoneyNumbers;
  supportTickets: number;
  oldAppOrders: number;
  directoryOrders: number;
}

export interface Callout {
  key: string;
  title: string;
  detail: string;
  score: number;
}

export interface OwnerInsights {
  days: OwnerPeriod;
  generatedAt: string;
  current: PeriodNumbers;
  previous: PeriodNumbers;
  weeks: WeekTiming[];
  hours: HourRow[];
  restaurants: RestaurantRow[];
  hiddenRestaurants: number;
  idleRestaurants: string[];
  couriers: CourierRow[];
  customers: CustomerNumbers;
  overallPickupMinutes: number | null;
  weak: Callout[];
  strong: Callout[];
}

// ---------------------------------------------------------------------------
// Pure rules (tested)
// ---------------------------------------------------------------------------

export const pctOf = (part: number, whole: number): number | null =>
  whole > 0 ? Math.round((part / whole) * 100) : null;

export function restaurantFlag(
  r: { orders: number; deliveredPercent: number; pickupMinutes: number | null; stars: number | null; ratings: number },
  overallPickup: number | null,
): RestaurantRow["flag"] {
  if (r.orders < MIN_ROW_ORDERS) return "normal";
  if (r.pickupMinutes != null && overallPickup != null && overallPickup > 0 && r.pickupMinutes > overallPickup * 1.5) return "slow";
  if (r.stars != null && r.ratings >= 5 && r.stars < 3.5) return "low_rating";
  if (
    r.deliveredPercent >= 90 &&
    r.pickupMinutes != null && overallPickup != null && r.pickupMinutes <= overallPickup * 0.8 &&
    (r.stars == null || r.ratings < 5 || r.stars >= 4.5)
  ) return "strong";
  return "normal";
}

export function courierFlag(c: { offers: number; acceptPercent: number | null; drops: number }, days: number): CourierRow["flag"] {
  const weeks = Math.max(1, days / 7);
  if (c.drops / weeks > 2) return "weak";
  if (c.offers < MIN_ROW_ORDERS || c.acceptPercent == null) return "normal";
  if (c.acceptPercent < 30) return "weak";
  if (c.acceptPercent >= 60 && c.drops === 0) return "strong";
  return "normal";
}

const fmt = (n: number) => String(Math.round(n * 10) / 10);
const hourLabel = (h: number) => {
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const part = h < 5 ? "بالليل" : h < 12 ? "الصبح" : h < 17 ? "الضهر" : h < 21 ? "العصر" : "بالليل";
  return `${h12} ${part}`;
};

export interface CalloutInput {
  days: number;
  current: PeriodNumbers;
  previous: PeriodNumbers;
  thisWeek: WeekTiming | null;
  hours: HourRow[];
  restaurants: RestaurantRow[];
  couriers: CourierRow[];
  customers: CustomerNumbers;
  overallPickupMinutes: number | null;
}

/** Up to three weak and three strong points, the most serious first. */
export function buildCallouts(x: CalloutInput): { weak: Callout[]; strong: Callout[] } {
  const weak: Callout[] = [];
  const strong: Callout[] = [];
  const f = x.current.funnel;
  const pf = x.previous.funnel;
  const finished = f.delivered + f.cancelled;
  const deliveredPct = pctOf(f.delivered, finished);
  const prevDeliveredPct = pctOf(pf.delivered, pf.delivered + pf.cancelled);

  if (finished >= 20 && deliveredPct != null) {
    const was = prevDeliveredPct != null ? ` (كانت ${prevDeliveredPct}%)` : "";
    if (deliveredPct < 80) weak.push({ key: "delivered_rate", title: `بس ${deliveredPct}% من الطلبات انوصلت`, detail: `${f.cancelled} طلب انلغى من أصل ${finished}${was}`, score: 90 + (80 - deliveredPct) });
    else if (deliveredPct > 90) strong.push({ key: "delivered_rate", title: `${deliveredPct}% من الطلبات انوصلت`, detail: `${f.delivered} من أصل ${finished}${was}`, score: 60 + deliveredPct - 90 });
  }

  // Hours: the worst hour that gets at least 5 orders a week.
  const minHourOrders = (5 * x.days) / 7;
  const badHours = x.hours
    .filter((h) => h.orders >= minHourOrders && h.noCourierCancels / h.orders > 0.1)
    .sort((a, b) => b.noCourierCancels / b.orders - a.noCourierCancels / a.orders);
  if (badHours[0]) {
    const h = badHours[0];
    const share = Math.round((h.noCourierCancels / h.orders) * 100);
    weak.push({ key: "hour_supply", title: `الساعة ${hourLabel(h.hour)} ما في مناديب كفاية`, detail: `${share}% من طلبات هالساعة انلغت لأنو ما لقينا مندوب${h.waitMinutes != null ? ` · الانتظار ${fmt(h.waitMinutes)} د` : ""}`, score: 80 + share });
  }

  const tw = x.thisWeek;
  if (tw && tw.orders >= 10 && tw.waitMinutes != null && tw.waitMinutes > 3) {
    weak.push({ key: "wait", title: `الزبون بيستنى مندوب ${fmt(tw.waitMinutes)} دقايق`, detail: "الوسيط آخر 7 أيام · المقبول 3 دقايق أو أقل", score: 70 + tw.waitMinutes });
  }
  if (tw && tw.onTimePercent != null && tw.orders >= 10) {
    if (tw.onTimePercent < 70) weak.push({ key: "on_time", title: `بس ${tw.onTimePercent}% وصلوا بالوقت`, detail: "آخر 7 أيام، مقارنة بالوقت يلي وعدنا فيه الزبون", score: 75 + (70 - tw.onTimePercent) });
    else if (tw.onTimePercent >= 85) strong.push({ key: "on_time", title: `${tw.onTimePercent}% وصلوا بالوقت`, detail: "آخر 7 أيام", score: 55 + tw.onTimePercent - 85 });
  }

  const slow = x.restaurants.filter((r) => r.flag === "slow").sort((a, b) => (b.pickupMinutes ?? 0) - (a.pickupMinutes ?? 0));
  if (slow[0]) {
    const r = slow[0];
    const more = slow.length > 1 ? ` · و${slow.length - 1} غيرو` : "";
    weak.push({ key: "slow_restaurant", title: `${r.name} بطيء`, detail: `المندوب بيستنى ${r.pickupMinutes} د، والعادي ${x.overallPickupMinutes} د · ${r.orders} طلب${more}`, score: 65 + (r.pickupMinutes ?? 0) });
  }
  const lowRated = x.restaurants.filter((r) => r.flag === "low_rating").sort((a, b) => (a.stars ?? 5) - (b.stars ?? 5));
  if (lowRated[0]) {
    const r = lowRated[0];
    weak.push({ key: "low_rating", title: `تقييم ${r.name} واطي`, detail: `${fmt(r.stars ?? 0)} من 5 على ${r.ratings} تقييم`, score: 60 + (3.5 - (r.stars ?? 3.5)) * 10 });
  }
  const best = x.restaurants.filter((r) => r.flag === "strong").sort((a, b) => b.orders - a.orders);
  if (best[0]) {
    const names = best.slice(0, 2).map((r) => r.name).join(" و");
    strong.push({ key: "best_restaurants", title: names, detail: "أسرع من العادي، وانوصل منهن فوق 90%", score: 50 + best[0].orders / 10 });
  }

  const weakCouriers = x.couriers.filter((c) => c.flag === "weak");
  if (weakCouriers.length > 0) {
    const names = weakCouriers.slice(0, 2).map((c) => c.name).join(" و");
    weak.push({ key: "weak_couriers", title: `${weakCouriers.length} مندوب بيرفضوا أو بيتركوا طلبات`, detail: `${names}${weakCouriers.length > 2 ? " وغيرهن" : ""}`, score: 55 + weakCouriers.length * 3 });
  }

  const c = x.customers;
  if (c.cohortSize >= 20 && c.repeat30Percent != null) {
    if (c.repeat30Percent < 25) weak.push({ key: "repeat", title: `بس ${c.repeat30Percent}% من الزبائن الجداد رجعوا طلبوا`, detail: `خلال شهر من أول طلب · من ${c.cohortSize} زبون`, score: 70 + (25 - c.repeat30Percent) });
    else if (c.repeat30Percent > 40) strong.push({ key: "repeat", title: `${c.repeat30Percent}% من الزبائن الجداد رجعوا طلبوا`, detail: `خلال شهر من أول طلب · من ${c.cohortSize} زبون`, score: 65 + c.repeat30Percent - 40 });
  }

  const touched = pctOf(f.adminTouched, f.placed);
  if (f.placed >= 20 && touched != null && touched > 30) {
    weak.push({ key: "admin_load", title: `${touched}% من الطلبات احتاجت تدخّل منا`, detail: "الحد المقبول 30%", score: 50 + touched - 30 });
  }

  if (pf.placed >= 20) {
    const change = Math.round(((f.placed - pf.placed) / pf.placed) * 100);
    if (change >= 10) strong.push({ key: "growth", title: `الطلبات زادت ${change}%`, detail: `${f.placed} طلب، كانوا ${pf.placed} بالفترة يلي قبلها`, score: 58 + Math.min(change, 40) });
    else if (change <= -10) weak.push({ key: "decline", title: `الطلبات نقصت ${Math.abs(change)}%`, detail: `${f.placed} طلب، كانوا ${pf.placed} بالفترة يلي قبلها`, score: 72 + Math.min(-change, 40) });
  }

  const pd = x.previous.directoryOrders;
  const cd = x.current.directoryOrders;
  if (cd >= 10 && cd > pd * 1.2) strong.push({ key: "directory", title: "الطلب من الدليل عم يكبر", detail: `${cd} طلب، كانوا ${pd}`, score: 45 + Math.min(cd - pd, 30) });

  const byScore = (a: Callout, b: Callout) => b.score - a.score;
  return { weak: weak.sort(byScore).slice(0, 3), strong: strong.sort(byScore).slice(0, 3) };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

const num = (v: unknown): number => (v == null ? 0 : Number(v));
const opt = (v: unknown, digits = 0): number | null => {
  if (v == null) return null;
  const f = 10 ** digits;
  return Math.round(Number(v) * f) / f;
};

// Orders in [$1, $2) with their status history folded in. Practice orders a
// captain completes on the spot (delivered within 5 minutes) are left out.
const ORDERS_CTE = `
  o0 AS (
    SELECT id, user_id, status, cancel_reason, restaurant_id, restaurant_name, courier_id, created_at,
           estimated_minutes, admin_ordered_at, delivery_fee, directory_place_id
    FROM orders WHERE created_at >= $1 AND created_at < $2 AND status <> 'scheduled'),
  h AS (
    SELECT order_id,
           MAX(created_at) FILTER (WHERE status = 'accepted')  AS accepted_at,
           MAX(created_at) FILTER (WHERE status = 'picked_up') AS picked_up_at,
           MAX(created_at) FILTER (WHERE status = 'delivered') AS delivered_at,
           BOOL_OR(note LIKE 'admin%') AS admin_note,
           COUNT(*) FILTER (WHERE note LIKE 'courier_cancelled:%') AS drops,
           (ARRAY_AGG(note ORDER BY created_at DESC) FILTER (WHERE status = 'cancelled'))[1] AS cancel_note
    FROM order_status_history WHERE order_id IN (SELECT id FROM o0) GROUP BY order_id),
  x AS (
    SELECT o0.*, h.accepted_at, h.picked_up_at, h.delivered_at, COALESCE(h.admin_note, false) AS admin_note,
           COALESCE(h.drops, 0) AS drops, h.cancel_note,
           (o0.status = 'cancelled' AND (o0.cancel_reason = 'no_courier' OR h.cancel_note = 'auto_expired')) AS no_courier,
           CASE WHEN EXTRACT(EPOCH FROM (h.accepted_at - o0.created_at)) / 60 BETWEEN 0 AND ${MAX_STEP_MINUTES}
                THEN (EXTRACT(EPOCH FROM (h.accepted_at - o0.created_at)) / 60)::float8 END AS wait_m,
           CASE WHEN EXTRACT(EPOCH FROM (h.picked_up_at - h.accepted_at)) / 60 BETWEEN 0 AND ${MAX_STEP_MINUTES}
                THEN (EXTRACT(EPOCH FROM (h.picked_up_at - h.accepted_at)) / 60)::float8 END AS pickup_m,
           CASE WHEN EXTRACT(EPOCH FROM (h.delivered_at - h.picked_up_at)) / 60 BETWEEN 0 AND ${MAX_STEP_MINUTES}
                THEN (EXTRACT(EPOCH FROM (h.delivered_at - h.picked_up_at)) / 60)::float8 END AS ride_m,
           CASE WHEN EXTRACT(EPOCH FROM (h.delivered_at - o0.created_at)) / 60 BETWEEN 0 AND ${MAX_STEP_MINUTES * 2}
                THEN (EXTRACT(EPOCH FROM (h.delivered_at - o0.created_at)) / 60)::float8 END AS total_m
    FROM o0 LEFT JOIN h ON h.order_id = o0.id
    WHERE NOT (o0.status = 'delivered' AND h.delivered_at IS NOT NULL
               AND h.delivered_at - o0.created_at <= make_interval(mins => 5)))`;

async function hasTable(name: string): Promise<boolean> {
  const { rows } = await pool.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [name]);
  return Boolean(rows[0]?.["ok"]);
}

async function hasColumn(table: string, column: string): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2 LIMIT 1`,
    [table, column],
  );
  return rows.length > 0;
}

async function periodNumbers(from: Date, to: Date, oldAppColumn: boolean): Promise<PeriodNumbers> {
  const [funnel, money, support, oldApp] = await Promise.all([
    pool.query(`WITH ${ORDERS_CTE}
      SELECT COUNT(*)::int AS placed,
             COUNT(*) FILTER (WHERE accepted_at IS NOT NULL OR status IN ('accepted','picked_up','on_way','delivered'))::int AS accepted,
             COUNT(*) FILTER (WHERE picked_up_at IS NOT NULL OR status IN ('picked_up','on_way','delivered'))::int AS picked_up,
             COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered,
             COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
             COUNT(*) FILTER (WHERE no_courier)::int AS l_no_courier,
             COUNT(*) FILTER (WHERE status = 'cancelled' AND NOT no_courier AND cancel_note = 'admin_cancelled')::int AS l_admin,
             COUNT(*) FILTER (WHERE status = 'cancelled' AND NOT no_courier AND COALESCE(cancel_note, '') <> 'admin_cancelled' AND cancel_reason = 'too_slow')::int AS l_too_slow,
             COUNT(*) FILTER (WHERE status = 'cancelled' AND NOT no_courier AND COALESCE(cancel_note, '') <> 'admin_cancelled' AND cancel_reason = 'changed_mind')::int AS l_changed_mind,
             COUNT(*) FILTER (WHERE status = 'cancelled' AND NOT no_courier AND COALESCE(cancel_note, '') <> 'admin_cancelled' AND cancel_reason = 'wrong_order')::int AS l_wrong_order,
             COUNT(*) FILTER (WHERE status = 'cancelled' AND NOT no_courier AND COALESCE(cancel_note, '') <> 'admin_cancelled' AND cancel_reason = 'found_elsewhere')::int AS l_found_elsewhere,
             COALESCE(SUM(drops), 0)::int AS drops,
             COUNT(*) FILTER (WHERE admin_ordered_at IS NOT NULL OR admin_note)::int AS admin_touched,
             COUNT(*) FILTER (WHERE directory_place_id IS NOT NULL)::int AS directory_orders,
             COALESCE(SUM(delivery_fee) FILTER (WHERE status = 'delivered'), 0)::bigint AS delivery_fees
      FROM x`, [from, to]),
    pool.query(`SELECT
        (SELECT COALESCE(SUM(amount), 0) FROM courier_subscriptions
          WHERE status = 'paid' AND gifted = false AND created_at >= $1 AND created_at < $2)::bigint AS courier_subs,
        (SELECT COALESCE(SUM(price_paid), 0) FROM customer_subscriptions
          WHERE created_at >= $1 AND created_at < $2)::bigint AS customer_subs,
        (SELECT COALESCE(SUM(discount_amount), 0) FROM promo_uses
          WHERE used_at >= $1 AND used_at < $2)::bigint AS discounts`, [from, to]),
    pool.query(`SELECT COUNT(*)::int AS n FROM support_tickets WHERE created_at >= $1 AND created_at < $2`, [from, to]),
    oldAppColumn
      ? pool.query(`SELECT COUNT(*)::int AS n FROM orders o JOIN users u ON u.id = o.user_id
          WHERE o.created_at >= $1 AND o.created_at < $2 AND o.status <> 'scheduled' AND u.app_version = 'old'`, [from, to])
      : Promise.resolve({ rows: [{ n: 0 }] }),
  ]);
  const r = funnel.rows[0] ?? {};
  const m = money.rows[0] ?? {};
  const losses: LossCounts = {
    noCourier: num(r["l_no_courier"]),
    admin: num(r["l_admin"]),
    tooSlow: num(r["l_too_slow"]),
    changedMind: num(r["l_changed_mind"]),
    wrongOrder: num(r["l_wrong_order"]),
    foundElsewhere: num(r["l_found_elsewhere"]),
    other: 0,
  };
  const known = losses.noCourier + losses.admin + losses.tooSlow + losses.changedMind + losses.wrongOrder + losses.foundElsewhere;
  losses.other = Math.max(0, num(r["cancelled"]) - known);
  const delivered = num(r["delivered"]);
  const courierSubs = num(m["courier_subs"]);
  const customerSubs = num(m["customer_subs"]);
  return {
    funnel: {
      placed: num(r["placed"]), accepted: num(r["accepted"]), pickedUp: num(r["picked_up"]),
      delivered, cancelled: num(r["cancelled"]), losses,
      courierDrops: num(r["drops"]), adminTouched: num(r["admin_touched"]),
    },
    money: {
      courierSubscriptions: courierSubs,
      customerSubscriptions: customerSubs,
      discounts: num(m["discounts"]),
      deliveryFees: num(r["delivery_fees"]),
      revenuePerDelivered: delivered > 0 ? opt((courierSubs + customerSubs) / delivered, 1) : null,
    },
    supportTickets: num(support.rows[0]?.["n"]),
    oldAppOrders: num(oldApp.rows[0]?.["n"]),
    directoryOrders: num(r["directory_orders"]),
  };
}

async function weekTimings(to: Date, weeks: number, promises: boolean): Promise<WeekTiming[]> {
  const from = new Date(to.getTime() - weeks * 7 * 86_400_000);
  const { rows } = await pool.query(`WITH ${ORDERS_CTE}
    SELECT FLOOR(EXTRACT(EPOCH FROM ($2::timestamptz - x.created_at)) / 604800)::int AS wk,
           COUNT(*) FILTER (WHERE x.status = 'delivered')::int AS orders,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY x.wait_m)   AS wait,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY x.pickup_m) AS pickup,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY x.ride_m)   AS ride,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY x.total_m)  AS total,
           ${promises
             ? `COUNT(p.order_id) FILTER (WHERE x.status = 'delivered')::int AS promised,
                AVG(CASE WHEN x.delivered_at <= p.promised_by + make_interval(mins => 5) THEN 100.0 ELSE 0 END)
                  FILTER (WHERE x.status = 'delivered' AND p.order_id IS NOT NULL) AS on_time`
             : `0 AS promised, NULL::numeric AS on_time`}
    FROM x ${promises ? "LEFT JOIN order_eta_promises p ON p.order_id = x.id" : ""}
    WHERE x.status = 'delivered'
    GROUP BY wk`, [from, to]);
  const byWeek = new Map<number, Record<string, unknown>>();
  for (const r of rows) byWeek.set(num(r["wk"]), r);
  const out: WeekTiming[] = [];
  for (let wk = 0; wk < weeks; wk++) {
    const r = byWeek.get(wk);
    out.push({
      weeksAgo: wk,
      orders: num(r?.["orders"]),
      waitMinutes: opt(r?.["wait"], 1),
      pickupMinutes: opt(r?.["pickup"], 1),
      rideMinutes: opt(r?.["ride"], 1),
      totalMinutes: opt(r?.["total"], 1),
      onTimePercent: num(r?.["promised"]) > 0 ? opt(r?.["on_time"]) : null,
    });
  }
  return out;
}

async function hourRows(from: Date, to: Date, days: number, offers: boolean): Promise<HourRow[]> {
  const [orders, couriers] = await Promise.all([
    pool.query(`WITH ${ORDERS_CTE}
      SELECT EXTRACT(HOUR FROM x.created_at AT TIME ZONE '${TZ}')::int AS hr,
             COUNT(*)::int AS orders,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY x.wait_m) AS wait,
             COUNT(*) FILTER (WHERE x.no_courier)::int AS no_courier
      FROM x GROUP BY hr`, [from, to]),
    offers
      ? pool.query(`SELECT EXTRACT(HOUR FROM slot)::int AS hr, AVG(n) AS couriers FROM (
            SELECT date_trunc('hour', offered_at AT TIME ZONE '${TZ}') AS slot, COUNT(DISTINCT courier_id) AS n
            FROM courier_order_offers WHERE offered_at >= $1 AND offered_at < $2 GROUP BY slot) s
          GROUP BY hr`, [from, to])
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
  ]);
  const c = new Map<number, number>();
  for (const r of couriers.rows) c.set(num(r["hr"]), Number(r["couriers"]));
  return orders.rows
    .map((r): HourRow => {
      const hour = num(r["hr"]);
      const n = num(r["orders"]);
      return {
        hour,
        orders: n,
        ordersPerDay: Math.round((n / days) * 10) / 10,
        waitMinutes: opt(r["wait"], 1),
        noCourierCancels: num(r["no_courier"]),
        activeCouriers: c.has(hour) ? opt(c.get(hour), 1) : null,
      };
    })
    .sort((a, b) => a.hour - b.hour);
}

async function restaurantRows(from: Date, to: Date): Promise<{ rows: RestaurantRow[]; hidden: number; overallPickup: number | null; idle: string[] }> {
  const [main, repeat, overall, idle] = await Promise.all([
    pool.query(`WITH ${ORDERS_CTE}
      SELECT x.restaurant_name AS name, COUNT(*)::int AS orders,
             COUNT(*) FILTER (WHERE x.status = 'delivered')::int AS delivered,
             COUNT(*) FILTER (WHERE x.status IN ('delivered','cancelled'))::int AS finished,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY x.pickup_m) AS pickup,
             AVG(r.restaurant_stars) AS stars, COUNT(r.id)::int AS ratings
      FROM x LEFT JOIN order_ratings r ON r.order_id = x.id
      WHERE x.restaurant_name <> '' AND x.restaurant_id IS NOT NULL
      GROUP BY x.restaurant_name`, [from, to]),
    pool.query(`WITH ${ORDERS_CTE}, rc AS (
        SELECT restaurant_name, user_id, COUNT(*) AS c FROM x
        WHERE status = 'delivered' AND user_id <> 'guest' AND restaurant_name <> '' AND restaurant_id IS NOT NULL
        GROUP BY restaurant_name, user_id)
      SELECT restaurant_name AS name, COUNT(*)::int AS customers, COUNT(*) FILTER (WHERE c >= 2)::int AS repeaters
      FROM rc GROUP BY restaurant_name`, [from, to]),
    pool.query(`WITH ${ORDERS_CTE}
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY pickup_m) AS pickup
      FROM x WHERE restaurant_id IS NOT NULL`, [from, to]),
    pool.query(`SELECT COALESCE(NULLIF(r.name_ar, ''), r.name) AS name FROM restaurants r
      WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.restaurant_id = r.id AND o.created_at >= NOW() - INTERVAL '14 days')
      ORDER BY 1 LIMIT 30`),
  ]);
  const overallPickup = opt(overall.rows[0]?.["pickup"]);
  const rep = new Map<string, { customers: number; repeaters: number }>();
  for (const r of repeat.rows) rep.set(String(r["name"]), { customers: num(r["customers"]), repeaters: num(r["repeaters"]) });
  let hidden = 0;
  const rows: RestaurantRow[] = [];
  for (const r of main.rows) {
    const orders = num(r["orders"]);
    if (orders < MIN_ROW_ORDERS) { hidden++; continue; }
    const name = String(r["name"]);
    const rp = rep.get(name);
    const base = {
      name, orders,
      deliveredPercent: pctOf(num(r["delivered"]), num(r["finished"])) ?? 0,
      pickupMinutes: opt(r["pickup"]),
      stars: opt(r["stars"], 1),
      ratings: num(r["ratings"]),
      repeatPercent: rp ? pctOf(rp.repeaters, rp.customers) : null,
    };
    rows.push({ ...base, flag: restaurantFlag(base, overallPickup) });
  }
  rows.sort((a, b) => b.orders - a.orders);
  return { rows, hidden, overallPickup, idle: idle.rows.map((r) => String(r["name"])) };
}

async function courierRows(from: Date, to: Date, days: number, offers: boolean, promises: boolean): Promise<CourierRow[]> {
  const { rows } = await pool.query(`WITH ${ORDERS_CTE},
    offr AS (${offers
      ? `SELECT courier_id, COUNT(*)::int AS offers FROM courier_order_offers WHERE offered_at >= $1 AND offered_at < $2 GROUP BY courier_id`
      : `SELECT NULL::text AS courier_id, 0 AS offers WHERE false`}),
    dr AS (SELECT SUBSTRING(note FROM 19) AS courier_id, COUNT(*)::int AS drops FROM order_status_history
           WHERE note LIKE 'courier_cancelled:%' AND created_at >= $1 AND created_at < $2 GROUP BY 1),
    mine AS (SELECT x.courier_id, COUNT(*)::int AS kept, COUNT(*) FILTER (WHERE x.status = 'delivered')::int AS delivered,
                    ${promises
                      ? `COUNT(p.order_id) FILTER (WHERE x.status = 'delivered')::int AS promised,
                         AVG(CASE WHEN x.delivered_at <= p.promised_by + make_interval(mins => 5) THEN 100.0 ELSE 0 END)
                           FILTER (WHERE x.status = 'delivered' AND p.order_id IS NOT NULL) AS on_time`
                      : `0 AS promised, NULL::numeric AS on_time`}
             FROM x ${promises ? "LEFT JOIN order_eta_promises p ON p.order_id = x.id" : ""}
             WHERE x.courier_id <> '' GROUP BY x.courier_id),
    ids AS (SELECT courier_id FROM offr UNION SELECT courier_id FROM dr UNION SELECT courier_id FROM mine),
    sub AS (SELECT DISTINCT ON (courier_id) courier_id, ends_at FROM courier_subscriptions
            WHERE status IN ('paid','waived') ORDER BY courier_id, ends_at DESC)
    SELECT ids.courier_id AS id, COALESCE(u.name, '') AS name,
           COALESCE(offr.offers, 0) AS offers, COALESCE(dr.drops, 0) AS drops,
           COALESCE(mine.kept, 0) AS kept, COALESCE(mine.delivered, 0) AS delivered,
           COALESCE(mine.promised, 0) AS promised, mine.on_time, sub.ends_at
    FROM ids JOIN users u ON u.id = ids.courier_id AND u.role = 'courier'
    LEFT JOIN offr ON offr.courier_id = ids.courier_id
    LEFT JOIN dr ON dr.courier_id = ids.courier_id
    LEFT JOIN mine ON mine.courier_id = ids.courier_id
    LEFT JOIN sub ON sub.courier_id = ids.courier_id`, [from, to]);
  return rows
    .map((r): CourierRow => {
      const offersN = num(r["offers"]);
      const drops = num(r["drops"]);
      const accepted = num(r["kept"]) + drops;
      const acceptPercent = offersN > 0 ? Math.min(100, pctOf(accepted, offersN) ?? 0) : null;
      const base = { offers: offersN, acceptPercent, drops };
      return {
        id: String(r["id"]), name: String(r["name"]) || "بلا اسم",
        offers: offersN, accepted, acceptPercent, drops,
        delivered: num(r["delivered"]),
        onTimePercent: num(r["promised"]) >= 5 ? opt(r["on_time"]) : null,
        subscriptionEndsAt: r["ends_at"] ? new Date(r["ends_at"] as string).toISOString() : null,
        flag: courierFlag(base, days),
      };
    })
    .filter((c) => c.offers > 0 || c.delivered > 0 || c.drops > 0)
    .sort((a, b) => b.delivered - a.delivered);
}

async function customerNumbers(from: Date, to: Date, days: number, promises: boolean): Promise<CustomerNumbers> {
  const cohortTo = new Date(to.getTime() - 30 * 86_400_000);
  const cohortFrom = new Date(cohortTo.getTime() - days * 86_400_000);
  const [mix, cohort] = await Promise.all([
    pool.query(`WITH active AS (
        SELECT DISTINCT user_id FROM orders
        WHERE created_at >= $1 AND created_at < $2 AND user_id <> 'guest' AND status <> 'scheduled'),
      firsts AS (SELECT o.user_id, MIN(o.created_at) AS first_at FROM orders o
                 JOIN active a ON a.user_id = o.user_id WHERE o.status <> 'scheduled' GROUP BY o.user_id)
      SELECT COUNT(*) FILTER (WHERE first_at >= $1)::int AS new_c,
             COUNT(*) FILTER (WHERE first_at < $1)::int AS returning_c
      FROM firsts`, [from, to]),
    pool.query(`WITH firsts AS (
        SELECT DISTINCT ON (user_id) id, user_id, status, created_at, estimated_minutes
        FROM orders WHERE user_id <> 'guest' AND status <> 'scheduled'
        ORDER BY user_id, created_at),
      cohort AS (SELECT * FROM firsts WHERE created_at >= $1 AND created_at < $2 AND status IN ('delivered','cancelled')),
      dl AS (SELECT order_id, MAX(created_at) AS delivered_at FROM order_status_history
             WHERE status = 'delivered' AND order_id IN (SELECT id FROM cohort) GROUP BY order_id),
      c AS (
        SELECT cohort.user_id,
               CASE WHEN cohort.status = 'cancelled' THEN 'cancelled'
                    WHEN dl.delivered_at IS NULL THEN 'good'
                    WHEN dl.delivered_at > ${promises
                      ? `COALESCE(p.promised_by + make_interval(mins => 5), cohort.created_at + make_interval(mins => cohort.estimated_minutes + 10))`
                      : `cohort.created_at + make_interval(mins => cohort.estimated_minutes + 10)`}
                    THEN 'late' ELSE 'good' END AS kind,
               EXISTS (SELECT 1 FROM orders o2 WHERE o2.user_id = cohort.user_id AND o2.status = 'delivered'
                       AND o2.created_at > cohort.created_at AND o2.created_at <= cohort.created_at + INTERVAL '30 days') AS came_back
        FROM cohort LEFT JOIN dl ON dl.order_id = cohort.id
        ${promises ? "LEFT JOIN order_eta_promises p ON p.order_id = cohort.id" : ""})
      SELECT kind, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE came_back)::int AS back FROM c GROUP BY kind`, [cohortFrom, cohortTo]),
  ]);
  const k = new Map<string, { n: number; back: number }>();
  for (const r of cohort.rows) k.set(String(r["kind"]), { n: num(r["n"]), back: num(r["back"]) });
  const g = k.get("good") ?? { n: 0, back: 0 };
  const l = k.get("late") ?? { n: 0, back: 0 };
  const c = k.get("cancelled") ?? { n: 0, back: 0 };
  const size = g.n + l.n + c.n;
  const small = (x: { n: number; back: number }) => (x.n >= 5 ? pctOf(x.back, x.n) : null);
  return {
    newCustomers: num(mix.rows[0]?.["new_c"]),
    returningCustomers: num(mix.rows[0]?.["returning_c"]),
    cohortSize: size,
    repeat30Percent: size >= 5 ? pctOf(g.back + l.back + c.back, size) : null,
    repeatAfterGoodPercent: small(g),
    repeatAfterLatePercent: small(l),
    repeatAfterCancelPercent: small(c),
    goodFirst: g.n,
    lateFirst: l.n,
    cancelledFirst: c.n,
  };
}

export async function getOwnerInsights(days: OwnerPeriod, now = new Date()): Promise<OwnerInsights> {
  const to = now;
  const from = new Date(to.getTime() - days * 86_400_000);
  const prevFrom = new Date(from.getTime() - days * 86_400_000);
  const weeks = days === 90 ? 13 : 6;
  const [promises, offers, oldAppColumn] = await Promise.all([
    hasTable("order_eta_promises"),
    hasTable("courier_order_offers"),
    hasColumn("users", "app_version"),
  ]);
  const [current, previous, weekRows, hours, rest, couriers, customers] = await Promise.all([
    periodNumbers(from, to, oldAppColumn),
    periodNumbers(prevFrom, from, oldAppColumn),
    weekTimings(to, weeks, promises),
    hourRows(from, to, days, offers),
    restaurantRows(from, to),
    courierRows(from, to, days, offers, promises),
    customerNumbers(from, to, days, promises),
  ]);
  const { weak, strong } = buildCallouts({
    days, current, previous, thisWeek: weekRows[0] ?? null, hours,
    restaurants: rest.rows, couriers, customers, overallPickupMinutes: rest.overallPickup,
  });
  return {
    days,
    generatedAt: now.toISOString(),
    current, previous,
    weeks: weekRows,
    hours,
    restaurants: rest.rows,
    hiddenRestaurants: rest.hidden,
    idleRestaurants: rest.idle,
    couriers,
    customers,
    overallPickupMinutes: rest.overallPickup,
    weak, strong,
  };
}
