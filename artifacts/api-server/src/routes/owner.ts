// «غرفة البيانات»: owner-only. Needs the admin password (requireAdmin) and then
// the owner's own password (requireOwner, header X-Owner-Password).

import { Router, type IRouter } from "express";
import { z } from "zod";
import { requireAdmin } from "../middleware/adminAuth";
import {
  requireOwner, hasOwnerPassword, setFirstOwnerPassword, setOwnerPassword, OWNER_MIN_LENGTH,
} from "../middleware/ownerAuth";
import { getOwnerInsights, parseOwnerPeriod } from "../lib/ownerInsights";

const router: IRouter = Router();

const passwordSchema = z.object({ password: z.string().min(OWNER_MIN_LENGTH).max(200) });

router.get("/admin/owner/status", requireAdmin, async (_req, res) => {
  res.json({ configured: await hasOwnerPassword() });
});

// First time only: the owner sets their password right after deploying.
router.post("/admin/owner/setup", requireAdmin, async (req, res) => {
  const parsed = passwordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: `كلمة السر لازم تكون ${OWNER_MIN_LENGTH} أحرف أو أكتر` });
    return;
  }
  if (!(await setFirstOwnerPassword(parsed.data.password))) {
    res.status(409).json({ error: "owner_password_already_set" });
    return;
  }
  req.log.info("Owner password set for the first time");
  res.json({ ok: true });
});

router.post("/admin/owner/unlock", requireAdmin, requireOwner, (_req, res) => {
  res.json({ ok: true });
});

router.post("/admin/owner/password", requireAdmin, requireOwner, async (req, res) => {
  const parsed = passwordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: `كلمة السر لازم تكون ${OWNER_MIN_LENGTH} أحرف أو أكتر` });
    return;
  }
  await setOwnerPassword(parsed.data.password);
  req.log.info("Owner password changed");
  res.json({ ok: true });
});

router.get("/admin/owner/insights", requireAdmin, requireOwner, async (req, res) => {
  try {
    res.json(await getOwnerInsights(parseOwnerPeriod(req.query["days"])));
  } catch (err) {
    req.log.error({ err }, "Owner insights failed");
    res.status(500).json({ error: "ما قدرنا نحسب الأرقام" });
  }
});

export default router;
