import { setTimeout as sleep } from "node:timers/promises";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { createClipClassifier } from "../services/classification/clip.js";
import { createConfiguredPhotoStore } from "../services/file-storage/photo-store.js";
import { createFoundItemClassificationWorker } from "./found-item-classification.js";

const classifier = createClipClassifier({
  cacheDirectory: process.env.CLASSIFICATION_MODEL_CACHE || undefined,
  offline: process.env.CLASSIFICATION_OFFLINE === "true",
});
const processJob = createFoundItemClassificationWorker({
  db: prisma, store: createConfiguredPhotoStore(env), classify: classifier.classify,
});

const shutdown = new globalThis.AbortController();
process.once("SIGINT", () => shutdown.abort());
process.once("SIGTERM", () => shutdown.abort());

async function pause(delay) {
  await sleep(delay, undefined, { signal: shutdown.signal }).catch((error) => {
    if (error.name !== "AbortError") throw error;
  });
}

console.log("Found-item classification worker started.");
try {
  while (!shutdown.signal.aborted) {
    try {
      await classifier.prepare();
      if (shutdown.signal.aborted) break;
      const result = await processJob();
      if (result) console.log(`Classification job ${result.jobId}: ${result.outcome}`);
      await pause(result ? 500 : 2_000);
    } catch {
      if (shutdown.signal.aborted) break;
      console.error("The classification worker could not process a job. It will retry.");
      await pause(30_000);
    }
  }
} finally {
  await classifier.close();
  await prisma.$disconnect();
}
