import { Router } from "express";
import { createAuthenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { requireIdempotencyKey } from "../../../middleware/idempotency.js";
import { validate } from "../../../middleware/validate.js";
import { authService } from "../../auth/services/auth.service.js";
import { createClaimsController } from "../controllers/claims.controller.js";
import { claimsService } from "../services/claims.service.js";
import { claimParamsSchema, createClaimSchema, deskClaimParamsSchema, deskParamsSchema, itemParamsSchema, listClaimsSchema, withdrawClaimSchema } from "../validation/claims.validation.js";

export function createClaimsRouter(service = claimsService, authenticationService = authService) {
  const router = Router(); const c = createClaimsController(service); const auth = createAuthenticate({ service: authenticationService });
  const reporter = requireRole("REPORTER"); const staff = requireRole("DESK_OPERATOR", "SUPER_ADMIN"); const superAdmin = requireRole("SUPER_ADMIN");
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.post("/items/:id/claims", auth, reporter, requireActive, requireIdempotencyKey, validate(itemParamsSchema, "params"), validate(createClaimSchema), c.create);
  router.get("/me/claims", auth, reporter, validate(listClaimsSchema, "query"), c.mine);
  router.get("/claims/:id", auth, reporter, validate(claimParamsSchema, "params"), c.ownGet);
  router.post("/claims/:id/withdraw", auth, reporter, requireActive, requireIdempotencyKey, validate(claimParamsSchema, "params"), validate(withdrawClaimSchema), c.withdraw);
  router.get("/desks/:deskId/claims", auth, staff, validate(deskParamsSchema, "params"), validate(listClaimsSchema, "query"), c.staffList);
  router.get("/desks/:deskId/claims/:id", auth, staff, validate(deskClaimParamsSchema, "params"), c.staffGet);
  router.get("/super/records/claims", auth, superAdmin, validate(listClaimsSchema, "query"), c.superList);
  router.get("/super/records/claims/:id", auth, superAdmin, validate(claimParamsSchema, "params"), c.superGet);
  return router;
}
export default createClaimsRouter();
