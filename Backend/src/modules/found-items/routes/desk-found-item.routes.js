import { Router } from "express";
import { authenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { requireIdempotencyKey } from "../../../middleware/idempotency.js";
import { validate } from "../../../middleware/validate.js";
import { bulkVerifyAtDesk, changeCustody, createAtDesk, verifyAtDesk } from "../services/desk-found-item.service.js";
import { relistAtDesk } from "../services/relist.service.js";
import { editAtDesk, noteAtDesk, reclassifyAtDesk } from "../services/desk-item-edits.service.js";
import { mergeAtDesk } from "../services/merge.service.js";
import { moveToDesk } from "../services/move-to-desk.service.js";
import { pendingAtDesk } from "../services/pending-items.service.js";
import { bulkVerification, custodyChange, deskFoundItemParams, deskIntake, deskItemEdit, deskItemNote, deskVersion, deskParams, inventoryQuery, mergeInput, moveToDeskInput, pendingQuery, relistInput, verifyDropoff } from "../validation/desk-found-item.validation.js";
import { inventoryAtDesk, inventoryItemAtDesk } from "../services/desk-inventory.service.js";
import { recordSighting } from "../services/sightings.service.js";
import { sightingInput } from "../validation/found-item.validation.js";

const router = Router();
const staff = [authenticate, requireRole("DESK_OPERATOR", "SUPER_ADMIN")];
const staffWrite = [...staff, requireActive, requireIdempotencyKey];

router.get("/desks/:deskId/pending", ...staff, validate(deskParams, "params"), validate(pendingQuery, "query"), async (req, res) => {
  res.set("Cache-Control", "no-store").json(await pendingAtDesk(req.user, req.params.deskId, req.validatedQuery));
});

router.get("/desks/:deskId/items", ...staff, validate(deskParams, "params"), validate(inventoryQuery, "query"), async (req, res) => {
  res.set("Cache-Control", "no-store").json(await inventoryAtDesk(req.user, req.params.deskId, req.validatedQuery));
});

router.get("/desks/:deskId/items/:id", ...staff, validate(deskFoundItemParams, "params"), async (req, res) => {
  const data = await inventoryItemAtDesk(req.user, req.params.deskId, req.params.id);
  res.set("Cache-Control", "no-store").json({ data });
});

router.post("/desks/:deskId/bulk-verify", ...staffWrite, validate(deskParams, "params"), validate(bulkVerification), async (req, res) => {
  const data = await bulkVerifyAtDesk(req.user, req.params.deskId, req.body, req.get("idempotency-key"));
  res.set("Cache-Control", "no-store").json({ data });
});

router.post("/desks/:deskId/items/:id/custody",
  ...staffWrite, validate(deskFoundItemParams, "params"), validate(custodyChange),
  async (req, res) => {
    const { deskId, id } = req.params;
    const data = await changeCustody(req.user, deskId, id, req.body, req.get("idempotency-key"));
    res.set("Cache-Control", "no-store").json({ data });
  });

router.post("/desks/:deskId/items/:id/verify",
  ...staffWrite, validate(deskFoundItemParams, "params"), validate(verifyDropoff),
  async (req, res) => {
    const { deskId, id } = req.params;
    const data = await verifyAtDesk(req.user, deskId, id, req.body, req.get("idempotency-key"));
    res.set("Cache-Control", "no-store").json({ data });
  });

router.post("/desks/:deskId/items", ...staffWrite, validate(deskParams, "params"), validate(deskIntake), async (req, res) => {
  const data = await createAtDesk(req.user, req.params.deskId, req.body, req.get("idempotency-key"));
  res.set("Cache-Control", "no-store").status(201).json({ data });
});

router.post("/desks/:deskId/items/:id/sightings", ...staffWrite, validate(deskFoundItemParams, "params"), validate(sightingInput), async (req, res) => {
  const data = await recordSighting(req.user, req.params.id, req.body, req.get("idempotency-key"), req.params.deskId);
  res.set("Cache-Control", "no-store").status(201).json({ data });
});

router.post("/desks/:deskId/items/:id/move-to-desk", ...staffWrite, validate(deskFoundItemParams, "params"), validate(moveToDeskInput), async (req, res) => {
  const data = await moveToDesk(req.user, req.params.deskId, req.params.id, req.body, req.get("idempotency-key"));
  res.set("Cache-Control", "no-store").json({ data });
});

router.post("/desks/:deskId/items/:id/relist", ...staffWrite, validate(deskFoundItemParams, "params"), validate(relistInput), async (req, res) => {
  const data = await relistAtDesk(req.user, req.params.deskId, req.params.id, req.body, req.get("idempotency-key"));
  res.set("Cache-Control", "no-store").json({ data });
});

router.post("/desks/:deskId/items/:id/merge", ...staffWrite, validate(deskFoundItemParams, "params"), validate(mergeInput), async (req, res) => {
  const data = await mergeAtDesk(req.user, req.params.deskId, req.params.id, req.body, req.get("idempotency-key"));
  res.set("Cache-Control", "no-store").json({ data });
});

router.patch("/desks/:deskId/items/:id", ...staffWrite, validate(deskFoundItemParams, "params"), validate(deskItemEdit), async (req, res) => {
  const data = await editAtDesk(req.user, req.params.deskId, req.params.id, req.body, req.get("idempotency-key"));
  res.set("Cache-Control", "no-store").json({ data });
});

router.post("/desks/:deskId/items/:id/reclassify", ...staffWrite, validate(deskFoundItemParams, "params"), validate(deskVersion), async (req, res) => {
  const data = await reclassifyAtDesk(req.user, req.params.deskId, req.params.id, req.body, req.get("idempotency-key"));
  res.set("Cache-Control", "no-store").status(202).json({ data });
});

router.post("/desks/:deskId/items/:id/notes", ...staffWrite, validate(deskFoundItemParams, "params"), validate(deskItemNote), async (req, res) => {
  const data = await noteAtDesk(req.user, req.params.deskId, req.params.id, req.body, req.get("idempotency-key"));
  res.set("Cache-Control", "no-store").status(201).json({ data });
});

export default router;
