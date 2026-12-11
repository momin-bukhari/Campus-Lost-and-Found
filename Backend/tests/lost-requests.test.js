import assert from "node:assert/strict";
import express from "express";
import { after, before, describe, it } from "node:test";
import { errorHandler, notFound } from "../src/middleware/errors.js";
import { requestId } from "../src/middleware/request-id.js";
import { createLostRequestRouter } from "../src/modules/lost-requests/routes/lost-request.routes.js";
import { createLostRequestService } from "../src/modules/lost-requests/services/lost-request.service.js";
import { createLostRequestMemoryDb } from "./helpers/lost-request-memory-db.js";

const IDS = {
  reporterA: "10000000-0000-4000-8000-000000000001",
  reporterB: "10000000-0000-4000-8000-000000000002",
  staff: "10000000-0000-4000-8000-000000000003",
  superAdmin: "10000000-0000-4000-8000-000000000004",
  reporterC: "10000000-0000-4000-8000-000000000005",
  category: "20000000-0000-4000-8000-000000000001",
  school: "30000000-0000-4000-8000-000000000001",
  location: "40000000-0000-4000-8000-000000000001",
  desk: "50000000-0000-4000-8000-000000000001",
  otherDesk: "50000000-0000-4000-8000-000000000002",
};

function safeBody(value) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    assert.doesNotMatch(key, /(?:passwordHash|tokenHash|authVersion|refreshToken|failedLogin|failedAttempts|lockout|filedById|removedAt|storagePath)/i);
    safeBody(child);
  }
}

async function json(response) {
  const result = await response.json();
  safeBody(result);
  return result;
}

describe("lost requests without a database", () => {
  let server;
  let baseUrl;
  let clock;
  let db;
  let commandNumber = 0;

  before(async () => {
    clock = new Date("2026-12-11T08:00:00.000Z");
    const getNow = () => new Date(clock);
    db = createLostRequestMemoryDb({
      user: [
        { id: IDS.reporterA, name: "Reporter A", email: "a@example.edu", role: "REPORTER", status: "ACTIVE", passwordHash: "secret-hash", authVersion: 8, tokenHash: "private-token-hash" },
        { id: IDS.reporterB, name: "Reporter B", email: "b@example.edu", role: "REPORTER", status: "ACTIVE", passwordHash: "secret-hash", authVersion: 2 },
        { id: IDS.staff, name: "Desk Operator", email: "desk@example.edu", role: "DESK_OPERATOR", status: "ACTIVE", passwordHash: "secret-hash", authVersion: 1 },
        { id: IDS.superAdmin, name: "Super Admin", email: "super@example.edu", role: "SUPER_ADMIN", status: "ACTIVE", passwordHash: "secret-hash", authVersion: 1 },
        { id: IDS.reporterC, name: "Reporter C", email: "c@example.edu", role: "REPORTER", status: "ACTIVE", passwordHash: "secret-hash", authVersion: 1 },
      ],
      category: [{ id: IDS.category, name: "Keys", icon: "key", isActive: true }],
      school: [{ id: IDS.school, name: "Arts", code: "ART", isActive: true }],
      location: [{ id: IDS.location, name: "Library", schoolId: IDS.school, isActive: true }],
      desk: [
        { id: IDS.desk, name: "Library Desk", locationId: IDS.location, schoolId: IDS.school, isActive: true },
        { id: IDS.otherDesk, name: "Other Desk", locationId: IDS.location, schoolId: IDS.school, isActive: true },
      ],
      deskAssignment: [{ deskId: IDS.desk, userId: IDS.staff, removedAt: null }],
      deskServiceLocation: [{ deskId: IDS.desk, locationId: IDS.location, removedAt: null }],
    }, getNow);
    const service = createLostRequestService({ db, now: getNow });
    const identityByToken = {
      "reporter-a": { id: IDS.reporterA, role: "REPORTER", status: "ACTIVE" },
      "reporter-b": { id: IDS.reporterB, role: "REPORTER", status: "ACTIVE" },
      "reporter-c": { id: IDS.reporterC, role: "REPORTER", status: "ACTIVE" },
      staff: { id: IDS.staff, role: "DESK_OPERATOR", status: "ACTIVE" },
      "super-admin": { id: IDS.superAdmin, role: "SUPER_ADMIN", status: "ACTIVE" },
    };
    const authService = {
      authenticate: async (token) => identityByToken[token] ?? null,
    };
    const app = express();
    app.use(requestId);
    app.use(express.json());
    app.use("/api/v1", createLostRequestRouter(service, authService));
    app.use(notFound);
    app.use(errorHandler);
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  });

  after(async () => {
    if (!server) return;
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  const headers = (token, body = true, key = `lost-request-test-${++commandNumber}`) => ({
    authorization: `Bearer ${token}`,
    "idempotency-key": key,
    ...(body ? { "content-type": "application/json" } : {}),
  });
  const createBody = (overrides = {}) => ({
    categoryId: IDS.category,
    areas: [{ locationId: IDS.location, note: "Near the entrance" }],
    description: "Blue key ring",
    proofDetail: "Private identifying detail",
    ...overrides,
  });
  const createRequest = async (token, overrides = {}) => {
    const response = await fetch(`${baseUrl}/lost-requests`, {
      method: "POST",
      headers: headers(token),
      body: JSON.stringify(createBody(overrides)),
    });
    return { response, body: await json(response) };
  };

  it("restricts reporters to their own records and hides foreign IDs", async () => {
    const ownerA = await createRequest("reporter-a");
    const ownerB = await createRequest("reporter-b");
    assert.equal(ownerA.response.status, 201);
    assert.equal(ownerB.response.status, 201);
    assert.equal(ownerA.body.data.status, "OPEN");

    const edited = await fetch(`${baseUrl}/lost-requests/${ownerA.body.data.id}`, {
      method: "PATCH",
      headers: headers("reporter-a"),
      body: JSON.stringify({ description: "Updated description", expectedUpdatedAt: ownerA.body.data.updatedAt }),
    });
    assert.equal(edited.status, 200);
    assert.equal((await json(edited)).data.description, "Updated description");

    const readOther = await fetch(`${baseUrl}/lost-requests/${ownerB.body.data.id}`, { headers: headers("reporter-a", false) });
    assert.equal(readOther.status, 404);
    await json(readOther);
    const modifyOther = await fetch(`${baseUrl}/lost-requests/${ownerB.body.data.id}`, {
      method: "PATCH",
      headers: headers("reporter-a"),
      body: JSON.stringify({ description: "attempted edit", expectedUpdatedAt: ownerB.body.data.updatedAt }),
    });
    assert.equal(modifyOther.status, 404);
    await json(modifyOther);

    const mine = await fetch(`${baseUrl}/me/lost-requests`, { headers: headers("reporter-a", false) });
    const mineBody = await json(mine);
    assert.equal(mineBody.data.length, 1);
    assert.equal(mineBody.data[0].id, ownerA.body.data.id);
  });

  it("applies staff role and desk scope rules to staff views", async () => {
    const own = await createRequest("reporter-a");
    const forbidden = await fetch(`${baseUrl}/admin/desks/${IDS.desk}/lost-requests`, { headers: headers("reporter-a", false) });
    assert.equal(forbidden.status, 403);
    await json(forbidden);

    const scoped = await fetch(`${baseUrl}/admin/desks/${IDS.desk}/lost-requests`, { headers: headers("staff", false) });
    assert.equal(scoped.status, 200);
    const scopedBody = await json(scoped);
    assert.ok(scopedBody.data.some((record) => record.id === own.body.data.id));

    const filed = await fetch(`${baseUrl}/admin/desks/${IDS.desk}/lost-requests`, {
      method: "POST",
      headers: headers("staff"),
      body: JSON.stringify(createBody({ contactName: "Walk-in visitor", participantType: "VISITOR" })),
    });
    assert.equal(filed.status, 201);
    const filedBody = await json(filed);
    assert.equal(filedBody.data.requester, null);
    assert.equal(filedBody.data.contact.name, "Walk-in visitor");

    const staffDetail = await fetch(`${baseUrl}/admin/desks/${IDS.desk}/lost-requests/${filedBody.data.id}`, { headers: headers("staff", false) });
    assert.equal(staffDetail.status, 200);
    assert.equal((await json(staffDetail)).data.id, filedBody.data.id);

    const unassignedDesk = await fetch(`${baseUrl}/admin/desks/${IDS.otherDesk}/lost-requests`, { headers: headers("staff", false) });
    assert.equal(unassignedDesk.status, 404);
    await json(unassignedDesk);

    const globalList = await fetch(`${baseUrl}/admin/lost-requests`, { headers: headers("super-admin", false) });
    assert.equal(globalList.status, 200);
    await json(globalList);
  });

  it("validates reference IDs and rejects malformed fields", async () => {
    const badCategory = await createRequest("reporter-a", { categoryId: "60000000-0000-4000-8000-000000000001" });
    assert.equal(badCategory.response.status, 422);
    assert.equal(badCategory.body.error.code, "INVALID_REFERENCE");

    const badLocation = await createRequest("reporter-a", { areas: [{ locationId: "60000000-0000-4000-8000-000000000002" }] });
    assert.equal(badLocation.response.status, 422);
    assert.equal(badLocation.body.error.code, "INVALID_REFERENCE");

    const malformed = await fetch(`${baseUrl}/lost-requests`, {
      method: "POST",
      headers: headers("reporter-a"),
      body: JSON.stringify(createBody({ areas: [{ schoolId: IDS.school, locationId: IDS.location }] })),
    });
    assert.equal(malformed.status, 422);
    assert.equal((await json(malformed)).error.code, "VALIDATION_ERROR");
  });

  it("replays identical commands and rejects key reuse with changed input", async () => {
    const key = "lost-request-replay-key";
    const first = await fetch(`${baseUrl}/lost-requests`, {
      method: "POST",
      headers: headers("reporter-a", true, key),
      body: JSON.stringify(createBody({ description: "same command" })),
    });
    const firstBody = await json(first);
    const replay = await fetch(`${baseUrl}/lost-requests`, {
      method: "POST",
      headers: headers("reporter-a", true, key),
      body: JSON.stringify(createBody({ description: "same command" })),
    });
    const replayBody = await json(replay);
    assert.equal(firstBody.data.id, replayBody.data.id);

    const changed = await fetch(`${baseUrl}/lost-requests`, {
      method: "POST",
      headers: headers("reporter-a", true, key),
      body: JSON.stringify(createBody({ description: "changed command" })),
    });
    assert.equal(changed.status, 409);
    assert.equal((await json(changed)).error.code, "IDEMPOTENCY_CONFLICT");
  });

  it("enforces allowed status transitions and expiry reopening", async () => {
    const created = await createRequest("reporter-a");
    const id = created.body.data.id;
    const close = await fetch(`${baseUrl}/lost-requests/${id}/close`, {
      method: "POST",
      headers: headers("reporter-a"),
      body: JSON.stringify({ expectedUpdatedAt: created.body.data.updatedAt, reason: "NOT_NEEDED" }),
    });
    assert.equal(close.status, 200);
    const closed = await json(close);
    assert.equal(closed.data.status, "CLOSED_NOT_NEEDED");

    const reopen = await fetch(`${baseUrl}/lost-requests/${id}/reopen`, {
      method: "POST",
      headers: headers("reporter-a"),
      body: JSON.stringify({ expectedUpdatedAt: closed.data.updatedAt }),
    });
    assert.equal(reopen.status, 200);
    const reopened = await json(reopen);
    assert.equal(reopened.data.status, "OPEN");

    const invalidClose = await fetch(`${baseUrl}/lost-requests/${id}/close`, {
      method: "POST",
      headers: headers("reporter-a"),
      body: JSON.stringify({ expectedUpdatedAt: reopened.data.updatedAt, reason: "FOUND" }),
    });
    assert.equal(invalidClose.status, 200);
    const closedAgain = await json(invalidClose);
    const invalidReopen = await fetch(`${baseUrl}/lost-requests/${id}/reopen`, {
      method: "POST",
      headers: headers("reporter-a"),
      body: JSON.stringify({ expectedUpdatedAt: closedAgain.data.updatedAt }),
    });
    assert.equal(invalidReopen.status, 409);
    assert.equal((await json(invalidReopen)).error.code, "INVALID_STATUS_TRANSITION");

    const expires = await createRequest("reporter-b");
    clock = new Date(clock.getTime() + 61 * 24 * 60 * 60 * 1000);
    const effective = await fetch(`${baseUrl}/lost-requests/${expires.body.data.id}`, { headers: headers("reporter-b", false) });
    const effectiveBody = await json(effective);
    assert.equal(effectiveBody.data.status, "EXPIRED");
    const reopenExpired = await fetch(`${baseUrl}/lost-requests/${expires.body.data.id}/reopen`, {
      method: "POST",
      headers: headers("reporter-b"),
      body: JSON.stringify({ expectedUpdatedAt: expires.body.data.updatedAt }),
    });
    assert.equal(reopenExpired.status, 200);
    assert.equal((await json(reopenExpired)).data.status, "OPEN");
  });

  it("supports filtered, sorted and paginated own and staff lists", async () => {
    const first = await createRequest("reporter-c", { description: "First" });
    const second = await createRequest("reporter-c", { description: "Second" });
    const all = await fetch(`${baseUrl}/me/lost-requests?page=1&pageSize=1&sort=referenceNumber&direction=asc`, { headers: headers("reporter-c", false) });
    const page = await json(all);
    assert.equal(page.data.length, 1);
    assert.equal(page.pageInfo.page, 1);
    assert.equal(page.pageInfo.pageSize, 1);
    assert.ok(page.pageInfo.total >= 2);
    assert.equal(page.data[0].id, first.body.data.id);

    const filtered = await fetch(`${baseUrl}/me/lost-requests?categoryId=${IDS.category}&status=OPEN&reference=${second.body.data.referenceNumber}`, { headers: headers("reporter-c", false) });
    const filteredBody = await json(filtered);
    assert.equal(filteredBody.data.length, 1);
    assert.equal(filteredBody.data[0].id, second.body.data.id);

    const staffPage = await fetch(`${baseUrl}/admin/desks/${IDS.desk}/lost-requests?sort=expiresAt&direction=asc&pageSize=2`, { headers: headers("staff", false) });
    const staffBody = await json(staffPage);
    assert.ok(staffBody.data.length <= 2);
    assert.ok(staffBody.pageInfo);
  });
});
