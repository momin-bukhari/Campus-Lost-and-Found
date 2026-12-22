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

test("backpack and bag labels contribute to the same category without counting unrelated items", async () => {
  const scores = new Map([["Backpack", 0.34], ["Bags & Backpacks", 0.18], ["Laptop bag", 0.08], ["Laptop", 0.29]]);
  const result = await suggestDetails({
    db: {
      stagedUpload: { findFirst: async () => ({ storagePath: "photo" }) },
      category: { findMany: async () => [{ id: "bags", name: "Bags & Backpacks" }, { id: "tech", name: "Electronics" }] },
      campusSettings: { findUniqueOrThrow: async () => ({ confidenceThreshold: 0.55 }) },
    },
    store: { read: async () => Buffer.from("photo") },
    classify: async (_, names) => ({
      label: "Backpack", score: 0.34, scores: names.map((name) => scores.get(name) ?? 0), model: "test",
    }),
  });
  assert.equal(result.categoryId, "bags");
  assert.equal(result.description, "Backpack");
  assert.ok(Math.abs(result.score - 0.6) < 1e-10);
  assert.equal(result.confident, true);
});
