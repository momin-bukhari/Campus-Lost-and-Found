import { AppError } from "../../../middleware/errors.js";

export function invalidReference(field, message = "The selected reference does not exist or is inactive.") {
  throw new AppError(422, "INVALID_REFERENCE", message, [{ path: field, message }]);
}
