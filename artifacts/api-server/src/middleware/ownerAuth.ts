import { type Request, type Response, type NextFunction } from "express";
import { createHash } from "crypto";
import bcrypt from "bcryptjs";
import { db, systemSettingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { clientIp } from "../lib/clientIp";

/**
 * The owner's second lock, for «غرفة البيانات».
 *
 * Staff share the admin password; the owner sets a separate one, stored
 * bcrypt-hashed in `system_settings` under `owner_password_hash`. Every owner
 * request still needs the admin password first (requireAdmin), then sends the
 * owner password in the `X-Owner-Password` header.
 *
 * Until it is set, any admin can set it once (the owner does it right after
 * deploying). After that it can only be changed with the current one.
 *
 * Recovery (forgotten): DELETE FROM system_settings WHERE key = 'owner_password_hash';
 */
export const OWNER_PASSWORD_KEY = "owner_password_hash";
export const OWNER_HEADER = "x-owner-password";
export const OWNER_MIN_LENGTH = 8;

let hashCache: { value: string | null; exp: number } | null = null;
const HASH_TTL_MS = 30_000;
const verified = new Map<string, number>();
const TOKEN_TTL_MS = 5 * 60_000;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function getOwnerPasswordHash(): Promise<string | null> {
  if (hashCache && hashCache.exp > Date.now()) return hashCache.value;
  const [row] = await db
    .select({ value: systemSettingsTable.value })
    .from(systemSettingsTable)
    .where(eq(systemSettingsTable.key, OWNER_PASSWORD_KEY))
    .limit(1);
  const value = row?.value ?? null;
  hashCache = { value, exp: Date.now() + HASH_TTL_MS };
  return value;
}

export async function hasOwnerPassword(): Promise<boolean> {
  return (await getOwnerPasswordHash()) !== null;
}

export async function setOwnerPassword(password: string): Promise<void> {
  const hash = await bcrypt.hash(password, 10);
  await db
    .insert(systemSettingsTable)
    .values({ key: OWNER_PASSWORD_KEY, value: hash, updatedAt: new Date() })
    .onConflictDoUpdate({ target: systemSettingsTable.key, set: { value: hash, updatedAt: new Date() } });
  hashCache = null;
  verified.clear();
}

/**
 * Sets the first owner password, only if none exists. Atomic, so two admins
 * racing cannot both "set the first one". Returns false when one already exists.
 */
export async function setFirstOwnerPassword(password: string): Promise<boolean> {
  const hash = await bcrypt.hash(password, 10);
  const inserted = await db
    .insert(systemSettingsTable)
    .values({ key: OWNER_PASSWORD_KEY, value: hash, updatedAt: new Date() })
    .onConflictDoNothing()
    .returning({ key: systemSettingsTable.key });
  hashCache = null;
  verified.clear();
  return inserted.length > 0;
}

// Wrong owner passwords: 10 per 15 minutes per IP.
const FAIL_WINDOW_MS = 15 * 60_000;
const FAIL_LIMIT = 10;
const failures = new Map<string, number[]>();

export function ownerAttemptsBlocked(ip: string, now = Date.now()): boolean {
  const list = (failures.get(ip) ?? []).filter((t) => now - t < FAIL_WINDOW_MS);
  failures.set(ip, list);
  return list.length >= FAIL_LIMIT;
}

function recordFailure(ip: string): void {
  const now = Date.now();
  const list = (failures.get(ip) ?? []).filter((t) => now - t < FAIL_WINDOW_MS);
  list.push(now);
  failures.set(ip, list);
  if (failures.size > 10_000) failures.clear();
}

/** Test hook. */
export function resetOwnerThrottle(): void {
  failures.clear();
  verified.clear();
  hashCache = null;
}

export async function verifyOwnerPassword(password: string | null | undefined, ip = "unknown"): Promise<boolean> {
  if (!password) return false;
  const hash = await getOwnerPasswordHash();
  if (!hash) return false;
  const key = sha256(password);
  const exp = verified.get(key);
  if (exp && exp > Date.now()) return true;
  if (ownerAttemptsBlocked(ip)) return false;
  const ok = await bcrypt.compare(password, hash);
  if (ok) verified.set(key, Date.now() + TOKEN_TTL_MS);
  else recordFailure(ip);
  return ok;
}

/** Use after requireAdmin. */
export function requireOwner(req: Request, res: Response, next: NextFunction): void {
  const raw = req.headers[OWNER_HEADER];
  const password = typeof raw === "string" ? raw : null;
  const ip = clientIp(req);
  verifyOwnerPassword(password, ip)
    .then(async (ok) => {
      if (ok) return next();
      if (!(await hasOwnerPassword())) {
        res.status(409).json({ error: "owner_password_not_set" });
        return;
      }
      if (ownerAttemptsBlocked(ip)) {
        res.status(429).json({ error: "محاولات كثيرة، جرّب بعد ربع ساعة" });
        return;
      }
      req.log.warn({ ip }, "Failed owner auth attempt");
      res.status(403).json({ error: "owner_password_wrong" });
    })
    .catch((err) => {
      req.log.error({ err }, "Owner auth error");
      res.status(500).json({ error: "Internal error" });
    });
}
