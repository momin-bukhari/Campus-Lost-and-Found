import { z } from "zod";
import { AppError } from "../../../middleware/errors.js";
import { lostRequestFilters } from "../validation/lost-request.validation.js";

const cursorSchema = z.tuple([
  z.enum(lostRequestFilters.sort),
  z.enum(lostRequestFilters.direction),
  z.union([z.string().datetime(), z.number().int().positive().max(2_147_483_647)]),
  z.string().uuid(),
]);

export function encodeLostRequestCursor(record, { sort, direction }) {
  return Buffer.from(JSON.stringify([sort, direction, record[sort], record.id])).toString("base64url");
}

export function lostRequestCursorWhere({ cursor, sort, direction }) {
  if (!cursor) return {};
  try {
    const [field, order, value, id] = cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString()));
    if (field === sort && order === direction && (field === "referenceNumber") === (typeof value === "number")) {
      const anchor = typeof value === "number" ? value : new Date(value);
      const comparison = direction === "asc" ? "gt" : "lt";
      return { OR: [{ [sort]: { [comparison]: anchor } }, { [sort]: anchor, id: { [comparison]: id } }] };
    }
  } catch {
    // Invalid encodings share the same response as incompatible sort orders.
  }
  throw new AppError(422, "INVALID_CURSOR", "Use a cursor returned for this sort order.");
}
