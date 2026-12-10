import { randomUUID } from "node:crypto";

export function requestId(req, res, next) {
  const suppliedId = req.get("x-request-id");
  req.id = suppliedId && suppliedId.length <= 128 ? suppliedId : randomUUID();
  res.set("X-Request-Id", req.id);
  next();
}
