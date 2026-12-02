// Daily count of direct APK downloads (zaboni.site/download/zaboni.apk), so
// marketing can set downloads against ad spend. Days are Damascus days.
import { pool } from "@workspace/db";
import { logger } from "./logger";

export async function ensureApkDownloadsSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS apk_downloads (
      day DATE PRIMARY KEY,
      downloads INTEGER NOT NULL DEFAULT 0
    );
  `);
}

/**
 * A new download, not a resumed one: no Range header, or a range from byte 0.
 * Weak connections resume many times; those must not count again.
 */
export function isFreshDownload(range: string | undefined): boolean {
  if (!range) return true;
  return /^bytes=0-/.test(range.trim());
}

export function countApkDownload(): void {
  pool.query(
    `INSERT INTO apk_downloads (day, downloads) VALUES ((NOW() AT TIME ZONE 'Asia/Damascus')::date, 1)
     ON CONFLICT (day) DO UPDATE SET downloads = apk_downloads.downloads + 1`,
  ).catch((err) => logger.warn({ err }, "[apk] could not count download"));
}

export async function apkDownloadsByDay(days: number): Promise<Array<{ day: string; downloads: number }>> {
  const { rows } = await pool.query(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, downloads FROM apk_downloads
     WHERE day > (NOW() AT TIME ZONE 'Asia/Damascus')::date - $1::int ORDER BY day DESC`,
    [days],
  );
  return rows as Array<{ day: string; downloads: number }>;
}
