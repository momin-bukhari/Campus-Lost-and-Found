import assert from "node:assert/strict";
import { test } from "node:test";
import { runClassification } from "../src/jobs/classification-runner.js";

test("the embedded runner leaves CLIP unloaded when no classification job is due", async () => {
  const controller = new globalThis.AbortController();
  let loads = 0;
  let kinds;
  const db = { outboxJob: { async findFirst({ where }) {
    controller.abort();
    kinds = where.kind.in;
    return null;
  } } };
  const classifier = { prepare: async () => { loads++; }, close: async () => {} };
  await runClassification({ db, classifier, signal: controller.signal, embedded: true });
  assert.equal(loads, 0);
  assert.ok(kinds.includes("SUGGEST_REPORT_DETAILS"));
  assert.ok(kinds.includes("CLASSIFY_FOUND_ITEM"));
});

test("the API prepares the model before leasing a job and stops on shutdown", async () => {
  const controller = new globalThis.AbortController();
  const events = [];
  const db = {
    outboxJob: { findFirst: async () => ({ id: "queued" }) },
    async $queryRaw() {
      events.push("lease");
      controller.abort();
      return [];
    },
  };
  const classifier = { prepare: async () => events.push("ready"), close: async () => events.push("close") };
  await runClassification({ db, classifier, signal: controller.signal, embedded: true });
  assert.deepEqual(events, ["ready", "lease", "close"]);
});
