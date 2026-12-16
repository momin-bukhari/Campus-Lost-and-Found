import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../services/command-replay.js";
import { attachStagedPhoto } from "../../services/file-storage/staged-photos.js";
import { decodeCursor } from "./found-item.validation.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const DAILY_LIMIT = 20;
const historyActions = ["found_item.create", "found_item.edit", "found_item.withdraw"];
const include = {
  foundLocation: { select: { id: true, name: true, schoolId: true } },
  desk: { select: { id: true, name: true, locationId: true } },
  category: { select: { id: true, name: true, icon: true } },
  photos: { where: { removedAt: null }, orderBy: { slot: "asc" }, select: { id: true, slot: true } },
};

function canChange(record) {
  return !record.verifiedAt && ["IN_PLACE", "PENDING_DESK"].includes(record.status);
}

function present(record, user, now = new Date()) {
  return {
    id: record.id,
    referenceNumber: `FR-${String(record.referenceNumber).padStart(5, "0")}`,
    status: record.status,
    disposition: record.handInMethod ? "DROP_OFF" : "IN_PLACE",
    handInMethod: record.handInMethod,
    classificationStatus: record.classificationStatus,
    category: record.category,
    foundLocation: record.foundLocation,
    desk: record.desk,
    participantType: record.participantType,
    description: record.description,
    locationNote: record.locationNote,
    foundAt: record.foundAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    verifiedAt: record.verifiedAt,
    visibleUntil: record.visibleUntil,
    listingExpired: record.visibleUntil <= now,
    version: record.version,
    allowedActions: user.status === "ACTIVE" && canChange(record) ? ["EDIT", "WITHDRAW"] : [],
    photos: record.photos.map(({ id, slot }) => ({
      id,
      slot,
      url: `/api/v1/photos/${id}?size=full`,
      thumbnailUrl: `/api/v1/photos/${id}?size=thumb`,
    })),
  };
}

async function findOwned(db, user, id) {
  const record = await db.foundItem.findFirst({ where: { id, finderId: user.id }, include });
  if (!record) throw new AppError(404, "NOT_FOUND", "Found report was not found.");
  return record;
}

function audit(tx, user, record, action) {
  return tx.auditEvent.create({ data: {
    actorId: user.id,
    actorRole: user.role,
    action,
    subjectType: "FOUND_ITEM",
    subjectId: record.id,
    details: { status: record.status, version: record.version },
  } });
}

function requireReference(record, path) {
  if (!record?.isActive) {
    throw new AppError(422, "INVALID_REFERENCE", "The selected reference does not exist or is inactive.", [
      { path, message: "Select an active option." },
    ]);
  }
}

export const foundItemService = {
  create(user, input, key) {
    const route = "POST:/found-items";
    return runSerializableCommand(prisma, async (tx) => {
      await tx.$queryRaw`SELECT id FROM campus."User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      const cached = await replayCommand(tx, user.id, route, key, input);
      if (cached) return cached;

      const now = new Date();
      if (input.foundAt && input.foundAt > now) {
        throw new AppError(422, "VALIDATION_ERROR", "Request validation failed.", [{ path: "foundAt", message: "Must not be in the future." }]);
      }
      const start = new Date(now);
      start.setUTCHours(0, 0, 0, 0);
      const count = await tx.foundItem.count({ where: {
        finderId: user.id,
        createdAt: { gte: start, lt: new Date(start.getTime() + DAY_MS) },
      } });
      if (count >= DAILY_LIMIT) {
        throw new AppError(409, "FOUND_REPORT_LIMIT", "You can file up to 20 found reports per UTC day.");
      }

      const location = await tx.location.findUnique({ where: { id: input.foundLocationId }, select: { isActive: true } });
      requireReference(location, "foundLocationId");
      if (input.deskId) {
        const desk = await tx.desk.findUnique({ where: { id: input.deskId }, select: { isActive: true } });
        requireReference(desk, "deskId");
      }

      const record = await tx.foundItem.create({ data: {
        finderId: user.id,
        filedById: user.id,
        foundLocationId: input.foundLocationId,
        deskId: input.deskId,
        handInMethod: input.handInMethod,
        status: input.disposition === "DROP_OFF" ? "PENDING_DESK" : "IN_PLACE",
        description: input.description,
        locationNote: input.locationNote,
        participantType: input.participantType,
        foundAt: input.foundAt ?? now,
        createdAt: now,
        visibleUntil: new Date(now.getTime() + 30 * DAY_MS),
      } });
      for (const [index, handle] of input.photoHandles.entries()) {
        await attachStagedPhoto(tx, { handle, uploaderId: user.id, purpose: "FOUND", parentId: record.id, slot: index + 1, now });
      }
      await tx.outboxJob.create({ data: {
        eventKey: `found-item.classify:${record.id}:${record.photoRevision}`,
        kind: "CLASSIFY_FOUND_ITEM",
        payload: { foundItemId: record.id, photoRevision: record.photoRevision },
      } });
      await audit(tx, user, record, "found_item.create");

      const saved = await findOwned(tx, user, record.id);
      const response = {
        ...present(saved, user, now),
        nextStep: input.disposition === "DROP_OFF" ? "AWAIT_DESK_VERIFICATION" : "MONITOR_REPORT",
      };
      await saveCommand(tx, user.id, route, key, input, response, 201);
      return response;
    });
  },

  async list(user, { status, reference, from, to, cursor, pageSize }) {
    const [createdAt, id] = cursor ? decodeCursor(cursor) : [];
    const records = await prisma.foundItem.findMany({
      where: {
        finderId: user.id,
        status,
        referenceNumber: reference,
        createdAt: { gte: from, lte: to },
        ...(cursor ? { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pageSize + 1,
      include,
    });
    const anchor = records[pageSize - 1];
    const nextCursor = records.length > pageSize
      ? Buffer.from(JSON.stringify([anchor.createdAt, anchor.id])).toString("base64url")
      : null;
    const now = new Date();
    return { data: records.slice(0, pageSize).map((record) => present(record, user, now)), pageInfo: { nextCursor } };
  },

  get(user, id) {
    return prisma.$transaction(async (tx) => {
      const record = await findOwned(tx, user, id);
      const history = await tx.auditEvent.findMany({
        where: { subjectType: "FOUND_ITEM", subjectId: id, action: { in: historyActions } },
        select: { action: true, createdAt: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return { ...present(record, user), history };
    }, { isolationLevel: "RepeatableRead" });
  },

  change(user, id, input, key, action) {
    const withdrawing = action === "WITHDRAW";
    const route = withdrawing ? `POST:/me/found-items/${id}/withdraw` : `PATCH:/me/found-items/${id}`;
    return runSerializableCommand(prisma, async (tx) => {
      const cached = await replayCommand(tx, user.id, route, key, input);
      if (cached) return cached;
      const record = await findOwned(tx, user, id);
      if (record.version !== input.expectedVersion) {
        throw new AppError(409, "STALE_VERSION", "This found report has changed. Reload it and try again.");
      }
      if (!canChange(record)) {
        throw new AppError(409, "INVALID_TRANSITION", "Only pending or in-place reports can be changed before verification.");
      }
      const saved = await tx.foundItem.update({
        where: { id, version: input.expectedVersion },
        data: {
          ...(withdrawing ? { status: "WITHDRAWN" } : { description: input.description }),
          version: { increment: 1 },
        },
        include,
      });
      await audit(tx, user, saved, withdrawing ? "found_item.withdraw" : "found_item.edit");
      const response = present(saved, user);
      await saveCommand(tx, user.id, route, key, input, response);
      return response;
    });
  },
};
