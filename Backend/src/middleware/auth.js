import { AppError } from "./errors.js";

// Authentication is intentionally a stub until the auth module is implemented.
export function authenticate(_req, _res, next) {
  next(new AppError(401, "UNAUTHENTICATED", "Authentication is required."));
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, "UNAUTHENTICATED", "Authentication is required."));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, "FORBIDDEN", "You do not have permission to perform this action."));
    }
    return next();
  };
}
