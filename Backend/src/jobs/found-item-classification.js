import { suggestionKind, suggestDetails } from "../services/classification/photo-suggestion.js";
import { runSerializableCommand } from "../services/command-replay.js";
import { leaseOutboxJob } from "./outbox-lease.js";

const retryDelays = [30_000, 120_000, 480_000];
export const classificationKinds = ["CLASSIFY_FOUND_ITEM", suggestionKind];
const activeCategorySelect = { id: true, name: true };

function eligible(item, photoRevision) {
  return item && item.status !== "WITHDRAWN"
    && item.classificationStatus === "PENDING" && item.photoRevision === photoRevision;
}

export function createFoundItemClassificationWorker({ db, store, classify, now = () => new Date() }) {
  return async function processJob() {
    const job = await leaseOutboxJob(db, classificationKinds, now());
    if (!job) return null;
    const { foundItemId, photoRevision } = job.payload;
    const whereLease = { id: job.id, leaseToken: job.leaseToken, status: "QUEUED" };

    async function settle(tx, outcome, data) {
      const { count } = await tx.outboxJob.updateMany({
        where: whereLease, data: { ...data, leaseToken: null, leaseUntil: null },
      });
      return { jobId: job.id, outcome: count ? outcome : "lease_lost" };
    }

    function complete(tx, outcome) {
      return settle(tx, outcome, { status: "COMPLETED", completedAt: now() });
    }

    async function retry(reason) {
      const delay = retryDelays[job.attempts];
      return settle(db, delay ? "retry_scheduled" : "failed", {
        attempts: { increment: 1 },
        ...(delay ? { nextAttemptAt: new Date(now().getTime() + delay) } : {
          status: "FAILED", payload: { foundItemId, photoRevision, reason },
        }),
      });
    }

    if (job.kind === suggestionKind) {
      let payload;
      try {
        payload = await suggestDetails({ db, store, classify, handle: job.payload.handle, now: now() });
      } catch {
        // Suggestions are optional. Keep manual reporting available on inference failures.
      }
      return settle(db, payload ? "suggested" : "unavailable", {
        status: payload ? "COMPLETED" : "FAILED", completedAt: now(), payload: payload ?? {},
      });
    }

    const item = await db.foundItem.findUnique({
      where: { id: foundItemId },
      select: {
        status: true, classificationStatus: true, photoRevision: true,
        photos: { where: { removedAt: null }, orderBy: { slot: "asc" }, select: { storagePath: true } },
      },
    });
    if (!eligible(item, photoRevision)) return complete(db, "superseded");
    const categories = await db.category.findMany({
      where: { isActive: true }, select: activeCategorySelect, orderBy: { id: "asc" },
    });
    if (!categories.length || !item.photos.length) return retry("missing_inputs");

    let prediction;
    try {
      const photos = await Promise.all(item.photos.map(({ storagePath }) => store.read(storagePath, "thumb")));
      prediction = await classify(photos, categories.map(({ name }) => name));
    } catch {
      return retry("inference_unavailable");
    }
    const category = categories.find(({ name }) => name === prediction?.label);
    if (!category || typeof prediction.model !== "string" || !prediction.model.trim()
      || !Number.isFinite(prediction.score) || prediction.score < 0 || prediction.score > 1) {
      return retry("invalid_prediction");
    }

    const result = await runSerializableCommand(db, async (tx) => {
      await tx.$queryRaw`SELECT id FROM campus."FoundItem" WHERE id = ${foundItemId}::uuid FOR UPDATE`;
      const current = await tx.foundItem.findUnique({
        where: { id: foundItemId },
        select: { status: true, classificationStatus: true, photoRevision: true, deskId: true },
      });
      if (!eligible(current, photoRevision)) return complete(tx, "superseded");
      const currentCategories = await tx.category.findMany({
        where: { isActive: true }, select: activeCategorySelect, orderBy: { id: "asc" },
      });
      if (currentCategories.length !== categories.length || currentCategories.some(({ id, name }, index) =>
        id !== categories[index].id || name !== categories[index].name)) return null;

      const settings = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 }, select: { confidenceThreshold: true } });
      const accepted = prediction.score >= settings.confidenceThreshold;
      const settled = await complete(tx, accepted ? "classified" : "uncertain");
      if (settled.outcome === "lease_lost") return settled;
      const saved = await tx.foundItem.update({
        where: { id: foundItemId },
        data: {
          categoryId: accepted ? category.id : null,
          classificationStatus: accepted ? "CLASSIFIED" : "UNCERTAIN",
          predictedCategoryId: category.id,
          predictionConfidence: prediction.score,
          predictionModel: prediction.model,
          predictedAt: now(),
          version: { increment: 1 },
        },
        select: { version: true, classificationStatus: true },
      });
      await tx.auditEvent.create({ data: {
        action: "found_item.classification",
        subjectType: "FOUND_ITEM", subjectId: foundItemId, deskId: current.deskId,
        details: {
          ...saved, photoRevision, predictedCategoryId: category.id, confidence: prediction.score, model: prediction.model,
        },
      } });
      return settled;
    });
    return result ?? retry("category_labels_changed");
  };
}
