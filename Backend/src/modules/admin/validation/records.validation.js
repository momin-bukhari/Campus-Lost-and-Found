import { z } from "zod";
import { page, uuid } from "../admin.shared.js";

export const recordKinds = z.enum(["items", "lost-requests", "handovers"]);
const range = { from: z.coerce.date().optional(), to: z.coerce.date().optional() };
export const searchQuery = z.object({
  ...range,
  ...page, q: z.string().trim().min(1).max(100).optional(), kind: recordKinds.optional(),
});

export const auditQuery = z.object({
  ...page, ...range, subjectId: uuid.optional(), actorId: uuid.optional(), participantId: uuid.optional(),
  subjectType: z.string().trim().max(60).optional(), action: z.string().trim().max(80).optional(),
});
export const exportQuery = auditQuery.extend({
  q: z.string().trim().min(1).max(100).optional(),
  dataset: z.enum(["pending", "handovers", "audit", "lost-requests"]),
  age: z.enum(["NEW", "WARNING", "URGENT"]).optional(),
  categoryId: z.union([uuid, z.literal("general")]).optional(),
  source: z.enum(["DESK", "SELF_SERVICE"]).optional(),
  finderId: uuid.optional(), foundLocationId: uuid.optional(), operatorId: uuid.optional(),
  recipientId: uuid.optional(), recipient: z.string().trim().max(100).optional(), reference: z.coerce.number().int().positive().optional(),
});
