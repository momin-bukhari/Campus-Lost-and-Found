import { z } from "zod";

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
export const pendingQuery = z.object({
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/).optional(),
  finderId: uuid.optional(),
  foundLocationId: uuid.optional(),
  source: z.enum(["SELF_SERVICE", "DESK"]).optional(),
  age: z.enum(["NEW", "WARNING", "URGENT"]).optional(),
  from: dateTime.optional(),
  to: dateTime.optional(),
}).strict().refine(({ from, to }) => !from || !to || from <= to, {
  path: ["from"], message: "from must be no later than to.",
});

const verificationFields = {
  expectedVersion: z.number().int().min(1).max(2_147_483_647),
  note: readableText(1000).optional(),
  reason: readableText(500).optional(),
};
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
