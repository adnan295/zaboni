// «التشغيل المباشر»: everything the dispatcher needs on one screen, in one call.
// Orders that need a phone call to the restaurant first, then orders still
// looking for a courier, then orders on the move, and the couriers free now.

import { pool } from "@workspace/db";
import { FRESH_MINUTES, LAST_HEARD_SQL } from "./courierPresence";


export interface LiveOrder {
  id: string;
  orderText: string;
  restaurantName: string;
  restaurantNote: string | null;
  restaurantPhone: string | null;
  address: string;
  orderType: string;
  placeName: string | null;
  total: number | null;
  createdAt: string;
  ageMinutes: number;
  prepStartedAt: string | null;
  adminOrderedAt: string | null;
  customerName: string | null;
  customerPhone: string | null;
  status: string;
  courierId: string | null;
  courierName: string | null;
  courierPhone: string | null;
  /** When the order reached its current status. */
  statusSince: string;
}

export interface LiveCourier {
  id: string;
  name: string;
  phone: string;
  activeOrders: number;
  todayDeliveries: number;
  /** Minutes since the app last talked to us (polling, a location ping, switching on). */
  quietMinutes: number | null;
  /** «لسا شغّال؟» was sent and not answered yet. */
  asked: boolean;
  /** New-order pushes sent since we last heard from them: 3+ means not answering. */
  missedOffers: number;
}

export interface OpsLive {
  needsCall: LiveOrder[];
  searching: LiveOrder[];
  moving: LiveOrder[];
  /** On, no order, heard from in the last few minutes: surely there. */
  freeCouriers: LiveCourier[];
  busyCouriers: LiveCourier[];
  /** Switched on but quiet: maybe there, maybe forgot. */
  quietCouriers: LiveCourier[];
  counts: { needsCall: number; searching: number; moving: number; freeCouriers: number; onlineCouriers: number; quietCouriers: number };
  alertMinutes: number;
}

/**
 * A searching order needs a call when nobody has ordered it from the restaurant
 * yet and either the customer was already told it is being prepared, or it has
 * waited longer than the alert setting.
 */
export function needsCall(o: Pick<LiveOrder, "status" | "adminOrderedAt" | "prepStartedAt" | "ageMinutes">, alertMinutes: number): boolean {
  if (o.status !== "searching" || o.adminOrderedAt) return false;
  return Boolean(o.prepStartedAt) || o.ageMinutes >= alertMinutes;
}

/** Splits the live orders into the three lists, oldest first where waiting matters. */
export function splitLive(orders: LiveOrder[], alertMinutes: number): Pick<OpsLive, "needsCall" | "searching" | "moving"> {
  const call: LiveOrder[] = [];
  const searching: LiveOrder[] = [];
  const moving: LiveOrder[] = [];
  for (const o of orders) {
    if (o.status === "searching") (needsCall(o, alertMinutes) ? call : searching).push(o);
    else moving.push(o);
  }
  const oldest = (a: LiveOrder, b: LiveOrder) => b.ageMinutes - a.ageMinutes;
  call.sort(oldest);
  searching.sort(oldest);
  moving.sort((a, b) => Date.parse(a.statusSince) - Date.parse(b.statusSince));
  return { needsCall: call, searching, moving };
}

/**
 * A courier with an order is working whatever the clock says. A free one counts
 * as surely there only if the app talked to us in the last few minutes; the
 * rest are «quiet»: switched on, maybe in a pocket, maybe forgotten.
 */
export function splitCouriers(all: LiveCourier[]): { free: LiveCourier[]; busy: LiveCourier[]; quiet: LiveCourier[] } {
  const busy = all.filter((c) => c.activeOrders > 0);
  const idle = all.filter((c) => c.activeOrders === 0);
  const fresh = (c: LiveCourier) => c.quietMinutes != null && c.quietMinutes <= FRESH_MINUTES;
  return {
    busy,
    free: idle.filter(fresh),
    quiet: idle.filter((c) => !fresh(c)).sort((a, b) => (b.quietMinutes ?? 1e9) - (a.quietMinutes ?? 1e9)),
  };
}

const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString());
const str = (v: unknown): string | null => (v == null || v === "" ? null : String(v));

export async function getOpsLive(alertMinutes: number): Promise<OpsLive> {
  const [orders, couriers] = await Promise.all([
    pool.query(`
      SELECT o.id, o.order_text, o.restaurant_name, o.restaurant_note, o.address, o.order_type, o.place_name,
             o.total_price, o.delivery_fee, o.created_at, o.updated_at, o.prep_started_at, o.admin_ordered_at,
             o.status, o.courier_id, o.courier_name, o.courier_phone,
             COALESCE(NULLIF(o.restaurant_phone, ''), r.phone) AS restaurant_phone,
             u.name AS customer_name, u.phone AS customer_phone,
             EXTRACT(EPOCH FROM (NOW() - o.created_at)) / 60.0 AS age_minutes
      FROM orders o
      LEFT JOIN users u ON u.id = o.user_id
      LEFT JOIN restaurants r ON r.id = o.restaurant_id
      WHERE o.status IN ('searching', 'accepted', 'picked_up', 'on_way')
      ORDER BY o.created_at ASC
      LIMIT 200`),
    pool.query(`
      SELECT u.id, COALESCE(u.name, '') AS name, COALESCE(u.phone, '') AS phone,
             (SELECT COUNT(*) FROM orders a WHERE a.courier_id = u.id AND a.status IN ('accepted','picked_up','on_way'))::int AS active,
             (SELECT COUNT(*) FROM orders d WHERE d.courier_id = u.id AND d.status = 'delivered'
                AND d.updated_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Damascus') AT TIME ZONE 'Asia/Damascus')::int AS today,
             EXTRACT(EPOCH FROM (NOW() - ${LAST_HEARD_SQL})) / 60.0 AS quiet,
             EXISTS (SELECT 1 FROM courier_presence_checks c WHERE c.courier_id = u.id) AS asked,
             (SELECT COUNT(*) FROM courier_order_offers f WHERE f.courier_id = u.id AND f.offered_at > ${LAST_HEARD_SQL})::int AS missed
      FROM users u
      WHERE u.role = 'courier' AND u.is_online = true AND u.is_blocked = false
      ORDER BY u.name`),
  ]);

  const live: LiveOrder[] = orders.rows.map((r: Record<string, unknown>) => {
    const total = r["total_price"] != null ? Number(r["total_price"]) + Number(r["delivery_fee"] ?? 0) : null;
    return {
      id: String(r["id"]),
      orderText: String(r["order_text"] ?? ""),
      restaurantName: String(r["restaurant_name"] ?? ""),
      restaurantNote: str(r["restaurant_note"]),
      restaurantPhone: str(r["restaurant_phone"]),
      address: String(r["address"] ?? ""),
      orderType: String(r["order_type"] ?? "restaurant"),
      placeName: str(r["place_name"]),
      total,
      createdAt: iso(r["created_at"])!,
      ageMinutes: Math.max(0, Math.floor(Number(r["age_minutes"] ?? 0))),
      prepStartedAt: iso(r["prep_started_at"]),
      adminOrderedAt: iso(r["admin_ordered_at"]),
      customerName: str(r["customer_name"]),
      customerPhone: str(r["customer_phone"]),
      status: String(r["status"]),
      courierId: str(r["courier_id"]),
      courierName: str(r["courier_name"]),
      courierPhone: str(r["courier_phone"]),
      statusSince: iso(r["updated_at"]) ?? iso(r["created_at"])!,
    };
  });

  const all: LiveCourier[] = couriers.rows.map((r: Record<string, unknown>) => ({
    id: String(r["id"]),
    name: String(r["name"]) || "بلا اسم",
    phone: String(r["phone"]),
    activeOrders: Number(r["active"] ?? 0),
    todayDeliveries: Number(r["today"] ?? 0),
    // Never heard from at all comes back as decades: show it as unknown.
    quietMinutes: r["quiet"] == null || Number(r["quiet"]) > 60 * 24 * 365 ? null : Math.max(0, Math.floor(Number(r["quiet"]))),
    asked: Boolean(r["asked"]),
    missedOffers: Number(r["missed"] ?? 0),
  }));
  const { free: freeCouriers, busy: busyCouriers, quiet: quietCouriers } = splitCouriers(all);
  const lists = splitLive(live, alertMinutes);
  return {
    ...lists,
    freeCouriers,
    busyCouriers,
    quietCouriers,
    counts: {
      needsCall: lists.needsCall.length,
      searching: lists.searching.length,
      moving: lists.moving.length,
      freeCouriers: freeCouriers.length,
      onlineCouriers: all.length,
      quietCouriers: quietCouriers.length,
    },
    alertMinutes,
  };
}

export interface OrderDetail extends LiveOrder {
  deliveryFee: number;
  paymentMethod: string;
  estimatedMinutes: number;
  cancelReason: string | null;
  promisedBy: string | null;
  history: { status: string; note: string | null; at: string }[];
  chatMessages: number;
}

export async function getOrderDetail(id: string): Promise<OrderDetail | null> {
  const { rows } = await pool.query(`
    SELECT o.*, COALESCE(NULLIF(o.restaurant_phone, ''), r.phone) AS r_phone,
           u.name AS customer_name, u.phone AS customer_phone,
           EXTRACT(EPOCH FROM (NOW() - o.created_at)) / 60.0 AS age_minutes
    FROM orders o
    LEFT JOIN users u ON u.id = o.user_id
    LEFT JOIN restaurants r ON r.id = o.restaurant_id
    WHERE o.id = $1`, [id]);
  const r = rows[0] as Record<string, unknown> | undefined;
  if (!r) return null;
  // The promise table is created on first use (lib/deliveryEstimates); before that there is none.
  const promiseRows = async (): Promise<Record<string, unknown>[]> => {
    const t = await pool.query(`SELECT to_regclass('order_eta_promises') IS NOT NULL AS ok`);
    if (!t.rows[0]?.["ok"]) return [];
    return (await pool.query(`SELECT promised_by FROM order_eta_promises WHERE order_id = $1`, [id])).rows;
  };
  const [history, promise, chat] = await Promise.all([
    pool.query(`SELECT status, note, created_at FROM order_status_history WHERE order_id = $1 ORDER BY created_at ASC`, [id]),
    promiseRows().then((rows) => ({ rows })),
    pool.query(`SELECT COUNT(*)::int AS n FROM chat_messages WHERE order_id = $1`, [id]),
  ]);
  const total = r["total_price"] != null ? Number(r["total_price"]) + Number(r["delivery_fee"] ?? 0) : null;
  return {
    id: String(r["id"]),
    orderText: String(r["order_text"] ?? ""),
    restaurantName: String(r["restaurant_name"] ?? ""),
    restaurantNote: str(r["restaurant_note"]),
    restaurantPhone: str(r["r_phone"]),
    address: String(r["address"] ?? ""),
    orderType: String(r["order_type"] ?? "restaurant"),
    placeName: str(r["place_name"]),
    total,
    createdAt: iso(r["created_at"])!,
    ageMinutes: Math.max(0, Math.floor(Number(r["age_minutes"] ?? 0))),
    prepStartedAt: iso(r["prep_started_at"]),
    adminOrderedAt: iso(r["admin_ordered_at"]),
    customerName: str(r["customer_name"]),
    customerPhone: str(r["customer_phone"]),
    status: String(r["status"]),
    courierId: str(r["courier_id"]),
    courierName: str(r["courier_name"]),
    courierPhone: str(r["courier_phone"]),
    statusSince: iso(r["updated_at"]) ?? iso(r["created_at"])!,
    deliveryFee: Number(r["delivery_fee"] ?? 0),
    paymentMethod: String(r["payment_method"] ?? "cash"),
    estimatedMinutes: Number(r["estimated_minutes"] ?? 30),
    cancelReason: str(r["cancel_reason"]),
    promisedBy: iso(promise.rows[0]?.["promised_by"]),
    history: history.rows.map((h: Record<string, unknown>) => ({ status: String(h["status"]), note: str(h["note"]), at: iso(h["created_at"])! })),
    chatMessages: Number(chat.rows[0]?.["n"] ?? 0),
  };
}
