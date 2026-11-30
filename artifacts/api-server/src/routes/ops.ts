// «التشغيل المباشر» and «تفاصيل الطلب» for the new admin screens.
//   GET /admin/ops/live          the live board in one call
//   GET /admin/ops/orders/:id    one order: people, items, what happened
//   GET/PUT /admin/ops/presence-check   «لسا شغّال؟» on or off

import { Router, type IRouter } from "express";
import { requireAdmin } from "../middleware/adminAuth";
import { getOpsLive, getOrderDetail } from "../lib/opsLive";
import { getWaitSettings } from "../lib/searchWatch";
import { z } from "zod";
import { ANSWER_WITHIN_MINUTES, ASK_AFTER_MINUTES, getPresenceCheckEnabled, setPresenceCheckEnabled } from "../lib/courierPresence";

const router: IRouter = Router();

router.get("/admin/ops/live", requireAdmin, async (req, res) => {
  try {
    const { searchAlertMinutes } = await getWaitSettings();
    res.json(await getOpsLive(Math.max(1, searchAlertMinutes)));
  } catch (err) {
    req.log.error({ err }, "Ops live failed");
    res.status(500).json({ error: "ما قدرنا نجيب الطلبات" });
  }
});

router.get("/admin/ops/orders/:id", requireAdmin, async (req, res) => {
  const detail = await getOrderDetail(String(req.params["id"]));
  if (!detail) {
    res.status(404).json({ error: "الطلب مو موجود" });
    return;
  }
  res.json(detail);
});

// «لسا شغّال؟»: on/off for the automatic presence check (lib/courierPresence).
router.get("/admin/ops/presence-check", requireAdmin, async (_req, res) => {
  res.json({ enabled: await getPresenceCheckEnabled(), askAfterMinutes: ASK_AFTER_MINUTES, answerWithinMinutes: ANSWER_WITHIN_MINUTES });
});

router.put("/admin/ops/presence-check", requireAdmin, async (req, res) => {
  const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "bad_request" }); return; }
  await setPresenceCheckEnabled(parsed.data.enabled);
  res.json({ enabled: parsed.data.enabled, askAfterMinutes: ASK_AFTER_MINUTES, answerWithinMinutes: ANSWER_WITHIN_MINUTES });
});

export default router;
