import { Router } from "express";
import { createAuthenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { requireIdempotencyKey } from "../../../middleware/idempotency.js";
import { validate } from "../../../middleware/validate.js";
import { authService } from "../../auth/services/auth.service.js";
import { createHandoversController } from "../controllers/handovers.controller.js";
import { handoversService } from "../services/handovers.service.js";
import { correctionSchema, createHandoverSchema, deskIdParamsSchema, deskParamsSchema, idParamsSchema, lifecycleSchema, listSchema, previewSchema } from "../validation/handovers.validation.js";

export function createHandoversRouter(service = handoversService, authenticationService = authService) {
  const router = Router(); const c = createHandoversController(service); const auth = createAuthenticate({ service: authenticationService });
  const staff = requireRole("DESK_OPERATOR", "SUPER_ADMIN"); const superAdmin = requireRole("SUPER_ADMIN");
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.get("/desks/:deskId/handovers", auth, staff, validate(deskParamsSchema, "params"), validate(listSchema, "query"), c.list);
  router.get("/desks/:deskId/handovers/:id", auth, staff, validate(deskIdParamsSchema, "params"), c.get);
  router.post("/desks/:deskId/handover-preview", auth, staff, validate(deskParamsSchema, "params"), validate(previewSchema), c.preview);
  router.post("/desks/:deskId/handovers", auth, staff, requireActive, requireIdempotencyKey, validate(deskParamsSchema, "params"), validate(createHandoverSchema), c.create);
  router.patch("/desks/:deskId/handovers/:id", auth, staff, requireActive, requireIdempotencyKey, validate(deskIdParamsSchema, "params"), validate(correctionSchema), c.correct);
  router.post("/desks/:deskId/handovers/:id/reverse", auth, staff, requireActive, requireIdempotencyKey, validate(deskIdParamsSchema, "params"), validate(lifecycleSchema), c.reverse);
  router.get("/super/records/handovers", auth, superAdmin, validate(listSchema, "query"), c.list);
  router.get("/super/records/handovers/:id", auth, superAdmin, validate(idParamsSchema, "params"), c.get);
  return router;
}
export default createHandoversRouter();
