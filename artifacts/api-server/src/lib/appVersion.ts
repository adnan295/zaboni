// App versions. Apps from 1.0.23 on send their version with every request
// (header X-Zaboni-App: "1.0.23 ios"); older apps send nothing and are served
// exactly as before (see lib/orderPrep). They cannot show an update page; only
// «منع النسخ القديمة جداً» (blockLegacy, off by default) refuses their orders,
// with a message their order screen shows in an alert.
//
// From 1.0.23 on the admin can set, from the dashboard:
//   • the latest version — the app suggests updating once, and can be dismissed;
//   • a minimum version (off by default) — only for a real emergency: apps below
//     it show an update page and their orders are refused.

import type { Request, Response, NextFunction } from "express";
import { pool } from "@workspace/db";

export const APP_VERSION_HEADER = "x-zaboni-app";
export const MIN_APP_SETTING_KEY = "min_app_version";

export interface MinAppVersion {
  enabled: boolean;
  /** "x.y.z": the minimum, enforced only when enabled. */
  version: string;
  /** "x.y.z": the version in the stores, suggested once to older apps. */
  latest?: string;
  /**
   * Customers on apps from before 1.0.23 (no version header) cannot place orders;
   * their app shows the server's message in an alert. Off by default.
   */
  blockLegacy?: boolean;
}

export const UPDATE_MESSAGE = "نسخة التطبيق عندك قديمة. حدّث زبوني من Google Play أو App Store (أو zaboni.site/download) لتقدر تطلب 🙏";
export const COURIER_UPDATE_MESSAGE = "نسخة التطبيق عندك قديمة. حدّث زبوني من المتجر لتقدر تقبل طلبات";

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

export function validVersion(v: string): boolean {
  return VERSION.test(v);
}

/** -1, 0 or 1; unparseable versions count as oldest. */
export function compareVersions(a: string | null | undefined, b: string): number {
  const pa = VERSION.exec(a ?? ""), pb = VERSION.exec(b);
  if (!pb) return 0;
  if (!pa) return -1;
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** "1.0.23 ios" → "1.0.23"; null when the app did not say (apps before 1.0.23). */
export function versionFromHeader(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().split(/\s+/)[0] ?? "";
  return VERSION.test(v) ? v : null;
}

/** Web visits are always the latest build. */
export function platformFromHeader(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return raw.trim().split(/\s+/)[1] ?? null;
}

export function isOutdated(header: unknown, min: MinAppVersion): boolean {
  if (!min.enabled || !validVersion(min.version)) return false;
  if (platformFromHeader(header) === "web") return false;
  const version = versionFromHeader(header);
  // Apps from before 1.0.23 cannot show an update page: never refuse them.
  if (version == null) return false;
  return compareVersions(version, min.version) < 0;
}

/**
 * A customer app from before 1.0.23 (sends no version) while «منع النسخ القديمة
 * جداً» is on. Its order screen shows the refusal's `message` in an alert.
 */
export function isLegacyBlocked(header: unknown, min: MinAppVersion): boolean {
  if (!min.blockLegacy) return false;
  if (platformFromHeader(header) === "web") return false;
  return versionFromHeader(header) == null;
}

export function parseMinApp(raw: string | null | undefined): MinAppVersion {
  try {
    const v = JSON.parse(raw ?? "") as Partial<MinAppVersion>;
    return {
      enabled: v.enabled === true,
      version: typeof v.version === "string" && validVersion(v.version) ? v.version : "1.0.0",
      latest: typeof v.latest === "string" && validVersion(v.latest) ? v.latest : undefined,
      ...(v.blockLegacy === true ? { blockLegacy: true } : {}),
    };
  } catch {
    return { enabled: false, version: "1.0.0" };
  }
}

let cache: { at: number; value: MinAppVersion } | null = null;

export async function getMinApp(): Promise<MinAppVersion> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const { rows } = await pool.query(`SELECT value FROM system_settings WHERE key = $1 LIMIT 1`, [MIN_APP_SETTING_KEY]);
  cache = { at: Date.now(), value: parseMinApp(rows[0]?.value) };
  return cache.value;
}

export async function saveMinApp(v: MinAppVersion): Promise<void> {
  await pool.query(
    `INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [MIN_APP_SETTING_KEY, JSON.stringify(v)],
  );
  cache = { at: Date.now(), value: v };
}

/**
 * Express guard for placing orders and accepting them. `customer`: also refuses
 * apps from before 1.0.23 when the admin turned that on (never couriers).
 */
export function requireCurrentApp(message: string, opts: { customer?: boolean } = {}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const header = req.headers[APP_VERSION_HEADER];
      const min = await getMinApp();
      if (isOutdated(header, min) || (opts.customer && isLegacyBlocked(header, min))) {
        res.status(426).json({ error: "update_required", message });
        return;
      }
    } catch {
      // A settings read failure must never block orders.
    }
    next();
  };
}

// ── Which app each user runs ────────────────────────────────────────────────
// users.app_version: "1.0.24", "old" (an app from before 1.0.23) or "web";
// users.app_seen_at: the last request that said so. Written at most every few
// hours per user, from requireAuth.

export const OLD_APP = "old";

export async function ensureAppSeenSchema(): Promise<void> {
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS app_version TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS app_seen_at TIMESTAMPTZ;
  `);
}

/** What to store for a request: the version, "web", or "old" when the app sent nothing. */
export function appLabel(header: unknown): string {
  if (platformFromHeader(header) === "web") return "web";
  return versionFromHeader(header) ?? OLD_APP;
}

const SEEN_EVERY_MS = 6 * 60 * 60_000;
const seen = new Map<string, { label: string; at: number }>();

/**
 * New apps also make a few plain requests without the header (notifications,
 * /auth/me, push tokens). So "old" never replaces a version: a user is "old" only
 * while every request we have seen from them came without one.
 */
export function recordAppSeen(userId: string, header: unknown, now = Date.now()): void {
  const label = appLabel(header);
  const last = seen.get(userId);
  if (label === OLD_APP && last && last.label !== OLD_APP) return;
  if (last && last.label === label && now - last.at < SEEN_EVERY_MS) return;
  if (seen.size > 50_000) seen.clear();
  seen.set(userId, { label, at: now });
  pool.query(
    `UPDATE users SET app_version = $2, app_seen_at = NOW()
      WHERE id = $1 AND ($2 <> '${OLD_APP}' OR app_version IS NULL OR app_version = '${OLD_APP}')`,
    [userId, label],
  ).catch(() => {});
}

/** Push for an old-app customer when a courier takes the order: their screen now
 *  shows the courier (and promises a notification), whatever stage we were in. */
export const OLD_APP_ACCEPT_PUSH = "🛵 مندوبنا قبل طلبك ورايح عالمطعم يجيبو";

/** Is this customer on an app from before 1.0.23 (users.app_version)? */
export async function isOldAppUser(userId: string): Promise<boolean> {
  const { rows } = await pool.query(`SELECT app_version FROM users WHERE id = $1 LIMIT 1`, [userId]);
  return rows[0]?.app_version === OLD_APP;
}
