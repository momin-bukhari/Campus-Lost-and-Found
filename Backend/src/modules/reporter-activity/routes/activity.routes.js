import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../config/prisma.js";
import { authenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { validate } from "../../../middleware/validate.js";
import { idParamsSchema } from "../../lost-requests/validation/lost-request.validation.js";
import { getInbox, markRead } from "../../notifications/services/inbox.js";
import { activityQuery, pageFields } from "../validation/activity.validation.js";
import { getActivity, getDashboard, getPublicSummary } from "../services/activity.js";

const router = Router();
const reporter = [authenticate, requireRole("REPORTER")];
const write = [...reporter, requireActive];
const inboxQuery = z.object({ ...pageFields, unread: z.enum(["true", "false"]).transform((value) => value === "true").optional() }).strict();

router.get("/public/summary", async (_req, res) => {
  res.json({ data: await getPublicSummary(prisma, new Date()) });
});

router.get("/me/dashboard", ...reporter, async (req, res) => {
  res.set("Cache-Control", "no-store").json({ data: await getDashboard(prisma, req.user.id, new Date()) });
});

router.get("/me/activity", ...reporter, validate(activityQuery, "query"), async (req, res) => {
  res.set("Cache-Control", "no-store").json(await getActivity(prisma, req.user.id, req.validatedQuery, new Date()));
});

router.get("/notifications", ...reporter, validate(inboxQuery, "query"), async (req, res) => {
  res.set("Cache-Control", "no-store").json(await getInbox(prisma, req.user.id, req.validatedQuery));
});

router.post("/notifications/:id/read", ...write, validate(idParamsSchema, "params"), async (req, res) => {
  const data = await markRead(prisma, req.user.id, req.params.id, new Date());
  res.set("Cache-Control", "no-store").json({ data });
});

router.post("/notifications/read-all", ...write, async (req, res) => {
  const { count } = await prisma.inboxEntry.updateMany({
    where: { userId: req.user.id, readAt: null }, data: { readAt: new Date() },
  });
  res.set("Cache-Control", "no-store").json({ data: { markedRead: count } });
});

export default router;
