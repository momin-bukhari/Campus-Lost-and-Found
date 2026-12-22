import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { createConfiguredPhotoStore } from "./services/file-storage/photo-store.js";

const app = createApp({ photoStore: createConfiguredPhotoStore(env) });
const server = app.listen({ port: env.PORT, host: env.HOST }, () => {
  console.log(`Backend listening on ${env.HOST ?? "all interfaces"}:${env.PORT}`);
});

function shutdown(signal) {
  console.log(`${signal} received; closing HTTP server.`);
  server.close(() => process.exit(0));
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
