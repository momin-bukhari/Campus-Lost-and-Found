import { reviewedCategory } from "../../../services/classification/photo-suggestion.js";
import { prisma } from "../../../config/prisma.js";
import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import {
  DAY_MS, checkFoundQuota, checkFoundTime, foundItemInclude as include, foundPhotos, foundReference, lockFinder,
  persistFoundIntake, requireFoundReference,
} from "../data/found-item.data.js";
import { decodeCursor } from "../validation/found-item.validation.js";

const historyActions = [
  "found_item.create", "found_item.edit", "found_item.withdraw", "found_item.direct_receipt", "found_item.moved_to_desk", "found_item.relisted",
  "found_item.dropoff_confirmed", "found_item.dropoff_not_found",
];

function canChange(record) {
  return !record.verifiedAt && ["IN_PLACE", "PENDING_DESK"].includes(record.status);
}

function present(record, user, now = new Date()) {
  return {
    id: record.id,
    referenceNumber: foundReference(record.referenceNumber),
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
    photos: foundPhotos(record.photos),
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

export const foundItemService = {
  create(user, input, key) {
    const route = "POST:/found-items";
    return runSerializableCommand(prisma, async (tx) => {
      await lockFinder(tx, user.id);
      const cached = await replayCommand(tx, user.id, route, key, input);
      if (cached) return cached;

      const now = new Date();
      checkFoundTime(input.foundAt, now);
      const settings = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
      await checkFoundQuota(tx, user.id, now, settings.maxDailyFinds);

      const location = await tx.location.findUnique({ where: { id: input.foundLocationId }, select: { isActive: true } });
      requireFoundReference(location, "foundLocationId");
      if (input.deskId) {
        const desk = await tx.desk.findUnique({ where: { id: input.deskId }, select: { isActive: true } });
        requireFoundReference(desk, "deskId");
      }

      const record = await persistFoundIntake(tx, {
        actorId: user.id, photoHandles: input.photoHandles, now,
        data: {
          ...await reviewedCategory(tx, input.categoryId, input.photoHandles[0]),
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
          visibleUntil: new Date(now.getTime() + settings.visibilityDays * DAY_MS),
        },
      });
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
