import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import { similarOpenLoss } from "./lost-request-duplicates.js";
import { requireDeskScope } from "../../desks/data/desk-scope.js";
import { includeRequest } from "../data/lost-request-select.js";
import { invalidReference } from "./lost-request-errors.js";
import { toPublicLostRequest } from "./lost-request-presenter.js";
import { replaceLostRequestPhotos } from "./lost-request.photos.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const getSettings = (tx) => tx.campusSettings.findUnique({ where: { id: 1 } });

export const LOST_REQUEST_TRANSITIONS = Object.freeze({
  EDIT: Object.freeze({ from: ["OPEN"], to: "OPEN" }),
  CLOSE_FOUND: Object.freeze({ from: ["OPEN"], to: "CLOSED_FOUND" }),
  CLOSE_NOT_NEEDED: Object.freeze({ from: ["OPEN"], to: "CLOSED_NOT_NEEDED" }),
  EXTEND: Object.freeze({ from: ["OPEN"], to: "OPEN" }),
  REOPEN: Object.freeze({ from: ["EXPIRED", "CLOSED_NOT_NEEDED"], to: "OPEN" }),
});

function assertFutureOrNow(date, field, current = new Date()) {
  if (date && date > current) {
    throw new AppError(422, "VALIDATION_ERROR", "Request validation failed.", [{ path: field, message: "Must not be in the future." }]);
  }
}

function assertUniqueAreas(areas) {
  const keys = areas.map(({ schoolId, locationId }) => schoolId ? `school:${schoolId}` : `location:${locationId}`);
  if (new Set(keys).size !== keys.length) invalidReference("areas", "Duplicate areas are not allowed.");
}

function audit(tx, { actorId, action, requestId, details }) {
  return tx.auditEvent.create({
    data: { actorId, action, subjectType: "LOST_REQUEST", subjectId: requestId, details },
  });
}

export function createLostRequestCommands({ db, now }) {
  async function validateReferences(tx, { categoryId, areas, approximateLoss }) {
    assertFutureOrNow(approximateLoss, "approximateLoss", now());
    const category = await tx.category.findUnique({ where: { id: categoryId }, select: { id: true, isActive: true } });
    if (!category || category.isActive === false) invalidReference("categoryId");
    assertUniqueAreas(areas);
    for (let index = 0; index < areas.length; index += 1) {
      const area = areas[index];
      if (area.schoolId) {
        const school = await tx.school.findUnique({ where: { id: area.schoolId }, select: { id: true, isActive: true } });
        if (!school || !school.isActive) invalidReference(`areas.${index}.schoolId`);
      } else {
        const location = await tx.location.findUnique({ where: { id: area.locationId }, select: { id: true, isActive: true } });
        if (!location || !location.isActive) invalidReference(`areas.${index}.locationId`);
      }
    }
  }

  async function buildCreateData(tx, input) {
    await validateReferences(tx, input);
    const { requestDays } = await getSettings(tx);
    return {
      categoryId: input.categoryId,
      description: input.description ?? null,
      proofDetail: input.proofDetail ?? null,
      approximateLoss: input.approximateLoss ?? null,
      expiresAt: new Date(now().getTime() + requestDays * DAY_MS),
      areas: { create: input.areas.map((area) => ({
        schoolId: area.schoolId ?? null,
        locationId: area.locationId ?? null,
        note: area.note ?? null,
      })) },
    };
  }

  async function expireForWrite(_tx, record) {
    if (record.status === "OPEN" && record.expiresAt <= now()) {
      return { ...record, status: "EXPIRED" };
    }
    return record;
  }

  async function ensureOpenQuota(tx, requesterId, excludeId) {
    if (!requesterId) return;
    const count = await tx.lostRequest.count({ where: {
      requesterId,
      status: "OPEN",
      expiresAt: { gt: now() },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    } });
    const { maxOpenLosses } = await getSettings(tx);
    if (count >= maxOpenLosses) throw new AppError(409, "OPEN_REQUEST_LIMIT", `You already have the maximum of ${maxOpenLosses} open lost requests.`);
  }

  async function create({ user, input, key, staff = false, deskId = null }) {
    const current = now();
    const route = staff ? `POST:/admin/desks/${deskId}/lost-requests` : "POST:/lost-requests";
    const result = await runSerializableCommand(db, async (tx) => {
      if (staff) await requireDeskScope(tx, user, deskId, { write: true });
      const cached = await replayCommand(tx, user.id, route, key, input);
      if (cached) return { cached };
      const requesterId = staff ? input.requesterId ?? null : user.id;
      if (staff && requesterId) {
        const requester = await tx.user.findUnique({ where: { id: requesterId }, select: { id: true, role: true, status: true } });
        if (!requester || requester.role !== "REPORTER" || requester.status === "DISABLED") invalidReference("requesterId", "The linked account must be an available REPORTER account.");
      }
      if (requesterId) await ensureOpenQuota(tx, requesterId);
      const data = {
        ...(await buildCreateData(tx, input)),
        requesterId,
        filedById: user.id,
        filedAtDeskId: staff ? deskId : null,
        participantType: staff ? input.participantType ?? null : null,
        contactName: staff && !requesterId ? input.contactName : null,
        contactEmail: staff && !requesterId ? input.contactEmail ?? null : null,
        contactPhone: staff && !requesterId ? input.contactPhone ?? null : null,
      };
      const include = {
        ...includeRequest,
        ...(staff ? { requester: { select: { id: true, name: true, email: true } } } : {}),
      };
      const similar = await similarOpenLoss(tx, requesterId, input.categoryId, input.areas, current);
      let created = await tx.lostRequest.create({ data, include });
      if (input.photos?.length) {
        await replaceLostRequestPhotos(tx, { record: created, photos: input.photos, uploaderId: user.id, now: current });
        created = await tx.lostRequest.findUnique({ where: { id: created.id }, include });
      }
      if (input.seenItemToken) {
        const { suppressSeenMatch } = await import("../../matching/services/matches.js");
        await suppressSeenMatch(tx, created.id, user.id, input.seenItemToken, current);
      }
      await audit(tx, {
        actorId: user.id,
        action: "lost_request.create",
        requestId: created.id,
        details: { status: "OPEN", categoryId: created.categoryId, areaIds: created.areas.map(({ id }) => id), photoIds: (created.photos ?? []).map(({ id }) => id), filedAtDeskId: staff ? deskId : null },
      });
      const response = toPublicLostRequest(created, { staff, deskId, now: current });
      response.warnings = similar ? ["SIMILAR_OPEN_REQUEST"] : [];
      await saveCommand(tx, user.id, route, key, input, response, 201);
      return { response };
    });
    return result.cached ?? result.response;
  }

  async function update({ user, id, input, key }) {
    const current = now();
    const route = `PATCH:/lost-requests/${id}`;
    const result = await runSerializableCommand(db, async (tx) => {
      const cached = await replayCommand(tx, user.id, route, key, input);
      if (cached) return { cached };
      let record = await tx.lostRequest.findUnique({ where: { id }, include: includeRequest });
      if (!record || record.requesterId !== user.id) throw new AppError(404, "NOT_FOUND", "Lost request was not found.");
      record = await expireForWrite(tx, record);
      assertTransition("EDIT", record, input.expectedUpdatedAt, current);
      if (input.categoryId) {
        const category = await tx.category.findUnique({ where: { id: input.categoryId }, select: { id: true, isActive: true } });
        if (!category || !category.isActive) invalidReference("categoryId");
      }
      if (input.areas) await validateReferences(tx, {
        categoryId: input.categoryId ?? record.categoryId,
        areas: input.areas,
        approximateLoss: input.approximateLoss === undefined ? record.approximateLoss : input.approximateLoss,
      });
      if (input.approximateLoss !== undefined) assertFutureOrNow(input.approximateLoss, "approximateLoss", current);
      const data = Object.fromEntries(["categoryId", "description", "proofDetail", "approximateLoss"].filter((key) => input[key] !== undefined).map((key) => [key, input[key]]));
      const updatedAt = new Date(Math.max(current.getTime(), record.updatedAt.getTime() + 1));
      const cas = await tx.lostRequest.updateMany({ where: { id, updatedAt: input.expectedUpdatedAt }, data: { ...data, updatedAt } });
      if (cas.count !== 1) throw new AppError(409, "STALE_REQUEST", "This lost request changed. Reload and try again.");
      if (input.areas) {
        await tx.lostRequestArea.updateMany({ where: { lostRequestId: id, removedAt: null }, data: { removedAt: current } });
        await tx.lostRequestArea.createMany({ data: input.areas.map((area) => ({
          lostRequestId: id,
          schoolId: area.schoolId ?? null,
          locationId: area.locationId ?? null,
          note: area.note ?? null,
        })) });
      }
      const photoIds = input.photos && await replaceLostRequestPhotos(tx, { record, photos: input.photos, uploaderId: user.id, now: current });
      const updated = await tx.lostRequest.findUnique({ where: { id }, include: includeRequest });
      await audit(tx, {
        actorId: user.id,
        action: "lost_request.update",
        requestId: id,
        details: { fromStatus: record.status, toStatus: record.status, changedFields: Object.keys(data).filter((field) => field !== "proofDetail"), areasChanged: Boolean(input.areas), ...(photoIds ? { photoIds } : {}) },
      });
      const response = toPublicLostRequest(updated, { now: current });
      await saveCommand(tx, user.id, route, key, input, response);
      return { response };
    });
    return result.cached ?? result.response;
  }

  function assertTransition(action, record, expectedUpdatedAt, current) {
    const rule = LOST_REQUEST_TRANSITIONS[action];
    const effectiveStatus = record.status === "OPEN" && record.expiresAt <= current ? "EXPIRED" : record.status;
    if (record.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      throw new AppError(409, "STALE_REQUEST", "This lost request changed. Reload and try again.");
    }
    if (!rule.from.includes(effectiveStatus)) {
      throw new AppError(409, "INVALID_STATUS_TRANSITION", `Cannot ${action.toLowerCase()} a lost request in ${effectiveStatus} status.`);
    }
    if (action === "EXTEND" && record.expiresAt <= current) {
      throw new AppError(409, "INVALID_STATUS_TRANSITION", "An expired lost request must be reopened before it can be extended.");
    }
  }

  async function transition({ user, id, action, expectedUpdatedAt, reason, key }) {
    const current = now();
    const endpoint = action.startsWith("CLOSE_") ? "close" : action.toLowerCase();
    const route = `POST:/lost-requests/${id}/${endpoint}`;
    const input = { expectedUpdatedAt, ...(reason ? { reason } : {}) };
    const result = await runSerializableCommand(db, async (tx) => {
      const cached = await replayCommand(tx, user.id, route, key, input);
      if (cached) return { cached };
      let record = await tx.lostRequest.findUnique({ where: { id }, include: includeRequest });
      if (!record || record.requesterId !== user.id) throw new AppError(404, "NOT_FOUND", "Lost request was not found.");
      record = await expireForWrite(tx, record);
      assertTransition(action, record, expectedUpdatedAt, current);
      if (action === "REOPEN") await ensureOpenQuota(tx, user.id, id);
      const rule = LOST_REQUEST_TRANSITIONS[action];
      const data = {
        status: rule.to,

      };
      if (action === "EXTEND" || action === "REOPEN") {
        const { requestDays } = await getSettings(tx);
        data.expiresAt = new Date(current.getTime() + requestDays * DAY_MS);
      }
      const cas = await tx.lostRequest.updateMany({ where: { id, updatedAt: expectedUpdatedAt }, data });
      if (cas.count !== 1) throw new AppError(409, "STALE_REQUEST", "This lost request changed. Reload and try again.");
      const updated = await tx.lostRequest.findUnique({ where: { id }, include: includeRequest });
      await audit(tx, {
        actorId: user.id,
        action: `lost_request.${action.toLowerCase()}`,
        requestId: id,
        details: { from: record.status, to: rule.to, ...(reason ? { reason } : {}), ...(data.expiresAt ? { expiresAt: data.expiresAt } : {}) },
      });
      const response = toPublicLostRequest(updated, { now: current });
      await saveCommand(tx, user.id, route, key, input, response);
      return { response };
    });
    return result.cached ?? result.response;
  }

  return {
    checkSimilar: (user, input) => db.$transaction(async (tx) => ({
      similarOpenRequest: await similarOpenLoss(tx, user.id, input.categoryId, input.areas, now()),
    }), { isolationLevel: "RepeatableRead" }),
    create: (user, input, key) => create({ user, input, key }),
    createForDesk: (user, deskId, input, key) => create({ user, deskId, input, key, staff: true }),
    update: (user, id, input, key) => update({ user, id, input, key }),
    close: (user, id, input, key) => transition({ user, id, action: input.reason === "FOUND" ? "CLOSE_FOUND" : "CLOSE_NOT_NEEDED", expectedUpdatedAt: input.expectedUpdatedAt, reason: input.reason, key }),
    extend: (user, id, input, key) => transition({ user, id, action: "EXTEND", expectedUpdatedAt: input.expectedUpdatedAt, key }),
    reopen: (user, id, input, key) => transition({ user, id, action: "REOPEN", expectedUpdatedAt: input.expectedUpdatedAt, key }),
  };
}
