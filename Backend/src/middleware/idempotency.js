import { AppError } from "./errors.js";

export function requireIdempotencyKey(req, _res, next) {
  const key = req.get("idempotency-key");
  if (!key || key.length < 8 || key.length > 128) {
    return next(new AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Provide an Idempotency-Key between 8 and 128 characters."));
  }
  next();
}
