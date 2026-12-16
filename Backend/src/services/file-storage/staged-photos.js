import { randomUUID } from "node:crypto";
import { AppError } from "../../middleware/errors.js";

const UPLOAD_LIFETIME_MS = 60 * 60 * 1_000;

export async function stagePhoto({ db, store, images, user, purpose }) {
  const expiresAt = new Date(Date.now() + UPLOAD_LIFETIME_MS);
  const storagePath = await store.put(randomUUID(), images);
  const row = await db.stagedUpload.create({
    data: { uploaderId: user.id, purpose, expiresAt, storagePath },
    select: { id: true, expiresAt: true },
  });
  return { handle: row.id, expiresAt: row.expiresAt, thumbnail: `data:image/jpeg;base64,${images.thumb.toString("base64")}` };
}

export async function attachStagedPhoto(tx, { handle, uploaderId, purpose, parentId, slot, now }) {
  const where = { id: handle, uploaderId, purpose, consumedAt: null, expiresAt: { gt: now } };
  const unavailable = new AppError(422, "INVALID_UPLOAD", "The photo upload is unavailable. Upload the photo again.");
  const upload = await tx.stagedUpload.findFirst({ where, select: { storagePath: true } });
  if (!upload) throw unavailable;

  const parent = purpose === "LOST" ? { lostRequestId: parentId } : { foundItemId: parentId };
  const photo = await tx.reportPhoto.create({
    data: { ...parent, slot, storagePath: upload.storagePath },
    select: { id: true },
  });
  const result = await tx.stagedUpload.updateMany({ where, data: { consumedAt: now, photoId: photo.id } });
  if (result.count !== 1) throw unavailable;
  return photo.id;
}

export async function replaceReportPhotos(tx, { record, photos, uploaderId, purpose, now }) {
  const current = new Set(record.photos.map(({ id }) => id));
  const parent = purpose === "LOST" ? { lostRequestId: record.id } : { foundItemId: record.id };
  if (photos.some(({ id }) => id && !current.has(id))) {
    const report = purpose === "LOST" ? "lost request" : "found report";
    throw new AppError(422, "INVALID_PHOTO", `A retained photo must belong to this ${report}.`);
  }
  if (current.size) {
    await tx.reportPhoto.updateMany({ where: { ...parent, removedAt: null }, data: { removedAt: now } });
  }
  const ids = [];
  for (const [index, { id, handle }] of photos.entries()) {
    const slot = index + 1;
    if (id) {
      await tx.reportPhoto.update({ where: { id }, data: { slot, removedAt: null } });
      ids.push(id);
    } else {
      ids.push(await attachStagedPhoto(tx, { handle, uploaderId, purpose, parentId: record.id, slot, now }));
    }
  }
  return ids;
}

export async function cleanupStagedPhotos({ db, store, now = new Date() }) {
  let removed = 0;
  // Delete expired rows first. A concurrent report save can only adopt an unexpired,
  // unconsumed handle. The final sweep also recovers files left by interrupted writes.
  for (;;) {
    const expired = await db.stagedUpload.findMany({
      where: { consumedAt: null, expiresAt: { lte: now } },
      select: { id: true, storagePath: true }, take: 100,
    });
    if (expired.length === 0) break;
    for (const upload of expired) {
      const result = await db.stagedUpload.deleteMany({
        where: { id: upload.id, consumedAt: null, expiresAt: { lte: now } },
      });
      if (result.count) {
        await store.remove(upload.storagePath);
        removed++;
      }
    }
  }

  async function removeUnreferenced(keys) {
    if (!keys.length) return;
    const where = { storagePath: { in: keys } };
    const select = { storagePath: true };
    const [uploads, photos] = await Promise.all([
      db.stagedUpload.findMany({ where, select }),
      db.reportPhoto.findMany({ where, select }),
    ]);
    const referenced = new Set([...uploads, ...photos].map(({ storagePath }) => storagePath));
    for (const key of keys.filter((candidate) => !referenced.has(candidate))) {
      await store.remove(key);
      removed++;
    }
  }

  const candidates = [];
  for await (const key of store.olderThan(new Date(now.getTime() - UPLOAD_LIFETIME_MS))) {
    candidates.push(key);
    if (candidates.length === 100) await removeUnreferenced(candidates.splice(0));
  }
  await removeUnreferenced(candidates);
  return removed;
}
