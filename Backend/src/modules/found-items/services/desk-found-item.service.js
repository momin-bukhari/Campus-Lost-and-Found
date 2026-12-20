import { prisma } from "../../../config/prisma.js";
import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import { replaceReportPhotos } from "../../../services/file-storage/staged-photos.js";
import { requireDeskScope } from "../../desks/data/desk-scope.js";
import {
  DAY_MS, checkFoundQuota, checkFoundTime, foundItemInclude, lockFinder,
  persistFoundIntake, queueClassification, requireFoundReference,
} from "../data/found-item.data.js";
import { deskItemInclude, presentDeskItem } from "../data/desk-item.data.js";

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

    const response = await verifyDropoffItem(tx, user, deskId, id, input);
    await saveCommand(tx, user.id, route, key, input, response);
    return response;
  });
}

async function verifyDropoffItem(tx, user, deskId, id, input) {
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
  return presentDeskItem(saved, deskId);
}

export async function bulkVerifyAtDesk(user, deskId, input, key) {
  const route = `POST:/desks/${deskId}/bulk-verify`;
  // Bind the whole batch before processing rows so an interrupted key cannot be repurposed.
  await runSerializableCommand(prisma, async (tx) => {
    await requireDeskScope(tx, user, deskId, { write: true });
    if (!await replayCommand(tx, user.id, route, key, input)) {
      await saveCommand(tx, user.id, route, key, input, { accepted: true });
    }
  });

  const results = [];
  for (const { itemId, expectedVersion } of input.items) {
    const rowRoute = `${route}/${itemId}`;
    const rowInput = { outcome: input.outcome, expectedVersion, reason: input.reason };
    const result = await runSerializableCommand(prisma, async (tx) => {
      await requireDeskScope(tx, user, deskId, { write: true });
      const cached = await replayCommand(tx, user.id, rowRoute, key, rowInput);
      if (cached) return cached;

      let row;
      try {
        const item = await verifyDropoffItem(tx, user, deskId, itemId, rowInput);
        row = { itemId, result: "VERIFIED", status: item.status, version: item.version, physicalTag: item.physicalTag };
      } catch (error) {
        if (!(error instanceof AppError) || !["NOT_FOUND", "STALE_VERSION", "INVALID_TRANSITION"].includes(error.code)) throw error;
        row = { itemId, result: error.code === "NOT_FOUND" ? "UNAVAILABLE" : error.code };
      }
      await saveCommand(tx, user.id, rowRoute, key, rowInput, row);
      return row;
    });
    results.push(result);
  }
  return results;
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

export function changeCustody(user, deskId, id, input, key) {
  const route = `POST:/desks/${deskId}/items/${id}/custody`;
  return runSerializableCommand(prisma, async (tx) => {
    await requireDeskScope(tx, user, deskId, { write: true });
    const cached = await replayCommand(tx, user.id, route, key, input);
    if (cached) return cached;

    const [item] = await tx.$queryRaw`
      SELECT status::text, version, "verifiedAt", "visibleUntil" FROM campus."FoundItem"
      WHERE id = ${id}::uuid AND "deskId" = ${deskId}::uuid FOR UPDATE
    `;
    if (!item) throw new AppError(404, "NOT_FOUND", "Found report was not found at this desk.");
    if (item.version !== input.expectedVersion) {
      throw new AppError(409, "STALE_VERSION", "This found report has changed. Reload it and try again.");
    }

    const missing = input.action === "MARK_MISSING";
    if (item.status !== (missing ? "HELD_AT_DESK" : "NOT_FOUND_AT_DESK")) {
      throw new AppError(409, "INVALID_TRANSITION", "This custody change is unavailable for the current item status.");
    }

    const data = { status: missing ? "NOT_FOUND_AT_DESK" : "HELD_AT_DESK", version: { increment: 1 } };
    let closedClaims = [];
    if (missing) {
      // The claim_outcome database trigger records one neutral inbox notice per closure.
      closedClaims = await tx.claim.updateManyAndReturn({
        where: { foundItemId: id, status: "ACTIVE" }, data: { status: "CLOSED" }, select: { id: true },
      });
    } else {
      const settings = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
      data.verifiedAt = new Date();
      data.visibleUntil = new Date(data.verifiedAt.getTime() + settings.visibilityDays * DAY_MS);
    }
    const saved = await tx.foundItem.update({ where: { id }, data, include: deskItemInclude });
    const note = await tx.internalNote.create({ data: { foundItemId: id, authorId: user.id, body: input.note } });
    await tx.auditEvent.create({ data: {
      actorId: user.id, actorRole: user.role, deskId, subjectType: "FOUND_ITEM", subjectId: id,
      action: missing ? "found_item.marked_missing" : "found_item.found_again",
      details: {
        from: item.status, to: saved.status, version: saved.version, noteId: note.id,
        previousVerifiedAt: item.verifiedAt, previousVisibleUntil: item.visibleUntil,
        verifiedAt: saved.verifiedAt, visibleUntil: saved.visibleUntil,
        closedClaimIds: closedClaims.map(({ id }) => id),
      },
    } });
    const response = presentDeskItem(saved, deskId);
    await saveCommand(tx, user.id, route, key, input, response);
    return response;
  });
}
