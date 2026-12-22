import assert from "node:assert/strict";
import { Blob } from "node:buffer";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import sharp from "sharp";
import { createPhotoStore } from "../../src/services/file-storage/photo-store.js";
import { attachStagedPhoto, cleanupStagedPhotos } from "../../src/services/file-storage/staged-photos.js";
import { requireIntegrationDatabase, seedIntegrationFixtures } from "./fixtures.js";

describe("private photos with PostgreSQL", () => {
  let server;
  let base;
  let db;
  let directory;
  let store;
  let image;
  let fixtures;
  let reporter;
  let restricted;
  let sharedOperator;
  let otherOperator;
  let superAdmin;

  before(async () => {
    requireIntegrationDatabase();
    ({ prisma: db } = await import("../../src/config/prisma.js"));
    const { createApp } = await import("../../src/app.js");
    fixtures = await seedIntegrationFixtures(db, "photos-");
    directory = await mkdtemp(join(tmpdir(), "foundry-photo-test-"));
    store = createPhotoStore(directory);
    image = await sharp({ create: { width: 1_800, height: 900, channels: 3, background: "orange" } })
      .withMetadata({ orientation: 6 }).jpeg().toBuffer();
    server = createApp({ photoStore: store }).listen(0, "127.0.0.1");
    await once(server, "listening");
    base = `http://127.0.0.1:${server.address().port}/api/v1`;
    reporter = await login(fixtures.reporter.email);
    restricted = await login(fixtures.restricted.email);
    sharedOperator = await login(fixtures.sharedOperator.email);
    otherOperator = await login(fixtures.otherOperator.email);
    superAdmin = await login(fixtures.superAdmin.email);
  });

  after(async () => {
    try {
      if (server?.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      if (directory) await rm(directory, { recursive: true, force: true });
    } finally {
      await db?.$disconnect();
    }
  });

  function api(path, { token, body, method = "GET", key } = {}) {
    const multipart = body instanceof globalThis.FormData;
    return fetch(`${base}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body && !multipart ? { "Content-Type": "application/json" } : {}),
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body: multipart ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  }

  async function json(response, status) {
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body.error));
    return body.data ?? body.error;
  }

  async function login(email) {
    const result = await api("/auth/login", { method: "POST", body: { email, password: fixtures.password } });
    return (await json(result, 200)).accessToken;
  }

  function upload(token, purpose = "lost", bytes = image, type = "image/jpeg") {
    const form = new globalThis.FormData();
    form.append("purpose", purpose);
    form.append("file", new Blob([bytes], { type }), "photo.jpg");
    return api("/uploads", { token, body: form, method: "POST" });
  }

  function reportInput(photos) {
    return { categoryId: fixtures.category.id, areas: [{ locationId: fixtures.lossLocation.id }], photos };
  }

  function photoPath(id, query = "") {
    return `/photos/${id}${query}`;
  }

  it("suggests details only to the uploader and preserves their reviewed category", async () => {
    const { createFoundItemClassificationWorker } = await import("../../src/jobs/found-item-classification.js");
    const { handle } = await json(await upload(reporter, "found"), 201);
    const suggest = (token) => api("/uploads/" + handle + "/suggestion", { token, method: "POST" });
    assert.equal((await suggest(sharedOperator)).status, 422);
    assert.equal((await json(await suggest(reporter), 200)).status, "pending");
    const processJob = createFoundItemClassificationWorker({
      db, store, classify: async () => ({ label: fixtures.category.name, score: 0.95, model: "test" }),
    });
    assert.equal((await processJob()).outcome, "suggested");
    const result = await json(await suggest(reporter), 200);
    assert.equal(result.status, "ready");
    assert.equal(result.categoryId, fixtures.category.id);
    const category = await db.category.create({ data: { name: "Reviewed category" } });
    const report = await json(await api("/found-items", {
      token: reporter, method: "POST", key: randomUUID(),
      body: { disposition: "IN_PLACE", photoHandles: [handle], foundLocationId: fixtures.lossLocation.id,
        categoryId: category.id, description: "Reviewed description" },
    }), 201);
    assert.equal(report.category.id, category.id);
    assert.equal(report.classificationStatus, "CLASSIFIED");
    assert.equal((await suggest(reporter)).status, 422);
    assert.equal(await db.outboxJob.count({ where: { kind: "CLASSIFY_FOUND_ITEM", eventKey: { startsWith: "found-item.classify:" + report.id } } }), 0);
  });

  it("sanitizes photos and enforces ownership, desk assignment, purpose and idempotent consumption", async () => {
    assert.equal((await upload(undefined)).status, 401);
    assert.equal((await upload(restricted)).status, 403);
    const unsupported = await upload(reporter, "lost", Buffer.from("not an image"));
    assert.equal((await json(unsupported, 415)).code, "UNSUPPORTED_IMAGE");
    const corrupt = await upload(reporter, "lost", Buffer.from([0xff, 0xd8, 0xff, 0x00]));
    assert.equal((await json(corrupt, 422)).code, "INVALID_IMAGE");
    const oversized = await upload(reporter, "lost", Buffer.alloc(8 * 1024 * 1024 + 1));
    assert.equal((await json(oversized, 413)).code, "PAYLOAD_TOO_LARGE");
    for (const format of ["png", "webp"]) {
      const converted = await sharp(image).resize(50).toFormat(format).toBuffer();
      const sniffed = await json(await upload(reporter, "lost", converted, "application/octet-stream"), 201);
      assert.match(sniffed.thumbnail, /^data:image\/jpeg;base64,/);
    }
    const staged = await json(await upload(reporter), 201);
    assert.deepEqual(Object.keys(staged).sort(), ["expiresAt", "handle", "thumbnail"]);
    assert.match(staged.thumbnail, /^data:image\/jpeg;base64,/);
    const thumbnail = await sharp(Buffer.from(staged.thumbnail.split(",")[1], "base64")).metadata();
    assert.equal(thumbnail.height, 400);
    assert.equal(thumbnail.width, 200);
    assert.equal(thumbnail.exif, undefined);
    assert.equal((await api(photoPath(staged.handle), { token: reporter })).status, 404);

    const otherActor = await api(`/desks/${fixtures.sharedDesk.id}/lost-requests`, {
      method: "POST", token: sharedOperator, key: randomUUID(),
      body: { ...reportInput([{ handle: staged.handle }]), contactName: "Walk-in reporter" },
    });
    assert.equal((await json(otherActor, 422)).code, "INVALID_UPLOAD");

    const command = { method: "POST", token: reporter, key: randomUUID(), body: reportInput([{ handle: staged.handle }]) };
    const [first, replay] = await Promise.all([api("/lost-requests", command), api("/lost-requests", command)]);
    const created = await json(first, 201);
    assert.deepEqual(await json(replay, 201), created);
    const [{ id }] = created.photos;
    const full = await api(photoPath(id), { token: reporter });
    assert.equal(full.status, 200);
    assert.equal(full.headers.get("content-type"), "image/jpeg");
    assert.equal(full.headers.get("cache-control"), "no-store");
    const fullMetadata = await sharp(Buffer.from(await full.arrayBuffer())).metadata();
    assert.equal(fullMetadata.height, 1_600);
    assert.equal(fullMetadata.exif, undefined);
    assert.equal((await api(photoPath(id), { token: restricted })).status, 404);
    assert.equal((await api(photoPath(id), { token: sharedOperator })).status, 404);
    assert.equal((await api(photoPath(id, `?deskId=${fixtures.sharedDesk.id}&size=thumb`), { token: sharedOperator })).status, 200);
    assert.equal((await api(photoPath(id, `?deskId=${fixtures.otherDesk.id}`), { token: otherOperator })).status, 404);
    assert.equal((await api(photoPath(id), { token: superAdmin })).status, 200);
    const used = await api("/lost-requests", { ...command, key: randomUUID() });
    assert.equal((await json(used, 422)).code, "INVALID_UPLOAD");
  });

  it("rolls back partial consumption and permits retaining, replacing and removing active photos", async () => {
    const first = await json(await upload(reporter), 201);
    const second = await json(await upload(reporter), 201);
    const key = randomUUID();
    const bad = await api("/lost-requests", {
      method: "POST", token: reporter, key, body: reportInput([{ handle: first.handle }, { handle: randomUUID() }]),
    });
    assert.equal((await json(bad, 422)).code, "INVALID_UPLOAD");
    assert.equal((await db.stagedUpload.findUnique({ where: { id: first.handle } })).consumedAt, null);
    const created = await json(await api("/lost-requests", {
      method: "POST", token: reporter, key, body: reportInput([{ handle: first.handle }]),
    }), 201);
    const original = created.photos[0].id;
    const path = `/lost-requests/${created.id}`;
    const updated = await json(await api(path, {
      method: "PATCH", token: reporter, key: randomUUID(),
      body: { expectedUpdatedAt: created.updatedAt, photos: [{ handle: second.handle }, { id: original }] },
    }), 200);
    assert.equal(updated.photos[1].id, original);
    assert.notEqual(updated.updatedAt, created.updatedAt);
    const removed = await json(await api(path, {
      method: "PATCH", token: reporter, key: randomUUID(),
      body: { expectedUpdatedAt: updated.updatedAt, photos: [{ id: updated.photos[0].id }] },
    }), 200);
    assert.equal(removed.photos.length, 1);
    assert.equal((await api(photoPath(original), { token: reporter })).status, 404);
  });

  it("cleans expired and orphaned bytes while preserving consumed photos", async () => {
    const staged = await json(await upload(reporter, "found"), 201);
    const rejected = await api("/lost-requests", {
      method: "POST", token: reporter, key: randomUUID(), body: reportInput([{ handle: staged.handle }]),
    });
    assert.equal((await json(rejected, 422)).code, "INVALID_UPLOAD");
    const item = await db.$transaction(async (tx) => {
      const found = await tx.foundItem.create({ data: {
        finderId: fixtures.reporter.id, filedById: fixtures.reporter.id, foundLocationId: fixtures.lossLocation.id,
        status: "IN_PLACE", foundAt: new Date(), visibleUntil: new Date(Date.now() + 3_600_000),
      } });
      return attachStagedPhoto(tx, { handle: staged.handle, uploaderId: fixtures.reporter.id, purpose: "FOUND", parentId: found.id, slot: 1, now: new Date() });
    });

    const expired = await json(await upload(reporter), 201);
    const earlier = new Date(Date.now() - 7_200_000);
    const expiredRow = await db.stagedUpload.update({ where: { id: expired.handle }, data: { createdAt: earlier, expiresAt: new Date(earlier.getTime() + 3_600_000) } });
    const invalid = await api("/lost-requests", {
      method: "POST", token: reporter, key: randomUUID(), body: reportInput([{ handle: expired.handle }]),
    });
    assert.equal((await json(invalid, 422)).code, "INVALID_UPLOAD");
    const orphan = randomUUID();
    await store.put(orphan, { full: image, thumb: image });
    await utimes(join(directory, orphan), earlier, earlier);
    const consumed = await db.stagedUpload.findUnique({ where: { id: staged.handle } });
    await utimes(join(directory, consumed.storagePath), earlier, earlier);
    assert.equal(await cleanupStagedPhotos({ db, store }), 2);
    assert.equal(await db.stagedUpload.findUnique({ where: { id: expired.handle } }), null);
    await assert.rejects(store.read(orphan, "thumb"), { code: "ENOENT" });
    await assert.rejects(store.read(expiredRow.storagePath, "thumb"), { code: "ENOENT" });
    assert.equal((await api(photoPath(item), { token: reporter })).status, 200);
    assert.equal((await api(photoPath(item, `?deskId=${fixtures.sharedDesk.id}`), { token: sharedOperator })).status, 200);
    assert.equal((await api(photoPath(item, `?deskId=${fixtures.otherDesk.id}`), { token: otherOperator })).status, 404);
  });

  it("files a drop-off with private photos, queues classification once, and preserves owner history", async () => {
    const staged = await json(await upload(reporter, "found"), 201);
    const wrongPurpose = await json(await upload(reporter, "lost"), 201);
    const command = {
      method: "POST", token: reporter, key: randomUUID(),
      body: {
        disposition: "DROP_OFF", foundLocationId: fixtures.lossLocation.id, deskId: fixtures.otherDesk.id,
        handInMethod: "LEFT_UNATTENDED", photoHandles: [staged.handle], description: "Brown wallet",
      },
    };
    const invalid = await api("/found-items", {
      ...command, body: { ...command.body, photoHandles: [staged.handle, wrongPurpose.handle] },
    });
    assert.equal((await json(invalid, 422)).code, "INVALID_UPLOAD");
    assert.equal((await db.stagedUpload.findUnique({ where: { id: staged.handle } })).consumedAt, null);
    const [first, repeat] = await Promise.all([api("/found-items", command), api("/found-items", command)]);
    const created = await json(first, 201);
    assert.deepEqual(await json(repeat, 201), created);
    assert.equal(created.status, "PENDING_DESK");
    assert.equal(created.classificationStatus, "PENDING");
    assert.equal(created.foundLocation.id, fixtures.lossLocation.id);
    assert.equal(created.desk.id, fixtures.otherDesk.id);
    assert.equal(created.photos.length, 1);

    const job = await db.outboxJob.findUnique({ where: { eventKey: `found-item.classify:${created.id}:1` } });
    assert.equal(job.kind, "CLASSIFY_FOUND_ITEM");
    assert.deepEqual(job.payload, { foundItemId: created.id, photoRevision: 1 });
    const campus = await json(await api(`/super/records/items/${created.id}`, { token: superAdmin }), 200);
    assert.deepEqual(campus.photos, created.photos);
    const thumbnail = campus.photos[0].thumbnailUrl.slice("/api/v1".length);
    assert.equal((await api(thumbnail, { token: superAdmin })).status, 200);
    assert.equal((await api(thumbnail, { token: otherOperator })).status, 404);
    const photo = photoPath(created.photos[0].id);
    assert.equal((await api(photo, { token: reporter })).status, 200);
    assert.equal((await api(photo, { token: restricted })).status, 404);
    assert.equal((await api(photo + `?deskId=${fixtures.otherDesk.id}`, { token: otherOperator })).status, 200);
    const path = `/me/found-items/${created.id}`;
    assert.equal((await api(path, { token: restricted })).status, 404);
    assert.deepEqual(await json(await api("/me/found-items", { token: restricted }), 200), []);

    const edited = await json(await api(path, {
      method: "PATCH", token: reporter, key: randomUUID(),
      body: { expectedVersion: 1, description: "Brown leather wallet" },
    }), 200);
    assert.equal(edited.version, 2);
    assert.equal(edited.description, "Brown leather wallet");
    const stale = await api(`${path}/withdraw`, {
      method: "POST", token: reporter, key: randomUUID(), body: { expectedVersion: 1 },
    });
    assert.equal((await json(stale, 409)).code, "STALE_VERSION");
    const withdrawn = await json(await api(`${path}/withdraw`, {
      method: "POST", token: reporter, key: randomUUID(), body: { expectedVersion: 2 },
    }), 200);
    assert.equal(withdrawn.status, "WITHDRAWN");
    assert.deepEqual(withdrawn.allowedActions, []);
    const detail = await json(await api(path, { token: reporter }), 200);
    assert.deepEqual(detail.history.map(({ action }) => action), [
      "found_item.create", "found_item.edit", "found_item.withdraw",
    ]);
    const filtered = await json(await api(`/me/found-items?status=WITHDRAWN&reference=${created.referenceNumber}`, { token: reporter }), 200);
    assert.deepEqual(filtered.map(({ id }) => id), [created.id]);
    const firstPageResponse = await api("/me/found-items?pageSize=1", { token: reporter });
    assert.equal(firstPageResponse.status, 200);
    const firstPage = await firstPageResponse.json();
    assert.ok(firstPage.pageInfo.nextCursor);
    const secondPage = await json(await api(`/me/found-items?pageSize=1&cursor=${firstPage.pageInfo.nextCursor}`, { token: reporter }), 200);
    assert.notEqual(secondPage[0].id, firstPage.data[0].id);
  });

  it("queues only a desk's pending drop-offs and verifies custody exactly once", async () => {
    async function createDropoff() {
      const { handle } = await json(await upload(reporter, "found"), 201);
      return json(await api("/found-items", {
        method: "POST", token: reporter, key: randomUUID(), body: {
          disposition: "DROP_OFF", deskId: fixtures.sharedDesk.id, handInMethod: "HAND_TO_ADMIN",
          foundLocationId: fixtures.lossLocation.id, photoHandles: [handle],
        },
      }), 201);
    }
    const first = await createDropoff();
    const second = await createDropoff();
    const older = new Date(Date.now() - 50 * 3_600_000);
    await db.foundItem.update({ where: { id: first.id }, data: { createdAt: older } });
    const deskPath = `/desks/${fixtures.sharedDesk.id}`;
    const queue = await api(`${deskPath}/pending?pageSize=1`, { token: sharedOperator });
    assert.equal(queue.status, 200);
    const { data: [oldest], pageInfo } = await queue.json();
    assert.equal(pageInfo.total, 2);
    assert.equal(oldest.id, first.id);
    assert.equal(oldest.ageBand, "URGENT");
    assert.match(oldest.photos[0].url, new RegExp(fixtures.sharedDesk.id));
    const next = await json(await api(`${deskPath}/pending?pageSize=1&cursor=${pageInfo.nextCursor}`, { token: sharedOperator }), 200);
    assert.equal(next[0].id, second.id);
    const urgent = await json(await api(`${deskPath}/pending?age=URGENT&finderId=${fixtures.reporter.id}`, { token: sharedOperator }), 200);
    assert.deepEqual(urgent.map(({ id }) => id), [first.id]);
    assert.equal((await api(`${deskPath}/pending`, { token: otherOperator })).status, 404);
    const otherDesk = `/desks/${fixtures.otherDesk.id}`;
    assert.deepEqual(await json(await api(`${otherDesk}/pending`, { token: otherOperator }), 200), []);

    const path = `${deskPath}/items/${first.id}/verify`;
    const added = await json(await upload(sharedOperator, "found"), 201);
    const command = { token: sharedOperator, method: "POST", key: randomUUID(), body: {
      expectedVersion: first.version, outcome: "PRESENT", shelf: "A-1", categoryId: fixtures.category.id, note: "Checked on arrival.",
      photos: [{ id: first.photos[0].id }, { handle: added.handle }],
    } };
    assert.equal((await api(`${otherDesk}/items/${first.id}/verify`, { ...command, token: otherOperator })).status, 404);
    const losing = { ...command, key: randomUUID() };
    const results = await Promise.all([command, losing].map((request) => api(path, request)));
    const winner = results.findIndex((response) => response.status === 200);
    assert.ok(winner >= 0);
    const held = await json(results[winner], 200);
    assert.equal((await json(results[1 - winner], 409)).code, "STALE_VERSION");
    assert.deepEqual(await json(await api(path, [command, losing][winner]), 200), held);
    assert.equal(held.status, "HELD_AT_DESK");
    assert.equal(held.version, first.version + 1);
    assert.equal(held.foundLocation.id, fixtures.lossLocation.id);
    assert.equal(held.shelf, "A-1");
    assert.equal(held.classificationStatus, "CORRECTED");
    assert.equal(held.photos.length, 2);
    assert.match(held.physicalTag, /^[A-Z0-9]+-\d{4}-0001$/);
    assert.equal(Date.parse(held.visibleUntil) - Date.parse(held.verifiedAt), 30 * 86_400_000);
    assert.equal(await db.internalNote.count({ where: { foundItemId: first.id, authorId: fixtures.sharedOperator.id } }), 1);
    assert.equal(await db.inboxEntry.count({ where: { userId: fixtures.reporter.id, type: "DROPOFF_CONFIRMED" } }), 1);

    const missing = await json(await api(`${deskPath}/items/${second.id}/verify`, {
      token: sharedOperator, method: "POST", key: randomUUID(),
      body: { expectedVersion: second.version, outcome: "NOT_FOUND", reason: "Shelf and counter checked." },
    }), 200);
    assert.equal(missing.status, "NOT_FOUND_AT_DESK");
    assert.equal(missing.physicalTag, null);
    assert.equal(missing.visibleUntil, second.visibleUntil);
    assert.equal(await db.inboxEntry.count({ where: { userId: fixtures.reporter.id, type: "DROPOFF_NOT_FOUND" } }), 1);
    assert.equal(await db.outboxJob.count({ where: {
      kind: "EMAIL_DROPOFF_OUTCOME",
      eventKey: { in: [held, missing].map(({ id, version }) => `found-item.dropoff:${id}:${version}`) },
    } }), 2);
    assert.deepEqual(await json(await api(`${deskPath}/pending`, { token: sharedOperator }), 200), []);
    const owner = await json(await api(`/me/found-items/${second.id}`, { token: reporter }), 200);
    assert.equal(owner.history.at(-1).action, "found_item.dropoff_not_found");
    assert.equal(owner.history.at(-1).details, undefined);

    await db.foundItem.update({ where: { id: first.id }, data: { visibleUntil: new Date(Date.now() - 1000) } });
    const stock = await api(`${deskPath}/items?status=HELD_AT_DESK&tag=${held.physicalTag.toLowerCase()}`, { token: sharedOperator });
    assert.equal(stock.status, 200);
    const { data: inventory, pageInfo: stockPage } = await stock.json();
    assert.deepEqual(inventory.map(({ id }) => id), [held.id]);
    assert.equal(stockPage.total, 1);
    const detail = await json(await api(`${deskPath}/items/${held.id}`, { token: sharedOperator }), 200);
    assert.equal(detail.notes[0].body, command.body.note);
    assert.equal(detail.verificationHistory[0].actor.id, fixtures.sharedOperator.id);
    assert.equal(detail.verificationHistory[0].details.physicalTag, held.physicalTag);
    const hidden = await api(`${otherDesk}/items?tag=${held.physicalTag}`, { token: otherOperator });
    assert.deepEqual(await hidden.json(), { data: [], pageInfo: { total: 0, nextCursor: null } });
    assert.equal((await api(`${otherDesk}/items/${held.id}`, { token: otherOperator })).status, 404);
    assert.equal((await api(photoPath(held.photos[0].id, `?deskId=${fixtures.otherDesk.id}`), { token: otherOperator })).status, 404);
    assert.equal((await api(`${deskPath}/items/${held.id}`, { token: reporter })).status, 403);
  });

  it("files direct receipts with unique tags and files on behalf without manufacturing a user", async () => {
    const path = `/desks/${fixtures.otherDesk.id}/items`;
    const unknownPhoto = await json(await upload(otherOperator, "found"), 201);
    const linkedPhoto = await json(await upload(otherOperator, "found"), 201);
    const walkInPhoto = await json(await upload(otherOperator, "found"), 201);
    const baseCommand = { token: otherOperator, method: "POST" };
    const unknown = { ...baseCommand, key: randomUUID(), body: {
      mode: "DIRECT_RECEIPT", foundLocationId: fixtures.lossLocation.id, photoHandles: [unknownPhoto.handle], shelf: "B2",
    } };
    const linked = { ...baseCommand, key: randomUUID(), body: {
      ...unknown.body, finderId: fixtures.reporter.id, photoHandles: [linkedPhoto.handle],
    } };
    assert.equal((await api(path, { ...unknown, token: sharedOperator })).status, 404);
    const invalidFinder = await api(path, { ...linked, body: { ...linked.body, finderId: fixtures.unverified.id } });
    assert.equal((await json(invalidFinder, 422)).code, "INVALID_REFERENCE");
    const invalidPhoto = await api(path, {
      ...unknown, body: { ...unknown.body, photoHandles: [unknownPhoto.handle, randomUUID()] },
    });
    assert.equal((await json(invalidPhoto, 422)).code, "INVALID_UPLOAD");
    assert.equal((await db.stagedUpload.findUnique({ where: { id: unknownPhoto.handle } })).consumedAt, null);
    assert.equal(await db.deskTagCounter.count({ where: { deskId: fixtures.otherDesk.id } }), 0);

    const [anonymousReceipt, linkedReceipt] = await Promise.all([unknown, linked].map(async (command) => {
      return json(await api(path, command), 201);
    }));
    assert.equal(anonymousReceipt.status, "HELD_AT_DESK");
    assert.equal(anonymousReceipt.finder, null);
    assert.equal(anonymousReceipt.shelf, "B2");
    assert.equal(anonymousReceipt.foundLocation.id, fixtures.lossLocation.id);
    assert.equal(anonymousReceipt.desk.id, fixtures.otherDesk.id);
    assert.deepEqual([anonymousReceipt, linkedReceipt].map(({ physicalTag }) => physicalTag.split("-").at(-1)).sort(), ["0001", "0002"]);
    assert.deepEqual(await json(await api(path, unknown), 201), anonymousReceipt);
    const owner = await json(await api(`/me/found-items/${linkedReceipt.id}`, { token: reporter }), 200);
    assert.equal(owner.history[0].action, "found_item.direct_receipt");
    assert.equal(owner.allowedActions.length, 0);
    assert.equal((await api(photoPath(linkedReceipt.photos[0].id), { token: reporter })).status, 200);

    const people = await db.user.count();
    const walkIn = { ...baseCommand, key: randomUUID(), body: {
      mode: "ON_BEHALF", disposition: "DROP_OFF", handInMethod: "LEFT_UNATTENDED",
      foundLocationId: fixtures.lossLocation.id, photoHandles: [walkInPhoto.handle],
    } };
    assert.equal((await api(path, walkIn)).status, 422);
    const pending = await json(await api(path, {
      ...walkIn, body: { ...walkIn.body, contactName: "Walk-in finder", contactEmail: "WALKIN@example.test" },
    }), 201);
    assert.equal(pending.status, "PENDING_DESK");
    assert.equal(pending.finder, null);
    assert.equal(pending.physicalTag, null);
    assert.equal(pending.contact.email, "walkin@example.test");
    assert.equal(await db.user.count(), people);
    const queue = await json(await api(`/desks/${fixtures.otherDesk.id}/pending?source=DESK`, { token: otherOperator }), 200);
    assert.deepEqual(queue.map(({ id }) => id), [pending.id]);
    const jobs = await db.outboxJob.count({ where: {
      eventKey: { in: [anonymousReceipt, linkedReceipt, pending].map(({ id }) => `found-item.classify:${id}:1`) },
    } });
    assert.equal(jobs, 3);

    const stock = await api(`${path}?status=HELD_AT_DESK&categoryId=general&pageSize=1`, { token: otherOperator });
    assert.equal(stock.status, 200);
    const { data: [firstItem], pageInfo } = await stock.json();
    assert.equal(pageInfo.total, 2);
    assert.ok(pageInfo.nextCursor);
    const nextPage = await json(await api(
      `${path}?status=HELD_AT_DESK&categoryId=general&pageSize=1&cursor=${pageInfo.nextCursor}`,
      { token: otherOperator },
    ), 200);
    assert.deepEqual(new Set([firstItem.id, nextPage[0].id]), new Set([anonymousReceipt.id, linkedReceipt.id]));
  });

  it("enforces the daily found-report limit when two submissions race for the last slot", async () => {
    const finderId = fixtures.reporter.id;
    const now = new Date();
    const start = new Date(now);
    start.setUTCHours(0, 0, 0, 0);
    const existing = await db.foundItem.count({ where: { finderId, createdAt: { gte: start } } });
    await db.$transaction(Array.from({ length: 19 - existing }, () => db.foundItem.create({ data: {
      finderId, filedById: finderId, createdAt: now, foundAt: now,
      foundLocationId: fixtures.lossLocation.id, status: "IN_PLACE", visibleUntil: new Date(now.getTime() + 3_600_000),
      photos: { create: { slot: 1, storagePath: randomUUID() } },
    } })));
    const first = await json(await upload(reporter, "found"), 201);
    const second = await json(await upload(reporter, "found"), 201);
    const responses = await Promise.all([first, second].map(({ handle }) => api("/found-items", {
      method: "POST", token: reporter, key: randomUUID(),
      body: { disposition: "IN_PLACE", foundLocationId: fixtures.lossLocation.id, photoHandles: [handle] },
    })));
    const [accepted, rejected] = responses.sort((left, right) => left.status - right.status);
    assert.equal((await json(accepted, 201)).status, "IN_PLACE");
    assert.equal((await json(rejected, 409)).code, "FOUND_REPORT_LIMIT");
  });
});
