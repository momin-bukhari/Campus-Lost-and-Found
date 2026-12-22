import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { createClipClassifier } from "../../src/services/classification/clip.js";

test("cached CLIP handles changed labels, multiple photos and a restart without network access", async () => {
  const classifier = createClipClassifier({ cacheDirectory: process.env.CLASSIFICATION_MODEL_CACHE || undefined, offline: true });
  const photo = await sharp({ create: { width: 224, height: 224, channels: 3, background: "orange" } }).jpeg().toBuffer();
  try {
    const first = await classifier.classify([photo], ["Keys", "Books"]);
    assert.ok(["Keys", "Books"].includes(first.label));
    assert.ok(first.score >= 0 && first.score <= 1);
    const changed = await classifier.classify([photo, photo], ["Headphones", "Clothing"]);
    assert.ok(["Headphones", "Clothing"].includes(changed.label));
    await classifier.close();
    const restarted = await classifier.classify([photo], ["Keys", "Books"]);
    assert.equal(first.label, restarted.label);
    assert.ok(Math.abs(first.score - restarted.score) < 0.0001);
  } finally {
    await classifier.close();
  }
});
