import { AppError } from "../../../middleware/errors.js";
import { encodeLostRequestCursor, lostRequestCursorWhere } from "../data/lost-request.cursor.js";
import { lostRequestStaffScope } from "../data/lost-request.scope.js";
import { includeRequest } from "../data/lost-request-select.js";
import { invalidReference } from "./lost-request-errors.js";
import { toPublicLostRequest } from "./lost-request-presenter.js";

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

export function createLostRequestReads({ db, now, loadStaffMatches }) {
  async function loadForOwner(id, userId) {
    const record = await db.lostRequest.findUnique({ where: { id }, include: includeRequest });
    if (!record || record.requesterId !== userId) throw new AppError(404, "NOT_FOUND", "Lost request was not found.");
    return record;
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
    listMine: (user, query) => list({ user, query }),
    listStaff: (user, query, deskId = null) => list({ user, query, staff: true, deskId }),
    getMine: (user, id) => getOwner({ user, id }),
    getStaff: (user, id, deskId = null) => getStaff({ user, id, deskId }),
  };
}
