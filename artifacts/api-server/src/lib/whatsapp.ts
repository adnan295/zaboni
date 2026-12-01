import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
} from "@whiskeysockets/baileys";
import QRCode from "qrcode";
import fs from "node:fs";
import path from "node:path";
import { SocksProxyAgent } from "socks-proxy-agent";
import { HttpsProxyAgent } from "https-proxy-agent";
import { sendAdminAlert } from "./waverifyMonitor";
import { logger } from "./logger";
import { statusAck, type StanzaNode } from "./whatsappAck";

// Optional outbound proxy for the WhatsApp connection. WhatsApp blocks
// connections from some regions (returning statusCode 405), so operators in a
// blocked region can route WhatsApp through a proxy in an allowed region by
// setting WA_PROXY_URL (e.g. socks5://user:pass@host:1080 or http://host:8080).
function makeProxyAgent() {
  const url = process.env["WA_PROXY_URL"]?.trim();
  if (!url) return undefined;
  try {
    return /^socks/i.test(url) ? new SocksProxyAgent(url) : new HttpsProxyAgent(url);
  } catch (err) {
    logger.error({ err }, "[whatsapp] Invalid WA_PROXY_URL — ignoring proxy");
    return undefined;
  }
}

export interface WAAccountStatus {
  id: string;
  status: "connecting" | "qr" | "connected" | "disconnected";
  qrDataUrl?: string;
  phone?: string;
  createdAt: string;
  // Health details so the admin dashboard can explain *why* a number is down.
  lastConnectedAt?: string;
  lastDisconnectAt?: string;
  /** Baileys disconnect status code: 401 logged out/unlinked, 403 banned, 405 region block. */
  lastDisconnectCode?: number;
  sentCount?: number;
  lastSentAt?: string;
}

interface WAAccountInternal extends WAAccountStatus {
  sock?: ReturnType<typeof makeWASocket>;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  reconnectAttempts?: number;
}

// Reconnect backoff: start at 5s and double up to 5 minutes. A tight fixed-delay
// reconnect loop hammers WhatsApp and can itself trigger repeated 405
// "Connection Failure" rejections, so we back off instead.
const RECONNECT_BASE_MS = 5000;
const RECONNECT_MAX_MS = 5 * 60 * 1000;

// The version Baileys publishes lags behind WhatsApp Web, and WhatsApp rejects an
// old one with 405 "Connection Failure" (all numbers stuck on 2026-12-01). So ask
// WhatsApp Web itself first, and fall back to Baileys' list only if that fails.
async function pickWaVersion(): Promise<[number, number, number]> {
  try {
    const web = await fetchLatestWaWebVersion();
    if (web.isLatest) return web.version;
  } catch (err) {
    logger.warn({ err }, "[whatsapp] WhatsApp Web version lookup failed");
  }
  return (await fetchLatestBaileysVersion()).version;
}

function reconnectDelay(attempts: number): number {
  return Math.min(RECONNECT_BASE_MS * 2 ** Math.max(0, attempts - 1), RECONNECT_MAX_MS);
}

const SESSION_BASE = path.resolve(process.cwd(), "whatsapp-session");
const ACCOUNTS_FILE = path.join(SESSION_BASE, "accounts.json");

function ensureDir(p: string) {
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
}

class WhatsAppManager {
  private accounts = new Map<string, WAAccountInternal>();
  private sendIndex = 0;
  private allDownAlertSent = false;
  private allDownAlertInFlight = false;

  constructor() {
    ensureDir(SESSION_BASE);
    this.loadPersistedAccounts();
  }

  private loadPersistedAccounts() {
    if (!fs.existsSync(ACCOUNTS_FILE)) return;
    try {
      const ids: string[] = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf-8"));
      for (const id of ids) {
        this.initSession(id, false).catch((err) =>
          logger.error({ err, id }, "[whatsapp] Failed to restore session"),
        );
      }
    } catch (err) {
      logger.error({ err }, "[whatsapp] Failed to load persisted accounts");
    }
  }

  private persistAccounts() {
    const ids = Array.from(this.accounts.keys());
    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(ids));
  }

  private async initSession(id: string, isNew: boolean) {
    const sessionPath = path.join(SESSION_BASE, id);
    ensureDir(sessionPath);

    const existing = this.accounts.get(id);
    if (existing?.reconnectTimer) clearTimeout(existing.reconnectTimer);

    const account: WAAccountInternal = {
      id,
      status: "connecting",
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      reconnectAttempts: existing?.reconnectAttempts ?? 0,
      phone: existing?.phone,
      lastConnectedAt: existing?.lastConnectedAt,
      lastDisconnectAt: existing?.lastDisconnectAt,
      lastDisconnectCode: existing?.lastDisconnectCode,
      sentCount: existing?.sentCount ?? 0,
      lastSentAt: existing?.lastSentAt,
    };
    this.accounts.set(id, account);

    try {
      const version = await pickWaVersion();
      const { state, saveCreds } = await useMultiFileAuthState(sessionPath);

      const proxyAgent = makeProxyAgent();
      if (proxyAgent) logger.info({ id }, "[whatsapp] Routing WhatsApp connection through WA_PROXY_URL");

      const sock = makeWASocket({
        version,
        auth: state,
        ...(proxyAgent ? { agent: proxyAgent, fetchAgent: proxyAgent } : {}),
        // ASCII, realistic browser signature. A non-ASCII name / unrealistic
        // version can make WhatsApp's handshake pickier.
        browser: ["Marsool", "Chrome", "121.0.0"],
        logger: {
          level: "silent",
          trace: () => {},
          debug: () => {},
          info: () => {},
          warn: () => {},
          error: () => {},
          fatal: () => {},
          child: () => ({
            level: "silent",
            trace: () => {},
            debug: () => {},
            info: () => {},
            warn: () => {},
            error: () => {},
            fatal: () => {},
            child: () => ({}) as never,
          }),
        } as never,
      });

      account.sock = sock;

      // Ack top-level <status> stanzas, or WhatsApp drops us after ~50 min (lib/whatsappAck.ts).
      sock.ws.on("CB:status", (node: StanzaNode) => {
        const ack = statusAck(node);
        if (ack) void sock.sendNode(ack as never).catch(() => {});
      });

      sock.ev.on("creds.update", saveCreds);

      sock.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            account.qrDataUrl = await QRCode.toDataURL(qr);
            account.status = "qr";
          } catch (err) {
            logger.error({ err, id }, "[whatsapp] QR generation failed");
          }
        }

        if (connection === "open") {
          account.status = "connected";
          account.qrDataUrl = undefined;
          account.reconnectAttempts = 0;
          account.lastConnectedAt = new Date().toISOString();
          const rawId = sock.user?.id?.split(":")[0] ?? "";
          account.phone = rawId ? `+${rawId}` : undefined;
          logger.info({ id, phone: account.phone }, "[whatsapp] Account connected");
          this.allDownAlertSent = false;
          this.allDownAlertInFlight = false;
        }

        if (connection === "close") {
          const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output?.statusCode;
          // 401 = unlinked from the phone, 403 = number banned by WhatsApp.
          // Neither recovers by reconnecting — retrying a banned number only
          // loops forever — so both end the session and need a fresh number/QR.
          const loggedOut =
            statusCode === DisconnectReason.loggedOut || statusCode === DisconnectReason.forbidden;
          logger.info({ id, statusCode, loggedOut }, "[whatsapp] Account closed");

          account.sock = undefined;
          account.lastDisconnectAt = new Date().toISOString();
          if (statusCode != null) account.lastDisconnectCode = statusCode;

          if (loggedOut) {
            account.status = "disconnected";
            account.reconnectAttempts = 0;
            fs.rmSync(sessionPath, { recursive: true, force: true });
            ensureDir(sessionPath);
          } else {
            account.status = "connecting";
            const attempts = (account.reconnectAttempts ?? 0) + 1;
            account.reconnectAttempts = attempts;
            const delay = reconnectDelay(attempts);
            logger.info({ id, attempts, delayMs: delay }, "[whatsapp] Scheduling reconnect");
            account.reconnectTimer = setTimeout(() => {
              this.initSession(id, false).catch((err) =>
                logger.error({ err, id }, "[whatsapp] Reconnect failed"),
              );
            }, delay);
          }

          if (!this.allDownAlertSent && !this.allDownAlertInFlight && !this.isAnyConnected()) {
            this.allDownAlertInFlight = true;
            const all = Array.from(this.accounts.values());
            const connectedCount = all.filter((a) => a.status === "connected").length;
            const disconnectedCount = all.filter((a) => a.status === "disconnected" || a.status === "connecting" || a.status === "qr").length;
            const now = new Date().toLocaleString("ar-SA", { timeZone: "Asia/Riyadh" });
            const alertMsg =
              `[مرسول] تنبيه: جميع أرقام واتساب غير متصلة\n` +
              `الأرقام المتصلة: ${connectedCount}\n` +
              `الأرقام المنقطعة: ${disconnectedCount}\n` +
              `الوقت: ${now}`;
            logger.warn("[whatsapp] All accounts offline — sending admin alert");
            sendAdminAlert(alertMsg)
              .then((delivered) => {
                if (delivered) this.allDownAlertSent = true;
              })
              .catch((err) => logger.error({ err }, "[whatsapp] Failed to send all-down alert"))
              .finally(() => { this.allDownAlertInFlight = false; });
          }
        }
      });
    } catch (err) {
      logger.error({ err, id }, "[whatsapp] initSession error");
      account.status = "disconnected";
    }
  }

  async addAccount(): Promise<string> {
    const id = `wa_${Date.now()}`;
    await this.initSession(id, true);
    this.persistAccounts();
    return id;
  }

  async disconnect(id: string): Promise<void> {
    const account = this.accounts.get(id);
    if (!account) return;

    if (account.reconnectTimer) clearTimeout(account.reconnectTimer);

    if (account.sock) {
      try {
        await account.sock.logout();
      } catch {}
      try {
        account.sock.end(undefined);
      } catch {}
    }

    const sessionPath = path.join(SESSION_BASE, id);
    fs.rmSync(sessionPath, { recursive: true, force: true });
    this.accounts.delete(id);
    this.persistAccounts();
  }

  getStatus(): WAAccountStatus[] {
    return Array.from(this.accounts.values()).map(
      ({ sock: _sock, reconnectTimer: _t, ...rest }) => rest,
    );
  }

  isAnyConnected(): boolean {
    return Array.from(this.accounts.values()).some((a) => a.status === "connected");
  }

  async sendMessage(phone: string, text: string): Promise<boolean> {
    const connected = Array.from(this.accounts.values()).filter(
      (a) => a.status === "connected" && a.sock,
    );
    if (connected.length === 0) return false;

    const jid = phone.replace("+", "") + "@s.whatsapp.net";

    const startIdx = this.sendIndex % connected.length;
    this.sendIndex++;

    const ordered = [
      ...connected.slice(startIdx),
      ...connected.slice(0, startIdx),
    ];

    for (const account of ordered) {
      try {
        await account.sock!.sendMessage(jid, { text });
        account.sentCount = (account.sentCount ?? 0) + 1;
        account.lastSentAt = new Date().toISOString();
        logger.info({ phone, accountId: account.id }, "[whatsapp] Sent OTP");
        return true;
      } catch (err) {
        logger.warn({ accountId: account.id, err: (err as Error).message }, "[whatsapp] Send failed");
      }
    }

    return false;
  }
}

export const whatsappManager = new WhatsAppManager();
