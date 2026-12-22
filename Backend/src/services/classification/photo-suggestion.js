import { AppError } from "../../middleware/errors.js";

export const suggestionKind = "SUGGEST_REPORT_DETAILS";
const eventKey = (handle) => "photo.suggest:" + handle;

export async function requestSuggestion(db, uploaderId, handle) {
  const photo = await db.stagedUpload.findFirst({
    where: { id: handle, uploaderId, consumedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (!photo) throw new AppError(422, "INVALID_UPLOAD", "Upload the photo again.");
  const key = eventKey(handle);
  const job = await db.outboxJob.upsert({
    where: { eventKey: key }, update: {},
    create: { eventKey: key, kind: suggestionKind, payload: { handle } },
  });
  if (job.status === "QUEUED") return { status: "pending" };
  if (job.status === "FAILED") return { status: "unavailable" };
  const { categoryId, description, score, confident } = job.payload;
  return { status: confident ? "ready" : "uncertain", categoryId, description, score };
}

// Use concrete object names for broad campus categories. Explicit category names take priority.
const objects = new Map([
  ["electronics", ["Mobile phone", "Laptop", "Tablet", "Calculator", "Charger", "Headphones", "Earbuds", "USB drive", "Charging cable"]],
  ["bags & backpacks", ["Backpack", "Handbag", "Tote bag", "Laptop bag"]],
  ["books & documents", ["Book", "Notebook", "Document", "Folder"]],
  ["clothing", ["Jacket", "Sweater", "Scarf", "Shirt", "Cap"]],
  ["wallets & id cards", ["Wallet", "ID card"]],
  ["water bottles & lunch boxes", ["Water bottle", "Lunch box"]],
  ["stationery", ["Pen", "Pencil", "Pencil case", "Ruler", "Eraser"]],
  ["accessories", ["Watch", "Glasses", "Bracelet", "Ring", "Umbrella"]],
]);

export async function suggestDetails({ db, store, classify, handle, now }) {
  const photo = await db.stagedUpload.findFirst({
    where: { id: handle, consumedAt: null, expiresAt: { gt: now } }, select: { storagePath: true },
  });
  if (!photo) return null;
  const categories = await db.category.findMany({ where: { isActive: true }, select: { id: true, name: true } });
  if (!categories.length) return null;
  const { confidenceThreshold } = await db.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
  const photos = [await store.read(photo.storagePath, "thumb")];
  const labels = new Map(categories.map((category) => [category.name.toLowerCase(), category]));
  const candidates = new Map(categories.map((category) => [category.name, category]));
  for (const [name, category] of labels) {
    for (const item of objects.get(name) ?? []) {
      if (!labels.has(item.toLowerCase())) candidates.set(item, category);
    }
  }
  const { label, score, model } = await classify(photos, [...candidates.keys()]);
  const category = candidates.get(label);
  if (!category || !Number.isFinite(score) || score < 0 || score > 1) return null;
  const confident = score >= confidenceThreshold && label.toLowerCase() !== "other";
  return { categoryId: category.id, score, confident, model, description: confident ? label : "" };
}

export async function reviewedCategory(tx, categoryId, handle) {
  if (!categoryId) return {};
  const category = await tx.category.findFirst({ where: { id: categoryId, isActive: true } });
  if (!category) throw new AppError(422, "INVALID_REFERENCE", "Select an active category.");
  const job = await tx.outboxJob.findUnique({ where: { eventKey: eventKey(handle) } });
  const result = job?.status === "COMPLETED" ? job.payload : null;
  return {
    categoryId, classificationStatus: "CLASSIFIED",
    ...(result && {
      predictedCategoryId: result.categoryId, predictionConfidence: result.score,
      predictionModel: result.model, predictedAt: job.completedAt,
    }),
  };
}
