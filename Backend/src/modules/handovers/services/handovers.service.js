import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import { requireDeskScope, servedDeskLocations } from "../../desks/data/desk-scope.js";
import { lostRequestDeskWhere } from "../../lost-requests/data/lost-request.scope.js";
import { lazyPrisma as defaultDb } from "../../../config/lazy-prisma.js";

export const HANDOVER_TRANSITIONS = Object.freeze({
  COMPLETE: Object.freeze({ from: ["HELD_AT_DESK"], to: "COLLECTED" }),
  REVERSE: Object.freeze({ from: ["COLLECTED"], to: "HELD_AT_DESK" }),
});
const baseSelect = { id: true, foundItemId: true, claimId: true, operatorId: true, recipientId: true, participantType: true,
  recipientName: true, recipientIdType: true, recipientIdNumber: true, handedOverAt: true, reversedAt: true, note: true,
  decisionSnapshot: true, replacesHandoverId: true, foundItem: { select: { id: true, referenceNumber: true, status: true,
    version: true, deskId: true, categoryId: true, category: { select: { id: true, name: true } }, desk: { select: { id: true, name: true } } } },
  operator: { select: { id: true, name: true } }, recipient: { select: { id: true, name: true } } };
function fail(status, code, message) { throw new AppError(status, code, message); }
function serialize(row, list = false) {
  return { id: row.id, foundItemId: row.foundItemId, claimId: row.claimId, operator: row.operator,
    recipient: row.recipient ? { id: row.recipient.id, name: row.recipient.name } : { name: row.recipientName,
      participantType: row.participantType, ...(row.recipientIdType ? { idType: list ? undefined : row.recipientIdType } : {}),
      ...(row.recipientIdNumber ? { idNumber: list ? `••••${row.recipientIdNumber.slice(-4)}` : row.recipientIdNumber } : {}) },
    handedOverAt: row.handedOverAt, reversedAt: row.reversedAt, note: row.note, decisionSnapshot: row.decisionSnapshot,
    replacesHandoverId: row.replacesHandoverId, item: row.foundItem ? { id: row.foundItem.id, referenceNumber: row.foundItem.referenceNumber,
      status: row.foundItem.status, version: row.foundItem.version, category: row.foundItem.category, desk: row.foundItem.desk } : null };
}
export function createHandoversService({ db = defaultDb, now = () => new Date() } = {}) {
  async function scope(tx, user, deskId, { write = false } = {}) {
    if (user.role === "SUPER_ADMIN" && !deskId) return;
    await requireDeskScope(tx, user, deskId, { write });
  }
  async function lockItem(tx, id) {
    const rows = await tx.$queryRaw`SELECT id FROM campus."FoundItem" WHERE id = ${id}::uuid FOR UPDATE`;
    if (!rows.length) fail(404, "NOT_FOUND", "Handover item was not found.");
  }
  async function itemAtDesk(tx, id, deskId = null) {
    const item = await tx.foundItem.findUnique({ where: { id }, select: { id: true, status: true, version: true, deskId: true, categoryId: true, finderId: true } });
    if (!item || (deskId && item.deskId !== deskId)) fail(404, "NOT_FOUND", "Handover item was not found.");
    return item;
  }
  async function recipientRecord(tx, input) {
    if (!input.recipientId) return { recipientId: null, participantType: input.participantType, recipientName: input.recipientName,
      recipientIdType: input.recipientIdType, recipientIdNumber: input.recipientIdNumber };
    const person = await tx.user.findUnique({ where: { id: input.recipientId }, select: { id: true, name: true, role: true, status: true } });
    if (!person || person.role !== "REPORTER" || person.status === "DISABLED") fail(422, "INVALID_RECIPIENT", "Select an available reporter account.");
    return { recipientId: person.id, collectorStatus: person.status, participantType: null, recipientName: person.name, recipientIdType: null, recipientIdNumber: null };
  }
  async function complete(tx, user, item, input, { replacesHandoverId = null } = {}) {
    if (item.status !== HANDOVER_TRANSITIONS.COMPLETE.from[0]) fail(409, "INVALID_TRANSITION", "Only held items can be handed over.");
    const duplicate = await tx.handover.findFirst({ where: { foundItemId: item.id, reversedAt: null }, select: { id: true } });
    if (duplicate) fail(409, "HANDOVER_ALREADY_COMPLETED", "This item already has a current handover.");
    const { collectorStatus, ...recipient } = await recipientRecord(tx, input);
    const claims = await tx.claim.findMany({ where: { foundItemId: item.id, status: "ACTIVE" }, select: { id: true, reporterId: true, status: true } });
    const winning = recipient.recipientId ? claims.find((claim) => claim.reporterId === recipient.recipientId) ?? null : null;
    let lost = null;
    if (input.closeLostRequestId) {
      if (!recipient.recipientId) fail(422, "INVALID_LOST_REQUEST", "A lost request can only be closed for a linked collector.");
      lost = await tx.lostRequest.findUnique({ where: { id: input.closeLostRequestId }, select: { id: true, requesterId: true, categoryId: true, status: true, expiresAt: true, updatedAt: true } });
      if (!lost || lost.requesterId !== recipient.recipientId || lost.categoryId !== item.categoryId || lost.status !== "OPEN" || lost.expiresAt <= now()) fail(404, "INVALID_LOST_REQUEST", "The selected lost request is unavailable for this collector.");
      const desk = await tx.desk.findUnique({ where: { id: item.deskId }, select: { id: true, locationId: true, schoolId: true } });
      const where = lostRequestDeskWhere(item.deskId, await servedDeskLocations(tx, desk));
      const inScope = await tx.lostRequest.findFirst({ where: { id: lost.id, ...where }, select: { id: true } });
      if (!inScope) fail(404, "INVALID_LOST_REQUEST", "The selected lost request is unavailable for this collector.");
    }
    const collectorFlag = recipient.recipientId ? await tx.userFlag.findFirst({ where: { userId: recipient.recipientId, deskId: item.deskId, resolvedAt: null }, select: { id: true } }) : null;
    const decisionSnapshot = { hadActiveClaim: claims.length > 0, otherActiveClaimCount: claims.length - (winning ? 1 : 0),
      activeClaimIds: claims.map((claim) => claim.id), claimBeforeStates: claims.map(({ id, status }) => ({ id, status })),
      lostRequestBefore: lost ? { id: lost.id, status: lost.status, updatedAt: lost.updatedAt.toISOString() } : null,
      finderIsCollector: Boolean(item.finderId && item.finderId === recipient.recipientId),
      collectorRestricted: collectorStatus === "RESTRICTED", collectorHasActiveFlag: Boolean(collectorFlag) };
    const receipt = await tx.handover.create({ data: { foundItemId: item.id, claimId: winning?.id ?? null, operatorId: user.id,
      ...recipient, handedOverAt: now(), note: input.note ?? null, decisionSnapshot, replacesHandoverId }, select: { id: true } });
    await tx.foundItem.update({ where: { id: item.id }, data: { status: HANDOVER_TRANSITIONS.COMPLETE.to, version: { increment: 1 } } });
    for (const claim of claims) await tx.claim.update({ where: { id: claim.id }, data: { status: claim.id === winning?.id ? "FULFILLED" : "CLOSED" } });
    if (lost) {
      const closed = await tx.lostRequest.update({ where: { id: lost.id }, data: { status: "CLOSED_COLLECTED", updatedAt: now() }, select: { updatedAt: true } });
      await tx.auditEvent.create({ data: { actorId: user.id, actorRole: user.role, deskId: item.deskId,
        subjectType: "LOST_REQUEST", subjectId: lost.id, action: "lost_request.close_collected",
        details: { from: lost.status, to: "CLOSED_COLLECTED", handoverId: receipt.id },
      } });
      decisionSnapshot.lostRequestAfterUpdatedAt = closed.updatedAt.toISOString();
      await tx.handover.update({ where: { id: receipt.id }, data: { decisionSnapshot } });
    }
    // Claim status updates enqueue inbox notices through the claim_outcome trigger.
    await tx.auditEvent.create({ data: { actorId: user.id, actorRole: user.role, deskId: item.deskId, action: "HANDOVER_COMPLETED",
      subjectType: "HANDOVER", subjectId: receipt.id, details: { foundItemId: item.id, recipientId: recipient.recipientId,
        claimId: winning?.id ?? null, closedClaimIds: claims.filter((claim) => claim.id !== winning?.id).map((claim) => claim.id),
        lostRequestId: lost?.id ?? null, version: item.version + 1, replacesHandoverId } } });
    const row = await tx.handover.findUnique({ where: { id: receipt.id }, select: baseSelect });
    return serialize({ ...row, foundItem: { ...row.foundItem, status: "COLLECTED", version: item.version + 1 } });
  }
  async function create(user, deskId, input, key) {
    const route = `POST:/desks/${deskId}/handovers`;
    const result = await runSerializableCommand(db, async (tx) => {
      await scope(tx, user, deskId, { write: true }); const replay = await replayCommand(tx, user.id, route, key, input); if (replay) return replay;
      await lockItem(tx, input.itemId); const item = await itemAtDesk(tx, input.itemId, deskId);
      if (item.version !== input.expectedVersion) fail(409, "STALE_VERSION", "The item has changed; reload and try again.");
      const response = await complete(tx, user, item, input); await saveCommand(tx, user.id, route, key, input, response, 201); return response;
    }); return result;
  }
  async function preview(user, deskId, input) {
    return db.$transaction(async (tx) => {
      await scope(tx, user, deskId);
      const item = await itemAtDesk(tx, input.itemId, deskId);
      if (item.status !== "HELD_AT_DESK") fail(409, "INVALID_TRANSITION", "Only held items can be handed over.");
      const recipient = await recipientRecord(tx, input);
      const claims = await tx.claim.findMany({ where: { foundItemId: item.id, status: "ACTIVE" },
        select: { id: true, reporterId: true, proof: true, createdAt: true, reporter: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" } });
      let losses = [];
      if (recipient.recipientId) {
        const desk = await tx.desk.findUnique({ where: { id: item.deskId }, select: { id: true, locationId: true, schoolId: true } });
        const where = lostRequestDeskWhere(item.deskId, await servedDeskLocations(tx, desk));
        losses = await tx.lostRequest.findMany({ where: { requesterId: recipient.recipientId, categoryId: item.categoryId,
          status: "OPEN", expiresAt: { gt: now() }, ...where }, select: { id: true, referenceNumber: true, proofDetail: true, expiresAt: true } });
      }
      const flag = recipient.recipientId ? await tx.userFlag.findFirst({ where: { userId: recipient.recipientId, deskId: item.deskId, resolvedAt: null }, select: { id: true } }) : null;
      const ownClaim = recipient.recipientId ? claims.find((claim) => claim.reporterId === recipient.recipientId) ?? null : null;
      return { data: { item: { id: item.id, status: item.status, version: item.version }, collector: { id: recipient.recipientId,
        name: recipient.recipientName, restricted: recipient.collectorStatus === "RESTRICTED", hasActiveFlag: Boolean(flag) },
      hadClaim: Boolean(ownClaim), collectorClaimId: ownClaim?.id ?? null, otherActiveClaimCount: claims.length - (ownClaim ? 1 : 0),
      activeClaims: claims.map((claim) => ({ id: claim.id, claimant: claim.reporter, proof: claim.proof, createdAt: claim.createdAt })),
      finderIsCollector: Boolean(item.finderId && item.finderId === recipient.recipientId), compatibleOpenLostRequests: losses } };
    });
  }
  async function restore(tx, user, handover, item, reason) {
    if (item.status !== "COLLECTED" || handover.reversedAt) fail(409, "INVALID_TRANSITION", "Only the current handover can be reversed.");
    const active = await tx.handover.findFirst({ where: { foundItemId: item.id, reversedAt: null }, select: { id: true } });
    if (!active || active.id !== handover.id) fail(409, "INVALID_TRANSITION", "Only the current handover can be reversed.");
    const snapshot = handover.decisionSnapshot ?? {};
    for (const prior of snapshot.claimBeforeStates ?? []) await tx.claim.update({ where: { id: prior.id }, data: { status: prior.status } });
    let restoredLostRequestId = null;
    if (snapshot.lostRequestBefore) {
      const current = await tx.lostRequest.findUnique({ where: { id: snapshot.lostRequestBefore.id }, select: { status: true, updatedAt: true } });
      const closureStillAttributed = current?.status === "CLOSED_COLLECTED" && snapshot.lostRequestAfterUpdatedAt
        && current.updatedAt?.getTime() === new Date(snapshot.lostRequestAfterUpdatedAt).getTime();
      if (closureStillAttributed) {
        restoredLostRequestId = snapshot.lostRequestBefore.id;
        await tx.lostRequest.update({ where: { id: restoredLostRequestId }, data: { status: snapshot.lostRequestBefore.status, updatedAt: now() } });
        await tx.auditEvent.create({ data: { actorId: user.id, actorRole: user.role, deskId: item.deskId,
          subjectType: "LOST_REQUEST", subjectId: restoredLostRequestId, action: "lost_request.pickup_reversed",
          details: { from: "CLOSED_COLLECTED", to: snapshot.lostRequestBefore.status, handoverId: handover.id },
        } });
      }
    }
    await tx.foundItem.update({ where: { id: item.id }, data: { status: "HELD_AT_DESK", version: { increment: 1 } } });
    await tx.handover.update({ where: { id: handover.id }, data: { reversedAt: now() } });
    if (handover.recipientId) {
      const account = await tx.user.findFirst({ where: { id: handover.recipientId, status: { not: "DISABLED" },
        emailVerifiedAt: { not: null } }, select: { id: true } });
      if (account) await tx.inboxEntry.create({ data: {
        userId: account.id, type: "HANDOVER_CORRECTED", sourceKey: `handover.reversed:${handover.id}`,
        target: { foundItemId: item.id },
      } });
    }
    await tx.auditEvent.create({ data: { actorId: user.id, actorRole: user.role, deskId: item.deskId, action: "HANDOVER_REVERSED",
      subjectType: "HANDOVER", subjectId: handover.id, details: { foundItemId: item.id, reason, version: item.version + 1,
        restoredClaimIds: (snapshot.claimBeforeStates ?? []).map((claim) => claim.id), restoredLostRequestId } } });
  }
  async function reverse(user, deskId, id, input, key) {
    const route = `POST:/desks/${deskId}/handovers/${id}/reverse`;
    return runSerializableCommand(db, async (tx) => {
      await scope(tx, user, deskId, { write: true }); const replay = await replayCommand(tx, user.id, route, key, input); if (replay) return replay;
      const handover = await tx.handover.findUnique({ where: { id }, select: { ...baseSelect, decisionSnapshot: true } });
      if (!handover || handover.foundItem.deskId !== deskId) fail(404, "NOT_FOUND", "Handover was not found.");
      await lockItem(tx, handover.foundItemId); const item = await itemAtDesk(tx, handover.foundItemId, deskId);
      if (item.version !== input.expectedVersion) fail(409, "STALE_VERSION", "The item has changed; reload and try again.");
      await restore(tx, user, handover, item, input.reason);
      const response = { id, foundItemId: item.id, reversedAt: now(), reason: input.reason, item: { id: item.id, status: "HELD_AT_DESK", version: item.version + 1 } };
      await saveCommand(tx, user.id, route, key, input, response); return response;
    });
  }
  async function correct(user, deskId, id, input, key) {
    const route = `PATCH:/desks/${deskId}/handovers/${id}`;
    return runSerializableCommand(db, async (tx) => {
      await scope(tx, user, deskId, { write: true }); const replay = await replayCommand(tx, user.id, route, key, input); if (replay) return replay;
      const handover = await tx.handover.findUnique({ where: { id }, select: { ...baseSelect, decisionSnapshot: true } });
      if (!handover || handover.foundItem.deskId !== deskId) fail(404, "NOT_FOUND", "Handover was not found.");
      await lockItem(tx, handover.foundItemId); const item = await itemAtDesk(tx, handover.foundItemId, deskId);
      if (item.version !== input.expectedVersion) fail(409, "STALE_VERSION", "The item has changed; reload and try again.");
      await restore(tx, user, handover, item, input.reason);
      const replacement = await complete(tx, user, { ...item, status: "HELD_AT_DESK", version: item.version + 1 }, { ...input, note: handover.note }, { replacesHandoverId: id });
      await tx.auditEvent.create({ data: { actorId: user.id, actorRole: user.role, deskId, action: "HANDOVER_CORRECTED", subjectType: "HANDOVER",
        subjectId: replacement.id, details: { replacesHandoverId: id, foundItemId: item.id, reason: input.reason, version: item.version + 2 } } });
      await saveCommand(tx, user.id, route, key, input, replacement); return replacement;
    });
  }
  async function list(user, deskId, query) {
    await db.$transaction((tx) => scope(tx, user, deskId));
    const where = { ...(deskId ? { foundItem: { deskId } } : {}), ...(query.operatorId ? { operatorId: query.operatorId } : {}),
      ...(query.recipientId ? { recipientId: query.recipientId } : {}), ...(query.itemId ? { foundItemId: query.itemId } : {}),
      ...(query.categoryId ? { foundItem: { ...(deskId ? { deskId } : {}), categoryId: query.categoryId } } : {}),
      ...(query.status === "CURRENT" ? { reversedAt: null } : query.status === "REVERSED" ? { reversedAt: { not: null } } : {}),
      ...(query.from || query.to ? { handedOverAt: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } } : {}),
      ...(query.q ? { OR: [{ recipientName: { contains: query.q, mode: "insensitive" } }, { foundItem: { physicalTag: { contains: query.q, mode: "insensitive" } } }] } : {}) };
    const [rows, total] = await Promise.all([db.handover.findMany({ where, select: baseSelect,
      orderBy: [{ [query.sort]: query.direction }, { id: query.direction }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }), db.handover.count({ where })]);
    return { data: rows.map((row) => serialize(row, true)), pageInfo: { page: query.page, pageSize: query.pageSize, total,
      pages: Math.ceil(total / query.pageSize), nextPage: query.page * query.pageSize < total ? query.page + 1 : null } };
  }
  async function get(user, deskId, id) {
    await db.$transaction((tx) => scope(tx, user, deskId));
    const row = await db.handover.findFirst({ where: { id, ...(deskId ? { foundItem: { deskId } } : {}) }, select: baseSelect });
    if (!row) fail(404, "NOT_FOUND", "Handover was not found."); return serialize(row);
  }
  return { create, preview, reverse, correct, list, get };
}
export const handoversService = createHandoversService();
