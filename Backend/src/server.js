import { env } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import { createApp } from "./app.js";
import { runClassification } from "./jobs/classification-runner.js";
import { createConfiguredPhotoStore } from "./services/file-storage/photo-store.js";

const photoStore = createConfiguredPhotoStore(env);
const app = createApp({ photoStore });
const controller = new globalThis.AbortController();
let classification;
const server = app.listen({ port: env.PORT, host: env.HOST }, () => {
  console.log(`Backend listening on ${env.HOST ?? "all interfaces"}:${env.PORT}`);
  if (env.CLASSIFICATION_EMBEDDED) {
    console.log("Embedded photo classification enabled.");
    classification = runClassification({
      db: prisma, store: photoStore, signal: controller.signal, embedded: true,
    }).catch(() => console.error("Embedded photo classification stopped unexpectedly."));
  }
});

async function shutdown(signal) {
  if (controller.signal.aborted) return;
  console.log(`${signal} received. Closing HTTP server.`);
  controller.abort();
  await Promise.all([classification, new Promise((resolve) => server.close(resolve))]);
  await prisma.$disconnect();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
