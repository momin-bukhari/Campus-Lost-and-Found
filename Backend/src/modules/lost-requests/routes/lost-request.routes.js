import { Router } from "express";
import { createAuthenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { requireIdempotencyKey } from "../../../middleware/idempotency.js";
import { validate } from "../../../middleware/validate.js";
import { authService } from "../../auth/services/auth.service.js";
import { createLostRequestController } from "../controllers/lost-request.controller.js";
import { lostRequestService } from "../services/lost-request.service.js";
import {
  closeLostRequestSchema,
  createLostRequestSchema,
  createStaffLostRequestSchema,
  deskLossNote, similarLossInput,
  deskIdAndIdParamsSchema,
  deskIdParamsSchema,
  idParamsSchema,
  listLostRequestsQuerySchema,
  transitionSchema,
  updateLostRequestSchema,
} from "../validation/lost-request.validation.js";

export function createLostRequestRouter(service = lostRequestService, authenticationService = authService) {
  const router = Router();
  const controller = createLostRequestController(service);
  const authenticate = createAuthenticate({ service: authenticationService });
  const reporter = requireRole("REPORTER");
  const staff = requireRole("DESK_OPERATOR", "SUPER_ADMIN");
  const superAdmin = requireRole("SUPER_ADMIN");
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.post("/lost-requests", authenticate, reporter, requireActive, requireIdempotencyKey, validate(createLostRequestSchema), controller.create);
  router.get("/me/lost-requests", authenticate, reporter, validate(listLostRequestsQuerySchema, "query"), controller.listMine);
  router.get("/lost-requests/:id", authenticate, reporter, validate(idParamsSchema, "params"), controller.getMine);
  router.patch("/lost-requests/:id", authenticate, reporter, requireActive, requireIdempotencyKey, validate(idParamsSchema, "params"), validate(updateLostRequestSchema), controller.update);
  router.post("/lost-requests/:id/close", authenticate, reporter, requireActive, requireIdempotencyKey, validate(idParamsSchema, "params"), validate(closeLostRequestSchema), controller.close);
  router.post("/lost-requests/:id/extend", authenticate, reporter, requireActive, requireIdempotencyKey, validate(idParamsSchema, "params"), validate(transitionSchema), controller.extend);
  router.post("/lost-requests/:id/reopen", authenticate, reporter, requireActive, requireIdempotencyKey, validate(idParamsSchema, "params"), validate(transitionSchema), controller.reopen);

  router.get(["/super/records/lost-requests", "/admin/lost-requests"], authenticate, superAdmin, validate(listLostRequestsQuerySchema, "query"), controller.superList);
  router.get(["/super/records/lost-requests/:id", "/admin/lost-requests/:id"], authenticate, superAdmin, validate(idParamsSchema, "params"), controller.superGet);
  router.get(["/desks/:deskId/lost-requests", "/admin/desks/:deskId/lost-requests"], authenticate, staff, validate(deskIdParamsSchema, "params"), validate(listLostRequestsQuerySchema, "query"), controller.staffList);
  router.post(["/desks/:deskId/lost-requests", "/admin/desks/:deskId/lost-requests"], authenticate, staff, requireActive, requireIdempotencyKey, validate(deskIdParamsSchema, "params"), validate(createStaffLostRequestSchema), controller.staffCreate);
  router.get(["/desks/:deskId/lost-requests/:id", "/admin/desks/:deskId/lost-requests/:id"], authenticate, staff, validate(deskIdAndIdParamsSchema, "params"), controller.staffGet);

  router.post("/lost-requests/check-similar", authenticate, reporter, validate(similarLossInput), async (req, res) => {
    res.json({ data: await service.checkSimilar(req.user, req.body) });
  });
  router.post("/desks/:deskId/lost-requests/:id/notes", authenticate, staff, requireActive, requireIdempotencyKey,
    validate(deskIdAndIdParamsSchema, "params"), validate(deskLossNote), async (req, res) => {
      res.status(201).json({ data: await service.addDeskNote(req.user, req.params.deskId, req.params.id, req.body, req.get("idempotency-key")) });
    });
  router.post("/desks/:deskId/lost-requests/:id/close", authenticate, staff, requireActive, requireIdempotencyKey,
    validate(deskIdAndIdParamsSchema, "params"), validate(closeLostRequestSchema), async (req, res) => {
      res.json({ data: await service.closeForDesk(req.user, req.params.deskId, req.params.id, req.body, req.get("idempotency-key")) });
    });

  return router;
}

export default createLostRequestRouter();
