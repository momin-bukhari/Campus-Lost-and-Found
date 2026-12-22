import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { createConfiguredPhotoStore } from "../services/file-storage/photo-store.js";
import { runClassification } from "./classification-runner.js";

const shutdown = new globalThis.AbortController();
process.once("SIGINT", () => shutdown.abort());
process.once("SIGTERM", () => shutdown.abort());

console.log("Found-item classification worker started.");
try {
  await runClassification({ db: prisma, store: createConfiguredPhotoStore(env), signal: shutdown.signal });
} finally {
  await prisma.$disconnect();
}
