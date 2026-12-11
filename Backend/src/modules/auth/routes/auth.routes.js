import { Router } from "express";
import { createAuthenticate } from "../../../middleware/auth.js";
import { validate } from "../../../middleware/validate.js";
import { authService } from "../services/auth.service.js";
import { createAuthController } from "../controllers/auth.controller.js";
import {
  changePasswordSchema,
  emailSchema,
  emptyBodySchema,
  emptyQuerySchema,
  loginSchema,
  resetSchema,
  signupSchema,
  unlockSchema,
  verifySchema,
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
  router.post("/auth/verify", validate(verifySchema), controller.verify);
  router.post("/auth/resend-verification", validate(emailSchema), controller.resendVerification);
  router.post("/auth/login", validate(loginSchema), controller.login);
  router.post("/auth/refresh", validate(emptyBodySchema), controller.refresh);
  router.post("/auth/logout", validate(emptyBodySchema), controller.logout);
  router.post("/auth/forgot", validate(emailSchema), controller.forgotPassword);
  router.post("/auth/reset", validate(resetSchema), controller.resetPassword);
  router.post("/auth/change-password", authenticate, validate(changePasswordSchema), controller.changePassword);
  router.post("/auth/unlock", authenticateForUnlock, validate(unlockSchema), controller.unlock);
  router.get("/me", authenticate, validate(emptyQuerySchema, "query"), controller.me);

  return router;
}

export default createAuthRouter();

