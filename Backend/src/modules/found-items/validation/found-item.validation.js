import { z } from "zod";
import { AppError } from "../../../middleware/errors.js";

const uuid = z.string().uuid();
const dateTime = z.string().datetime({ offset: true }).transform((value) => new Date(value));
const description = z.string().trim().max(500).nullable();
const version = z.number().int().positive().max(2_147_483_647);
export const sightingInput = z.object({
  result: z.enum(["STILL_THERE", "GONE"]),
  expectedVersion: version,
}).strict();

export const foundIntakeFields = {
  foundLocationId: uuid,
  foundAt: dateTime.optional(),
  description: description.optional(),
  locationNote: z.string().trim().max(500).optional(),
  participantType: z.enum(["STUDENT", "FACULTY_OR_STAFF", "VISITOR"]).optional(),
  photoHandles: z.array(uuid.transform((value) => value.toLowerCase())).min(1).max(5).refine(
    (handles) => new Set(handles).size === handles.length,
    "Each photo must have a different upload handle.",
  ),
};

export const createFoundItem = z.discriminatedUnion("disposition", [
  z.object({ ...foundIntakeFields, categoryId: uuid.optional(), disposition: z.literal("IN_PLACE") }).strict(),
  z.object({
    ...foundIntakeFields,
    categoryId: uuid.optional(),
    disposition: z.literal("DROP_OFF"),
    deskId: uuid,
    handInMethod: z.enum(["HAND_TO_ADMIN", "LEFT_UNATTENDED"]),
  }).strict(),
]);

export const foundItemParams = z.object({ id: uuid }).strict();
export const editFoundItem = z.object({ expectedVersion: version, description }).strict();
export const withdrawFoundItem = z.object({ expectedVersion: version }).strict();
export const foundStatus = z.enum(["IN_PLACE", "GONE", "PENDING_DESK", "HELD_AT_DESK", "NOT_FOUND_AT_DESK", "COLLECTED", "WITHDRAWN"]);
export const foundReferenceQuery = z.string().trim().regex(/^FR-?\d{1,10}$/i).transform((value) => {
  const number = Number(value.replace(/^FR-?/i, ""));
  return number > 0 && number <= 2_147_483_647 ? number : -1;
});
export const listFoundItems = z.object({
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/).optional(),
  status: foundStatus.optional(),
  reference: foundReferenceQuery.optional(),
  from: dateTime.optional(),
  to: dateTime.optional(),
}).strict().refine(({ from, to }) => !from || !to || from <= to, {
  path: ["from"], message: "from must be no later than to.",
});

const cursorSchema = z.tuple([dateTime, uuid]);

export function decodeCursor(cursor) {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
  } catch {
    throw new AppError(422, "INVALID_CURSOR", "Use a cursor returned by the found-item list.");
  }
}
