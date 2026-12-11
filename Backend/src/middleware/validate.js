import { AppError } from "./errors.js";

export function validate(schema, property = "body") {
  return (req, _res, next) => {
    const result = schema.safeParse(req[property]);
    if (!result.success) {
      const fields = result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
      return next(new AppError(422, "VALIDATION_ERROR", "Request validation failed.", fields));
    }
    if (property === "query") req.validatedQuery = result.data;
    else req[property] = result.data;
    return next();
  };
}
