import { prisma } from "../../../config/prisma.js";
import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import { requireDeskScope, servedDeskLocations } from "../../desks/data/desk-scope.js";
import { foundItemDeskWhere, queueClassification } from "../data/found-item.data.js";
import { deskItemInclude, presentDeskItem } from "../data/desk-item.data.js";

async function selectMergePhotos(tx, primary, duplicate, selected) {
  const photos = new Map([...primary.photos, ...duplicate.photos].map((photo) => [photo.id, photo]));
  if (selected.some((id) => !photos.has(id))) {
    throw new AppError(422, "INVALID_PHOTO", "Select active photos from the two reports.");
  }
  if (selected.length === primary.photos.length && selected.every((id, i) => id === primary.photos[i].id)) return false;

  await tx.reportPhoto.updateMany({ where: { foundItemId: primary.id, removedAt: null }, data: { removedAt: new Date() } });
  for (const [index, id] of selected.entries()) {
    const photo = photos.get(id);
    const slot = index + 1;
    if (photo.foundItemId === primary.id) {
      await tx.reportPhoto.update({ where: { id }, data: { slot, removedAt: null } });
    } else {
      // Both reports retain a reference to the immutable image.
      await tx.reportPhoto.create({ data: { foundItemId: primary.id, slot, storagePath: photo.storagePath } });
    }
  }
  return true;
}

export function mergeAtDesk(user, deskId, id, input, key) {
  const route = `POST:/desks/${deskId}/items/${id}/merge`;
  const { duplicateId } = input;
  if (id === duplicateId) throw new AppError(422, "INVALID_DUPLICATE", "Select two different reports.");
  const ids = [id, duplicateId];
  return runSerializableCommand(prisma, async (tx) => {
    const desk = await requireDeskScope(tx, user, deskId, { write: true });
    const { locationIds } = await servedDeskLocations(tx, desk);
    const records = await tx.foundItem.findMany({
      where: { id: { in: ids }, ...foundItemDeskWhere(deskId, locationIds) },
      include: { photos: { where: { removedAt: null }, orderBy: { slot: "asc" } } },
    });
    if (records.length !== 2) throw new AppError(404, "NOT_FOUND", "The selected reports are unavailable.");
    const cached = await replayCommand(tx, user.id, route, key, input);
    if (cached) return cached;
    await tx.$queryRaw`SELECT id FROM campus."FoundItem" WHERE id IN (${id}::uuid, ${duplicateId}::uuid) ORDER BY id FOR UPDATE`;
    const primary = records.find((item) => item.id === id);
    const duplicate = records.find((item) => item.id === duplicateId);
    if (primary.version !== input.expectedVersion || duplicate.version !== input.duplicateExpectedVersion) {
      throw new AppError(409, "STALE_VERSION", "A report has changed. Reload both reports.");
    }
    const unavailable = records.some((item) => item.mergedIntoId || ["WITHDRAWN", "COLLECTED"].includes(item.status));
    if (unavailable || primary.deskId !== duplicate.deskId ||
        (duplicate.status === "HELD_AT_DESK" && primary.status !== "HELD_AT_DESK") ||
        await tx.foundItem.count({ where: { mergedIntoId: { in: ids } } }) ||
        await tx.handover.count({ where: { foundItemId: { in: ids }, reversedAt: null } })) {
      throw new AppError(409, "INVALID_TRANSITION", "The reports cannot be merged in their current custody or merge state.");
    }

    const changedPhotos = await selectMergePhotos(tx, primary, duplicate, input.photoIds);
    const classify = changedPhotos && primary.classificationStatus !== "CORRECTED";
    const saved = await tx.foundItem.update({
      where: { id }, include: deskItemInclude, data: {
        version: { increment: 1 },
        ...(changedPhotos ? { photoRevision: { increment: 1 }, predictedCategoryId: null, predictionConfidence: null,
          predictionModel: null, predictedAt: null } : {}),
        ...(classify ? { categoryId: null, classificationStatus: "PENDING" } : {}),
      },
    });
    if (classify) await queueClassification(tx, saved);
    const withdrawn = await tx.foundItem.update({
      where: { id: duplicateId }, data: { status: "WITHDRAWN", mergedIntoId: id, version: { increment: 1 } },
    });
    const closed = await tx.claim.updateManyAndReturn({
      where: { foundItemId: duplicateId, status: "ACTIVE" }, data: { status: "CLOSED" }, select: { id: true },
    });
    const details = {
      primaryId: id, duplicateId, reason: input.reason, primaryVersion: saved.version, duplicateVersion: withdrawn.version,
      duplicatePreviousStatus: duplicate.status, selectedPhotoIds: input.photoIds, closedClaimIds: closed.map((claim) => claim.id),
    };
    await tx.auditEvent.createMany({ data: ids.map((subjectId) => ({
      actorId: user.id, actorRole: user.role, deskId, action: "found_item.merged", subjectType: "FOUND_ITEM", subjectId, details,
    })) });
    const response = { primary: presentDeskItem(saved, deskId), duplicate: { id: duplicateId, status: withdrawn.status,
      version: withdrawn.version, mergedIntoId: id } };
    await saveCommand(tx, user.id, route, key, input, response);
    return response;
  });
}
