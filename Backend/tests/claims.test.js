import assert from "node:assert/strict";
import express from "express";
import { after, before, beforeEach, describe, it } from "node:test";
import { errorHandler, notFound } from "../src/middleware/errors.js";
import { requestId } from "../src/middleware/request-id.js";
import { createClaimsRouter } from "../src/modules/claims/routes/claims.routes.js";
import { createClaimsService } from "../src/modules/claims/services/claims.service.js";
import { createClaimsMemoryDb } from "./helpers/claims-memory-db.js";

const IDS = {
  reporterA: "10000000-0000-4000-8000-000000000001", reporterB: "10000000-0000-4000-8000-000000000002",
  operator: "10000000-0000-4000-8000-000000000003", superAdmin: "10000000-0000-4000-8000-000000000004",
  deskA: "20000000-0000-4000-8000-000000000001", deskB: "20000000-0000-4000-8000-000000000002",
  category: "30000000-0000-4000-8000-000000000001",
  ...Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`item${index + 1}`, `40000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`])),
};
const START = new Date("2026-12-17T08:00:00.000Z");
const INTERNAL_KEYS = /(?:passwordHash|tokenHash|authVersion|refreshToken|failedLogin|failedAttempts|lockout|physicalTag|shelf|verification|internalNote|locationNote|finderId|filedById|contactEmail|contactPhone|claimant|reporterId|deskId)/i;

function assertNoInternalFields(value) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    assert.doesNotMatch(key, INTERNAL_KEYS, `unexpected internal field: ${key}`);
    assertNoInternalFields(child);
  }
}

describe("claims HTTP API with an isolated memory database", () => {
  let server; let baseUrl; let db; let clock; let commandNumber;
  const tokens = {
    reporterA: { id: IDS.reporterA, role: "REPORTER", status: "ACTIVE" },
    reporterB: { id: IDS.reporterB, role: "REPORTER", status: "ACTIVE" },
    operator: { id: IDS.operator, role: "DESK_OPERATOR", status: "ACTIVE" },
    superAdmin: { id: IDS.superAdmin, role: "SUPER_ADMIN", status: "ACTIVE" },
  };

  function seed() {
    db.rows.user.push(
      { id: IDS.reporterA, name: "Reporter A", email: "a@example.edu", role: "REPORTER", passwordHash: "SECRET", authVersion: 1 },
      { id: IDS.reporterB, name: "Reporter B", email: "b@example.edu", role: "REPORTER", passwordHash: "SECRET", authVersion: 1 },
      { id: IDS.operator, name: "Desk Operator", email: "staff@example.edu", role: "DESK_OPERATOR", passwordHash: "SECRET", authVersion: 1 },
      { id: IDS.superAdmin, name: "Super Admin", email: "super@example.edu", role: "SUPER_ADMIN", passwordHash: "SECRET", authVersion: 1 },
    );
    db.rows.category.push({ id: IDS.category, name: "Keys", icon: "key" });
    db.rows.desk.push(
      { id: IDS.deskA, name: "Library Desk", isActive: true },
      { id: IDS.deskB, name: "Student Center Desk", isActive: true },
    );
    db.rows.deskAssignment.push({ deskId: IDS.deskA, userId: IDS.operator, removedAt: null });
    for (let index = 1; index <= 8; index++) {
      db.rows.foundItem.push({
        id: IDS[`item${index}`], status: "HELD_AT_DESK", deskId: index <= 4 ? IDS.deskA : IDS.deskB,
        categoryId: IDS.category, visibleUntil: new Date(START.getTime() + 24 * 60 * 60 * 1000),
        verifiedAt: START, physicalTag: `PRIVATE-${index}`, shelf: `Private shelf ${index}`,
        verificationNote: "Private staff verification", locationNote: "Private handover detail", finderId: IDS.reporterB,
      });
    }
  }

  before(async () => {
    clock = new Date(START); commandNumber = 0;
    db = createClaimsMemoryDb({}, () => new Date(clock)); seed();
    const service = createClaimsService({ db, now: () => new Date(clock) });
    const authService = { authenticate: async (token) => tokens[token] ?? null };
    const app = express(); app.use(requestId); app.use(express.json());
    app.use("/api/v1", createClaimsRouter(service, authService)); app.use(notFound); app.use(errorHandler);
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  });

  beforeEach(() => { commandNumber = 0; });
  after(async () => {
    if (!server?.listening) return;
    const closed = new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    server.closeAllConnections();
    await closed;
  });

  function resetRecords() {
    for (const name of ["claim", "auditEvent", "commandResult"]) db.rows[name].length = 0;
    clock = new Date(START);
    for (let index = 1; index <= 8; index++) {
      const item = db.rows.foundItem.find((row) => row.id === IDS[`item${index}`]);
      item.status = "HELD_AT_DESK";
      item.visibleUntil = new Date(START.getTime() + 24 * 60 * 60 * 1000);
      item.deskId = index <= 4 ? IDS.deskA : IDS.deskB;
    }
  }
  function headers(token, key) {
    return { authorization: `Bearer ${token}`, "content-type": "application/json", "idempotency-key": key ?? `claims-test-${++commandNumber}` };
  }
  async function request(path, { token = "reporterA", method = "GET", body, key } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: headers(token, key), ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { response, body: await response.json() };
  }
  async function submit(token, itemId, proof = "Private proof detail for my item", key) {
    return request(`/items/${itemId}/claims`, { token, method: "POST", body: { proof }, key });
  }
  function advance(ms = 1000) { clock = new Date(clock.getTime() + ms); }
  function addClaim({ id, reporterId, itemId, proof, status = "ACTIVE", createdAt = clock }) {
    db.rows.claim.push({ id, reporterId, foundItemId: itemId, proof, status, createdAt: new Date(createdAt) });
  }

  it("hides foreign claims from reporter read, list, and withdrawal", async () => {
    resetRecords();
    const submitted = await submit("reporterB", IDS.item1, "Reporter B's private proof");
    assert.equal(submitted.response.status, 201);
    const foreignGet = await request(`/claims/${submitted.body.data.id}`, { token: "reporterA" });
    assert.equal(foreignGet.response.status, 404);
    const foreignWithdraw = await request(`/claims/${submitted.body.data.id}/withdraw`, {
      token: "reporterA", method: "POST", body: { expectedUpdatedAt: submitted.body.data.createdAt },
    });
    assert.equal(foreignWithdraw.response.status, 404);
    const listA = await request("/me/claims", { token: "reporterA" });
    assert.deepEqual(listA.body.data, []);
    const listB = await request("/me/claims", { token: "reporterB" });
    assert.equal(listB.body.data[0].id, submitted.body.data.id);
  });

  it("enforces desk scope for operators and gives superadmins campus-wide reads", async () => {
    resetRecords();
    const inScope = await submit("reporterA", IDS.item1, "In scope claimant proof");
    const outScope = await submit("reporterB", IDS.item5, "Out of scope claimant proof");
    const scoped = await request(`/desks/${IDS.deskA}/claims`, { token: "operator" });
    assert.deepEqual(scoped.body.data.map((row) => row.id), [inScope.body.data.id]);
    const hidden = await request(`/desks/${IDS.deskA}/claims/${outScope.body.data.id}`, { token: "operator" });
    assert.equal(hidden.response.status, 404);
    const unassigned = await request(`/desks/${IDS.deskB}/claims`, { token: "operator" });
    assert.equal(unassigned.response.status, 404);
    const all = await request("/super/records/claims", { token: "superAdmin" });
    assert.deepEqual(new Set(all.body.data.map((row) => row.id)), new Set([inScope.body.data.id, outScope.body.data.id]));
    const superDetail = await request(`/super/records/claims/${outScope.body.data.id}`, { token: "superAdmin" });
    assert.equal(superDetail.response.status, 200);
  });

  it("keeps other claimants, proof, verification and staff data out of reporter responses", async () => {
    resetRecords();
    const theirClaim = await submit("reporterB", IDS.item1, "Other claimant confidential proof");
    const myClaim = await submit("reporterA", IDS.item1, "My own private proof detail");
    const mine = await request("/me/claims", { token: "reporterA" });
    assert.equal(mine.body.data.length, 1);
    assert.equal(mine.body.data[0].proof, "My own private proof detail");
    assertNoInternalFields(mine.body);
    assert.equal(JSON.stringify(mine.body).includes("Other claimant confidential proof"), false);
    assert.equal(JSON.stringify(mine.body).includes("PRIVATE-1"), false);
    const detail = await request(`/claims/${myClaim.body.data.id}`, { token: "reporterA" });
    assertNoInternalFields(detail.body);
    assert.equal("claimant" in detail.body.data, false);
    const staff = await request(`/desks/${IDS.deskA}/claims/${theirClaim.body.data.id}`, { token: "operator" });
    assert.equal(staff.body.data.proof, "Other claimant confidential proof");
    assert.deepEqual(staff.body.data.claimant, { id: IDS.reporterB, name: "Reporter B" });
  });

  it("requires visible held inventory, limits active claims, blocks duplicates and allows competing claimants", async () => {
    resetRecords();
    db.rows.foundItem.find((row) => row.id === IDS.item1).status = "IN_PLACE";
    const inPlace = await submit("reporterA", IDS.item1);
    assert.equal(inPlace.response.status, 404);
    db.rows.foundItem.find((row) => row.id === IDS.item1).status = "HELD_AT_DESK";
    db.rows.foundItem.find((row) => row.id === IDS.item2).visibleUntil = new Date(START.getTime() - 1);
    assert.equal((await submit("reporterA", IDS.item2)).response.status, 404);
    for (let index = 1; index <= 5; index++) {
      const result = await submit("reporterA", IDS[`item${index + 2}`], `Reporter A proof number ${index}`);
      assert.equal(result.response.status, 201);
      advance();
    }
    const duplicate = await submit("reporterA", IDS.item3, "A different proof for this active item");
    assert.equal(duplicate.response.status, 409);
    assert.equal(duplicate.body.error.code, "DUPLICATE_ACTIVE_CLAIM");
    const atCap = await submit("reporterA", IDS.item1, "Sixth claim exceeds the current active limit");
    assert.equal(atCap.response.status, 409);
    assert.equal(atCap.body.error.code, "ACTIVE_CLAIM_LIMIT");
    const competing = await submit("reporterB", IDS.item3, "Reporter B also claims the same item");
    assert.equal(competing.response.status, 201);
    assert.equal(db.rows.claim.filter((row) => row.foundItemId === IDS.item3 && row.status === "ACTIVE").length, 2);
  });

  it("withdraws ACTIVE claims only, rejects stale versions, and enforces idempotency", async () => {
    resetRecords();
    const created = await submit("reporterA", IDS.item1, "A proof that can be withdrawn");
    assert.equal(created.response.status, 201);
    const stale = await request(`/claims/${created.body.data.id}/withdraw`, {
      token: "reporterA", method: "POST", body: { expectedUpdatedAt: "2026-12-16T08:00:00.000Z" },
    });
    assert.equal(stale.response.status, 409);
    assert.equal(stale.body.error.code, "STALE_CLAIM");
    const key = "withdraw-idempotency-key";
    const body = { expectedUpdatedAt: created.body.data.createdAt };
    const withdrawn = await request(`/claims/${created.body.data.id}/withdraw`, { token: "reporterA", method: "POST", body, key });
    assert.equal(withdrawn.response.status, 200);
    assert.equal(withdrawn.body.data.status, "WITHDRAWN");
    const replay = await request(`/claims/${created.body.data.id}/withdraw`, { token: "reporterA", method: "POST", body, key });
    assert.equal(replay.response.status, 200);
    assert.deepEqual(replay.body, withdrawn.body);
    const changedInput = await request(`/claims/${created.body.data.id}/withdraw`, {
      token: "reporterA", method: "POST", body: { expectedUpdatedAt: "2026-12-17T08:00:01.000Z" }, key,
    });
    assert.equal(changedInput.response.status, 409);
    assert.equal(changedInput.body.error.code, "IDEMPOTENCY_CONFLICT");

    addClaim({ id: "50000000-0000-4000-8000-000000000001", reporterId: IDS.reporterA, itemId: IDS.item2, proof: "Already fulfilled proof", status: "FULFILLED" });
    addClaim({ id: "50000000-0000-4000-8000-000000000002", reporterId: IDS.reporterA, itemId: IDS.item3, proof: "Already closed proof", status: "CLOSED" });
    for (const id of ["50000000-0000-4000-8000-000000000001", "50000000-0000-4000-8000-000000000002"]) {
      const result = await request(`/claims/${id}/withdraw`, { token: "reporterA", method: "POST", body: { expectedUpdatedAt: clock.toISOString() } });
      assert.equal(result.response.status, 409);
      assert.equal(result.body.error.code, "INVALID_STATUS_TRANSITION");
    }
    const attemptedDecision = await request(`/claims/${created.body.data.id}/withdraw`, {
      token: "reporterA", method: "POST", body: { expectedUpdatedAt: created.body.data.createdAt, status: "FULFILLED" },
    });
    assert.equal(attemptedDecision.response.status, 422);
    assert.equal(db.rows.claim.find((row) => row.id === "50000000-0000-4000-8000-000000000001").status, "FULFILLED");
    assert.equal(db.rows.claim.find((row) => row.id === "50000000-0000-4000-8000-000000000002").status, "CLOSED");
  });

  it("paginates, filters and sorts reporter and staff lists", async () => {
    resetRecords();
    const first = await submit("reporterA", IDS.item1, "Proof alpha for item one"); advance();
    const second = await submit("reporterA", IDS.item2, "Proof beta for item two"); advance();
    const third = await submit("reporterB", IDS.item3, "Proof gamma for item three");
    const page = await request("/me/claims?page=1&pageSize=1&sort=createdAt&direction=asc", { token: "reporterA" });
    assert.equal(page.body.pageInfo.total, 2);
    assert.equal(page.body.data[0].id, first.body.data.id);
    const filtered = await request(`/me/claims?status=ACTIVE&foundItemId=${IDS.item2}`, { token: "reporterA" });
    assert.deepEqual(filtered.body.data.map((row) => row.id), [second.body.data.id]);
    const staff = await request(`/desks/${IDS.deskA}/claims?reporterId=${IDS.reporterA}&q=beta&sort=createdAt&direction=desc`, { token: "operator" });
    assert.deepEqual(staff.body.data.map((row) => row.id), [second.body.data.id]);
    const superFiltered = await request(`/super/records/claims?reporterId=${IDS.reporterB}&sort=createdAt&direction=asc`, { token: "superAdmin" });
    assert.deepEqual(superFiltered.body.data.map((row) => row.id), [third.body.data.id]);
  });
});
