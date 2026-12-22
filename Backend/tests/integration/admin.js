import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, describe, it } from "node:test";
import { URLSearchParams } from "node:url";
import { requireIntegrationDatabase, seedIntegrationFixtures } from "./fixtures.js";

describe("desk and campus administration with PostgreSQL", () => {
  let db, fixtures, server, base, admin, reporter, operator, deskPath;

  before(async () => {
    requireIntegrationDatabase();
    ({ prisma: db } = await import("../../src/config/prisma.js"));
    const { createApp } = await import("../../src/app.js");
    fixtures = await seedIntegrationFixtures(db, `setup-${randomUUID().slice(0, 8)}-`);
    server = createApp().listen(0, "127.0.0.1");
    await once(server, "listening");
    base = `http://127.0.0.1:${server.address().port}/api/v1`;
    admin = await login(fixtures.superAdmin.email);
    reporter = await login(fixtures.reporter.email);
    operator = await login(fixtures.sharedOperator.email);
    deskPath = `/desks/${fixtures.sharedDesk.id}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await db?.$disconnect();
  });

  async function call(path, token, method = "GET", body) {
    const result = await fetch(base + path, {
      method, signal: AbortSignal.timeout(10_000),
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json", "idempotency-key": randomUUID() } : {}),
      },
      body: JSON.stringify(body),
    });
    const payload = result.headers.get("Content-Type")?.includes("json") ? await result.json() : await result.text();
    return { status: result.status, payload };
  }

  async function expect(path, token, status, method, body) {
    const result = await call(path, token, method, body);
    assert.equal(result.status, status, JSON.stringify(result.payload));
    return result.payload?.data ?? result.payload;
  }

  async function login(email, password = fixtures.password) {
    return (await expect("/auth/login", null, 200, "POST", { email, password })).accessToken;
  }

  it("configures a shared desk, delivers a single-use invitation and revokes existing access on reassignment", async () => {
    const desk = await expect("/super/reference/desks", admin, 201, "POST", {
      name: "Setup integration desk", locationId: fixtures.lossLocation.id, serviceLocationIds: [fixtures.sharedDesk.locationId],
    });
    assert.deepEqual(desk.servedLocations.map(({ locationId }) => locationId), [fixtures.sharedDesk.locationId]);
    const email = `operator-${randomUUID()}@example.test`;
    const invited = await expect("/super/operators", admin, 201, "POST", { name: "Invited operator", email, deskIds: [desk.id] });
    assert.equal(invited.emailVerifiedAt, null);
    const job = await db.outboxJob.findFirstOrThrow({ where: { kind: "EMAIL_OPERATOR_INVITE", payload: { path: ["to"], equals: email } } });
    const { createAuthEmailWorker } = await import("../../src/jobs/auth-email-outbox.js");
    let link;
    const worker = createAuthEmailWorker({
      db, appOrigin: "https://foundry.example.test", sendEmail: async ({ to, text }) => {
        if (to === email) link = new URL(text.split("\n").find((line) => line.startsWith("https://")));
        return { id: "provider-id" };
      },
    });
    for (let index = 0; !link && index < 100; index++) await worker();
    assert.equal(link?.pathname, "/reset-password");
    assert.equal((await db.outboxJob.findUnique({ where: { id: job.id } })).payload.token, undefined);
    const input = { token: new URLSearchParams(link.hash.slice(1)).get("token"), password: fixtures.password };
    await expect("/auth/reset", null, 200, "POST", input);
    await expect("/auth/reset", null, 400, "POST", input);
    const token = await login(email);
    await expect(`/desks/${desk.id}/dashboard`, token, 200);
    await expect("/super/settings", token, 403);
    await expect(`/super/operators/${invited.id}/desks`, admin, 200, "PUT", { deskIds: [fixtures.otherDesk.id] });
    await expect(`/desks/${desk.id}/dashboard`, token, 401);
    const nextSession = await login(email);
    await expect(`/desks/${desk.id}/dashboard`, nextSession, 404);
    await expect(`/desks/${fixtures.otherDesk.id}/dashboard`, nextSession, 200);
    await expect(`/super/users/${invited.id}/status`, admin, 200, "PATCH", { status: "RESTRICTED", reason: "Test restrictions" });
    await expect("/me", nextSession, 401);
    await expect(`/super/users/${invited.id}/send-reset`, admin, 202, "POST");
    link = undefined;
    for (let index = 0; !link && index < 100; index++) await worker();
    assert.equal(link?.pathname, "/reset-password");
    await expect(`/super/reference/desks/${desk.id}`, admin, 200, "PATCH", { isActive: false });
  });

  it("applies settings to new requests and rejects stale or invalid policy changes", async () => {
    const settings = await expect("/super/settings", admin, 200);
    try {
      await expect("/super/settings", admin, 200, "PATCH", { version: settings.version, requestDays: 40 });
      await expect("/super/settings", admin, 409, "PATCH", { version: settings.version, requestDays: 41 });
      const fresh = await expect("/super/settings", admin, 200);
      await expect("/super/settings", admin, 422, "PATCH", { version: fresh.version, reminderDays: 40 });
      const loss = await expect("/lost-requests", reporter, 201, "POST", {
        categoryId: fixtures.category.id, areas: [{ locationId: fixtures.lossLocation.id }],
      });
      assert.ok(Math.abs((new Date(loss.expiresAt) - new Date(loss.createdAt)) - 40 * 86_400_000) < 1000);
    } finally {
      const fresh = await expect("/super/settings", admin, 200);
      await expect("/super/settings", admin, 200, "PATCH", { version: fresh.version, requestDays: settings.requestDays });
    }
  });

  it("scopes stock, people, exports, flags and audit history before returning results", async () => {
    const category = await db.category.create({ data: { name: `=1+1 ${randomUUID()}` } });
    const makeItem = (deskId, finderId) => db.foundItem.create({ data: {
      deskId, finderId, filedById: finderId, foundLocationId: fixtures.lossLocation.id, categoryId: category.id,
      classificationStatus: "CORRECTED", status: "PENDING_DESK", foundAt: new Date(Date.now() - 1000),
      visibleUntil: new Date(Date.now() + 10 * 86_400_000),
      photos: { create: [{ slot: 1, storagePath: `test/${randomUUID()}.jpg` }] },
    } });
    const own = await makeItem(fixtures.sharedDesk.id, fixtures.reporter.id);
    const outside = await makeItem(fixtures.otherDesk.id, fixtures.restricted.id);
    await expect(`/super/reference/desks/${fixtures.sharedDesk.id}`, admin, 409, "PATCH", { isActive: false });
    await expect(`/super/records/items/${outside.id}`, admin, 200);
    const records = await expect(deskPath + "/search", operator, 200);
    assert.ok(records.items.some(({ id }) => id === own.id));
    assert.ok(!records.items.some(({ id }) => id === outside.id));
    await expect(deskPath + "/people/" + fixtures.restricted.id, operator, 404);
    const participant = deskPath + "/people/" + fixtures.reporter.id;
    await expect(participant, operator, 200);
    const flag = await expect(participant + "/flags", operator, 201, "POST", { reason: "Desk review" });
    await expect("/super/flags/" + flag.id + "/resolve", admin, 200, "POST", { reason: "Reviewed" });
    await db.auditEvent.create({ data: {
      subjectType: "FOUND_ITEM", subjectId: own.id, action: "found_item.create", actorId: fixtures.reporter.id,
      actorRole: "REPORTER", details: { status: "PENDING_DESK", version: 1, participantId: fixtures.reporter.id },
    } });
    const reference = records.items.find(({ id }) => id === own.id).referenceNumber;
    const history = await expect(deskPath + "/audit?participantId=" + fixtures.reporter.id, operator, 200);
    assert.ok(history.some(({ subjectId }) => subjectId === flag.id));
    assert.equal(history.find((row) => row.subjectId === own.id).subjectReference, reference);
    assert.ok(history.every(({ details }) => !Object.hasOwn(details, "participantId")));
    const csv = await expect(deskPath + "/export?dataset=pending&categoryId=" + category.id, operator, 200);
    assert.match(csv, /"'=1\+1 /);
    assert.match(csv, new RegExp(String(own.referenceNumber).padStart(5, "0")));
    assert.doesNotMatch(csv, new RegExp(String(outside.referenceNumber).padStart(5, "0")));
    await expect(deskPath + "/export?dataset=audit", reporter, 403);
    const dashboard = await expect(deskPath + "/dashboard", operator, 200);
    assert.equal(dashboard.recent.find((row) => row.subjectId === own.id).subjectReference, reference);
    assert.equal(dashboard.counts.pending, 1);
    assert.equal(dashboard.hourly.length, 24);
  });
});
