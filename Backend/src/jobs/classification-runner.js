import { setTimeout as sleep } from "node:timers/promises";
import { createClipClassifier } from "../services/classification/clip.js";
import { classificationKinds, createFoundItemClassificationWorker } from "./found-item-classification.js";

export function configuredClassifier() {
  return createClipClassifier({
    cacheDirectory: process.env.CLASSIFICATION_MODEL_CACHE || undefined,
    offline: process.env.CLASSIFICATION_OFFLINE === "true",
  });
}

// Prepare before taking a 60-second job lease. A cold model download can take longer.
export async function runClassification({ db, store, signal, classifier = configuredClassifier(), embedded = false }) {
  const processJob = createFoundItemClassificationWorker({
    db, store,
    classify(photos, labels) {
      signal.throwIfAborted();
      return classifier.classify(photos, labels);
    },
  });
  let ready = false;
  let lastActive = 0;
  let stopping;
  const stop = () => { stopping = classifier.close(); };
  signal.addEventListener("abort", stop, { once: true });
  try {
    while (!signal.aborted) {
      let delay = 2000;
      try {
        if (!ready && embedded) {
          const now = new Date();
          const due = await db.outboxJob.findFirst({
            where: {
              kind: { in: classificationKinds }, status: "QUEUED", nextAttemptAt: { lte: now },
              OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
            },
            select: { id: true },
          });
          if (!due) {
            await sleep(delay, undefined, { signal });
            continue;
          }
        }
        if (signal.aborted) break;
        await classifier.prepare();
        if (signal.aborted) break;
        if (!ready) {
          console.log("Photo classifier ready.");
          lastActive = Date.now();
          ready = true;
        }
        const result = await processJob();
        if (result) {
          console.log(`Classification job ${result.jobId}: ${result.outcome}`);
          lastActive = Date.now();
          delay = 100;
        } else if (embedded && Date.now() - lastActive >= 15000) {
          await classifier.close();
          ready = false;
        }
      } catch {
        if (signal.aborted) break;
        console.error("Classification unavailable. Retrying in 30 seconds.");
        delay = 30000;
      }
      await sleep(delay, undefined, { signal }).catch((error) => {
        if (error.name !== "AbortError") throw error;
      });
    }
  } finally {
    signal.removeEventListener("abort", stop);
    await (stopping ?? classifier.close());
  }
}
