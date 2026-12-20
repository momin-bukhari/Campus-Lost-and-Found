import { z } from "zod";
import { foundIntakeFields, foundReferenceQuery, foundStatus } from "./found-item.validation.js";

const uuid = z.string().uuid().transform((value) => value.toLowerCase());
const dateTime = z.string().datetime({ offset: true }).transform((value) => new Date(value));
const readableText = (max) => z.string().trim().min(1).max(max);
const finalPhotos = z.array(z.union([
  z.object({ id: uuid }).strict(),
  z.object({ handle: uuid }).strict(),
])).min(1).max(5).refine((photos) => {
  const keys = photos.map((photo) => photo.id ? `id:${photo.id}` : `handle:${photo.handle}`);
  return new Set(keys).size === keys.length;
}, "Each photo may appear only once.");

export const deskParams = z.object({ deskId: uuid }).strict();
export const deskFoundItemParams = deskParams.extend({ id: uuid });
const listFields = {
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/).optional(),
  finderId: uuid.optional(),
  foundLocationId: uuid.optional(),
  reference: foundReferenceQuery.optional(),
  categoryId: z.union([z.literal("general"), uuid]).optional(),
  source: z.enum(["SELF_SERVICE", "DESK"]).optional(),
  from: dateTime.optional(),
  to: dateTime.optional(),
};
const validDateRange = ({ from, to }) => !from || !to || from <= to;
const invalidDateRange = {
  path: ["from"], message: "from must be no later than to.",
};
export const pendingQuery = z.object({
  ...listFields, age: z.enum(["NEW", "WARNING", "URGENT"]).optional(),
}).strict().refine(validDateRange, invalidDateRange);
export const inventoryQuery = z.object({
  ...listFields,
  status: foundStatus.optional(),
  tag: z.string().trim().toUpperCase().regex(/^[A-Z0-9]+-\d{4}-\d{4,10}$/).max(64).optional(),
  claimantId: uuid.optional(),
}).strict().refine(validDateRange, invalidDateRange);

const verificationFields = {
  expectedVersion: z.number().int().min(1).max(2_147_483_647),
  note: readableText(1000).optional(),
  reason: readableText(500).optional(),
};
export const deskVersion = z.object({ expectedVersion: verificationFields.expectedVersion }).strict();
export const deskItemNote = deskVersion.extend({ text: readableText(1000) });
export const deskItemEdit = deskVersion.extend({
  description: z.string().trim().max(500).nullable().optional(),
  safeDisplayText: readableText(500).nullable().optional(),
  shelf: readableText(120).nullable().optional(),
  foundLocationId: uuid.optional(),
  categoryId: uuid.optional(),
  photos: finalPhotos.optional(),
}).refine((input) => Object.keys(input).length > 1, "Supply at least one field to change.");

export const mergeInput = z.object({
  duplicateId: uuid,
  expectedVersion: verificationFields.expectedVersion,
  duplicateExpectedVersion: verificationFields.expectedVersion,
  reason: readableText(500),
  photoIds: z.array(uuid).min(1).max(5).refine((ids) => new Set(ids).size === ids.length, "Select each photo once."),
}).strict();

export const relistInput = z.object({
  expectedVersion: verificationFields.expectedVersion,
  reason: readableText(500),
}).strict();

export const moveToDeskInput = z.object({
  expectedVersion: verificationFields.expectedVersion,
  shelf: readableText(120).optional(),
}).strict();

export const bulkVerification = z.object({
  outcome: z.enum(["PRESENT", "NOT_FOUND"]),
  reason: verificationFields.reason,
  items: z.array(z.object({ itemId: uuid, expectedVersion: verificationFields.expectedVersion }).strict())
    .min(1).max(100).refine((items) => new Set(items.map(({ itemId }) => itemId)).size === items.length,
      "Each item may appear only once."),
}).strict();

export const custodyChange = z.object({
  action: z.enum(["MARK_MISSING", "FOUND_AGAIN"]),
  expectedVersion: verificationFields.expectedVersion,
  note: readableText(1000),
}).strict();

export const verifyDropoff = z.discriminatedUnion("outcome", [
  z.object({
    ...verificationFields, outcome: z.literal("PRESENT"),
    shelf: readableText(120).nullable().optional(),
    description: z.string().trim().max(500).nullable().optional(),
    categoryId: uuid.optional(),
    photos: finalPhotos.optional(),
  }).strict(),
  z.object({ ...verificationFields, outcome: z.literal("NOT_FOUND") }).strict(),
]);

const participant = {
  finderId: uuid.optional(),
  contactName: readableText(120).optional(),
  contactEmail: z.string().trim().email().max(254).transform((email) => email.toLowerCase()).optional(),
  contactPhone: z.string().trim().min(5).max(40).optional(),
};
const onBehalf = { ...foundIntakeFields, ...participant, mode: z.literal("ON_BEHALF") };
export const deskIntake = z.union([
  z.object({
    ...foundIntakeFields, ...participant, mode: z.literal("DIRECT_RECEIPT"),
    shelf: readableText(120).optional(),
  }).strict(),
  z.object({ ...onBehalf, disposition: z.literal("IN_PLACE") }).strict(),
  z.object({
    ...onBehalf, disposition: z.literal("DROP_OFF"),
    handInMethod: z.enum(["HAND_TO_ADMIN", "LEFT_UNATTENDED"]),
  }).strict(),
]).superRefine((value, context) => {
  const hasContact = value.contactName || value.contactEmail || value.contactPhone;
  if (value.finderId && hasContact) {
    context.addIssue({ code: "custom", path: ["finderId"], message: "Use a linked account or walk-in details." });
  }
  if (!value.finderId && !value.contactName && (hasContact || value.mode === "ON_BEHALF")) {
    context.addIssue({ code: "custom", path: ["contactName"], message: "Provide the walk-in's name." });
  }
});
