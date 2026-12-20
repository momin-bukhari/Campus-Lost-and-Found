import { replaceReportPhotos } from "../../../services/file-storage/staged-photos.js";
import { requireFoundReference } from "../data/found-item.data.js";

export async function deskPhotoChanges(tx, user, record, input, now) {
  const photosChanged = input.photos && (input.photos.length !== record.photos.length
    || input.photos.some(({ id: retainedId }, index) => retainedId !== record.photos[index]?.id));
  if (input.categoryId) {
    const category = await tx.category.findUnique({ where: { id: input.categoryId }, select: { isActive: true } });
    requireFoundReference(category, "categoryId");
  }
  if (photosChanged) {
    await replaceReportPhotos(tx, { record, photos: input.photos, uploaderId: user.id, purpose: "FOUND", now });
  }
  const refreshClassification = photosChanged && input.categoryId === undefined && record.classificationStatus !== "CORRECTED";
  return {
    refreshClassification,
    data: {
      ...(photosChanged ? {
        photoRevision: { increment: 1 },
        predictedCategoryId: null,
        predictionConfidence: null,
        predictionModel: null,
        predictedAt: null,
      } : {}),
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId, classificationStatus: "CORRECTED" } : {}),
      ...(refreshClassification ? { categoryId: null, classificationStatus: "PENDING" } : {}),
    },
  };
}
