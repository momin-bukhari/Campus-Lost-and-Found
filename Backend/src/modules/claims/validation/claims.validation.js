import { z } from "zod";

const uuid = z.string().uuid();
const dateTime = z.string().datetime({ offset: true }).transform((v) => new Date(v));
export const createClaimSchema = z.object({ proof: z.string().trim().min(10).max(300) }).strict();
export const claimParamsSchema = z.object({ id: uuid }).strict();
export const itemParamsSchema = z.object({ id: uuid }).strict();
export const deskParamsSchema = z.object({ deskId: uuid }).strict();
export const deskClaimParamsSchema = z.object({ deskId: uuid, id: uuid }).strict();
export const withdrawClaimSchema = z.object({ expectedUpdatedAt: dateTime }).strict();
export const listClaimsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["ACTIVE", "WITHDRAWN", "FULFILLED", "CLOSED"]).optional(),
  foundItemId: uuid.optional(), reporterId: uuid.optional(), q: z.string().trim().max(120).optional(),
  sort: z.enum(["createdAt", "status"]).default("createdAt"), direction: z.enum(["asc", "desc"]).default("desc"),
}).strict();

const flag = z.enum(["true", "false"]).transform((value) => value === "true");
const queuePage = z.object({
  page: z.coerce.number().int().min(1).max(21_474_836).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  itemId: uuid.optional(),
}).strict();
export const groupedClaimQuery = queuePage.extend({ groupBy: z.literal("item").optional(), includeClosed: flag.optional() });
export const pickupQuery = queuePage.extend({ includeUnclaimed: flag.optional() });
