import { z } from "zod";
import { AppError } from "../../../middleware/errors.js";

const time = z.string().datetime({ offset: true }).transform((value) => new Date(value));
const kinds = z.enum(["CLAIM", "FIND", "LOSS"]);
const cursorValue = z.tuple([time, z.string().uuid(), kinds]);
export const pageFields = {
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/).optional(),
};
export const lossStates = ["OPEN", "CLOSED_FOUND", "CLOSED_COLLECTED", "CLOSED_NOT_NEEDED", "EXPIRED"];
export const findStates = ["IN_PLACE", "GONE", "PENDING_DESK", "HELD_AT_DESK", "NOT_FOUND_AT_DESK", "COLLECTED", "WITHDRAWN"];
export const claimStates = ["ACTIVE", "WITHDRAWN", "FULFILLED", "CLOSED"];

export const activityQuery = z.object({
  ...pageFields,
  reference: z.string().trim().regex(/^(?:LR|FR)-?\d{1,10}$/i).transform((value) => {
    const number = Number(value.slice(2).replace(/^-/, ""));
    return { prefix: value.slice(0, 2).toUpperCase(), number: number > 0 && number <= 2_147_483_647 ? number : -1 };
  }).optional(),
  from: time.optional(),
  to: time.optional(),
  type: kinds.optional(),
  status: z.enum([...new Set([...lossStates, ...findStates, ...claimStates])]).optional(),
}).strict().refine(({ from, to }) => !from || !to || from <= to, { path: ["from"], message: "from must be no later than to." });

export function activityCursor(value) {
  if (!value) return [];
  try {
    return cursorValue.parse(JSON.parse(Buffer.from(value, "base64url")));
  } catch {
    throw new AppError(422, "INVALID_CURSOR", "Use a cursor returned by the activity list.");
  }
}
