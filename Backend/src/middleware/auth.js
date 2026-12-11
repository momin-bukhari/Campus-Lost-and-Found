import { AppError } from "./errors.js";
import { authService } from "../modules/auth/services/auth.service.js";

function bearerToken(req) {
  const header = req.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1] ?? null;
}

export function createAuthenticate({ service = authService, allowLocked = false } = {}) {
  return async (req, _res, next) => {
    try {
      const token = bearerToken(req);
      if (!token) throw new AppError(401, "UNAUTHENTICATED", "A bearer access token is required.");
      req.user = await service.authenticate(token, {
        allowLocked,
        humanActivity: req.get("x-human-activity") === "true",
      });
      next();
    } catch (error) {
      next(error);
    }
  };
}

export const authenticate = createAuthenticate();
export const authenticateForUnlock = createAuthenticate({ allowLocked: true });

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, "UNAUTHENTICATED", "Authentication is required."));
    }
    if (req.user.sessionLocked) {
      return next(new AppError(401, "SESSION_LOCKED", "Your staff session is locked. Unlock it to continue."));
    }
    if (req.user.status === "DISABLED") {
      return next(new AppError(401, "ACCOUNT_DISABLED", "This account is disabled."));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, "FORBIDDEN", "You do not have permission to perform this action."));
    }
    return next();
  };
}

// Apply this after authenticate + requireRole to protect workflow writes.
export function requireActive(req, _res, next) {
  if (!req.user) return next(new AppError(401, "UNAUTHENTICATED", "Authentication is required."));
  if (req.user.sessionLocked) return next(new AppError(401, "SESSION_LOCKED", "Your staff session is locked. Unlock it to continue."));
  if (req.user.status !== "ACTIVE") {
    return next(new AppError(403, "ACCOUNT_READ_ONLY", "This account is read-only. Contact an administrator for help."));
  }
  return next();
}
