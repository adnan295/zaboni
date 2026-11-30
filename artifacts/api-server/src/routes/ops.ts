// «التشغيل المباشر» and «تفاصيل الطلب» for the new admin screens.
//   GET /admin/ops/live          the live board in one call
//   GET /admin/ops/orders/:id    one order: people, items, what happened

import { Router, type IRouter } from "express";
import { requireAdmin } from "../middleware/adminAuth";
import { getOpsLive, getOrderDetail } from "../lib/opsLive";
import { getWaitSettings } from "../lib/searchWatch";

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

export default router;
