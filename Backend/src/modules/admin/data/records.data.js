import { foundReference } from "../../found-items/data/found-item.data.js";
import { effectiveLossStatus, lossReference } from "../../lost-requests/services/lost-request-presenter.js";

export const person = { id: true, name: true };
export const label = { id: true, name: true };
export const items = {
  id: true, referenceNumber: true, status: true, physicalTag: true, shelf: true, createdAt: true, foundAt: true,
  foundLocation: { select: label }, desk: { select: label }, filedAtDeskId: true, category: { select: label },
};
export const losses = {
  id: true, referenceNumber: true, status: true, createdAt: true, expiresAt: true, filedAtDeskId: true,
  category: { select: label },
};
export const handovers = {
  id: true, recipientName: true, handedOverAt: true, reversedAt: true,
  foundItem: { select: items }, operator: { select: person },
};
export const claims = { id: true, status: true, createdAt: true, foundItem: { select: items } };
export const latest = [{ createdAt: "desc" }, { id: "desc" }];
export const receipts = [{ handedOverAt: "desc" }, { id: "desc" }];
export const readOptions = { isolationLevel: "RepeatableRead" };

export const itemCard = (row) => ({ ...row, referenceNumber: foundReference(row.referenceNumber) });
export const lossCard = (row, now = new Date()) => ({
  ...row, referenceNumber: lossReference(row.referenceNumber),
  status: effectiveLossStatus(row, now),
});
export const receiptCard = (row) => ({ ...row, foundItem: itemCard(row.foundItem) });

export const orderPage = (query, orderBy = latest) => ({ orderBy, take: query.limit, skip: query.offset });

export const dateRange = ({ from, to }) => ({ gte: from, lte: to });
