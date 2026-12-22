import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, describe, it } from "node:test";
import { requireIntegrationDatabase, seedIntegrationFixtures } from "./fixtures.js";

describe("lost requests with PostgreSQL", () => {
  let server;
  let prisma;
  let fixtures;
  let baseUrl;

  before(async () => {
    requireIntegrationDatabase();
    ({ prisma } = await import("../../src/config/prisma.js"));
    const { createApp } = await import("../../src/app.js");
    fixtures = await seedIntegrationFixtures(prisma);
    server = createApp().listen(0, "127.0.0.1");
    await once(server, "listening");
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  });

  after(async () => {
    try {
      if (server?.listening) {
        await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      }
    } finally {
      await prisma?.$disconnect();
    }
  });

  async function request(path, { method = "GET", token, body, key } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
        ...(key ? { "idempotency-key": key } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: response.status, body: await response.json() };
  }

  function login({ email }) {
    return request("/auth/login", { method: "POST", body: { email, password: fixtures.password } });
  }

  async function accessToken(user) {
    const result = await login(user);
    assert.equal(result.status, 200, `Login failed for ${user.email}: ${result.body.error?.code}`);
    assert.ok(result.body.data.accessToken);
    return result.body.data.accessToken;
  }

  function createInput(description) {
    return {
      categoryId: fixtures.category.id,
      areas: [{ locationId: fixtures.lossLocation.id }],
      description,
    };
  }

  it("limits exact-email lookup to authorized desks and audits minimal verified account results", async () => {
    const path = `/desks/${fixtures.sharedDesk.id}/account-lookup`;
    const token = await accessToken(fixtures.sharedOperator);
    const command = { method: "POST", token, body: { email: ` ${fixtures.reporter.email.toUpperCase()} `, purpose: "FILING" } };
    assert.equal((await request(path, { ...command, token: await accessToken(fixtures.reporter) })).status, 403);
    assert.equal((await request(path, { ...command, token: await accessToken(fixtures.otherOperator) })).status, 404);
    assert.equal((await request(path, { ...command, body: { ...command.body, purpose: "OTHER" } })).status, 422);

    assert.deepEqual(await request(path, command), {
      status: 200, body: { data: { id: fixtures.reporter.id, name: "Reporter", status: "ACTIVE" } },
    });
    for (const email of [fixtures.unverified.email, fixtures.sharedOperator.email, "nonexistent@example.test"]) {
      assert.deepEqual(await request(path, { ...command, body: { email, purpose: "PICKUP" } }), {
        status: 200, body: { data: null },
      });
    }
    const audit = await prisma.auditEvent.findMany({
      where: { action: "desk.account_lookup", deskId: fixtures.sharedDesk.id, actorId: fixtures.sharedOperator.id },
      select: { details: true },
    });
    assert.deepEqual(audit.find(({ details }) => details.purpose === "FILING").details, {
      purpose: "FILING", reporterId: fixtures.reporter.id,
    });
    assert.equal(audit.filter(({ details }) => details.purpose === "PICKUP" && details.reporterId === null).length, 3);
  });

  it("shares the account lookup limit across desks and concurrent requests", async () => {
    const token = await accessToken(fixtures.overlappingOperator);
    const path = `/desks/${fixtures.sharedDesk.id}/account-lookup`;
    const otherPath = `/desks/${fixtures.otherDesk.id}/account-lookup`;
    const command = { method: "POST", token, body: { email: fixtures.restricted.email, purpose: "PICKUP" } };
    for (let index = 0; index < 29; index += 1) {
      const result = await request(path, command);
      assert.equal(result.status, 200);
      assert.equal(result.body.data.status, "RESTRICTED");
    }
    const attempts = await Promise.all([request(path, command), request(otherPath, command)]);
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 429]);
    const capped = await fetch(`${baseUrl}${otherPath}`, {
      method: command.method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(command.body),
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(capped.status, 429);
    assert.ok(Number(capped.headers.get("retry-after")) > 0);
    assert.equal(await prisma.auditEvent.count({
      where: { actorId: fixtures.overlappingOperator.id, action: "desk.account_lookup" },
    }), 30);
  });

  it("persists an owned request and its area, replays creation, and rejects a stale edit", async () => {
    const token = await accessToken(fixtures.reporter);
    const command = { method: "POST", token, body: createInput("Blue key ring"), key: randomUUID() };
    const created = await request("/lost-requests", command);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const { id, updatedAt } = created.body.data;
    assert.match(created.body.data.referenceNumber, /^LR-\d+$/);
    assert.equal(created.body.data.areas[0].locationId, fixtures.lossLocation.id);
    assert.deepEqual(await request("/lost-requests", command), created);

    const path = `/lost-requests/${id}`;
    const saved = await request(path, { token });
    assert.equal(saved.status, 200);
    const { history, ...persisted } = saved.body.data;
    const { warnings, ...submitted } = created.body.data;
    assert.deepEqual(warnings, []);
    assert.deepEqual(history.map(({ action }) => action), ["lost_request.create"]);
    assert.deepEqual(persisted, submitted);
    const mine = await request("/me/lost-requests", { token });
    assert.equal(mine.status, 200);
    assert.equal(mine.body.pageInfo.total, 1);
    assert.deepEqual(mine.body.data.map((report) => report.id), [id]);

    const edit = { method: "PATCH", token, body: { description: "Blue ring with two keys", expectedUpdatedAt: updatedAt }, key: randomUUID() };
    const updated = await request(path, edit);
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.notEqual(updated.body.data.updatedAt, updatedAt);
    const stale = await request(path, { ...edit, body: { ...edit.body, description: "Stale description" }, key: randomUUID() });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, "STALE_REQUEST");
    const refreshed = await request(path, { token });
    const { history: updatedHistory, ...persistedEdit } = refreshed.body.data;
    assert.deepEqual(updatedHistory.map(({ action }) => action), ["lost_request.create", "lost_request.update"]);
    assert.deepEqual(persistedEdit, updated.body.data);
    assert.equal(await prisma.auditEvent.count({ where: { subjectId: id, action: "lost_request.create" } }), 1);
    assert.equal(await prisma.auditEvent.count({ where: { subjectId: id, action: "lost_request.update" } }), 1);
    const closed = await request(path + "/close", {
      method: "POST", token, key: randomUUID(), body: { expectedUpdatedAt: updated.body.data.updatedAt, reason: "FOUND" },
    });
    assert.equal(closed.status, 200);
    const events = await prisma.auditEvent.findMany({ where: { subjectId: id, subjectType: "LOST_REQUEST" } });
    assert.equal(events.length, 3);
    assert.ok(events.every((event) => event.actorId === fixtures.reporter.id && event.actorRole === "REPORTER"));
  });

  it("enforces desk assignments and record scope on lists, totals, and direct reads", async () => {
    const reporterToken = await accessToken(fixtures.reporter);
    const created = await request("/lost-requests", {
      method: "POST", token: reporterToken, key: randomUUID(), body: createInput("Keys near the workshop"),
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const { id, referenceNumber } = created.body.data;
    const sharedPath = `/admin/desks/${fixtures.sharedDesk.id}/lost-requests`;
    const otherPath = `/admin/desks/${fixtures.otherDesk.id}/lost-requests`;
    const filter = `?reference=${referenceNumber}`;
    assert.equal(fixtures.sharedDesk.schoolId, null);

    for (const operator of [fixtures.sharedOperator, fixtures.overlappingOperator]) {
      const token = await accessToken(operator);
      const list = await request(`${sharedPath}${filter}`, { token });
      assert.equal(list.status, 200);
      assert.equal(list.body.pageInfo.total, 1);
      assert.deepEqual(list.body.data.map((report) => report.id), [id]);
      const detail = await request(`${sharedPath}/${id}`, { token });
      assert.equal(detail.status, 200);
      assert.equal(detail.body.data.id, id);
    }

    const otherToken = await accessToken(fixtures.otherOperator);
    const outOfScope = await request(`${otherPath}${filter}`, { token: otherToken });
    assert.equal(outOfScope.status, 200);
    assert.deepEqual(outOfScope.body.data, []);
    assert.equal(outOfScope.body.pageInfo.total, 0);
    assert.equal((await request(`${otherPath}/${id}`, { token: otherToken })).status, 404);
    assert.equal((await request(`${sharedPath}${filter}`, { token: otherToken })).status, 404);
    assert.equal((await request(`${sharedPath}/${id}`, { token: otherToken })).status, 404);

    const superToken = await accessToken(fixtures.superAdmin);
    const campusDetail = await request(`/super/records/lost-requests/${id}`, { token: superToken });
    assert.equal(campusDetail.status, 200);
    assert.equal(campusDetail.body.data.id, id);

    const sharedToken = await accessToken(fixtures.sharedOperator);
    const canonicalPath = `/desks/${fixtures.sharedDesk.id}/lost-requests`;
    const sorting = "sort=referenceNumber&direction=asc&pageSize=1";
    const first = await request(`${canonicalPath}?${sorting}`, { token: sharedToken });
    assert.equal(first.status, 200);
    assert.ok(first.body.pageInfo.nextCursor);
    const cursor = first.body.pageInfo.nextCursor;
    const second = await request(`${canonicalPath}?${sorting}&cursor=${cursor}`, { token: sharedToken });
    assert.equal(second.status, 200);
    assert.deepEqual(second.body.data.map((record) => record.id), [id]);
    assert.deepEqual(second.body.pageInfo, { total: 2, nextCursor: null });
    const mismatched = await request(`${canonicalPath}?cursor=${cursor}`, { token: sharedToken });
    assert.equal(mismatched.status, 422);
    const otherCursor = await request(`/desks/${fixtures.otherDesk.id}/lost-requests?${sorting}&cursor=${cursor}`, { token: otherToken });
    assert.deepEqual(otherCursor.body, { data: [], pageInfo: { total: 0, nextCursor: null } });
  });

  it("blocks unverified and disabled logins and keeps restricted reporters read-only", async () => {
    const disabled = await login(fixtures.disabled);
    assert.equal(disabled.status, 403);
    assert.equal(disabled.body.error.code, "ACCOUNT_DISABLED");
    const unverified = await login(fixtures.unverified);
    assert.equal(unverified.status, 403);
    assert.equal(unverified.body.error.code, "EMAIL_NOT_VERIFIED");

    const token = await accessToken(fixtures.restricted);
    assert.equal((await request("/me/lost-requests", { token })).status, 200);
    const write = await request("/lost-requests", {
      method: "POST", token, key: randomUUID(), body: createInput("Restricted reporter keys"),
    });
    assert.equal(write.status, 403);
    assert.equal(write.body.error.code, "ACCOUNT_READ_ONLY");
  });
});
