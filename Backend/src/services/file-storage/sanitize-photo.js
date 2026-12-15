import { Worker } from "node:worker_threads";
import { AppError } from "../../middleware/errors.js";

export async function sanitizePhoto(bytes) {
  const worker = new Worker(new URL("./photo-image-worker.js", import.meta.url), {
    workerData: bytes,
    resourceLimits: { maxOldGenerationSizeMb: 64 },
  });
  let timer;
  try {
    const { images, code } = await new Promise((resolve, reject) => {
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("Image worker exited before responding.")));
      timer = setTimeout(() => resolve({ code: "INVALID_IMAGE" }), 12_000);
    });
    if (code === "UNSUPPORTED_IMAGE") throw new AppError(415, code, "Upload a JPEG, PNG, WebP or HEIC image.");
    if (!images) throw new AppError(422, "INVALID_IMAGE", "The image could not be decoded within the upload limits.");
    return { full: Buffer.from(images.full), thumb: Buffer.from(images.thumb) };
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
