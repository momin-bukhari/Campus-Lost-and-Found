import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { requireIntegrationDatabase, seedIntegrationFixtures } from "./fixtures.js";

describe("found-item classification with PostgreSQL", () => {
  let db, fixtures, queue, createWorker;
  const due = new Date("2000-01-01T00:00:00Z");
  const model = "integration-test-model";

  before(async () => {
    requireIntegrationDatabase();
    ({ prisma: db } = await import("../../src/config/prisma.js"));
    ({ queueClassification: queue } = await import("../../src/modules/found-items/data/found-item.data.js"));
    ({ createFoundItemClassificationWorker: createWorker } = await import("../../src/jobs/found-item-classification.js"));
    fixtures = await seedIntegrationFixtures(db, "classification-");
  });

  after(() => db?.$disconnect());

  function worker(classify, now = () => new Date()) {
    return createWorker({
      db, now, classify,
      store: {
        async read(path, size) {
          assert.equal(size, "thumb");
          return Buffer.from(path);
        },
      },
    });
  }

  async function intake({ slots = 1, desk = false } = {}) {
    return db.$transaction(async (tx) => {
      const item = await tx.foundItem.create({
        data: {
          finderId: fixtures.reporter.id, filedById: fixtures.reporter.id,
          foundLocationId: fixtures.lossLocation.id, deskId: desk ? fixtures.sharedDesk.id : undefined,
          status: desk ? "PENDING_DESK" : "IN_PLACE", foundAt: new Date(),
          visibleUntil: new Date(Date.now() + 86_400_000),
          photos: { create: Array.from({ length: slots }, (_, index) => ({
            slot: index + 1, storagePath: `test/${randomUUID()}`,
          })) },
        },
        include: { photos: { orderBy: { slot: "asc" } } },
      });
      const job = await queue(tx, item);
      await tx.outboxJob.update({ where: { id: job.id }, data: { nextAttemptAt: due } });
      return { item, job };
    });
  }

  it("uses all active thumbnails, saves predictions and starts matching at the configured threshold", async () => {
    const { item, job } = await intake({ slots: 3 });
    await db.reportPhoto.update({ where: { id: item.photos[1].id }, data: { removedAt: new Date() } });
    const inactive = await db.category.create({ data: { name: "Retired classification label", isActive: false } });
    const classify = worker(async (photos, labels) => {
      assert.deepEqual(photos.map((photo) => photo.toString()), [item.photos[0].storagePath, item.photos[2].storagePath]);
      assert.ok(labels.includes(fixtures.category.name));
      assert.ok(!labels.includes(inactive.name));
      return { label: fixtures.category.name, score: 0.55, model };
    });
    assert.deepEqual(await classify(), { jobId: job.id, outcome: "classified" });
    const saved = await db.foundItem.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(saved.classificationStatus, "CLASSIFIED");
    assert.equal(saved.categoryId, fixtures.category.id);
    assert.equal(saved.predictedCategoryId, fixtures.category.id);
    assert.equal(saved.predictionConfidence, 0.55);
    assert.equal(saved.predictionModel, model);
    assert.ok(saved.predictedAt);
    assert.equal(saved.version, item.version + 1);
    assert.equal(await db.outboxJob.count({ where: {
      kind: "REFRESH_MATCHES", eventKey: { startsWith: `match.refresh:item:${item.id}:` },
    } }), 1);

    const low = await intake();
    assert.equal((await worker(async () => ({ label: fixtures.category.name, score: 0.54, model }))()).outcome, "uncertain");
    const general = await db.foundItem.findUniqueOrThrow({ where: { id: low.item.id } });
    assert.equal(general.classificationStatus, "UNCERTAIN");
    assert.equal(general.categoryId, null);
    assert.equal(general.predictionConfidence, 0.54);
    assert.equal(general.predictedCategoryId, fixtures.category.id);
  });

  it("reclaims a crashed lease, retries transient failure and preserves desk corrections", async () => {
    const { item, job } = await intake({ desk: true });
    let clock = new Date();
    const clockNow = () => clock;
    await db.outboxJob.update({ where: { id: job.id }, data: { leaseUntil: due, leaseToken: randomUUID() } });
    const failing = worker(async () => { throw new Error("inference timeout"); }, clockNow);
    assert.deepEqual(await failing(), { jobId: job.id, outcome: "retry_scheduled" });
    const waiting = await db.foundItem.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(waiting.classificationStatus, "PENDING");
    assert.equal(waiting.categoryId, null);

    clock = new Date(clock.getTime() + 31_000);
    const replacement = await db.category.create({ data: { name: "Classification desk correction" } });
    const takesTime = worker(async () => {
      await db.foundItem.update({ where: { id: item.id }, data: {
        categoryId: replacement.id, classificationStatus: "CORRECTED", version: { increment: 1 },
      } });
      return { label: fixtures.category.name, score: 0.99, model };
    }, clockNow);
    assert.deepEqual(await takesTime(), { jobId: job.id, outcome: "superseded" });
    const saved = await db.foundItem.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(saved.categoryId, replacement.id);
    assert.equal(saved.classificationStatus, "CORRECTED");
    assert.equal(saved.predictedAt, null);
    assert.equal(saved.version, item.version + 1);
  });

  it("discards a stale photo revision and classifies the queued replacement", async () => {
    const { item, job } = await intake();
    const oldRevision = worker(async () => {
      await db.$transaction(async (tx) => {
        const replaced = await tx.foundItem.update({ where: { id: item.id }, data: { photoRevision: { increment: 1 } } });
        await queue(tx, replaced);
      });
      return { label: fixtures.category.name, score: 0.95, model };
    });
    assert.deepEqual(await oldRevision(), { jobId: job.id, outcome: "superseded" });
    const waiting = await db.foundItem.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(waiting.classificationStatus, "PENDING");
    assert.equal(waiting.predictedAt, null);
    const replaced = await worker(async () => ({ label: fixtures.category.name, score: 0.95, model }))();
    assert.equal(replaced.outcome, "classified");
    assert.notEqual(replaced.jobId, job.id);
  });
});
