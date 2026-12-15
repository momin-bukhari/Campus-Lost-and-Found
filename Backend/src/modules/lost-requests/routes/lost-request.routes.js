import { Router } from "express";
import { createAuthenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { validate } from "../../../middleware/validate.js";
import { authService } from "../../auth/services/auth.service.js";
import { createLostRequestController } from "../controllers/lost-request.controller.js";
import { lostRequestService } from "../services/lost-request.service.js";
import { AppError } from "../../../middleware/errors.js";
import {
  closeLostRequestSchema,
  createLostRequestSchema,
  createStaffLostRequestSchema,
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
  const requireIdempotencyKey = (req, _res, next) => {
    const key = req.get("idempotency-key");
    if (!key || key.length < 8 || key.length > 128) {
      return next(new AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Provide an Idempotency-Key between 8 and 128 characters."));
    }
    return next();
  };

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

  return router;
}

export default createLostRequestRouter();
