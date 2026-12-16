import { replaceReportPhotos } from "../../../services/file-storage/staged-photos.js";

export function replaceLostRequestPhotos(tx, { record, photos = [], uploaderId, now }) {
  return replaceReportPhotos(tx, {
    record: { ...record, photos: record.photos ?? [] }, photos, uploaderId, now, purpose: "LOST",
  });
}
