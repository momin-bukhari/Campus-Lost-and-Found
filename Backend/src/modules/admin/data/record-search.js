import { uuid } from "../admin.shared.js";

export const contains = (value) => ({ contains: value, mode: "insensitive" });
const refNumber = (q, prefix) => {
  const value = Number(q.replace(new RegExp(`^${prefix}-?`, "i"), ""));
  return Number.isInteger(value) && value >= 1 && value <= 2_147_483_647 ? [{ referenceNumber: value }] : [];
};
export const itemMatch = (q) => ({ OR: [
  ...refNumber(q, "FR"), { physicalTag: contains(q) }, { description: contains(q) },
  { category: { name: contains(q) } }, { notes: { some: { body: contains(q) } } },
] });
export const lossMatch = (q) => ({ OR: [
  ...refNumber(q, "LR"), { description: contains(q) },
  { category: { name: contains(q) } }, { notes: { some: { body: contains(q) } } },
] });
export const handoverSearch = (q) => q ? [
  { recipientName: contains(q) }, { foundItem: itemMatch(q) }, ...(uuid.safeParse(q).success ? [{ id: q }] : []),
] : undefined;
