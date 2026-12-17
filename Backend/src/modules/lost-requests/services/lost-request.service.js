import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import { encodeLostRequestCursor, lostRequestCursorWhere } from "../models/lost-request.cursor.js";
import { lostRequestStaffScope, requireDeskScope } from "../models/lost-request.scope.js";
import { lostRequestRepository } from "../models/lost-request.repository.js";
import { replaceLostRequestPhotos } from "./lost-request.photos.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const getSettings = (tx) => tx.campusSettings.findUnique({ where: { id: 1 } });
const includeRequest = {
  category: { select: { id: true, name: true, icon: true } },
  photos: { where: { removedAt: null }, orderBy: { slot: "asc" }, select: { id: true, slot: true } },
  areas: {
    where: { removedAt: null },
    include: {
      school: { select: { id: true, name: true, code: true } },
      location: { select: { id: true, name: true, schoolId: true } },
    },
  },
};

export const LOST_REQUEST_TRANSITIONS = Object.freeze({
  EDIT: Object.freeze({ from: ["OPEN"], to: "OPEN" }),
  CLOSE_FOUND: Object.freeze({ from: ["OPEN"], to: "CLOSED_FOUND" }),
  CLOSE_NOT_NEEDED: Object.freeze({ from: ["OPEN"], to: "CLOSED_NOT_NEEDED" }),
  EXTEND: Object.freeze({ from: ["OPEN"], to: "OPEN" }),
  REOPEN: Object.freeze({ from: ["EXPIRED", "CLOSED_NOT_NEEDED"], to: "OPEN" }),
});

export function toPublicLostRequest(record, { staff = false, deskId = null, now = new Date() } = {}) {
  const status = record.status === "OPEN" && record.expiresAt <= now ? "EXPIRED" : record.status;
  return {
    id: record.id,
    referenceNumber: `LR-${String(record.referenceNumber).padStart(5, "0")}`,
    status,
    category: record.category ? {
      id: record.category.id,
      name: record.category.name,
      icon: record.category.icon ?? null,
    } : null,
    description: record.description ?? null,
    proofDetail: record.proofDetail ?? null,
    approximateLoss: record.approximateLoss ?? null,
    expiresAt: record.expiresAt,
    ...(staff ? {} : { matchesLink: `/api/v1/lost-requests/${record.id}/matches` }),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    photos: (record.photos ?? []).map(({ id, slot }) => {
      const path = `/api/v1/photos/${id}`;
      const scope = deskId ? `&deskId=${deskId}` : "";
      return { id, slot, url: `${path}?size=full${scope}`, thumbnailUrl: `${path}?size=thumb${scope}` };
    }),
    areas: (record.areas ?? []).filter((area) => !area.removedAt).map((area) => ({
      id: area.id,
      schoolId: area.schoolId,
      school: area.school ? { id: area.school.id, name: area.school.name, code: area.school.code } : null,
      locationId: area.locationId,
      location: area.location ? { id: area.location.id, name: area.location.name, schoolId: area.location.schoolId } : null,
      note: area.note ?? null,
    })),
    ...(staff ? {
      requester: record.requester ? {
        id: record.requester.id,
        name: record.requester.name,
        email: record.requester.email,
      } : null,
      participantType: record.participantType ?? null,
      contact: record.requester ? null : {
        name: record.contactName ?? null,
        email: record.contactEmail ?? null,
        phone: record.contactPhone ?? null,
      },
      filedAtDeskId: record.filedAtDeskId ?? null,
    } : {}),
  };
}

function invalidReference(field, message = "The selected reference does not exist or is inactive.") {
  throw new AppError(422, "INVALID_REFERENCE", message, [{ path: field, message }]);
}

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

function parseReference(value) {
  if (!value) return undefined;
  const number = Number(value.replace(/^LR-?/i, ""));
  return Number.isSafeInteger(number) && number > 0 ? number : -1;
}

function statusWhere(status, now) {
  if (status === "EXPIRED") {
    return { OR: [{ status: "EXPIRED" }, { status: "OPEN", expiresAt: { lte: now } }] };
  }
  if (status === "OPEN") return { status: "OPEN", expiresAt: { gt: now } };
  return { status };
}

function pagination(page, pageSize, total) {
  return { page, pageSize, total, pages: Math.ceil(total / pageSize), nextPage: page * pageSize < total ? page + 1 : null };
}

export function createLostRequestService({ db = lostRequestRepository, now = () => new Date(), loadStaffMatches } = {}) {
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

  async function loadForOwner(id, userId) {
    const record = await db.lostRequest.findUnique({ where: { id }, include: includeRequest });
    if (!record || record.requesterId !== userId) throw new AppError(404, "NOT_FOUND", "Lost request was not found.");
    return record;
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

  async function list({ user, query, staff = false, deskId = null }) {
    const current = now();
    return db.$transaction(async (tx) => {
      const scope = staff ? await lostRequestStaffScope(tx, user, deskId) : {};
      let locationFilter = null;
      if (query.categoryId) {
        const category = await tx.category.findUnique({ where: { id: query.categoryId }, select: { id: true } });
        if (!category) invalidReference("categoryId", "The category does not exist.");
      }
      if (query.locationId) {
        locationFilter = await tx.location.findUnique({ where: { id: query.locationId }, select: { id: true, schoolId: true } });
        if (!locationFilter) invalidReference("locationId", "The location does not exist.");
      }
      if (query.requesterId) {
        if (!staff) throw new AppError(422, "VALIDATION_ERROR", "Request validation failed.", [{ path: "requesterId", message: "Only staff may filter by reporter account." }]);
        const requester = await tx.user.findUnique({ where: { id: query.requesterId }, select: { id: true } });
        if (!requester) invalidReference("requesterId", "The reporter account does not exist.");
      }
      const where = { AND: [
        scope,
        ...(staff ? [] : [{ requesterId: user.id }]),
        ...(query.status ? [statusWhere(query.status, current)] : []),
        ...(query.categoryId ? [{ categoryId: query.categoryId }] : []),
        ...(query.requesterId ? [{ requesterId: query.requesterId }] : []),
        ...(locationFilter ? [{ areas: { some: { removedAt: null, OR: [
          { locationId: locationFilter.id },
          ...(locationFilter.schoolId ? [{ schoolId: locationFilter.schoolId }] : []),
        ] } } }] : []),
        ...(query.reference ? [{ referenceNumber: parseReference(query.reference) }] : []),
        ...((query.from || query.to) ? [{ createdAt: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } }] : []),
      ] };
      const { page = 1, pageSize = 20 } = query;
      const cursorWhere = lostRequestCursorWhere(query);
      const [records, total] = await Promise.all([
        tx.lostRequest.findMany({
          where: { AND: [where, cursorWhere] },
          include: { ...includeRequest, ...(staff ? { requester: { select: { id: true, name: true, email: true } } } : {}) },
          orderBy: [{ [query.sort]: query.direction }, { id: query.direction }],
          skip: query.cursor ? 0 : (page - 1) * pageSize,
          take: pageSize + 1,
        }),
        tx.lostRequest.count({ where }),
      ]);
      return {
        data: records.slice(0, pageSize).map((record) => toPublicLostRequest(record, { staff, deskId, now: current })),
        pageInfo: {
          ...(query.cursor ? { total } : pagination(page, pageSize, total)),
          nextCursor: records.length > pageSize ? encodeLostRequestCursor(records[pageSize - 1], query) : null,
        },
      };
    }, { isolationLevel: "RepeatableRead" });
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
      let created = await tx.lostRequest.create({ data, include });
      if (input.photos?.length) {
        await replaceLostRequestPhotos(tx, { record: created, photos: input.photos, uploaderId: user.id, now: current });
        created = await tx.lostRequest.findUnique({ where: { id: created.id }, include });
      }
      if (input.seenItemToken) {
        const { suppressSeenMatch } = await import("../../matching/matches.js");
        await suppressSeenMatch(tx, created.id, user.id, input.seenItemToken, current);
      }
      await audit(tx, {
        actorId: user.id,
        action: "lost_request.create",
        requestId: created.id,
        details: { status: "OPEN", categoryId: created.categoryId, areaIds: created.areas.map(({ id }) => id), photoIds: (created.photos ?? []).map(({ id }) => id), filedAtDeskId: staff ? deskId : null },
      });
      const response = toPublicLostRequest(created, { staff, deskId, now: current });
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

  async function getOwner({ user, id }) {
    const record = await loadForOwner(id, user.id);
    return toPublicLostRequest(record, { now: now() });
  }

  async function getStaff({ user, id, deskId = null }) {
    return db.$transaction(async (tx) => {
      const scope = await lostRequestStaffScope(tx, user, deskId);
      const record = await tx.lostRequest.findFirst({
        where: { id, ...scope },
        include: { ...includeRequest, requester: { select: { id: true, name: true, email: true } } },
      });
      if (!record) throw new AppError(404, "NOT_FOUND", "Lost request was not found.");
      const current = now();
      const result = toPublicLostRequest(record, { staff: true, deskId, now: current });
      if (!deskId || !loadStaffMatches) return result;
      const { items } = await loadStaffMatches(tx, user, id, current, deskId);
      return { ...result, matches: items };
    }, { isolationLevel: "RepeatableRead" });
  }

  return {
    create: (user, input, key) => create({ user, input, key }),
    createForDesk: (user, deskId, input, key) => create({ user, deskId, input, key, staff: true }),
    listMine: (user, query) => list({ user, query }),
    listStaff: (user, query, deskId = null) => list({ user, query, staff: true, deskId }),
    getMine: (user, id) => getOwner({ user, id }),
    getStaff: (user, id, deskId = null) => getStaff({ user, id, deskId }),
    update: (user, id, input, key) => update({ user, id, input, key }),
    close: (user, id, input, key) => transition({ user, id, action: input.reason === "FOUND" ? "CLOSE_FOUND" : "CLOSE_NOT_NEEDED", expectedUpdatedAt: input.expectedUpdatedAt, reason: input.reason, key }),
    extend: (user, id, input, key) => transition({ user, id, action: "EXTEND", expectedUpdatedAt: input.expectedUpdatedAt, key }),
    reopen: (user, id, input, key) => transition({ user, id, action: "REOPEN", expectedUpdatedAt: input.expectedUpdatedAt, key }),
  };
}

export const lostRequestService = createLostRequestService({
  async loadStaffMatches(...args) {
    const { getMatchList } = await import("../../matching/matches.js");
    return getMatchList(...args);
  },
});
