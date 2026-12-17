import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { ageFilter } from "../found-items/desk-found-item.service.js";
import { DAY_MS, deskListFilters, foundReference } from "../found-items/found-item.data.js";
import { operationsScope, relatedPeople } from "./operations.scope.js";
import { audit, change, invalid, missing, page, uuid } from "./admin.shared.js";

export const recordKinds = z.enum(["items", "lost-requests", "handovers"]);
const range = { from: z.coerce.date().optional(), to: z.coerce.date().optional() };
export const searchQuery = z.object({
  ...range,
  ...page, q: z.string().trim().min(1).max(100).optional(), kind: recordKinds.optional(),
});
const dateRange = ({ from, to }) => ({ gte: from, lte: to });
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

const person = { id: true, name: true };
const label = { id: true, name: true };
const items = {
  id: true, referenceNumber: true, status: true, physicalTag: true, shelf: true, createdAt: true, foundAt: true,
  foundLocation: { select: label }, desk: { select: label }, filedAtDeskId: true, category: { select: label },
};
const losses = {
  id: true, referenceNumber: true, status: true, createdAt: true, expiresAt: true, filedAtDeskId: true,
  category: { select: label },
};
const handovers = {
  id: true, recipientName: true, handedOverAt: true, reversedAt: true,
  foundItem: { select: items }, operator: { select: person },
};
const claims = { id: true, status: true, createdAt: true, foundItem: { select: items } };
const latest = [{ createdAt: "desc" }, { id: "desc" }];
const receipts = [{ handedOverAt: "desc" }, { id: "desc" }];
const readOptions = { isolationLevel: "RepeatableRead" };

const itemCard = (row) => ({ ...row, referenceNumber: foundReference(row.referenceNumber) });
const lossCard = (row, now = new Date()) => ({
  ...row, referenceNumber: `LR-${String(row.referenceNumber).padStart(5, "0")}`,
  status: row.status === "OPEN" && row.expiresAt <= now ? "EXPIRED" : row.status,
});
const receiptCard = (row) => ({ ...row, foundItem: itemCard(row.foundItem) });
const contains = (value) => ({ contains: value, mode: "insensitive" });
const refNumber = (q, prefix) => {
  const value = Number(q.replace(new RegExp(`^${prefix}-?`, "i"), ""));
  return Number.isInteger(value) && value >= 1 && value <= 2_147_483_647 ? [{ referenceNumber: value }] : [];
};
const itemMatch = (q) => ({ OR: [
  ...refNumber(q, "FR"), { physicalTag: contains(q) }, { description: contains(q) },
  { category: { name: contains(q) } }, { notes: { some: { body: contains(q) } } },
] });
const lossMatch = (q) => ({ OR: [
  ...refNumber(q, "LR"), { description: contains(q) },
  { category: { name: contains(q) } }, { notes: { some: { body: contains(q) } } },
] });
const handoverSearch = (q) => q ? [
  { recipientName: contains(q) }, { foundItem: itemMatch(q) }, ...(uuid.safeParse(q).success ? [{ id: q }] : []),
] : undefined;
const orderPage = (query, orderBy = latest) => ({ orderBy, take: query.limit, skip: query.offset });

export function searchRecords(user, deskId, query) {
  return prisma.$transaction(async (tx) => {
    const scope = await operationsScope(tx, user, deskId);
    const { q, kind } = query;
    const paging = orderPage(query);
    const [found, lost, pickedUp, people] = await Promise.all([
      (!kind || kind === "items") ? tx.foundItem.findMany({
        where: { AND: [scope.items, q ? itemMatch(q) : {}] }, select: items, ...paging,
      }) : [],
      (!kind || kind === "lost-requests") ? tx.lostRequest.findMany({
        where: { AND: [scope.losses, q ? lossMatch(q) : {}] }, select: losses, ...paging,
      }) : [],
      (!kind || kind === "handovers") ? tx.handover.findMany({
        where: { foundItem: scope.custody, handedOverAt: dateRange(query), OR: handoverSearch(q) },
        select: handovers, ...orderPage(query, receipts),
      }) : [],
      deskId && !kind ? tx.user.findMany({
        where: { AND: [relatedPeople(scope), q ? { name: contains(q) } : {}] },
        select: person, ...orderPage(query, [{ name: "asc" }, { id: "asc" }]),
      }) : [],
    ]);
    return { items: found.map(itemCard), "lost-requests": lost.map((row) => lossCard(row)), handovers: pickedUp.map(receiptCard), people };
  }, readOptions);
}

export function campusRecord(kind, id) {
  return prisma.$transaction(async (tx) => {
    if (kind === "items") {
      const row = await tx.foundItem.findUnique({ where: { id }, select: {
        ...items, description: true, verifiedAt: true, visibleUntil: true, locationNote: true,
        foundLocation: { select: { ...label, serviceDesks: {
          where: { removedAt: null, desk: { isActive: true } }, select: { desk: { select: label } },
        }, desks: { where: { isActive: true }, select: label } } },
      } });
      if (!row) throw missing();
      const { serviceDesks, desks, ...location } = row.foundLocation;
      const served = [...new Map([...desks, ...serviceDesks.map(({ desk }) => desk)].map((desk) => [desk.id, desk])).values()];
      return itemCard({ ...row, foundLocation: location, servedDesks: served });
    }
    if (kind === "lost-requests") {
      const row = await tx.lostRequest.findUnique({ where: { id }, select: {
        ...losses, description: true, filedAtDesk: { select: label },
        areas: { where: { removedAt: null }, select: { location: { select: label }, school: { select: label } } },
      } });
      if (!row) throw missing();
      return lossCard(row);
    }
    const row = await tx.handover.findUnique({ where: { id }, select: handovers });
    if (!row) throw missing();
    return receiptCard(row);
  }, readOptions);
}

export function deskHandover(user, deskId, id) {
  return prisma.$transaction(async (tx) => {
    const scope = await operationsScope(tx, user, deskId);
    const row = await tx.handover.findFirst({ where: { id, foundItem: scope.custody }, select: handovers });
    if (!row) throw missing();
    return receiptCard(row);
  }, readOptions);
}

export function deskPerson(user, deskId, id, query) {
  return prisma.$transaction(async (tx) => {
    const scope = await operationsScope(tx, user, deskId);
    const profile = await tx.user.findFirst({ where: { id, ...relatedPeople(scope) }, select: person });
    if (!profile) throw missing();
    const itemWhere = { AND: [scope.items, { finderId: id }] };
    const lossWhere = { AND: [scope.losses, { requesterId: id }] };
    const claimWhere = { reporterId: id, foundItem: scope.custody };
    const handoverWhere = { recipientId: id, foundItem: scope.custody };
    const paging = orderPage(query);
    const [found, lost, claimed, collected, flags, finds, requests, claimCount, collections] = await Promise.all([
      tx.foundItem.findMany({ where: itemWhere, select: items, ...paging }),
      tx.lostRequest.findMany({ where: lossWhere, select: losses, ...paging }),
      tx.claim.findMany({ where: claimWhere, select: claims, ...paging }),
      tx.handover.findMany({ where: handoverWhere, select: handovers, ...orderPage(query, receipts) }),
      tx.userFlag.findMany({ where: { userId: id, deskId }, ...paging }),
      tx.foundItem.count({ where: itemWhere }), tx.lostRequest.count({ where: lossWhere }),
      tx.claim.count({ where: claimWhere }), tx.handover.count({ where: handoverWhere }),
    ]);
    return {
      ...profile, counts: { finds, requests, claims: claimCount, collections }, flags,
      items: found.map(itemCard), "lost-requests": lost.map((row) => lossCard(row)),
      claims: claimed.map((row) => ({ ...row, foundItem: itemCard(row.foundItem) })), handovers: collected.map(receiptCard),
    };
  }, readOptions);
}

export function flagPerson(user, deskId, id, reason) {
  return change(async (tx) => {
    const scope = await operationsScope(tx, user, deskId, { write: true });
    if (!await tx.user.findFirst({ where: { id, ...relatedPeople(scope) }, select: { id: true } })) throw missing();
    const flag = await tx.userFlag.create({ data: { userId: id, deskId, authorId: user.id, reason } });
    await audit(tx, user, "desk.participant.flag", "USER_FLAG", flag.id, { participantId: id }, deskId);
    return flag;
  });
}

const ids = (rows) => rows.map(({ id }) => id);
async function auditWhere(tx, scope, deskId, query) {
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
  if (participantId) subjects.push(includes("Claim", claimed), includes("Handover", collected),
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
function auditCard(row, deskId) {
  return { ...row, details: deskId ? safeDeskDetails(row.details) : row.details };
}

export function readAudit(user, deskId, query) {
  return prisma.$transaction(async (tx) => {
    const scope = await operationsScope(tx, user, deskId);
    const where = await auditWhere(tx, scope, deskId, query);
    const rows = await tx.auditEvent.findMany({ where, ...orderPage(query) });
    return rows.map((row) => auditCard(row, deskId));
  }, readOptions);
}

const pending = (deskId) => ({ deskId, status: "PENDING_DESK" });
export function deskDashboard(user, deskId) {
  return prisma.$transaction(async (tx) => {
    const scope = await operationsScope(tx, user, deskId);
    const now = new Date();
    const { pendingWarningHours, pendingUrgentHours } = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    const settings = { pendingWarningHours, pendingUrgentHours };
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", dateStyle: "short" });
    const parts = Object.fromEntries(date.formatToParts(now).map(({ type, value }) => [type, value]));
    const today = new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00+05:00`);
    const held = { deskId, status: "HELD_AT_DESK" };
    const activeClaim = { status: "ACTIVE", foundItem: held };
    const queue = pending(deskId);
    const auditScope = await auditWhere(tx, scope, deskId, {});
    const [waiting, warning, urgent, preview, inventory, claimsByItem, newLosses, expiring, general, recent, daily] = await Promise.all([
      tx.foundItem.count({ where: queue }),
      tx.foundItem.count({ where: { ...queue, createdAt: ageFilter("WARNING", now, settings) } }),
      tx.foundItem.count({ where: { ...queue, createdAt: ageFilter("URGENT", now, settings) } }),
      tx.foundItem.findMany({ where: queue, select: items, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 5 }),
      tx.foundItem.count({ where: held }),
      tx.claim.groupBy({ by: ["foundItemId"], where: activeClaim, _count: { _all: true } }),
      tx.lostRequest.count({ where: { AND: [scope.losses, { createdAt: { gte: today, lte: now } }] } }),
      tx.foundItem.count({ where: { ...scope.items, status: { in: ["HELD_AT_DESK", "IN_PLACE"] },
        visibleUntil: { gt: now, lte: new Date(now.getTime() + 7 * DAY_MS) } } }),
      tx.foundItem.count({ where: { ...scope.items, categoryId: null, status: { in: ["PENDING_DESK", "HELD_AT_DESK", "IN_PLACE"] } } }),
      tx.auditEvent.findMany({ where: auditScope, take: 20, orderBy: latest }),
      tx.auditEvent.findMany({ where: { ...auditScope, createdAt: { gte: today, lte: now } }, select: { createdAt: true, action: true } }),
    ]);
    const hourly = Array(24).fill(0);
    const outcomes = {};
    for (const { createdAt, action } of daily) {
      hourly[Math.floor((createdAt - today) / 3_600_000)]++;
      outcomes[action] = (outcomes[action] ?? 0) + 1;
    }
    return {
      counts: { pending: waiting, warning, urgent, inventory, awaitingCollection: claimsByItem.length, newLosses, expiring, general,
        activeClaims: claimsByItem.reduce((total, row) => total + row._count._all, 0),
        contested: claimsByItem.filter((row) => row._count._all > 1).length },
      oldestPendingHours: preview.length ? (now - preview[0].createdAt) / 3_600_000 : null,
      pendingPreview: preview.map(itemCard), outcomes, hourly, recent: recent.map((row) => auditCard(row, deskId)),
    };
  }, readOptions);
}

function csvCell(value) {
  const cell = value instanceof Date ? value.toISOString() : String(value ?? "");
  const safe = /^[\s\p{Cc}\p{Cf}]*[=+@-]|^[\t\r\n]/u.test(cell) ? "'" + cell : cell;
  return '"' + safe.replaceAll('"', '""') + '"';
}
const csvLine = (cells) => cells.map(csvCell).join(",") + "\r\n";

export function exportRecords(user, deskId, query) {
  return change(async (tx) => {
    const { dataset } = query;
    if (!deskId && dataset !== "audit") throw invalid("Select audit for a campus-wide export.");
    const scope = await operationsScope(tx, user, deskId);
    const maxRows = 10_000;
    const paging = { take: maxRows + 1, orderBy: latest };
    let rows;
    let headers;
    let columns;
    if (dataset === "audit") {
      rows = await tx.auditEvent.findMany({ where: await auditWhere(tx, scope, deskId, query), ...paging });
      headers = ["Time", "Action", "Actor", "Subject type", "Subject", "Desk", "Details"];
      columns = (row) => [row.createdAt, row.action, row.actorId, row.subjectType, row.subjectId, row.deskId,
        JSON.stringify(auditCard(row, deskId).details)];
    } else if (dataset === "pending") {
      const settings = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
      const where = { ...pending(deskId), ...deskListFilters(query), AND: [{ createdAt: ageFilter(query.age, new Date(), settings) }] };
      rows = await tx.foundItem.findMany({ where, select: items, ...paging, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
      headers = ["Reference", "Reported", "Category", "Found location", "Status"];
      columns = (row) => [foundReference(row.referenceNumber), row.createdAt, row.category?.name, row.foundLocation.name, row.status];
    } else if (dataset === "handovers") {
      rows = await tx.handover.findMany({ where: {
        foundItem: { ...scope.custody, categoryId: query.categoryId === "general" ? null : query.categoryId },
        operatorId: query.operatorId, recipientId: query.recipientId, OR: handoverSearch(query.q),
        recipientName: query.recipient ? contains(query.recipient) : undefined, handedOverAt: dateRange(query),
      }, select: handovers, ...paging, orderBy: receipts });
      headers = ["Receipt", "Item", "Recipient", "Operator", "Collected", "Reversed"];
      columns = (row) => [row.id, foundReference(row.foundItem.referenceNumber), row.recipientName, row.operator.name, row.handedOverAt, row.reversedAt];
    } else {
      rows = await tx.lostRequest.findMany({ where: { AND: [scope.losses, {
        createdAt: dateRange(query), categoryId: query.categoryId === "general" ? undefined : query.categoryId,
      }] }, select: losses, ...paging });
      headers = ["Reference", "Reported", "Category", "Status", "Expires"];
      columns = (row) => [lossCard(row).referenceNumber, row.createdAt, row.category.name, lossCard(row).status, row.expiresAt];
    }
    if (rows.length > maxRows) throw invalid("Narrow the export filters to 10,000 rows or fewer.");
    await audit(tx, user, "audit.export", "EXPORT", deskId ?? user.id, { dataset, rows: rows.length }, deskId);
    return { headers, rows, columns };
  });
}

export async function sendCsv(req, res, datasetDesk) {
  const { headers, rows, columns } = await exportRecords(req.user, datasetDesk, req.validatedQuery);
  res.type("text/csv").attachment(`${req.validatedQuery.dataset}.csv`);
  res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.write(csvLine(headers));
  for (const row of rows) res.write(csvLine(columns(row)));
  res.end();
}
