import { AppError } from "../../../middleware/errors.js";
import { deskItemInclude, presentDeskItem } from "../data/desk-item.data.js";
import { foundItemInclude, queueClassification, requireFoundReference } from "../data/found-item.data.js";
import { runDeskItemCommand } from "./desk-item-command.js";
import { deskPhotoChanges } from "./desk-item-photos.js";

function audit(tx, user, deskId, id, action, details) {
  return tx.auditEvent.create({ data: {
    actorId: user.id, actorRole: user.role, deskId, subjectType: "FOUND_ITEM", subjectId: id, action, details,
  } });
}

export function editAtDesk(user, deskId, id, input, key) {
  return runDeskItemCommand(user, deskId, id, input, key, "", async (tx) => {
    const record = await tx.foundItem.findUniqueOrThrow({ where: { id }, include: { photos: foundItemInclude.photos } });
    if (record.status === "WITHDRAWN") throw new AppError(409, "INVALID_TRANSITION", "The report is withdrawn.");
    const { description, safeDisplayText, foundLocationId, shelf } = input;
    if (foundLocationId) {
      const location = await tx.location.findUnique({ where: { id: foundLocationId }, select: { isActive: true } });
      requireFoundReference(location, "foundLocationId");
    }
    const changes = await deskPhotoChanges(tx, user, record, input, new Date());
    const saved = await tx.foundItem.update({
      where: { id }, include: deskItemInclude,
      data: { description, safeDisplayText, foundLocationId, shelf, ...changes.data, version: { increment: 1 } },
    });
    if (changes.refreshClassification) await queueClassification(tx, saved);
    const before = {}, after = {};
    for (const field of ["description", "safeDisplayText", "foundLocationId", "shelf", "categoryId"]) {
      if (input[field] !== undefined) {
        before[field] = record[field];
        after[field] = saved[field];
      }
    }
    if (input.photos) {
      before.photos = record.photos.map(({ id }) => id);
      after.photos = saved.photos.map(({ id }) => id);
    }
    await audit(tx, user, deskId, id, "found_item.desk_edit", { before, after, version: saved.version });
    return { ...presentDeskItem(saved, deskId), safeDisplayText: saved.safeDisplayText };
  });
}

export function reclassifyAtDesk(user, deskId, id, input, key) {
  return runDeskItemCommand(user, deskId, id, input, key, "reclassify", async (tx, item) => {
    if (item.status === "WITHDRAWN") throw new AppError(409, "INVALID_TRANSITION", "The report is withdrawn.");
    const saved = await tx.foundItem.update({ where: { id }, include: deskItemInclude, data: {
      version: { increment: 1 }, photoRevision: { increment: 1 }, categoryId: null, classificationStatus: "PENDING",
      predictedCategoryId: null, predictionConfidence: null, predictionModel: null, predictedAt: null,
    } });
    await queueClassification(tx, saved);
    await audit(tx, user, deskId, id, "found_item.reclassify", { photoRevision: saved.photoRevision, version: saved.version });
    return presentDeskItem(saved, deskId);
  }, 202);
}

export function noteAtDesk(user, deskId, id, input, key) {
  return runDeskItemCommand(user, deskId, id, input, key, "notes", async (tx) => {
    const note = await tx.internalNote.create({
      data: { foundItemId: id, authorId: user.id, body: input.text },
      select: { id: true, body: true, createdAt: true, author: { select: { id: true, name: true } } },
    });
    const { version } = await tx.foundItem.update({ where: { id }, data: { version: { increment: 1 } }, select: { version: true } });
    await audit(tx, user, deskId, id, "found_item.note_added", { noteId: note.id, version });
    return { ...note, version };
  }, 201);
}
