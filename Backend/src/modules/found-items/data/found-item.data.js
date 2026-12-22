import { AppError } from "../../../middleware/errors.js";
import { attachStagedPhoto } from "../../../services/file-storage/staged-photos.js";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const foundItemInclude = {
  foundLocation: { select: { id: true, name: true, schoolId: true } },
  desk: { select: { id: true, name: true, locationId: true } },
  category: { select: { id: true, name: true, icon: true } },
  photos: { where: { removedAt: null }, orderBy: { slot: "asc" }, select: { id: true, slot: true } },
};

export function foundReference(number) {
  return `FR-${String(number).padStart(5, "0")}`;
}

export function foundItemDeskWhere(deskId, locationIds) {
  return { OR: [
    { deskId },
    { deskId: null, OR: [{ filedAtDeskId: deskId }, { foundLocationId: { in: locationIds } }] },
  ] };
}

export function deskListFilters(query) {
  return {
    finderId: query.finderId,
    foundLocationId: query.foundLocationId,
    referenceNumber: query.reference,
    categoryId: query.categoryId === "general" ? null : query.categoryId,
    filedAtDeskId: { SELF_SERVICE: null, DESK: { not: null } }[query.source],
    createdAt: { gte: query.from, lte: query.to },
  };
}

export function foundPhotos(photos, deskId) {
  const scope = deskId ? `&deskId=${deskId}` : "";
  return photos.map(({ id, slot }) => ({
    id, slot,
    url: `/api/v1/photos/${id}?size=full${scope}`,
    thumbnailUrl: `/api/v1/photos/${id}?size=thumb${scope}`,
  }));
}

export function requireFoundReference(record, path) {
  if (!record?.isActive) {
    throw new AppError(422, "INVALID_REFERENCE", "The selected reference does not exist or is inactive.", [
      { path, message: "Select an active option." },
    ]);
  }
}

export function queueClassification(tx, record) {
  return tx.outboxJob.create({ data: {
    eventKey: `found-item.classify:${record.id}:${record.photoRevision}`,
    kind: "CLASSIFY_FOUND_ITEM",
    payload: { foundItemId: record.id, photoRevision: record.photoRevision },
  } });
}

export function lockFinder(tx, finderId) {
  return tx.$queryRaw`SELECT id FROM campus."User" WHERE id = ${finderId}::uuid FOR UPDATE`;
}

export async function checkFoundQuota(tx, finderId, now, dailyLimit) {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const count = await tx.foundItem.count({ where: {
    finderId,
    createdAt: { gte: start, lt: new Date(start.getTime() + DAY_MS) },
  } });
  if (count >= dailyLimit) {
    throw new AppError(409, "FOUND_REPORT_LIMIT", `You can file up to ${dailyLimit} found reports per UTC day.`);
  }
}

export function checkFoundTime(foundAt, now) {
  if (foundAt && foundAt > now) {
    throw new AppError(422, "VALIDATION_ERROR", "Request validation failed.", [{ path: "foundAt", message: "Must not be in the future." }]);
  }
}

export async function persistFoundIntake(tx, { data, photoHandles, actorId, now }) {
  const record = await tx.foundItem.create({ data });
  for (const [index, handle] of photoHandles.entries()) {
    await attachStagedPhoto(tx, { handle, uploaderId: actorId, purpose: "FOUND", parentId: record.id, slot: index + 1, now });
  }
  if (!data.categoryId) await queueClassification(tx, record);
  return record;
}
