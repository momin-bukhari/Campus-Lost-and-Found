export class AppError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function notFound(_req, _res, next) {
  next(new AppError(404, "NOT_FOUND", "The requested resource was not found."));
}

export function errorHandler(error, req, res, _next) {
  if (res.headersSent) return;

  const status = Number.isInteger(error.status) ? error.status : 500;
  const defaultCodes = {
    400: "BAD_REQUEST",
    413: "PAYLOAD_TOO_LARGE",
    415: "UNSUPPORTED_MEDIA_TYPE",
  };
  const body = {
    error: {
      code: error.code ?? defaultCodes[status] ?? "INTERNAL_SERVER_ERROR",
      message:
        status >= 500
          ? "An unexpected error occurred."
          : error.type === "entity.parse.failed"
            ? "Request body contains invalid JSON."
            : error.message,
      ...(error.fields ? { fields: error.fields } : {}),
      requestId: req.id,
    },
  };

  if (status >= 500) console.error({ requestId: req.id, error });
  if (error.retryAfterSeconds) res.set("Retry-After", String(error.retryAfterSeconds));
  res.status(status).json(body);
}
