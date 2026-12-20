import { Router } from "express";
import { authenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { requireIdempotencyKey } from "../../../middleware/idempotency.js";
import { validate } from "../../../middleware/validate.js";
import { foundItemService } from "../services/found-item.service.js";
import { createFoundItem, editFoundItem, foundItemParams, listFoundItems, sightingInput, withdrawFoundItem } from "../validation/found-item.validation.js";
import { recordSighting } from "../services/sightings.service.js";

const router = Router();
const reporter = [authenticate, requireRole("REPORTER")];
const write = [...reporter, requireActive, requireIdempotencyKey];

router.post("/found-items", ...write, validate(createFoundItem), async (req, res) => {
  const data = await foundItemService.create(req.user, req.body, req.get("idempotency-key"));
  res.status(201).json({ data });
});

router.get("/me/found-items", ...reporter, validate(listFoundItems, "query"), async (req, res) => {
  res.json(await foundItemService.list(req.user, req.validatedQuery));
});

router.get("/me/found-items/:id", ...reporter, validate(foundItemParams, "params"), async (req, res) => {
  res.json({ data: await foundItemService.get(req.user, req.params.id) });
});

router.patch("/me/found-items/:id", ...write, validate(foundItemParams, "params"), validate(editFoundItem), async (req, res) => {
  const data = await foundItemService.change(req.user, req.params.id, req.body, req.get("idempotency-key"), "EDIT");
  res.json({ data });
});

router.post("/me/found-items/:id/withdraw", ...write, validate(foundItemParams, "params"), validate(withdrawFoundItem), async (req, res) => {
  const data = await foundItemService.change(req.user, req.params.id, req.body, req.get("idempotency-key"), "WITHDRAW");
  res.json({ data });
});

router.post("/items/:id/sightings", ...write, validate(foundItemParams, "params"), validate(sightingInput), async (req, res) => {
  const data = await recordSighting(req.user, req.params.id, req.body, req.get("idempotency-key"));
  res.set("Cache-Control", "no-store").status(201).json({ data });
});

export default router;
