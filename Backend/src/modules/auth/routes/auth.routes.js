import { Router } from "express";
import { createAuthenticate } from "../../../middleware/auth.js";
import { validate } from "../../../middleware/validate.js";
import { authService } from "../services/auth.service.js";
import { createAuthController } from "../controllers/auth.controller.js";
import {
  changePasswordSchema,
  emptyBodySchema,
  emptyQuerySchema,
  loginSchema,
  signupSchema,
  unlockSchema,
} from "../validation/auth.validation.js";

export function createAuthRouter(service = authService) {
  const router = Router();
  const controller = createAuthController(service);
  const authenticate = createAuthenticate({ service });
  const authenticateForUnlock = createAuthenticate({ service, allowLocked: true });

  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.post("/auth/signup", validate(signupSchema), controller.signup);
  router.post("/auth/login", validate(loginSchema), controller.login);
  router.post("/auth/refresh", validate(emptyBodySchema), controller.refresh);
  router.post("/auth/logout", validate(emptyBodySchema), controller.logout);
  router.post("/auth/change-password", authenticate, validate(changePasswordSchema), controller.changePassword);
  router.post("/auth/unlock", authenticateForUnlock, validate(unlockSchema), controller.unlock);
  router.get("/me", authenticate, validate(emptyQuerySchema, "query"), controller.me);

  return router;
}

export default createAuthRouter();

