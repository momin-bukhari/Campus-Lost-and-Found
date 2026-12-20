import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import { lazyPrisma as defaultDb } from "../../../config/lazy-prisma.js";

export const CLAIM_TRANSITIONS = Object.freeze({ WITHDRAW: Object.freeze({ from: "ACTIVE", to: "WITHDRAWN" }) });
const baseSelect = { id: true, foundItemId: true, reporterId: true, proof: true, status: true, createdAt: true,
  foundItem: { select: { id: true, status: true, deskId: true, visibleUntil: true, createdAt: true, updatedAt: true, category: { select: { id: true, name: true } }, desk: { select: { id: true, name: true } } } },
  reporter: { select: { id: true, name: true } } };
export function serializeClaim(row, staff = false) {
  const out = { id: row.id, foundItemId: row.foundItemId, status: row.status, proof: row.proof, createdAt: row.createdAt,
    foundItem: row.foundItem ? { id: row.foundItem.id, status: row.foundItem.status, category: row.foundItem.category ?? null,
      desk: row.foundItem.desk ? { id: row.foundItem.desk.id, name: row.foundItem.desk.name } : null } : null };
  if (staff) out.claimant = row.reporter ? { id: row.reporter.id, name: row.reporter.name } : null;
  return out;
}
function fail(status, code, message) { throw new AppError(status, code, message); }
function deskFilter(user, deskId) { return user.role === "SUPER_ADMIN" && !deskId ? {} : { foundItem: { deskId: deskId ?? { not: null } } }; }
export function createClaimsService({ db = defaultDb, now = () => new Date() } = {}) {
  async function deskAccess(tx, user, deskId) {
    if (user.role === "SUPER_ADMIN" && !deskId) return;
    if (!deskId) fail(404, "NOT_FOUND", "Claim was not found.");
    const desk = await tx.desk.findUnique({ where: { id: deskId }, select: { id: true, isActive: true } });
    if (!desk || (!desk.isActive && user.role !== "SUPER_ADMIN")) fail(404, "NOT_FOUND", "Claim was not found.");
    if (user.role === "DESK_OPERATOR") {
      const a = await tx.deskAssignment.findUnique({ where: { deskId_userId: { deskId, userId: user.id } }, select: { removedAt: true } });
      if (!a || a.removedAt) fail(404, "NOT_FOUND", "Claim was not found.");
    }
  }
  async function create(user, itemId, input, key) {
    const route = `/items/${itemId}/claims`;
    const result = await runSerializableCommand(db, async (tx) => {
      const cached = await replayCommand(tx, user.id, route, key, input); if (cached) return { cached };
      await tx.$queryRaw`SELECT id FROM campus."FoundItem" WHERE id = ${itemId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM campus."User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      const item = await tx.foundItem.findUnique({ where: { id: itemId }, select: { id: true, status: true, deskId: true, visibleUntil: true } });
      if (!item || item.status !== "HELD_AT_DESK" || !item.deskId || item.visibleUntil <= now()) fail(404, "NOT_FOUND", "This item is no longer available to claim.");
      const duplicate = await tx.claim.findFirst({ where: { reporterId: user.id, foundItemId: itemId, status: "ACTIVE" }, select: { id: true } });
      if (duplicate) fail(409, "DUPLICATE_ACTIVE_CLAIM", "You already have an active claim on this item.");
      const count = await tx.claim.count({ where: { reporterId: user.id, status: "ACTIVE" } });
      const { maxActiveClaims } = await tx.campusSettings.findUnique({ where: { id: 1 } });
      if (count >= maxActiveClaims) fail(409, "ACTIVE_CLAIM_LIMIT", `A reporter may have at most ${maxActiveClaims} active claims.`);
      const row = await tx.claim.create({ data: { foundItemId: itemId, reporterId: user.id, proof: input.proof, status: "ACTIVE" }, select: baseSelect });
      await tx.foundItem.update({ where: { id: itemId }, data: { version: { increment: 1 } } });
      await tx.auditEvent.create({ data: { actorId: user.id, actorRole: user.role, action: "CLAIM_SUBMITTED", subjectType: "Claim", subjectId: row.id, details: { foundItemId: itemId }, deskId: item.deskId } });
      const response = serializeClaim(row);
      await saveCommand(tx, user.id, route, key, input, response, 201); return { response };
    }); return result.cached ?? result.response;
  }
  async function list(user, query, deskId = null) {
    const isReporter = user.role === "REPORTER";
    if (!isReporter) await db.$transaction((tx) => deskAccess(tx, user, deskId));
    const where = {
      ...(isReporter ? { reporterId: user.id } : deskFilter(user, deskId)),
      ...(query.status ? { status: query.status } : {}),
      ...(query.foundItemId ? { foundItemId: query.foundItemId } : {}),
      ...(query.reporterId && !isReporter ? { reporterId: query.reporterId } : {}),
      ...(query.q ? { OR: [
        { proof: { contains: query.q, mode: "insensitive" } },
        { reporter: { name: { contains: query.q, mode: "insensitive" } } },
      ] } : {}),
    };
    const rows = await db.claim.findMany({ where, select: baseSelect, orderBy: [{ [query.sort]: query.direction }, { id: query.direction }], skip: (query.page - 1) * query.pageSize, take: query.pageSize });
    const total = await db.claim.count({ where });
    return { data: rows.map((r) => serializeClaim(r, !isReporter)), pageInfo: { page: query.page, pageSize: query.pageSize, total, pages: Math.ceil(total / query.pageSize), nextPage: query.page * query.pageSize < total ? query.page + 1 : null } };
  }
  async function get(user, id, deskId = null) {
    if (user.role !== "REPORTER") await db.$transaction((tx) => deskAccess(tx, user, deskId));
    const row = await db.claim.findFirst({ where: { id, ...(user.role === "REPORTER" ? { reporterId: user.id } : deskFilter(user, deskId)) }, select: baseSelect });
    if (!row) fail(404, "NOT_FOUND", "Claim was not found."); return serializeClaim(row, user.role !== "REPORTER");
  }
  async function withdraw(user, id, input, key) {
    const route = `/claims/${id}/withdraw`;
    const result = await runSerializableCommand(db, async (tx) => {
      const cached = await replayCommand(tx, user.id, route, key, input); if (cached) return { cached };
      const row = await tx.claim.findFirst({ where: { id, reporterId: user.id }, select: baseSelect });
      if (!row) fail(404, "NOT_FOUND", "Claim was not found.");
      await tx.$queryRaw`SELECT id FROM campus."FoundItem" WHERE id = ${row.foundItemId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM campus."User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      if (row.createdAt.getTime() !== input.expectedUpdatedAt.getTime()) fail(409, "STALE_CLAIM", "The claim has changed; reload and try again.");
      if (!CLAIM_TRANSITIONS.WITHDRAW.from.includes(row.status)) fail(409, "INVALID_STATUS_TRANSITION", "Only an active claim can be withdrawn.");
      const updated = await tx.claim.update({ where: { id }, data: { status: CLAIM_TRANSITIONS.WITHDRAW.to }, select: baseSelect });
      await tx.foundItem.update({ where: { id: row.foundItemId }, data: { version: { increment: 1 } } });
      await tx.auditEvent.create({ data: { actorId: user.id, actorRole: user.role, action: "CLAIM_WITHDRAWN", subjectType: "Claim", subjectId: id, details: { foundItemId: row.foundItemId }, deskId: row.foundItem?.deskId ?? null } });
      const response = serializeClaim(updated); await saveCommand(tx, user.id, route, key, input, response); return { response };
    }); return result.cached ?? result.response;
  }
  return { create, list, get, withdraw };
}
export const claimsService = createClaimsService();
