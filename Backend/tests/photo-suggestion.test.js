import assert from "node:assert/strict";
import { test } from "node:test";
import { suggestDetails } from "../src/services/classification/photo-suggestion.js";

function suggest(score) {
  return suggestDetails({
    handle: "photo", now: new Date(),
    db: {
      stagedUpload: { findFirst: async () => ({ storagePath: "private" }) },
      category: { findMany: async () => [{ id: "electronics", name: "Electronics" }] },
      campusSettings: { findUniqueOrThrow: async () => ({ confidenceThreshold: 0.55 }) },
    },
    store: { read: async (path, size) => {
      assert.equal(path, "private");
      assert.equal(size, "thumb");
      return Buffer.from("thumbnail");
    } },
    classify: async (photos, labels) => {
      assert.equal(photos.length, 1);
      assert.ok(labels.includes("Headphones"));
      assert.ok(!labels.includes("Wallet"));
      return { label: "Headphones", score, model: "test" };
    },
  });
}

test("concrete object labels map to active categories only and respect the campus threshold", async () => {
  const result = await suggest(0.55);
  assert.equal(result.categoryId, "electronics");
  assert.equal(result.description, "Headphones");
  assert.equal(result.confident, true);
  assert.equal((await suggest(0.54)).confident, false);
});
