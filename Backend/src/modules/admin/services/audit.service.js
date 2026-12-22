import { foundReference } from "../../found-items/data/found-item.data.js";
import { lossReference } from "../../lost-requests/services/lost-request-presenter.js";
import { prisma } from "../../../config/prisma.js";
import { operationsScope } from "../data/operations.scope.js";
import { dateRange, orderPage, readOptions } from "../data/records.data.js";

const ids = (rows) => rows.map(({ id }) => id);
export async function auditWhere(tx, scope, deskId, query) {
  const { participantId } = query;
  const base = {
    subjectId: query.subjectId, subjectType: query.subjectType, actorId: query.actorId,
    action: query.action, createdAt: dateRange(query),
  };
  if (!deskId && !participantId) return base;
  const includes = (subjectType, rows) => ({ subjectType, subjectId: { in: ids(rows) } });
  const select = { id: true };
  const subjectScope = query.subjectId ? { id: query.subjectId } : {};
  const [found, lost, claimed, collected] = await Promise.all([
    tx.foundItem.findMany({ where: { AND: [scope.items, subjectScope, { finderId: participantId }] }, select }),
    tx.lostRequest.findMany({ where: { AND: [scope.losses, subjectScope, { requesterId: participantId }] }, select }),
    participantId ? tx.claim.findMany({
      where: { ...subjectScope, reporterId: participantId, foundItem: scope.custody }, select,
    }) : [],
    participantId ? tx.handover.findMany({
      where: { ...subjectScope, recipientId: participantId, foundItem: scope.custody }, select,
    }) : [],
  ]);
  const subjects = [includes("FOUND_ITEM", found), includes("LOST_REQUEST", lost)];
  if (participantId) subjects.push(includes("Claim", claimed), includes("HANDOVER", collected),
    { subjectType: "USER", subjectId: participantId },
    { subjectType: "USER_FLAG", details: { path: ["participantId"], equals: participantId } });
  if (!deskId) return { ...base, OR: subjects };
  return { ...base, OR: [
    participantId ? { deskId, OR: subjects } : { deskId },
    { deskId: null, OR: subjects.slice(0, 2) },
  ] };
}

const safeDeskDetails = (details) => Object.fromEntries(
  ["from", "to", "status", "version", "physicalTag", "expiresAt", "reportedAt", "verifiedAt"].flatMap((key) => {
    const value = details?.[key];
    return typeof value === "number" || typeof value === "string" ? [[key, value]] : [];
  }),
);
export function auditCard(row, deskId) {
  return { ...row, details: deskId ? safeDeskDetails(row.details) : row.details };
}

// Resolve only subjects in the current page and still visible to this desk.
export async function auditHistory(tx, scope, deskId, rows) {
  const references = new Map();
  for (const [type, model, filter, format] of [
    ["FOUND_ITEM", tx.foundItem, scope.items, foundReference],
    ["LOST_REQUEST", tx.lostRequest, scope.losses, lossReference],
  ]) {
    const subjectIds = rows.filter((row) => row.subjectType === type).map((row) => row.subjectId);
    if (!subjectIds.length) continue;
    const subjects = await model.findMany({
      where: { AND: [filter, { id: { in: subjectIds } }] }, select: { id: true, referenceNumber: true },
    });
    for (const subject of subjects) references.set(type + subject.id, format(subject.referenceNumber));
  }
  return rows.map((row) => ({
    ...auditCard(row, deskId), subjectReference: references.get(row.subjectType + row.subjectId) ?? null,
  }));
}

export function readAudit(user, deskId, query) {
  return prisma.$transaction(async (tx) => {
    const scope = await operationsScope(tx, user, deskId);
    const where = await auditWhere(tx, scope, deskId, query);
    const rows = await tx.auditEvent.findMany({ where, ...orderPage(query) });
    return auditHistory(tx, scope, deskId, rows);
  }, readOptions);
}
