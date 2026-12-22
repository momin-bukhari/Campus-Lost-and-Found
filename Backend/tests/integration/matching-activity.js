import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, describe, it } from "node:test";
import { requireIntegrationDatabase, seedIntegrationFixtures } from "./fixtures.js";

const appOrigin = "https://foundry.example.test";
const day = 86_400_000;

describe("matching, delivery and reporter activity with PostgreSQL", () => {
  let db, fixtures, server, base, reporterToken, restrictedToken, deskToken, otherDeskToken;
  let processRefresh, processMatch, processNotification, checkDeadlines, checkPendingAge, summary;
  let now = new Date();
  const sent = [];
  let retry = false;

  before(async () => {
    requireIntegrationDatabase();
    ({ prisma: db } = await import("../../src/config/prisma.js"));
    const { createApp } = await import("../../src/app.js");
    const { createActivityOutboxWorkers } = await import("../../src/jobs/activity-outbox.js");
    const { createMatchDeliveryWorker } = await import("../../src/jobs/match-delivery.js");
    ({ checkLostDeadlines: checkDeadlines, checkPendingAge } = await import("../../src/jobs/activity-maintenance.js"));
    ({ getPublicSummary: summary } = await import("../../src/modules/reporter-activity/services/activity.js"));
    fixtures = await seedIntegrationFixtures(db, `activity-${randomUUID().slice(0, 8)}-`);
    server = createApp().listen(0, "127.0.0.1");
    await once(server, "listening");
    base = `http://127.0.0.1:${server.address().port}/api/v1`;
    async function login({ email }) {
      const result = await request("/auth/login", null, { email, password: fixtures.password });
      assert.equal(result.status, 200);
      return result.body.data.accessToken;
    }
    reporterToken = await login(fixtures.reporter);
    restrictedToken = await login(fixtures.restricted);
    deskToken = await login(fixtures.sharedOperator);
    otherDeskToken = await login(fixtures.otherOperator);
    const options = { db, now: () => now, appOrigin, sendEmail: async (message) => {
      sent.push(message);
      if (retry && message.to === fixtures.reporter.email) {
        retry = false;
        return { retryable: true, reason: "provider_connection" };
      }
      return { id: message.key };
    } };
    ({ processMatchRefresh: processRefresh, processNotificationMail: processNotification } = createActivityOutboxWorkers(options));
    processMatch = createMatchDeliveryWorker(options);
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await db?.$disconnect();
  });

  async function request(path, token, body, method = body ? "POST" : "GET", key = randomUUID()) {
    const response = await fetch(base + path, {
      method, signal: AbortSignal.timeout(10_000),
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json", "idempotency-key": key } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  }

  const lossInput = () => ({ categoryId: fixtures.category.id, areas: [{ locationId: fixtures.lossLocation.id }] });
  const setClock = (date = new Date(Date.now() + 5_000)) => { now = date; };
  async function drain(worker) {
    for (let index = 0; index < 150; index++) {
      if (!await worker()) return;
    }
    assert.fail("The test queue did not drain.");
  }

  async function reportItem(data = {}) {
    return db.foundItem.create({ data: {
      finderId: fixtures.restricted.id, filedById: data.finderId ?? fixtures.restricted.id,
      foundLocationId: fixtures.lossLocation.id, deskId: fixtures.sharedDesk.id,
      categoryId: fixtures.category.id, classificationStatus: "CORRECTED",
      status: "PENDING_DESK", foundAt: new Date(), visibleUntil: new Date(Date.now() + 30 * day),
      description: "Private finder description",
      photos: { create: [{ slot: 1, storagePath: `test/${randomUUID()}.jpg` }] },
      ...data,
    } });
  }

  it("matches live by original location, isolates desk custody and supports no-email walk-ins", async () => {
    const item = await reportItem();
    const outsideCustody = await reportItem({ deskId: fixtures.otherDesk.id });
    const schoolLoss = await request("/lost-requests", reporterToken, {
      ...lossInput(), areas: [{ schoolId: fixtures.lossLocation.schoolId }],
    });
    assert.equal(schoolLoss.status, 201);
    const ownerMatches = await request(`/lost-requests/${schoolLoss.body.data.id}/matches`, reporterToken);
    assert.equal(ownerMatches.status, 200);
    const card = ownerMatches.body.data.items.find(({ id }) => id === item.id);
    assert.equal(card.reasons.location, "WHOLE_SCHOOL");
    assert.equal(card.awaitingConfirmation, true);
    assert.equal(card.description, undefined);
    assert.equal(card.finder, undefined);
    assert.equal((await request(`/lost-requests/${schoolLoss.body.data.id}/matches`, restrictedToken)).status, 404);

    const deskPath = `/desks/${fixtures.sharedDesk.id}/lost-requests`;
    const walkIn = await request(deskPath, deskToken, { ...lossInput(), contactName: "Walk-in visitor" });
    assert.equal(walkIn.status, 201);
    const path = `${deskPath}/${walkIn.body.data.id}`;
    const scoped = await request(path, deskToken);
    assert.equal(scoped.status, 200);
    assert.deepEqual(scoped.body.data.matches.map(({ id }) => id), [item.id]);
    assert.notEqual(item.id, outsideCustody.id);
    assert.equal((await request(path + "/matches", otherDeskToken)).status, 404);

    const dismiss = `/lost-requests/${schoolLoss.body.data.id}/dismiss-match`;
    for (let i = 0; i < 2; i++) assert.equal((await request(dismiss, reporterToken, { itemId: item.id })).status, 204);
    await reportItem({ finderId: fixtures.reporter.id });
    const walkInItem = await reportItem({
      finderId: null, filedAtDeskId: fixtures.sharedDesk.id, filedById: fixtures.sharedOperator.id,
      participantType: "VISITOR", contactName: "Walk-in visitor",
    });
    const matches = await request(`/lost-requests/${schoolLoss.body.data.id}/matches`, reporterToken);
    assert.deepEqual(new Set(matches.body.data.items.map(({ id }) => id)), new Set([outsideCustody.id, walkInItem.id]));
    const dashboard = await request("/me/dashboard", reporterToken);
    assert.equal(dashboard.status, 200);
    const openRequest = dashboard.body.data.openRequests.find(({ id }) => id === schoolLoss.body.data.id);
    assert.equal(openRequest.matchCount, matches.body.data.items.length);
  });

  it("groups a normalized recipient, recovers leases, suppresses seen items and revalidates visibility", async () => {
    const item = await reportItem();
    const seen = await reportItem({ status: "IN_PLACE", deskId: null });
    const vanishing = await reportItem({ createdAt: new Date(Date.now() - day) });
    for (let i = 0; i < 2; i++) assert.equal((await request("/lost-requests", reporterToken, lossInput())).status, 201);
    const details = await request(`/items/${seen.id}`, reporterToken);
    assert.equal(details.status, 200);
    const seenItemToken = details.body.data.seenItemToken;
    assert.equal((await request("/lost-requests", reporterToken, { ...lossInput(), seenItemToken: seenItemToken + "a" })).status, 422);
    const seeded = await request("/lost-requests", reporterToken, { ...lossInput(), seenItemToken });
    assert.equal(seeded.status, 201);
    const deskPath = `/desks/${fixtures.sharedDesk.id}/lost-requests`;
    const walkIn = await request(deskPath, deskToken, {
      ...lossInput(), contactName: "Shared address", contactEmail: fixtures.reporter.email.toUpperCase(),
    });
    assert.equal(walkIn.status, 201);
    const filing = await db.auditEvent.findFirstOrThrow({
      where: { subjectId: walkIn.body.data.id, action: "lost_request.create" },
    });
    assert.equal(filing.actorRole, "DESK_OPERATOR");
    assert.equal(filing.actorId, fixtures.sharedOperator.id);

    setClock();
    await drain(processRefresh);
    const getDelivery = (foundItemId) => db.matchNotification.findUnique({
      where: { foundItemId_recipientEmail: { foundItemId, recipientEmail: fixtures.reporter.email } },
      include: { lostRequests: { select: { id: true } } },
    });
    const delivery = await getDelivery(item.id);
    assert.ok(delivery.lostRequests.length >= 4);
    assert.equal((await getDelivery(seen.id)).emailStatus, "SUPPRESSED");
    const inbox = await request("/notifications?pageSize=100", reporterToken);
    assert.equal(inbox.body.pageInfo.nextCursor, null);
    assert.ok(inbox.body.data.some(({ target }) => target.lostRequestId === seeded.body.data.id && target.foundItemId === seen.id));
    assert.ok(inbox.body.data.every(({ target }) => target.lostRequestId !== walkIn.body.data.id));

    await db.matchNotification.update({ where: { id: delivery.id }, data: {
      nextAttemptAt: new Date(now.getTime() - day), leaseUntil: new Date(now.getTime() - 1), leaseToken: randomUUID(),
    } });
    await db.foundItem.update({ where: { id: vanishing.id }, data: { visibleUntil: new Date(Date.now() - 1) } });
    retry = true;
    assert.equal((await processMatch()).outcome, "retry_scheduled");
    setClock(new Date(now.getTime() + 60_000));
    await drain(processMatch);
    const key = `match:${delivery.id}`;
    assert.equal(sent.filter((message) => message.key === key).length, 2);
    assert.deepEqual(sent.filter((message) => message.key === key)[0], sent.filter((message) => message.key === key)[1]);
    assert.ok(sent.filter((message) => message.key === key).every(({ text }) => !text.includes(walkIn.body.data.referenceNumber)));
    assert.equal((await getDelivery(item.id)).emailStatus, "SENT");
    assert.equal((await getDelivery(vanishing.id)).sendAttempts, 0);
    assert.equal(await request(`/items/${vanishing.id}`, reporterToken).then(({ status }) => status), 404);

    assert.equal((await request("/lost-requests", reporterToken, lossInput())).status, 201);
    await db.foundItem.update({ where: { id: item.id }, data: { status: "HELD_AT_DESK", verifiedAt: new Date(), shelf: "A" } });
    await drain(processRefresh);
    await drain(processMatch);
    assert.equal(sent.filter((message) => message.key === key).length, 2);
  });

  it("observes reminder cycles, outcome mail, scoped inbox writes, activity cursors and completed returns", async () => {
    const created = await request("/lost-requests", reporterToken, lossInput());
    assert.equal(created.status, 201);
    const id = created.body.data.id;
    const oldDeadline = new Date(Date.now() + day);
    await db.lostRequest.update({ where: { id }, data: { expiresAt: oldDeadline } });
    setClock();
    await checkDeadlines(db, now);
    await checkDeadlines(db, now);
    await drain(processNotification);
    assert.equal(sent.filter(({ key }) => key === `lost-request.deadline:${id}:${oldDeadline.toISOString()}`).length, 1);
    const current = await request(`/lost-requests/${id}`, reporterToken);
    const extended = await request(`/lost-requests/${id}/extend`, reporterToken, { expectedUpdatedAt: current.body.data.updatedAt });
    assert.equal(extended.status, 200);
    const newDeadline = new Date(extended.body.data.expiresAt);
    assert.ok(newDeadline > oldDeadline);
    setClock(new Date(newDeadline.getTime() - 4 * day));
    await checkDeadlines(db, now);
    await drain(processNotification);
    assert.equal(sent.filter(({ key }) => key === `lost-request.deadline:${id}:${newDeadline.toISOString()}`).length, 1);
    setClock(newDeadline);
    await checkDeadlines(db, now);
    assert.equal((await db.lostRequest.findUnique({ where: { id } })).status, "EXPIRED");

    const item = await reportItem({ finderId: fixtures.reporter.id });
    const claim = await db.claim.create({ data: { foundItemId: item.id, reporterId: fixtures.restricted.id, proof: "private proof" } });
    await db.claim.update({ where: { id: claim.id }, data: { status: "CLOSED" } });
    const verification = await request(`/desks/${fixtures.sharedDesk.id}/items/${item.id}/verify`, deskToken, {
      outcome: "NOT_FOUND", expectedVersion: item.version, reason: "Desk checked the shelf.",
    });
    assert.equal(verification.status, 200);
    setClock();
    await drain(processNotification);
    assert.ok(sent.some(({ subject }) => subject === "The desk could not locate your drop-off"));

    const owned = (await request("/notifications?pageSize=100", reporterToken)).body;
    const notice = owned.data.find(({ type, target }) => type === "REQUEST_EXPIRED" && target.lostRequestId === id);
    assert.ok(notice);
    const marker = `/notifications/${notice.id}/read`;
    assert.equal((await request(marker, restrictedToken, {})).status, 403);
    const read = await request(marker, reporterToken, {});
    assert.ok(read.body.data.readAt);
    assert.equal((await request(marker, reporterToken, {})).body.data.readAt, read.body.data.readAt);
    const claimNotice = (await request("/notifications?pageSize=100", restrictedToken)).body.data
      .find(({ type, target }) => type === "CLAIM_CLOSED" && target.claimId === claim.id);
    assert.ok(claimNotice);
    assert.equal((await request(`/notifications/${claimNotice.id}/read`, reporterToken, {})).status, 404);
    assert.equal((await request("/notifications/read-all", reporterToken, {})).status, 200);
    assert.equal((await request("/notifications", reporterToken)).body.unreadCount, 0);

    const activity = await request("/me/activity?pageSize=1", reporterToken);
    assert.equal(activity.status, 200);
    assert.ok(activity.body.pageInfo.nextCursor);
    const next = await request(`/me/activity?pageSize=1&cursor=${activity.body.pageInfo.nextCursor}`, reporterToken);
    assert.notEqual(next.body.data[0].id, activity.body.data[0].id);
    const filtered = await request(`/me/activity?type=LOSS&status=EXPIRED&reference=${created.body.data.referenceNumber}`, reporterToken);
    assert.deepEqual(filtered.body.data.map(({ id }) => id), [id]);
    const dashboard = await request("/me/dashboard", reporterToken);
    assert.equal(dashboard.status, 200);
    assert.ok(dashboard.body.data.openRequests.length <= 3);
    assert.ok(dashboard.body.data.reportsNeedingAttention.some((row) => row.id === item.id));

    const oldPending = await reportItem({ createdAt: new Date(now.getTime() - 3 * day) });
    await checkPendingAge(db, now);
    await checkPendingAge(db, now);
    assert.equal(await db.auditEvent.count({ where: { subjectId: oldPending.id, action: "found_item.pending_urgent" } }), 1);

    const receiptItem = await reportItem({ status: "COLLECTED", verifiedAt: new Date(), shelf: "B" });
    const time = new Date("2026-12-31T19:00:00.000Z");
    const receipt = await db.handover.create({ data: {
      foundItemId: receiptItem.id, operatorId: fixtures.sharedOperator.id, recipientName: "Reporter",
      recipientId: fixtures.reporter.id, handedOverAt: time,
    } });
    assert.equal((await summary(db, new Date("2027-01-01T00:00:00Z"))).completedReturns, 1);
    assert.equal((await summary(db, new Date("2026-12-31T18:59:59Z"))).completedReturns, 0);
    await db.handover.update({ where: { id: receipt.id }, data: { reversedAt: new Date("2027-01-01T00:01:00Z") } });
    assert.equal((await summary(db, new Date("2027-01-01T00:02:00Z"))).completedReturns, 0);
    assert.equal((await request("/public/summary")).status, 200);
  });

  it("verifies mixed batches independently and replays every row", async () => {
    const path = `/desks/${fixtures.sharedDesk.id}/bulk-verify`;
    const valid = await reportItem();
    const stale = await reportItem({ version: 2 });
    const withdrawn = await reportItem({ status: "WITHDRAWN" });
    const foreign = await reportItem({ deskId: fixtures.otherDesk.id });
    const items = [stale, withdrawn, foreign, valid].map(({ id }) => ({ itemId: id, expectedVersion: 1 }));
    const input = { items, outcome: "PRESENT", reason: "Counter inventory check" };
    const key = randomUUID();
    assert.equal((await request(path, otherDeskToken, input)).status, 404);
    assert.equal((await request(path, deskToken, { ...input, items: [items[0], items[0]] })).status, 422);
    const batch = await request(path, deskToken, input, "POST", key);
    assert.equal(batch.status, 200, JSON.stringify(batch.body));
    const rows = batch.body.data;
    assert.deepEqual(rows.map(({ result }) => result), ["STALE_VERSION", "INVALID_TRANSITION", "UNAVAILABLE", "VERIFIED"]);
    assert.deepEqual(rows[2], { itemId: foreign.id, result: "UNAVAILABLE" });
    assert.ok(rows[3].physicalTag);
    assert.equal(rows[3].status, "HELD_AT_DESK");
    assert.deepEqual(await request(path, deskToken, input, "POST", key), batch);
    assert.equal((await request(path, deskToken, { ...input, items: [items[3]] }, "POST", key)).status, 409);
    assert.equal(await db.auditEvent.count({ where: { subjectId: valid.id, action: "found_item.dropoff_confirmed" } }), 1);
    assert.equal(await db.outboxJob.count({ where: { eventKey: `found-item.dropoff:${valid.id}:2` } }), 1);

    const absent = await request(path, deskToken, { outcome: "NOT_FOUND", items: [{ itemId: stale.id, expectedVersion: 2 }] });
    assert.equal(absent.body.data[0].status, "NOT_FOUND_AT_DESK");
    const saved = await db.foundItem.findUniqueOrThrow({ where: { id: stale.id } });
    assert.deepEqual(saved.visibleUntil, stale.visibleUntil);
    assert.equal(await db.inboxEntry.count({ where: { sourceKey: `found-item.dropoff:${stale.id}:3`, type: "DROPOFF_NOT_FOUND" } }), 1);
  });

  it("records dated warnings, corroborates independent reports, and limits staff confirmations to served sites", async () => {
    const item = await reportItem({ status: "IN_PLACE", deskId: null });
    const path = `/items/${item.id}`;
    const sight = path + "/sightings";
    const deskSight = `/desks/${fixtures.sharedDesk.id}${sight}`;
    const gone = { result: "GONE", expectedVersion: item.version };
    const key = randomUUID();
    assert.equal((await request(sight, restrictedToken, gone)).status, 403);
    assert.equal((await request(`/desks/${fixtures.otherDesk.id}${sight}`, otherDeskToken, gone)).status, 404);
    const first = await request(sight, reporterToken, gone, "POST", key);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.deepEqual(await request(sight, reporterToken, gone, "POST", key), first);
    const detail = (await request(path, reporterToken)).body.data;
    assert.deepEqual(detail.latestSighting, { result: "GONE", createdAt: first.body.data.createdAt });
    assert.equal(detail.status, "IN_PLACE");
    assert.equal((await request(sight, reporterToken, { ...gone, expectedVersion: detail.version })).status, 429);

    await db.user.update({ where: { id: fixtures.unverified.id }, data: { emailVerifiedAt: new Date() } });
    const login = await request("/auth/login", null, { email: fixtures.unverified.email, password: fixtures.password });
    const secondToken = login.body.data.accessToken;
    assert.equal((await request(sight, secondToken, gone)).status, 409);
    const secondKey = randomUUID();
    const confirm = { ...gone, expectedVersion: detail.version };
    const second = await request(sight, secondToken, confirm, "POST", secondKey);
    assert.equal(second.body.data.status, "GONE");
    assert.deepEqual(await request(sight, secondToken, confirm, "POST", secondKey), second);
    assert.equal((await request(path, reporterToken)).status, 404);

    const restore = { result: "STILL_THERE", expectedVersion: second.body.data.version };
    assert.equal((await request(sight, reporterToken, restore)).status, 404);
    const restored = await request(deskSight, deskToken, restore);
    assert.equal(restored.body.data.status, "IN_PLACE");
    const hidden = await request(deskSight, deskToken, { ...gone, expectedVersion: restored.body.data.version });
    assert.equal(hidden.body.data.status, "GONE");
    assert.equal(await db.sighting.count({ where: { foundItemId: item.id } }), 4);
    assert.equal(await db.auditEvent.count({ where: { subjectId: item.id, action: "found_item.sighting" } }), 4);
    const filedAt = new Date(Date.now() - 31 * day);
    const expired = await reportItem({
      status: "IN_PLACE", deskId: null, foundAt: filedAt, createdAt: filedAt, visibleUntil: new Date(Date.now() - day),
    });
    assert.equal((await request(`/items/${expired.id}/sightings`, reporterToken, gone)).status, 404);
  });

  it("receives an expired gone item on its original report and replays physical receipt once", async () => {
    const filedAt = new Date(Date.now() - 31 * day);
    const item = await reportItem({
      status: "GONE", deskId: null, foundAt: filedAt, createdAt: filedAt, visibleUntil: new Date(Date.now() - day),
    });
    const ownerPath = `/me/found-items/${item.id}`;
    const before = (await request(ownerPath, restrictedToken)).body.data;
    const action = `/items/${item.id}/move-to-desk`;
    const path = `/desks/${fixtures.sharedDesk.id}${action}`;
    const input = { expectedVersion: item.version, shelf: "Counter B" };
    assert.equal((await request(`/desks/${fixtures.otherDesk.id}${action}`, otherDeskToken, input)).status, 404);
    assert.equal((await request(path, reporterToken, input)).status, 403);
    assert.equal((await request(path, deskToken, { expectedVersion: item.version + 1 })).status, 409);
    const key = randomUUID();
    const result = await request(path, deskToken, input, "POST", key);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.deepEqual(await request(path, deskToken, input, "POST", key), result);
    const received = result.body.data;
    assert.equal(received.status, "HELD_AT_DESK");
    assert.ok(received.physicalTag);
    assert.equal(received.shelf, input.shelf);
    assert.equal(received.desk.id, fixtures.sharedDesk.id);
    assert.equal(received.finder.id, item.finderId);
    assert.equal(received.version, item.version + 1);
    const settings = await db.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    assert.equal(Date.parse(received.visibleUntil) - Date.parse(received.verifiedAt), settings.visibilityDays * day);
    const after = (await request(ownerPath, restrictedToken)).body.data;
    for (const field of ["id", "referenceNumber", "foundLocation", "foundAt", "photos", "disposition"]) {
      assert.deepEqual(after[field], before[field]);
    }
    assert.deepEqual(after.history.map(({ action }) => action), ["found_item.moved_to_desk"]);
    assert.equal((await request(`/items/${item.id}`, reporterToken)).body.data.desk.id, fixtures.sharedDesk.id);
    assert.equal((await request(path, deskToken, { expectedVersion: received.version })).status, 409);
  });

  it("allows a filing desk or a serving desk to receive an in-place item exactly once", async () => {
    const item = await reportItem({
      status: "IN_PLACE", deskId: null, filedAtDeskId: fixtures.otherDesk.id, filedById: fixtures.otherOperator.id,
    });
    const base = (desk) => `/desks/${desk.id}/items/${item.id}`;
    const sites = [[fixtures.otherDesk, otherDeskToken], [fixtures.sharedDesk, deskToken]];
    const results = await Promise.all(sites.map(([desk, token]) => request(base(desk) + "/move-to-desk", token, {
      expectedVersion: item.version,
    })));
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 404]);
    const losing = sites[results.findIndex(({ status }) => status === 404)];
    assert.equal((await request(base(losing[0]), losing[1])).status, 404);
    assert.equal(await db.auditEvent.count({ where: { subjectId: item.id, action: "found_item.moved_to_desk" } }), 1);
  });

  it("relists expired held and in-place stock once, preserving custody and recording the reason", async () => {
    const filedAt = new Date(Date.now() - 40 * day);
    const expired = { foundAt: filedAt, createdAt: filedAt, visibleUntil: new Date(Date.now() - day) };
    const settings = await db.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    for (const stock of [{ status: "HELD_AT_DESK", verifiedAt: filedAt, shelf: "A4" }, { status: "IN_PLACE", deskId: null }]) {
      const item = await reportItem({ ...expired, ...stock });
      const path = `/desks/${fixtures.sharedDesk.id}/items/${item.id}/relist`;
      const input = { reason: "Physical presence confirmed", expectedVersion: item.version };
      assert.equal((await request(`/items/${item.id}`, reporterToken)).status, 404);
      assert.equal((await request(path, reporterToken, input)).status, 403);
      assert.equal((await request(`/desks/${fixtures.otherDesk.id}/items/${item.id}/relist`, otherDeskToken, input)).status, 404);
      assert.equal((await request(path, deskToken, { ...input, reason: "  " })).status, 422);
      const started = Date.now();
      const keys = [randomUUID(), randomUUID()];
      const results = await Promise.all(keys.map((key) => request(path, deskToken, input, "POST", key)));
      assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
      const index = results.findIndex(({ status }) => status === 200);
      const success = results[index];
      assert.deepEqual(await request(path, deskToken, input, "POST", keys[index]), success);
      const renewed = success.body.data;
      const windowStart = Date.parse(renewed.visibleUntil) - settings.visibilityDays * day;
      assert.ok(windowStart >= started && windowStart <= Date.now());
      assert.equal(renewed.version, item.version + 1);
      assert.equal(renewed.status, item.status);
      assert.equal(renewed.verifiedAt, item.verifiedAt?.toISOString() ?? null);
      assert.equal(renewed.physicalTag, item.physicalTag);
      assert.equal(renewed.shelf, item.shelf);
      assert.equal(renewed.desk?.id ?? null, item.deskId);
      assert.equal((await request(`/items/${item.id}`, reporterToken)).status, 200);
      assert.equal((await request(path, deskToken, { ...input, expectedVersion: renewed.version })).status, 409);
      const events = await db.auditEvent.findMany({ where: { subjectId: item.id, action: "found_item.relisted" } });
      assert.equal(events.length, 1);
      assert.equal(events[0].details.reason, input.reason);
      assert.equal(events[0].details.previousVisibleUntil, expired.visibleUntil.toISOString());
      assert.equal(events[0].details.visibleUntil, renewed.visibleUntil);
    }
    for (const status of ["PENDING_DESK", "GONE", "NOT_FOUND_AT_DESK", "COLLECTED", "WITHDRAWN"]) {
      const item = await reportItem({ ...expired, status,
        deskId: status === "GONE" ? null : fixtures.sharedDesk.id,
        verifiedAt: ["COLLECTED", "NOT_FOUND_AT_DESK"].includes(status) ? filedAt : null,
      });
      const rejected = await request(`/desks/${fixtures.sharedDesk.id}/items/${item.id}/relist`, deskToken, {
        reason: "Physical check", expectedVersion: item.version,
      });
      assert.equal(rejected.status, 409);
    }
  });

  it("merges scoped duplicate stock atomically, preserving photo history and closing only duplicate claims", async () => {
    const { item: primary, claim: kept } = await heldItemWithClaim();
    const { item: duplicate, claim: closed } = await heldItemWithClaim();
    const foreign = await reportItem({ deskId: fixtures.otherDesk.id });
    const desk = `/desks/${fixtures.sharedDesk.id}/items`;
    const path = `${desk}/${primary.id}/merge`;
    const original = (await request(`${desk}/${primary.id}`, deskToken)).body.data;
    const other = (await request(`${desk}/${duplicate.id}`, deskToken)).body.data;
    const photoIds = [other.photos[0].id, original.photos[0].id];
    const input = { duplicateId: duplicate.id, expectedVersion: primary.version,
      duplicateExpectedVersion: duplicate.version, reason: "Same physical item at counter", photoIds };
    assert.equal((await request(path, deskToken, { ...input, duplicateId: foreign.id })).status, 404);
    assert.equal((await request(path, deskToken, { ...input, duplicateExpectedVersion: 2 })).status, 409);
    assert.equal((await request(path, deskToken, { ...input, photoIds: [randomUUID()] })).status, 422);
    const key = randomUUID();
    const result = await request(path, deskToken, input, "POST", key);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.deepEqual(await request(path, deskToken, input, "POST", key), result);
    assert.equal(result.body.data.primary.photos[1].id, original.photos[0].id);
    assert.deepEqual(result.body.data.duplicate, { id: duplicate.id, version: 2, mergedIntoId: primary.id, status: "WITHDRAWN" });
    const retained = (await request(`${desk}/${duplicate.id}`, deskToken)).body.data;
    assert.deepEqual(retained.photos, other.photos);
    assert.equal(retained.mergedIntoId, primary.id);
    const copy = await db.reportPhoto.findUniqueOrThrow({ where: { id: result.body.data.primary.photos[0].id } });
    const source = await db.reportPhoto.findUniqueOrThrow({ where: { id: other.photos[0].id } });
    assert.equal(copy.storagePath, source.storagePath);
    assert.equal((await request(`/items/${duplicate.id}`, reporterToken)).status, 404);
    assert.equal((await db.claim.findUniqueOrThrow({ where: { id: kept.id } })).status, "ACTIVE");
    assert.equal((await db.claim.findUniqueOrThrow({ where: { id: closed.id } })).status, "CLOSED");
    assert.equal(await db.inboxEntry.count({ where: { type: "CLAIM_CLOSED", target: { path: ["claimId"], equals: closed.id } } }), 1);
    assert.equal(await db.auditEvent.count({ where: { action: "found_item.merged", subjectId: { in: [primary.id, duplicate.id] } } }), 2);
    const another = await reportItem({ status: "HELD_AT_DESK", verifiedAt: new Date() });
    assert.equal((await request(`${desk}/${another.id}/merge`, deskToken, {
      ...input, duplicateId: primary.id, duplicateExpectedVersion: 2,
    })).status, 409);
  });

  it("edits desk stock, records private notes and queues explicit reclassification once", async () => {
    const item = await reportItem();
    const path = `/desks/${fixtures.sharedDesk.id}/items/${item.id}`;
    const change = { expectedVersion: item.version, safeDisplayText: "Blue case", description: "Private initials", shelf: "B1" };
    const edit = await request(path, deskToken, change, "PATCH");
    assert.equal(edit.status, 200, JSON.stringify(edit.body));
    assert.equal(edit.body.data.safeDisplayText, change.safeDisplayText);
    const catalogue = (await request(`/items/${item.id}`, reporterToken)).body.data;
    assert.equal(catalogue.title, change.safeDisplayText);
    assert.equal(catalogue.description, undefined);
    assert.equal((await request(path, deskToken, change, "PATCH")).status, 409);
    const version = edit.body.data.version;
    const foreign = `/desks/${fixtures.otherDesk.id}/items/${item.id}`;
    assert.equal((await request(foreign, otherDeskToken, { ...change, expectedVersion: version }, "PATCH")).status, 404);
    assert.equal((await request(path, deskToken, { expectedVersion: version, photos: [{ id: randomUUID() }] }, "PATCH")).status, 422);
    const note = { expectedVersion: version, text: "Counter staff only" };
    const noteKey = randomUUID();
    const noted = await request(path + "/notes", deskToken, note, "POST", noteKey);
    assert.equal(noted.status, 201);
    assert.equal(noted.body.data.author.id, fixtures.sharedOperator.id);
    assert.deepEqual(await request(path + "/notes", deskToken, note, "POST", noteKey), noted);
    assert.equal((await request(path, deskToken)).body.data.notes[0].body, note.text);
    const owner = await request(`/me/found-items/${item.id}`, restrictedToken);
    assert.ok(!JSON.stringify(owner.body).includes(note.text));
    const key = randomUUID();
    const rerun = { expectedVersion: noted.body.data.version };
    const queued = await request(path + "/reclassify", deskToken, rerun, "POST", key);
    assert.equal(queued.status, 202);
    assert.deepEqual(await request(path + "/reclassify", deskToken, rerun, "POST", key), queued);
    assert.equal(queued.body.data.classificationStatus, "PENDING");
    assert.equal(await db.outboxJob.count({ where: { eventKey: `found-item.classify:${item.id}:2` } }), 1);
    const corrected = await request(path, deskToken, {
      expectedVersion: queued.body.data.version, categoryId: fixtures.category.id,
    }, "PATCH");
    assert.equal(corrected.body.data.classificationStatus, "CORRECTED");
  });

  it("warns on overlapping owner losses and keeps desk notes out of reporter history", async () => {
    const category = await db.category.create({ data: { name: "Loss history " + randomUUID() } });
    const locationInput = { categoryId: category.id, areas: [{ locationId: fixtures.lossLocation.id }] };
    const schoolInput = { categoryId: category.id, areas: [{ schoolId: fixtures.lossLocation.schoolId }] };
    const check = "/lost-requests/check-similar";
    assert.equal((await request(check, reporterToken, locationInput)).body.data.similarOpenRequest, false);
    const first = await request("/lost-requests", reporterToken, locationInput);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const loss = first.body.data;
    assert.deepEqual(loss.warnings, []);
    assert.equal((await request(check, reporterToken, schoolInput)).body.data.similarOpenRequest, true);
    const second = await request("/lost-requests", reporterToken, schoolInput);
    assert.deepEqual(second.body.data.warnings, ["SIMILAR_OPEN_REQUEST"]);
    const path = `/desks/${fixtures.sharedDesk.id}/lost-requests/${loss.id}`;
    const input = { text: "Internal counter detail", expectedUpdatedAt: loss.updatedAt };
    const foreign = `/desks/${fixtures.otherDesk.id}/lost-requests/${loss.id}/notes`;
    assert.equal((await request(foreign, otherDeskToken, input)).status, 404);
    const key = randomUUID();
    const noted = await request(path + "/notes", deskToken, input, "POST", key);
    assert.equal(noted.status, 201, JSON.stringify(noted.body));
    assert.deepEqual(await request(path + "/notes", deskToken, input, "POST", key), noted);
    assert.equal((await request(path, deskToken)).body.data.notes[0].body, input.text);
    const close = { reason: "NOT_NEEDED", expectedUpdatedAt: loss.updatedAt };
    assert.equal((await request(path + "/close", deskToken, close)).status, 409);
    const closed = await request(path + "/close", deskToken, { ...close, expectedUpdatedAt: noted.body.data.updatedAt });
    assert.equal(closed.body.data.status, "CLOSED_NOT_NEEDED");
    const mine = (await request(`/lost-requests/${loss.id}`, reporterToken)).body.data;
    assert.deepEqual(mine.allowedActions, ["REOPEN"]);
    assert.deepEqual(mine.history.map(({ action }) => action), ["lost_request.create", "lost_request.close_not_needed"]);
    assert.ok(!JSON.stringify(mine).includes(input.text));
  });

  it("groups contested stock and scopes claim proof, related losses and the pickup schedule", async () => {
    const category = await db.category.create({ data: { name: "Queue " + randomUUID() } });
    const item = await reportItem({ status: "HELD_AT_DESK", verifiedAt: new Date(), categoryId: category.id });
    const unclaimed = await reportItem({ status: "HELD_AT_DESK", verifiedAt: new Date() });
    const path = `/desks/${fixtures.sharedDesk.id}`;
    const filed = await request("/lost-requests", reporterToken, { categoryId: category.id,
      areas: [{ locationId: fixtures.lossLocation.id }], proofDetail: "Blue zip" });
    assert.equal(filed.status, 201);
    const outOfScope = await request("/lost-requests", reporterToken, { categoryId: category.id,
      areas: [{ locationId: fixtures.otherDesk.locationId }], proofDetail: "Other desk only" });
    assert.equal(outOfScope.status, 201);
    const first = await request(`/items/${item.id}/claims`, reporterToken, { proof: "Has a blue zipper" });
    assert.equal(first.status, 201);
    await db.claim.create({ data: { foundItemId: item.id, reporterId: fixtures.restricted.id, proof: "Competing claimant" } });
    const review = await request(path + "/claims?itemId=" + item.id, deskToken);
    assert.equal(review.status, 200, JSON.stringify(review.body));
    const [group] = review.body.data;
    assert.equal(group.contested, true);
    assert.equal(group.version, item.version + 1);
    assert.equal(group.activeClaimCount, 2);
    assert.deepEqual(group.claims[0].lostRequests.map(({ id }) => id), [filed.body.data.id]);
    assert.equal(group.claims[0].proof, first.body.data.proof);
    assert.ok(!JSON.stringify(review.body).includes("Other desk only"));
    const foreign = await request(`/desks/${fixtures.otherDesk.id}/claims?itemId=${item.id}`, otherDeskToken);
    assert.deepEqual(foreign.body.data, []);
    const schedule = await request(path + "/schedule", deskToken);
    assert.equal(schedule.body.data[0].contested, true);
    assert.equal((await request(path + "/schedule?itemId=" + unclaimed.id, deskToken)).body.pageInfo.total, 0);
    assert.equal((await request(path + "/schedule?includeUnclaimed=true&itemId=" + unclaimed.id, deskToken)).body.pageInfo.total, 1);
    const withdrawn = await request(`/claims/${first.body.data.id}/withdraw`, reporterToken, { expectedUpdatedAt: first.body.data.createdAt });
    assert.equal(withdrawn.status, 200);
    const history = await request(path + "/claims?includeClosed=true&itemId=" + item.id, deskToken);
    assert.equal(history.body.data[0].version, item.version + 2);
    assert.equal(history.body.data[0].contested, false);
    assert.equal(history.body.data[0].claims.length, 2);
  });

  it("reconciles contested pickup, linked loss, corrected receipt and walk-in pickup on expired stock", async () => {
    const old = new Date(Date.now() - 40 * day);
    const item = await reportItem({ status: "HELD_AT_DESK", foundAt: old, createdAt: old,
      verifiedAt: old, visibleUntil: new Date(Date.now() - day) });
    const claim = await db.claim.create({ data: { foundItemId: item.id, reporterId: fixtures.reporter.id, proof: "Reporter proof" } });
    const other = await db.claim.create({ data: { foundItemId: item.id, reporterId: fixtures.restricted.id, proof: "Other claimant proof" } });
    const loss = (await request("/lost-requests", reporterToken, { categoryId: item.categoryId,
      areas: [{ locationId: fixtures.lossLocation.id }] })).body.data;
    const path = `/desks/${fixtures.sharedDesk.id}/handovers`;
    const input = { itemId: item.id, expectedVersion: item.version, recipientId: fixtures.reporter.id,
      closeLostRequestId: loss.id, note: "Identifying detail confirmed at the counter" };
    const clerk = (await request("/auth/login", null, { email: fixtures.overlappingOperator.email,
      password: fixtures.password })).body.data.accessToken;
    const outcomes = await Promise.all([deskToken, clerk].map((token) => request(path, token, input)));
    assert.deepEqual(outcomes.map(({ status }) => status).sort(), [201, 409]);
    const receipt = outcomes.find(({ status }) => status === 201).body.data;
    assert.equal(receipt.claimId, claim.id);
    const audit = `/desks/${fixtures.sharedDesk.id}/audit?participantId=`;
    const history = await request(audit + fixtures.reporter.id, deskToken);
    assert.ok(history.body.data.some((row) => row.subjectId === receipt.id && row.action === "HANDOVER_COMPLETED"));
    const unrelated = await request(audit + fixtures.restricted.id, deskToken);
    assert.ok(!unrelated.body.data.some((row) => row.subjectId === receipt.id));
    assert.equal((await request(`/lost-requests/${loss.id}`, reporterToken)).body.data.status, "CLOSED_COLLECTED");
    const fix = { expectedVersion: receipt.item.version, recipientId: fixtures.restricted.id, reason: "Corrected verified collector" };
    const key = randomUUID();
    const corrected = await request(path + "/" + receipt.id, deskToken, fix, "PATCH", key);
    assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
    assert.deepEqual(await request(path + "/" + receipt.id, deskToken, fix, "PATCH", key), corrected);
    const replacement = corrected.body.data;
    assert.equal(replacement.replacesHandoverId, receipt.id);
    assert.equal(replacement.claimId, other.id);
    const mine = (await request(`/lost-requests/${loss.id}`, reporterToken)).body.data;
    assert.equal(mine.status, "OPEN");
    assert.deepEqual(mine.history.slice(-2).map(({ action }) => action), ["lost_request.close_collected", "lost_request.pickup_reversed"]);
    assert.equal(await db.inboxEntry.count({ where: { userId: fixtures.reporter.id, sourceKey: `handover.reversed:${receipt.id}` } }), 1);
    const undone = await request(path + "/" + replacement.id + "/reverse", deskToken, {
      expectedVersion: replacement.item.version, reason: "Physical item returned",
    });
    assert.equal(undone.status, 200);
    assert.equal(await db.claim.count({ where: { foundItemId: item.id, status: "ACTIVE" } }), 2);
    assert.equal((await request(`/items/${item.id}`, reporterToken)).status, 404);
    const manual = { itemId: item.id, expectedVersion: undone.body.data.item.version, participantType: "VISITOR",
      recipientName: "Walk-in Collector", recipientIdType: "Visitor pass", recipientIdNumber: "TEST-0001" };
    assert.equal((await request(path, deskToken, manual)).status, 422);
    const pickup = await request(path, deskToken, { ...manual, note: "Confirmed private identifying details." });
    assert.equal(pickup.status, 201, JSON.stringify(pickup.body));
    assert.equal(pickup.body.data.claimId, null);
    assert.equal(await db.handover.count({ where: { foundItemId: item.id, reversedAt: null } }), 1);
    assert.equal(await db.claim.count({ where: { foundItemId: item.id, status: "CLOSED" } }), 2);
  });

  async function heldItemWithClaim() {
    const item = await reportItem({ status: "HELD_AT_DESK", verifiedAt: new Date() });
    const claim = await db.claim.create({ data: {
      foundItemId: item.id, reporterId: fixtures.reporter.id, proof: "distinctive private detail",
    } });
    return { item, claim, path: `/desks/${fixtures.sharedDesk.id}/items/${item.id}/custody` };
  }

  it("closes claims once on missing stock and restores only the listing on recovery", async () => {
    const { item, claim, path } = await heldItemWithClaim();
    const key = randomUUID();
    const input = { action: "MARK_MISSING", expectedVersion: item.version, note: "Shelf checked" };
    assert.equal((await request(path, otherDeskToken, input)).status, 404);
    const missing = await request(path, deskToken, input, "POST", key);
    assert.equal(missing.status, 200, JSON.stringify(missing.body));
    assert.deepEqual(await request(path, deskToken, input, "POST", key), missing);
    assert.equal((await request(`/items/${item.id}`, reporterToken)).status, 404);
    const recovered = await request(path, deskToken, {
      action: "FOUND_AGAIN", expectedVersion: missing.body.data.version, note: "Located on shelf B",
    });
    assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
    assert.equal(recovered.body.data.status, "HELD_AT_DESK");
    assert.equal(recovered.body.data.physicalTag, item.physicalTag);
    assert.equal((await request(`/items/${item.id}`, reporterToken)).status, 200);
    const settings = await db.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    assert.equal(Date.parse(recovered.body.data.visibleUntil) - Date.parse(recovered.body.data.verifiedAt), settings.visibilityDays * day);
    assert.equal((await db.claim.findUniqueOrThrow({ where: { id: claim.id } })).status, "CLOSED");
    assert.equal(await db.inboxEntry.count({ where: {
      userId: fixtures.reporter.id, type: "CLAIM_CLOSED", target: { path: ["claimId"], equals: claim.id },
    } }), 1);
  });

  it("commits exactly one of a racing missing check and pickup", async () => {
    const { item, claim, path } = await heldItemWithClaim();
    const login = await request("/auth/login", null, { email: fixtures.overlappingOperator.email, password: fixtures.password });
    const [missing, pickup] = await Promise.all([
      request(path, deskToken, { action: "MARK_MISSING", expectedVersion: item.version, note: "Shelf empty" }),
      request(`/desks/${fixtures.sharedDesk.id}/handovers`, login.body.data.accessToken, {
        itemId: item.id, expectedVersion: item.version, recipientId: fixtures.reporter.id,
      }),
    ]);
    const collected = pickup.status === 201;
    assert.deepEqual([missing.status, pickup.status], collected ? [409, 201] : [200, 409]);
    const saved = await db.foundItem.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(saved.version, item.version + 1);
    assert.equal(saved.status, collected ? "COLLECTED" : "NOT_FOUND_AT_DESK");
    assert.equal(await db.handover.count({ where: { foundItemId: item.id } }), collected ? 1 : 0);
    assert.equal((await db.claim.findUniqueOrThrow({ where: { id: claim.id } })).status, collected ? "FULFILLED" : "CLOSED");
    const notices = await db.inboxEntry.findMany({ where: {
      userId: fixtures.reporter.id, target: { path: ["foundItemId"], equals: item.id },
    } });
    assert.deepEqual(notices.map(({ type }) => type), [collected ? "CLAIM_FULFILLED" : "CLAIM_CLOSED"]);
  });
});
