import { z } from "zod";
const uuid = z.string().uuid();
const expectedVersion = z.number().int().positive();
const recipientFields = { recipientId: uuid.optional(), participantType: z.enum(["STUDENT", "FACULTY_OR_STAFF", "VISITOR"]).optional(),
  recipientName: z.string().trim().min(1).max(120).optional(), recipientIdType: z.string().trim().min(1).max(40).optional(),
  recipientIdNumber: z.string().trim().min(1).max(100).optional() };
const hasOneRecipient = (v) => Boolean(v.recipientId) !== Boolean(v.recipientName);
const validRecipientFields = (v) => v.recipientId
  ? !v.participantType && !v.recipientName && !v.recipientIdType && !v.recipientIdNumber
  : Boolean(v.participantType && v.recipientName && v.recipientIdType && v.recipientIdNumber);
export const deskParamsSchema = z.object({ deskId: uuid }).strict();
export const idParamsSchema = z.object({ id: uuid }).strict();
export const deskIdParamsSchema = z.object({ deskId: uuid, id: uuid }).strict();
export const createHandoverSchema = z.object({ itemId: uuid, expectedVersion, ...recipientFields, note: z.string().trim().max(1000).optional(), closeLostRequestId: uuid.optional() }).strict()
  .refine(hasOneRecipient, "Provide either a linked recipientId or manual recipient details.")
  .refine(validRecipientFields, "Provide exactly one complete collector identity.")
  .refine((v) => v.recipientId || v.note, { path: ["note"], message: "Record how ownership was checked for the walk-in." })
  .refine((v) => !v.closeLostRequestId || Boolean(v.recipientId), "A lost request can only be closed for a linked collector.");
export const lifecycleSchema = z.object({ expectedVersion, reason: z.string().trim().min(1).max(500) }).strict();
export const correctionSchema = z.object({ expectedVersion, reason: z.string().trim().min(1).max(500), ...recipientFields }).strict()
  .refine(hasOneRecipient, "Provide either a linked recipientId or manual recipient details.")
  .refine(validRecipientFields, "Provide exactly one complete collector identity.");
export const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25),
  from: z.coerce.date().optional(), to: z.coerce.date().optional(), operatorId: uuid.optional(), recipientId: uuid.optional(), itemId: uuid.optional(),
  categoryId: uuid.optional(), q: z.string().trim().max(120).optional(), status: z.enum(["CURRENT", "REVERSED", "ALL"]).default("ALL"),
  sort: z.enum(["handedOverAt", "createdAt"]).default("handedOverAt"), direction: z.enum(["asc", "desc"]).default("desc"),
}).strict();
export const previewSchema = z.object({ itemId: uuid, ...recipientFields }).strict()
  .refine(hasOneRecipient, "Provide either a linked recipientId or manual recipient details.")
  .refine(validRecipientFields, "Provide exactly one complete collector identity.");
