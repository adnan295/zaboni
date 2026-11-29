// A WhatsApp message to customers on apps from before 1.0.23 when their order
// becomes «عم يتحضّر». Their screen keeps saying «عم ندوّر على مندوب» (it is built
// into the old app), so we tell them why and give them a link that opens the right
// store. Off by default (admin «تحديث التطبيق»); at most once a week per customer,
// so the number WhatsApp uses for order alerts is not flagged for bulk sending.

import { pool } from "@workspace/db";
import { OLD_APP } from "./appVersion";
import { logger } from "./logger";
import { whatsappManager } from "./whatsapp";

export const LEGACY_NUDGE_KEY = "legacy_wa_nudge";
export const LEGACY_NUDGE_EVERY_DAYS = 7;
export const DOWNLOAD_URL = "https://zaboni.site";
/** At most this many a day in total: the same WhatsApp numbers send login codes. */
export const LEGACY_NUDGE_DAILY_CAP = 30;

export interface LegacyNudge {
  enabled: boolean;
}

export async function ensureLegacyNudgeSchema(): Promise<void> {
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS legacy_wa_sent_at TIMESTAMPTZ`);
}

let cache: { at: number; value: LegacyNudge } | null = null;

export async function getLegacyNudge(): Promise<LegacyNudge> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const { rows } = await pool.query(`SELECT value FROM system_settings WHERE key = $1 LIMIT 1`, [LEGACY_NUDGE_KEY]);
  let enabled = false;
  try { enabled = JSON.parse(rows[0]?.value ?? "{}").enabled === true; } catch { /* off */ }
  cache = { at: Date.now(), value: { enabled } };
  return cache.value;
}

export async function saveLegacyNudge(v: LegacyNudge): Promise<void> {
  await pool.query(
    `INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [LEGACY_NUDGE_KEY, JSON.stringify({ enabled: v.enabled })],
  );
  cache = { at: Date.now(), value: { enabled: v.enabled } };
}

/** prep: the order became «عم يتحضّر»; accepted: a courier took it (first). */
export type NudgeMoment = "prep" | "accepted";

export function legacyNudgeText(restaurantName: string, customerName?: string | null, moment: NudgeMoment = "prep"): string {
  const first = (customerName ?? "").trim().split(/\s+/)[0];
  const place = restaurantName.trim();
  if (moment === "accepted") {
    return (
      `${first ? `مرحبا ${first} 👋` : "مرحبا 👋"}\n` +
      `طلبك${place ? ` من *${place}*` : ""} صار مع مندوبنا ورايح عالمطعم يجيبو 🛵\n\n` +
      `نزلت نسخة جديدة من زبوني 🎉 فيها بتتابع طلبك خطوة بخطوة: استلمنا طلبك ← عم يتحضّر ← بالطريق، وبتشوف المندوب عالخريطة لحظة بلحظة.\n` +
      `حدّث التطبيق من هون:\n${DOWNLOAD_URL}\n\n— زبوني`
    );
  }
  return (
    `${first ? `أهلين ${first} 👋` : "أهلين 👋"}\n` +
    `طلبك${place ? ` من *${place}*` : ""} وصلنا وعم نتابعو مع المطعم 👨‍🍳\n\n` +
    `إذا شايف بالتطبيق «يتم البحث عن مندوب قريب منك»، طلبك ماشي عادي، بس نسخة زبوني يلي عندك قديمة وما بتبيّن مراحل الطلب الجديدة.\n` +
    `حدّثها من هون لتتابع طلبك خطوة بخطوة:\n${DOWNLOAD_URL}\n\n— زبوني`
  );
}

/**
 * Called when an order becomes «عم يتحضّر», and when a courier takes it (so a
 * customer whose order was taken within the first minute is invited too). The
 * once-a-week limit means one message, whichever comes first. Never throws.
 */
export async function nudgeLegacyCustomer(o: { id: string; userId: string; restaurantName: string }, moment: NudgeMoment = "prep"): Promise<boolean> {
  try {
    if (!(await getLegacyNudge()).enabled) return false;
    const today = await pool.query(`SELECT COUNT(*)::int AS n FROM users WHERE legacy_wa_sent_at > NOW() - INTERVAL '1 day'`);
    if (Number(today.rows[0]?.n ?? 0) >= LEGACY_NUDGE_DAILY_CAP) return false;
    // Claim first, so two ticks or two orders never send twice.
    const { rows } = await pool.query(
      `UPDATE users SET legacy_wa_sent_at = NOW()
        WHERE id = $1 AND role = 'customer' AND app_version = $2
          AND (legacy_wa_sent_at IS NULL OR legacy_wa_sent_at < NOW() - make_interval(days => $3))
        RETURNING phone, name`,
      [o.userId, OLD_APP, LEGACY_NUDGE_EVERY_DAYS],
    );
    const u = rows[0];
    if (!u?.phone) return false;
    const sent = await whatsappManager.sendMessage(String(u.phone), legacyNudgeText(o.restaurantName, u.name, moment)).catch(() => false);
    if (!sent) await pool.query(`UPDATE users SET legacy_wa_sent_at = NULL WHERE id = $1`, [o.userId]).catch(() => {});
    logger.info({ orderId: o.id, userId: o.userId, sent }, "[legacy-nudge] WhatsApp update message");
    return sent;
  } catch (err) {
    logger.warn({ err, orderId: o.id }, "[legacy-nudge] failed");
    return false;
  }
}

/** Customers messaged in the last 7 days. */
export async function legacyNudgeSentRecently(): Promise<number> {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS n FROM users WHERE legacy_wa_sent_at > NOW() - make_interval(days => $1)`,
    [LEGACY_NUDGE_EVERY_DAYS],
  );
  return Number(rows[0]?.n ?? 0);
}
