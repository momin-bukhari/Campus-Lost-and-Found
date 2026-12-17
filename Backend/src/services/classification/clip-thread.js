import { Blob } from "node:buffer";
import { parentPort, workerData } from "node:worker_threads";
import { env, pipeline, RawImage } from "@huggingface/transformers";

const modelId = "Xenova/clip-vit-base-patch32";
const revision = "6b7c523703ae26e39be4b03774966f8571c7f523";
const dtype = "q8";
const modelVersion = `${modelId}@${revision}:${dtype}`;

if (workerData.cacheDirectory) env.cacheDir = workerData.cacheDirectory;
env.allowRemoteModels = !workerData.offline;
const pipe = await pipeline("zero-shot-image-classification", modelId, {
  revision, device: "cpu", dtype,
  session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 },
});
parentPort.postMessage({ ready: true });

parentPort.on("message", async ({ photos, labels }) => {
  try {
    // Give CLIP an alternative even when the campus has only one active label.
    const other = "an object outside the campus lost and found categories";
    const candidates = labels.includes(other) ? labels : [...labels, other];
    const images = await Promise.all(photos.map((photo) => RawImage.fromBlob(new Blob([photo], { type: "image/jpeg" }))));
    const results = await pipe(images, candidates, { hypothesis_template: "A photo of {}." });
    const allowed = new Set(labels);
    let best;
    for (const scores of results) {
      for (const prediction of scores) {
        if (allowed.has(prediction.label) && (!best || prediction.score > best.score)) best = prediction;
      }
    }
    if (!best) throw new Error("No category score was returned.");
    parentPort.postMessage({ prediction: { ...best, model: modelVersion } });
  } catch {
    parentPort.postMessage({ failed: true });
  }
});
