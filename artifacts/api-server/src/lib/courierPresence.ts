// Is the courier really there, or did they forget «متصل» on?
//
// The switch alone says nothing: a courier who went home with it on still gets
// every new-order push. A free courier's phone only reports its location while
// the app is open, so "no location for a while" is not proof either. What is:
// the app talking to us (it polls for new orders every few seconds while open,
// and every location ping counts too).
//
// So: a courier who is on, has no order, and has not been heard from for 30
// minutes gets a push «لسا شغّال؟». Opening the app answers it. No answer in
// 10 minutes and we switch them off, and tell them so.

import { pool } from "@workspace/db";
import { sendPushToUsers } from "./push";
import { recordAvailability } from "./courierActivity";
import { logger } from "./logger";

export const PRESENCE_SETTING_KEY = "courier_presence_check";
/** Quiet this long with no order → we ask. */
export const ASK_AFTER_MINUTES = 30;
/** No answer this long after asking → switched off. */
export const ANSWER_WITHIN_MINUTES = 10;
/** Heard from within this long → shown as surely there on the live board. */
export const FRESH_MINUTES = 10;

export const ASK_TITLE = "لسا شغّال؟";
export const ASK_BODY = "افتح التطبيق إذا لسا بدك تستلم طلبات";
export const OFF_TITLE = "طفّينا استلام الطلبات";
export const OFF_BODY = "ما رديت، فوقّفنا الطلبات عنك. رجّع شغّلها وقت تكون جاهز";

export async function ensureCourierPresenceSchema(): Promise<void> {
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS courier_active_at TIMESTAMPTZ;
    CREATE TABLE IF NOT EXISTS courier_presence_checks (
      courier_id TEXT PRIMARY KEY,
      asked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

// ---------------------------------------------------------------------------
// Activity: every courier request says "the app is open".
// ---------------------------------------------------------------------------

const MARK_EVERY_MS = 60_000;
const lastMarked = new Map<string, number>();

/** Called on every courier request. Writes at most once a minute per courier. */
export function markCourierActive(courierId: string, now = Date.now()): void {
  const last = lastMarked.get(courierId) ?? 0;
  if (now - last < MARK_EVERY_MS) return;
  if (lastMarked.size > 20_000) lastMarked.clear();
  lastMarked.set(courierId, now);
  pool.query(
    `WITH u AS (UPDATE users SET courier_active_at = NOW() WHERE id = $1)
     DELETE FROM courier_presence_checks WHERE courier_id = $1`,
    [courierId],
  ).catch(() => {});
}

/** Test hook. */
export function resetPresenceMarks(): void {
  lastMarked.clear();
}

// ---------------------------------------------------------------------------
// Setting (on by default)
// ---------------------------------------------------------------------------

export async function getPresenceCheckEnabled(): Promise<boolean> {
  const { rows } = await pool.query(`SELECT value FROM system_settings WHERE key = $1`, [PRESENCE_SETTING_KEY]);
  return rows[0]?.["value"] !== "off";
}

export async function setPresenceCheckEnabled(on: boolean): Promise<void> {
  await pool.query(
    `INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [PRESENCE_SETTING_KEY, on ? "on" : "off"],
  );
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

/** When we last heard from a courier: the app polling, a location ping, or switching on. */
export const LAST_HEARD_SQL = `GREATEST(
  COALESCE(u.courier_active_at, 'epoch'::timestamptz),
  COALESCE(u.courier_location_updated_at, 'epoch'::timestamptz),
  COALESCE((SELECT MAX(s.started_at) FROM courier_online_sessions s WHERE s.courier_id = u.id AND s.ended_at IS NULL), 'epoch'::timestamptz))`;

const QUIET_FREE_COURIERS = `
  FROM users u
  WHERE u.role = 'courier' AND u.is_online = true AND u.is_blocked = false
    AND NOT EXISTS (SELECT 1 FROM orders a WHERE a.courier_id = u.id AND a.status IN ('accepted','picked_up','on_way'))`;

export interface PresenceRun { asked: string[]; switchedOff: string[] }

export async function runPresenceCheck(): Promise<PresenceRun> {
  if (!(await getPresenceCheckEnabled())) return { asked: [], switchedOff: [] };

  // Answers that came some other way (went offline themselves, took an order) clear the question.
  await pool.query(`
    DELETE FROM courier_presence_checks c USING users u
    WHERE u.id = c.courier_id AND (u.is_online = false OR u.is_blocked = true
      OR EXISTS (SELECT 1 FROM orders a WHERE a.courier_id = u.id AND a.status IN ('accepted','picked_up','on_way'))
      OR ${LAST_HEARD_SQL} > c.asked_at)`);

  // No answer in time → off.
  const off = await pool.query(`
    SELECT u.id ${QUIET_FREE_COURIERS}
      AND EXISTS (SELECT 1 FROM courier_presence_checks c WHERE c.courier_id = u.id
                  AND c.asked_at < NOW() - make_interval(mins => ${ANSWER_WITHIN_MINUTES})
                  AND ${LAST_HEARD_SQL} <= c.asked_at)`);
  const switchedOff: string[] = [];
  for (const r of off.rows) {
    const id = String(r["id"]);
    const { rowCount } = await pool.query(
      `UPDATE users SET is_online = false WHERE id = $1 AND is_online = true`, [id]);
    await pool.query(`DELETE FROM courier_presence_checks WHERE courier_id = $1`, [id]);
    if (!rowCount) continue;
    await recordAvailability(id, false);
    switchedOff.push(id);
  }
  if (switchedOff.length > 0) {
    await sendPushToUsers(switchedOff, OFF_TITLE, OFF_BODY, { type: "courier_test" }).catch((err) =>
      logger.warn({ err }, "[presence] off push failed"));
  }

  // Quiet too long → ask once.
  const quiet = await pool.query(`
    INSERT INTO courier_presence_checks (courier_id)
    SELECT u.id ${QUIET_FREE_COURIERS}
      AND ${LAST_HEARD_SQL} < NOW() - make_interval(mins => ${ASK_AFTER_MINUTES})
    ON CONFLICT (courier_id) DO NOTHING
    RETURNING courier_id`);
  const asked = quiet.rows.map((r: Record<string, unknown>) => String(r["courier_id"]));
  if (asked.length > 0) {
    await sendPushToUsers(asked, ASK_TITLE, ASK_BODY, { type: "courier_test" }).catch((err) =>
      logger.warn({ err }, "[presence] ask push failed"));
  }
  if (asked.length || switchedOff.length) logger.info({ asked: asked.length, switchedOff: switchedOff.length }, "[presence] check");
  return { asked, switchedOff };
}

export function startCourierPresenceJob(): void {
  const run = () => void runPresenceCheck().catch((err) => logger.warn({ err }, "[presence] check failed"));
  setInterval(run, 2 * 60_000).unref();
}
