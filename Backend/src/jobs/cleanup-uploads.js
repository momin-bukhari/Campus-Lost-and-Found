import { env } from "../config/env.js";
import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "../config/prisma.js";
import { createConfiguredPhotoStore } from "../services/file-storage/photo-store.js";
import { cleanupStagedPhotos } from "../services/file-storage/staged-photos.js";

const store = createConfiguredPhotoStore(env);
const watch = process.argv.includes("--watch");
const stop = new globalThis.AbortController();
process.once("SIGINT", () => stop.abort());
process.once("SIGTERM", () => stop.abort());

try {
  do {
    try {
      const removed = await cleanupStagedPhotos({ db: prisma, store });
      if (removed || !watch) console.log(`Removed ${removed} expired or orphaned photo objects.`);
    } catch (error) {
      if (!watch) throw error;
      console.error("Photo cleanup failed. The next pass will retry.");
    }
    if (watch && !stop.signal.aborted) {
      await sleep(300_000, undefined, { signal: stop.signal }).catch((error) => {
        if (error.name !== "AbortError") throw error;
      });
    }
  } while (watch && !stop.signal.aborted);
} finally {
  await prisma.$disconnect();
}
