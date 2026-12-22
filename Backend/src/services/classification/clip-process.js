import { Blob } from "node:buffer";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { InferenceSession, Tensor } from "onnxruntime-node";
import {
  AutoProcessor, AutoTokenizer,
  cos_sim, env, RawImage, softmax,
} from "@huggingface/transformers";

const modelId = "Xenova/clip-vit-base-patch32";
const revision = "6b7c523703ae26e39be4b03774966f8571c7f523";
const dtype = "q8";
const modelVersion = `${modelId}@${revision}:${dtype}`;
const options = {
  intraOpNumThreads: 1, interOpNumThreads: 1,
  extra: { session: { disable_prepacking: "1" } },
};

if (process.env.CLASSIFICATION_MODEL_CACHE) env.cacheDir = process.env.CLASSIFICATION_MODEL_CACHE;
env.allowRemoteModels = process.env.CLASSIFICATION_OFFLINE !== "true";
process.once("disconnect", () => process.exit(0));

const tokenizer = await AutoTokenizer.from_pretrained(modelId, { revision });
const processor = await AutoProcessor.from_pretrained(modelId, { revision });
// Load ONNX from disk directly. Transformers.js 3.8 also buffers the cached
// file in a stream while ONNX opens it, duplicating the weights in memory.
async function encoderPath(kind) {
  const name = kind + "_model_quantized.onnx";
  const directory = join(env.cacheDir, modelId, revision, "onnx");
  const path = join(directory, name);
  if (existsSync(path)) return path;
  if (!env.allowRemoteModels) throw new Error("CLIP encoder missing from offline cache.");
  await mkdir(directory, { recursive: true });
  const temporary = path + "." + process.pid + ".part";
  try {
    const response = await fetch(`https://huggingface.co/${modelId}/resolve/${revision}/onnx/${name}`);
    if (!response.ok) throw new Error("CLIP download failed: " + response.status);
    await pipeline(response.body, createWriteStream(temporary));
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  return path;
}

const visionPath = await encoderPath("vision");
const textPath = await encoderPath("text");
const loadVision = () => InferenceSession.create(visionPath, options);
const loadText = () => InferenceSession.create(textPath, options);
// Verify both components before taking a lease. Keep just one encoder resident.
await (await loadVision()).release();
let text = await loadText();
let vision;
let labelKey;
let vectors;
process.send({ ready: true });

async function prepareLabels(candidates) {
  const key = JSON.stringify(candidates);
  if (labelKey === key && vision) return;
  if (vision) {
    await vision.release();
    vision = undefined;
  }
  text ??= await loadText();
  const next = [];
  // Bound the token batch even when administrators add more categories.
  for (let i = 0; i < candidates.length; i += 12) {
    const prompts = candidates.slice(i, i + 12).map((label) => `A photo of ${label}.`);
    const { input_ids } = tokenizer(prompts, { padding: true, truncation: true });
    const { text_embeds } = await text.run({ input_ids: new Tensor(input_ids.type, input_ids.data, input_ids.dims) });
    const width = text_embeds.dims[1];
    for (let offset = 0; offset < text_embeds.size; offset += width) {
      next.push(text_embeds.data.slice(offset, offset + width));
    }
  }
  await text.release();
  text = undefined;
  vision = await loadVision();
  vectors = next;
  labelKey = key;
}

process.on("message", async ({ photos, labels }) => {
  try {
    const other = "an object outside the campus lost and found categories";
    const candidates = labels.includes(other) ? labels : [...labels, other];
    await prepareLabels(candidates);
    let best;
    for (const photo of photos) {
      const image = await RawImage.fromBlob(new Blob([photo], { type: "image/jpeg" }));
      const { pixel_values } = await processor(image);
      const { image_embeds } = await vision.run({
        pixel_values: new Tensor(pixel_values.type, pixel_values.data, pixel_values.dims),
      });
      // The pinned joint CLIP graph scales cosine similarities by exp(logit_scale) = 100.
      const scores = softmax(vectors.map((vector) => 100 * cos_sim(image_embeds.data, vector)));
      for (const [index, label] of labels.entries()) {
        if (!best || scores[index] > best.score) best = { score: scores[index], label, scores: scores.slice(0, labels.length) };
      }
    }
    if (!best) throw new Error("No category score was returned.");
    process.send({ prediction: { ...best, model: modelVersion } });
  } catch {
    process.send({ failed: true });
  }
});
