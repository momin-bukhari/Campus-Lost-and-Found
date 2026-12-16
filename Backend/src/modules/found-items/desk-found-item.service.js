import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../services/command-replay.js";
import { replaceReportPhotos } from "../../services/file-storage/staged-photos.js";
import { requireDeskScope } from "../lost-requests/models/lost-request.scope.js";
import {
  DAY_MS, checkFoundQuota, checkFoundTime, foundItemInclude, foundPhotos, foundReference, lockFinder,
  persistFoundIntake, queueClassification, requireFoundReference,
} from "./found-item.data.js";
import { decodeCursor } from "./found-item.validation.js";

const HOUR_MS = 3_600_000;
export const deskItemInclude = {
  ...foundItemInclude,
  finder: { select: { id: true, name: true, status: true, emailVerifiedAt: true } },
};

export function presentDeskItem(record, deskId) {
  return {
    id: record.id,
    referenceNumber: foundReference(record.referenceNumber),
    status: record.status,
    version: record.version,
    classificationStatus: record.classificationStatus,
    category: record.category,
    desk: record.desk,
    filedAtDeskId: record.filedAtDeskId,
    source: record.filedAtDeskId ? "DESK" : "SELF_SERVICE",
    finder: record.finder ? { id: record.finder.id, name: record.finder.name, status: record.finder.status } : null,
    contact: record.contactName ? { name: record.contactName, email: record.contactEmail, phone: record.contactPhone } : null,
    participantType: record.participantType,
    description: record.description,
    locationNote: record.locationNote,
    foundLocation: record.foundLocation,
    foundAt: record.foundAt,
    createdAt: record.createdAt,
    verifiedAt: record.verifiedAt,
    visibleUntil: record.visibleUntil,
    handInMethod: record.handInMethod,
    physicalTag: record.physicalTag,
    shelf: record.shelf,
    photos: foundPhotos(record.photos, deskId),
  };
}

function ageFilter(age, now, settings) {
  const warning = new Date(now - settings.pendingWarningHours * HOUR_MS);
  const urgent = new Date(now - settings.pendingUrgentHours * HOUR_MS);
  if (age === "NEW") return { gt: warning };
  if (age === "WARNING") return { lte: warning, gt: urgent };
  if (age === "URGENT") return { lte: urgent };
  return {};
}

export function pendingAtDesk(user, deskId, query) {
  const now = new Date();
  const [createdAt, id] = query.cursor ? decodeCursor(query.cursor) : [];
  return prisma.$transaction(async (tx) => {
    await requireDeskScope(tx, user, deskId);
    const settings = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    const where = {
      deskId,
      status: "PENDING_DESK",
      finderId: query.finderId,
      foundLocationId: query.foundLocationId,
      filedAtDeskId: { SELF_SERVICE: null, DESK: { not: null } }[query.source],
      AND: [
        { createdAt: { gte: query.from, lte: query.to } },
        { createdAt: ageFilter(query.age, now, settings) },
      ],
    };
    const [records, total] = await Promise.all([
      tx.foundItem.findMany({
        where: {
          ...where,
          ...(query.cursor ? { OR: [{ createdAt: { gt: createdAt } }, { createdAt, id: { gt: id } }] } : {}),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: query.pageSize + 1,
        include: deskItemInclude,
      }),
      tx.foundItem.count({ where }),
    ]);
    const anchor = records[query.pageSize - 1];
    return {
      data: records.slice(0, query.pageSize).map((record) => {
        const ageHours = Math.max(0, (now - record.createdAt) / HOUR_MS);
        return {
          ...presentDeskItem(record, deskId),
          ageHours,
          ageBand: ageHours >= settings.pendingUrgentHours ? "URGENT" : ageHours >= settings.pendingWarningHours ? "WARNING" : "NEW",
        };
      }),
      pageInfo: {
        total,
        nextCursor: records.length > query.pageSize
          ? Buffer.from(JSON.stringify([anchor.createdAt, anchor.id])).toString("base64url")
          : null,
      },
    };
  }, { isolationLevel: "RepeatableRead" });
}

async function queueDropoffOutcome(tx, record) {
  const type = record.status === "HELD_AT_DESK" ? "DROPOFF_CONFIRMED" : "DROPOFF_NOT_FOUND";
  const sourceKey = `found-item.dropoff:${record.id}:${record.version}`;
  const target = { foundItemId: record.id, version: record.version };
  const eligibleFinder = record.finder?.emailVerifiedAt && record.finder.status !== "DISABLED";
  if (eligibleFinder) {
    await tx.inboxEntry.create({ data: { userId: record.finder.id, type, sourceKey, target } });
  }
  if (eligibleFinder || (!record.finderId && record.contactEmail)) {
    await tx.outboxJob.create({ data: {
      eventKey: sourceKey, kind: "EMAIL_DROPOFF_OUTCOME", payload: { ...target, type },
    } });
  }
}

export function verifyAtDesk(user, deskId, id, input, key) {
  const route = `POST:/desks/${deskId}/items/${id}/verify`;
  return runSerializableCommand(prisma, async (tx) => {
    await requireDeskScope(tx, user, deskId, { write: true });
    const cached = await replayCommand(tx, user.id, route, key, input);
    if (cached) return cached;

    const where = { id, deskId };
    const [locked] = await tx.$queryRaw`
      SELECT id FROM campus."FoundItem" WHERE id = ${id}::uuid AND "deskId" = ${deskId}::uuid FOR UPDATE
    `;
    if (!locked) throw new AppError(404, "NOT_FOUND", "Found report was not found at this desk.");
    const record = await tx.foundItem.findUniqueOrThrow({
      where, include: { photos: foundItemInclude.photos },
    });
    if (record.version !== input.expectedVersion) {
      throw new AppError(409, "STALE_VERSION", "This found report has changed. Reload it and try again.");
    }
    if (record.status !== "PENDING_DESK") {
      throw new AppError(409, "INVALID_TRANSITION", "Only pending drop-offs can be verified.");
    }

    const now = new Date();
    const present = input.outcome === "PRESENT";
    const photosChanged = input.photos && (input.photos.length !== record.photos.length
      || input.photos.some(({ id: retainedId }, index) => retainedId !== record.photos[index]?.id));
    if (input.categoryId) {
      const category = await tx.category.findUnique({ where: { id: input.categoryId }, select: { isActive: true } });
      requireFoundReference(category, "categoryId");
    }
    if (photosChanged) {
      await replaceReportPhotos(tx, { record, photos: input.photos, uploaderId: user.id, purpose: "FOUND", now });
    }
    const refreshClassification = photosChanged && !input.categoryId && record.classificationStatus !== "CORRECTED";
    const settings = present ? await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } }) : null;
    const saved = await tx.foundItem.update({
      where,
      data: {
        status: present ? "HELD_AT_DESK" : "NOT_FOUND_AT_DESK",
        verifiedAt: now,
        version: { increment: 1 },
        shelf: input.shelf,
        description: input.description,
        ...(present ? { visibleUntil: new Date(now.getTime() + settings.visibilityDays * DAY_MS) } : {}),
        ...(photosChanged ? {
          photoRevision: { increment: 1 },
          predictedCategoryId: null,
          predictionConfidence: null,
          predictionModel: null,
          predictedAt: null,
        } : {}),
        ...(input.categoryId ? { categoryId: input.categoryId, classificationStatus: "CORRECTED" } : {}),
        ...(refreshClassification ? { categoryId: null, classificationStatus: "PENDING" } : {}),
      },
      include: deskItemInclude,
    });
    if (refreshClassification) await queueClassification(tx, saved);
    const noteText = [input.reason, input.note].filter(Boolean).join("\n\n");
    const note = noteText ? await tx.internalNote.create({ data: { foundItemId: id, authorId: user.id, body: noteText } }) : null;
    await tx.auditEvent.create({ data: {
      actorId: user.id,
      actorRole: user.role,
      deskId,
      action: present ? "found_item.dropoff_confirmed" : "found_item.dropoff_not_found",
      subjectType: "FOUND_ITEM",
      subjectId: id,
      details: {
        from: record.status, to: saved.status, version: saved.version, physicalTag: saved.physicalTag,
        noteId: note?.id ?? null, reportedAt: record.createdAt.toISOString(), verifiedAt: now.toISOString(),
      },
    } });
    await queueDropoffOutcome(tx, saved);
    const response = presentDeskItem(saved, deskId);
    await saveCommand(tx, user.id, route, key, input, response);
    return response;
  });
}

export function createAtDesk(user, deskId, input, key) {
  const route = `POST:/desks/${deskId}/items`;
  return runSerializableCommand(prisma, async (tx) => {
    await requireDeskScope(tx, user, deskId, { write: true });
    const cached = await replayCommand(tx, user.id, route, key, input);
    if (cached) return cached;

    const now = new Date();
    checkFoundTime(input.foundAt, now);
    const settings = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    if (input.finderId) {
      await lockFinder(tx, input.finderId);
      const finder = await tx.user.findUnique({
        where: { id: input.finderId },
        select: { role: true, status: true, emailVerifiedAt: true },
      });
      if (finder?.role !== "REPORTER" || finder.status === "DISABLED" || !finder.emailVerifiedAt) {
        throw new AppError(422, "INVALID_REFERENCE", "Select an available verified reporter account.", [
          { path: "finderId", message: "Select an available verified reporter account." },
        ]);
      }
      await checkFoundQuota(tx, input.finderId, now, settings.maxDailyFinds);
    }
    const location = await tx.location.findUnique({ where: { id: input.foundLocationId }, select: { isActive: true } });
    requireFoundReference(location, "foundLocationId");

    const received = input.mode === "DIRECT_RECEIPT";
    const pending = input.disposition === "DROP_OFF";
    const record = await persistFoundIntake(tx, {
      actorId: user.id, photoHandles: input.photoHandles, now,
      data: {
        finderId: input.finderId,
        filedById: user.id,
        filedAtDeskId: deskId,
        contactName: input.contactName,
        contactEmail: input.contactEmail,
        contactPhone: input.contactPhone,
        participantType: input.participantType,
        foundLocationId: input.foundLocationId,
        deskId: received || pending ? deskId : null,
        status: received ? "HELD_AT_DESK" : pending ? "PENDING_DESK" : "IN_PLACE",
        handInMethod: received ? "HAND_TO_ADMIN" : input.handInMethod,
        description: input.description,
        locationNote: input.locationNote,
        shelf: input.shelf,
        verifiedAt: received ? now : null,
        foundAt: input.foundAt ?? now,
        createdAt: now,
        visibleUntil: new Date(now.getTime() + settings.visibilityDays * DAY_MS),
      },
    });
    await tx.auditEvent.create({ data: {
      actorId: user.id,
      actorRole: user.role,
      deskId,
      action: received ? "found_item.direct_receipt" : "found_item.create",
      subjectType: "FOUND_ITEM",
      subjectId: record.id,
      details: { mode: input.mode, status: record.status, version: record.version, physicalTag: record.physicalTag },
    } });
    const saved = await tx.foundItem.findUniqueOrThrow({ where: { id: record.id }, include: deskItemInclude });
    const response = { ...presentDeskItem(saved, deskId), mode: input.mode };
    await saveCommand(tx, user.id, route, key, input, response, 201);
    return response;
  });
}
