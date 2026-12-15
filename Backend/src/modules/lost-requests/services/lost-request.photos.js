import { AppError } from "../../../middleware/errors.js";
import { attachStagedPhoto } from "../../../services/file-storage/staged-photos.js";

export async function replaceLostRequestPhotos(tx, { record, photos = [], uploaderId, now }) {
  const current = new Set((record.photos ?? []).map(({ id }) => id));
  if (photos.some(({ id }) => id && !current.has(id))) {
    throw new AppError(422, "INVALID_PHOTO", "A retained photo must belong to this lost request.");
  }
  if (current.size) {
    await tx.reportPhoto.updateMany({ where: { lostRequestId: record.id, removedAt: null }, data: { removedAt: now } });
  }
  const ids = [];
  for (const [index, { id, handle }] of photos.entries()) {
    const slot = index + 1;
    if (id) {
      await tx.reportPhoto.update({ where: { id }, data: { slot, removedAt: null } });
      ids.push(id);
    } else {
      ids.push(await attachStagedPhoto(tx, { handle, uploaderId, purpose: "LOST", parentId: record.id, slot, now }));
    }
  }
  return ids;
}
