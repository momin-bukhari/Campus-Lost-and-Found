import { z } from "zod";

const uuid = z.string().uuid();
const dateTime = z.string().datetime({ offset: true }).transform((value) => new Date(value));
const maybeText = (max) => z.string().trim().max(max).nullable().optional();
const newPhoto = z.object({ handle: uuid }).strict();
const keptPhoto = z.object({ id: uuid }).strict();
const photoList = (entry) => z.array(entry).max(3).refine((photos) => {
  const keys = photos.map((photo) => photo.id ? `id:${photo.id}` : `handle:${photo.handle}`);
  return keys.length === new Set(keys).size;
}, "Each photo can appear only once.").optional();
const areaSchema = z.object({
  schoolId: uuid.optional(),
  locationId: uuid.optional(),
  note: z.string().trim().max(300).optional(),
}).strict().superRefine((area, context) => {
  if (Boolean(area.schoolId) === Boolean(area.locationId)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Choose exactly one schoolId or locationId." });
  }
});

const commonFields = {
  categoryId: uuid,
  areas: z.array(areaSchema).min(1).max(20),
  description: maybeText(500),
  proofDetail: maybeText(300),
  approximateLoss: dateTime.nullable().optional(),
  photos: photoList(newPhoto),
};

export const createLostRequestSchema = z.object({ ...commonFields, seenItemToken: z.string().min(1).max(512).optional() }).strict();
export const createStaffLostRequestSchema = z.object({
  ...commonFields,
  requesterId: uuid.optional(),
  participantType: z.enum(["STUDENT", "FACULTY_OR_STAFF", "VISITOR"]).optional(),
  contactName: z.string().trim().min(2).max(120).optional(),
  contactEmail: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
  contactPhone: z.string().trim().min(5).max(40).optional(),
}).strict().superRefine((value, context) => {
  if (!value.requesterId && !value.contactName) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["contactName"], message: "A walk-in contact name is required when no account is linked." });
  }
  if (value.requesterId && (value.contactName || value.contactEmail || value.contactPhone)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["requesterId"], message: "Use either a linked account or report-local walk-in contact details." });
  }
});

export const updateLostRequestSchema = z.object({
  categoryId: uuid.optional(),
  areas: z.array(areaSchema).min(1).max(20).optional(),
  description: maybeText(500),
  proofDetail: maybeText(300),
  approximateLoss: dateTime.nullable().optional(),
  photos: photoList(z.union([newPhoto, keptPhoto])),
  expectedUpdatedAt: dateTime,
}).strict().refine((value) => Object.keys(value).some((key) => key !== "expectedUpdatedAt"), {
  message: "At least one editable field is required.",
});

export const transitionSchema = z.object({ expectedUpdatedAt: dateTime }).strict();
export const deskLossNote = transitionSchema.extend({ text: z.string().trim().min(1).max(1000) });
export const similarLossInput = createLostRequestSchema.pick({ categoryId: true, areas: true });
export const closeLostRequestSchema = z.object({
  expectedUpdatedAt: dateTime,
  reason: z.enum(["FOUND", "NOT_NEEDED"]),
}).strict();

const emptyQuery = z.object({}).strict();
export const lostRequestFilters = {
  status: ["OPEN", "CLOSED_FOUND", "CLOSED_COLLECTED", "CLOSED_NOT_NEEDED", "EXPIRED"],
  sort: ["createdAt", "updatedAt", "expiresAt", "referenceNumber"],
  direction: ["asc", "desc"],
};

export const listLostRequestsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(Math.floor(2_147_483_647 / 100)).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/).optional(),
  status: z.enum(lostRequestFilters.status).optional(),
  categoryId: uuid.optional(),
  locationId: uuid.optional(),
  requesterId: uuid.optional(),
  reference: z.string().trim().max(32).optional(),
  from: dateTime.optional(),
  to: dateTime.optional(),
  sort: z.enum(lostRequestFilters.sort).default("createdAt"),
  direction: z.enum(lostRequestFilters.direction).default("desc"),
}).strict().superRefine((query, context) => {
  if (query.page !== undefined && query.cursor) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["cursor"], message: "Use either page or cursor." });
  }
  if (query.from && query.to && query.from > query.to) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["from"], message: "from must be no later than to." });
  }
  if (query.reference && !/^LR-?\d+$/i.test(query.reference)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["reference"], message: "Use a lost-request reference such as LR-00001." });
  }
});

export const deskIdParamsSchema = z.object({ deskId: uuid }).strict();
export const idParamsSchema = z.object({ id: uuid }).strict();
export const deskIdAndIdParamsSchema = z.object({ deskId: uuid, id: uuid }).strict();
export const emptyLostRequestQuerySchema = emptyQuery;
