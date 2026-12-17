import { z } from "zod";
import { AppError } from "../../middleware/errors.js";
import { foundReference } from "../found-items/found-item.data.js";
import { catalogueCard, catalogueSelect, visibleItemWhere } from "../matching/catalogue.js";
import { eligibleItems, matchLossSelect, openLossWhere } from "../matching/matches.js";
import { inboxCard, inboxSelect } from "../notifications/inbox.js";

const lossReference = (number) => `LR-${String(number).padStart(5, "0")}`;
const time = z.string().datetime({ offset: true }).transform((value) => new Date(value));
const kinds = z.enum(["CLAIM", "FIND", "LOSS"]);
const cursorValue = z.tuple([time, z.string().uuid(), kinds]);
export const pageFields = {
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/).optional(),
};
const lossStates = ["OPEN", "CLOSED_FOUND", "CLOSED_COLLECTED", "CLOSED_NOT_NEEDED", "EXPIRED"];
const findStates = ["IN_PLACE", "GONE", "PENDING_DESK", "HELD_AT_DESK", "NOT_FOUND_AT_DESK", "COLLECTED", "WITHDRAWN"];
const claimStates = ["ACTIVE", "WITHDRAWN", "FULFILLED", "CLOSED"];

export const activityQuery = z.object({
  ...pageFields,
  reference: z.string().trim().regex(/^(?:LR|FR)-?\d{1,10}$/i).transform((value) => {
    const number = Number(value.slice(2).replace(/^-/, ""));
    return { prefix: value.slice(0, 2).toUpperCase(), number: number > 0 && number <= 2_147_483_647 ? number : -1 };
  }).optional(),
  from: time.optional(),
  to: time.optional(),
  type: kinds.optional(),
  status: z.enum([...new Set([...lossStates, ...findStates, ...claimStates])]).optional(),
}).strict().refine(({ from, to }) => !from || !to || from <= to, { path: ["from"], message: "from must be no later than to." });

const baseSelect = { id: true, status: true, createdAt: true };
const reportSelect = {
  ...baseSelect,
  referenceNumber: true,
  category: { select: { id: true, name: true, icon: true } },
};
const orderBy = [{ createdAt: "desc" }, { id: "desc" }];
const categoryLabel = (category) => category?.name ?? "General";
const readOptions = { isolationLevel: "RepeatableRead" };
const activeFind = (now) => ({ status: { in: ["IN_PLACE", "PENDING_DESK", "HELD_AT_DESK"] }, visibleUntil: { gt: now } });

function activityCursor(value) {
  if (!value) return [];
  try {
    return cursorValue.parse(JSON.parse(Buffer.from(value, "base64url")));
  } catch {
    throw new AppError(422, "INVALID_CURSOR", "Use a cursor returned by the activity list.");
  }
}

function lossStatus(row, now) {
  return row.status === "OPEN" && row.expiresAt <= now ? "EXPIRED" : row.status;
}

const sources = {
  LOSS: {
    model: "lostRequest", owner: "requesterId", prefix: "LR", states: lossStates,
    select: { ...reportSelect, expiresAt: true },
    ref: (referenceNumber) => ({ referenceNumber }),
    card: (row, now) => ({
      referenceNumber: lossReference(row.referenceNumber), status: lossStatus(row, now),
      title: categoryLabel(row.category), expiresAt: row.expiresAt, destination: `/lost-requests/${row.id}`,
    }),
  },
  FIND: {
    model: "foundItem", owner: "finderId", prefix: "FR", states: findStates,
    select: reportSelect,
    ref: (referenceNumber) => ({ referenceNumber }),
    card: (row) => ({
      referenceNumber: foundReference(row.referenceNumber), title: categoryLabel(row.category),
      destination: `/me/found-items/${row.id}`,
    }),
  },
  CLAIM: {
    model: "claim", owner: "reporterId", prefix: "FR", states: claimStates,
    select: { ...baseSelect, foundItem: { select: { id: true, referenceNumber: true, category: reportSelect.category } } },
    ref: (referenceNumber) => ({ foundItem: { referenceNumber } }),
    card: (row) => ({
      foundItemId: row.foundItem.id, referenceNumber: foundReference(row.foundItem.referenceNumber),
      title: categoryLabel(row.foundItem.category), destination: `/claims/${row.id}`,
    }),
  },
};

async function activitySource(tx, type, source, userId, query, anchor, now) {
  if ((query.type && query.type !== type) || (query.reference && query.reference.prefix !== source.prefix)
    || (query.status && !source.states.includes(query.status))) return { rows: [], total: 0 };
  const [at, id, anchorType] = anchor;
  const where = {
    [source.owner]: userId,
    createdAt: { gte: query.from, lte: query.to },
    ...(query.reference ? source.ref(query.reference.number) : {}),
    ...(type === "LOSS" && query.status === "OPEN" ? { expiresAt: { gt: now } } : {}),
    ...(type === "LOSS" && query.status === "EXPIRED" ? { OR: [
      { status: "EXPIRED" }, { status: "OPEN", expiresAt: { lte: now } },
    ] } : { status: query.status }),
  };
  const [rows, total] = await Promise.all([
    tx[source.model].findMany({
      where: { AND: [where, ...(at ? [{ OR: [
        { createdAt: { lt: at } }, { createdAt: at, id: { [type > anchorType ? "lte" : "lt"]: id } },
      ] }] : [])] },
      select: source.select, orderBy, take: query.pageSize + 1,
    }),
    tx[source.model].count({ where }),
  ]);
  return { total, rows: rows.map((row) => ({
    id: row.id, createdAt: row.createdAt, status: row.status, type, ...source.card(row, now),
  })) };
}

export async function getActivity(db, userId, query, now) {
  const anchor = activityCursor(query.cursor);
  return db.$transaction(async (tx) => {
    const results = await Promise.all(Object.entries(sources).map(([type, source]) =>
      activitySource(tx, type, source, userId, query, anchor, now)));
    const rows = results.flatMap(({ rows }) => rows);
    rows.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id) || a.type.localeCompare(b.type));
    const last = rows[query.pageSize - 1];
    return {
      data: rows.slice(0, query.pageSize),
      pageInfo: {
        total: results.reduce((total, result) => total + result.total, 0),
        nextCursor: rows.length > query.pageSize
          ? Buffer.from(JSON.stringify([last.createdAt, last.id, last.type])).toString("base64url") : null,
      },
    };
  }, readOptions);
}

export async function getDashboard(db, userId, now) {
  return db.$transaction(async (tx) => {
    const open = { requesterId: userId, ...openLossWhere(now) };
    const active = { finderId: userId, ...activeFind(now) };
    const visible = visibleItemWhere(now);
    const [openLosses, activeFinds, activeClaims, collectedItems, requests, inbox, attention, latest, verified] = await Promise.all([
      tx.lostRequest.count({ where: open }),
      tx.foundItem.count({ where: active }),
      tx.claim.count({ where: { reporterId: userId, status: "ACTIVE" } }),
      tx.handover.count({ where: { recipientId: userId, reversedAt: null } }),
      tx.lostRequest.findMany({ where: open, select: { ...matchLossSelect, ...reportSelect }, orderBy, take: 3 }),
      tx.inboxEntry.findMany({ where: { userId, readAt: null }, select: inboxSelect, orderBy, take: 5 }),
      tx.foundItem.findMany({
        where: { finderId: userId, status: { in: ["PENDING_DESK", "NOT_FOUND_AT_DESK"] } },
        select: reportSelect, orderBy, take: 5,
      }),
      tx.foundItem.findMany({ where: visible, select: catalogueSelect, orderBy: [{ foundAt: "desc" }, { id: "desc" }], take: 6 }),
      tx.foundItem.findMany({
        where: { ...visible, status: "HELD_AT_DESK" }, select: catalogueSelect,
        orderBy: [{ foundAt: "desc" }, { id: "desc" }], take: 6,
      }),
    ]);
    const openRequests = await Promise.all(requests.map(async (row) => ({
      id: row.id, category: row.category, referenceNumber: lossReference(row.referenceNumber), expiresAt: row.expiresAt,
      matchCount: (await eligibleItems(tx, row, now)).length,
      matchesLink: `/lost-requests/${row.id}/matches`,
    })));
    return {
      counts: { openLosses, activeFinds, activeClaims, collectedItems },
      openRequests,
      unreadNotices: inbox.map(inboxCard),
      reportsNeedingAttention: attention.map((row) => ({ id: row.id, status: row.status, ...sources.FIND.card(row) })),
      latestFinds: latest.map(catalogueCard),
      verifiedFinds: verified.map(catalogueCard),
    };
  }, readOptions);
}

export async function getPublicSummary(db, now) {
  const zone = "Asia/Karachi";
  const [row] = await db.$queryRaw`
    WITH period AS (
      SELECT date_trunc('month', ${now}::timestamptz AT TIME ZONE ${zone}) AS start
    )
    SELECT to_char(period.start, 'YYYY-MM') AS month, (
      SELECT count(*) FROM campus."Handover"
      WHERE "reversedAt" IS NULL
        AND "handedOverAt" >= (period.start AT TIME ZONE ${zone})
        AND "handedOverAt" < ((period.start + interval '1 month') AT TIME ZONE ${zone})
        AND "handedOverAt" <= ${now}
    ) AS count
    FROM period`;
  return { completedReturns: Number(row.count), month: row.month, timeZone: zone };
}
