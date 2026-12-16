import { Router } from "express";
import { authenticate, requireActive, requireRole } from "../../middleware/auth.js";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { validate } from "../../middleware/validate.js";
import { pendingAtDesk, verifyAtDesk } from "./desk-found-item.service.js";
import { deskFoundItemParams, deskParams, pendingQuery, verifyDropoff } from "./desk-found-item.validation.js";

const router = Router();
const staff = [authenticate, requireRole("DESK_OPERATOR", "SUPER_ADMIN")];

router.get("/desks/:deskId/pending", ...staff, validate(deskParams, "params"), validate(pendingQuery, "query"), async (req, res) => {
  res.set("Cache-Control", "no-store").json(await pendingAtDesk(req.user, req.params.deskId, req.validatedQuery));
});

router.post("/desks/:deskId/items/:id/verify",
  ...staff, requireActive, requireIdempotencyKey, validate(deskFoundItemParams, "params"), validate(verifyDropoff),
  async (req, res) => {
    const { deskId, id } = req.params;
    const data = await verifyAtDesk(req.user, deskId, id, req.body, req.get("idempotency-key"));
    res.set("Cache-Control", "no-store").json({ data });
  });

export default router;
