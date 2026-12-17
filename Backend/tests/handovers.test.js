import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { errorHandler, notFound } from "../src/middleware/errors.js";
import { requestId } from "../src/middleware/request-id.js";
import { createHandoversRouter } from "../src/modules/handovers/routes/handovers.routes.js";
import { createHandoversService } from "../src/modules/handovers/services/handovers.service.js";
import { createHandoversMemoryDb } from "./helpers/handovers-memory-db.js";

const ids = { desk: "11111111-1111-4111-8111-111111111111", operator: "22222222-2222-4222-8222-222222222222",
  collector: "33333333-3333-4333-8333-333333333333", other: "44444444-4444-4444-8444-444444444444",
  item: "55555555-5555-4555-8555-555555555555", category: "66666666-6666-4666-8666-666666666666",
  claim: "77777777-7777-4777-8777-777777777777", otherClaim: "88888888-8888-4888-8888-888888888888",
  loss: "99999999-9999-4999-8999-999999999999", location: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
const user = { id: ids.operator, role: "DESK_OPERATOR", status: "ACTIVE" };
const fixedNow = () => new Date("2026-12-17T12:00:00.000Z");
function setup({ failClaimUpdate = false, walkin = false } = {}) {
  const db = createHandoversMemoryDb({ user: [
    { id: ids.operator, name: "Operator", role: "DESK_OPERATOR", status: "ACTIVE" },
    { id: ids.collector, name: "Collector", role: "REPORTER", status: "ACTIVE" },
    { id: ids.other, name: "Other claimant", role: "REPORTER", status: "ACTIVE" },
  ], desk: [{ id: ids.desk, isActive: true, locationId: ids.location, schoolId: null }],
  deskAssignment: [{ deskId: ids.desk, userId: ids.operator, removedAt: null }],
  location: [{ id: ids.location, isActive: true, schoolId: null }], category: [{ id: ids.category, name: "Keys" }],
  foundItem: [{ id: ids.item, status: "HELD_AT_DESK", version: 4, deskId: ids.desk, categoryId: ids.category, finderId: null, referenceNumber: 42 }],
  claim: walkin ? [] : [{ id: ids.claim, foundItemId: ids.item, reporterId: ids.collector, status: "ACTIVE", createdAt: fixedNow() },
    { id: ids.otherClaim, foundItemId: ids.item, reporterId: ids.other, status: "ACTIVE", createdAt: fixedNow() }],
  lostRequest: walkin ? [] : [{ id: ids.loss, requesterId: ids.collector, categoryId: ids.category, status: "OPEN",
    expiresAt: new Date("2027-01-01T00:00:00Z"), updatedAt: fixedNow() }],
  lostRequestArea: walkin ? [] : [{ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", lostRequestId: ids.loss, locationId: ids.location, schoolId: null, removedAt: null }],
  handover: [] }, fixedNow);
  if (failClaimUpdate) {
    const update = db.claim.update; let calls = 0;
    db.claim.update = async (...args) => { calls += 1; if (calls === 1) throw new Error("injected write failure"); return update(...args); };
  }
  return { db, service: createHandoversService({ db, now: fixedNow }) };
}
const input = (extra = {}) => ({ itemId: ids.item, expectedVersion: 4, recipientId: ids.collector, note: "Compared proof in person.", ...extra });
const key = (n = 1) => `handover-key-${n}`;

test("completion applies claims and optional lost-request effects atomically; rollback restores every table", async () => {
  const { db, service } = setup();
  const receipt = await service.create(user, ids.desk, input({ closeLostRequestId: ids.loss }), key());
  assert.equal(receipt.item.status, "COLLECTED");
  assert.equal(db.rows.foundItem[0].version, 5);
  assert.equal(db.rows.claim.find((row) => row.id === ids.claim).status, "FULFILLED");
  assert.equal(db.rows.claim.find((row) => row.id === ids.otherClaim).status, "CLOSED");
  assert.equal(db.rows.lostRequest[0].status, "CLOSED_COLLECTED");

  const failing = setup({ failClaimUpdate: true });
  await assert.rejects(failing.service.create(user, ids.desk, input({ closeLostRequestId: ids.loss }), key(2)), /injected/);
  assert.equal(failing.db.rows.foundItem[0].status, "HELD_AT_DESK");
  assert.equal(failing.db.rows.claim[0].status, "ACTIVE");
  assert.equal(failing.db.rows.lostRequest[0].status, "OPEN");
  assert.equal(failing.db.rows.handover.length, 0);
});

test("double completion is rejected and the original idempotency key replays", async () => {
  const { db, service } = setup();
  const first = await service.create(user, ids.desk, input(), key());
  assert.deepEqual(await service.create(user, ids.desk, input(), key()), first);
  await assert.rejects(service.create(user, ids.desk, input({ note: "second attempt" }), key()), (error) => error.code === "IDEMPOTENCY_CONFLICT");
  await assert.rejects(service.create(user, ids.desk, input({ expectedVersion: 5 }), key(2)), (error) => error.code === "INVALID_TRANSITION");
  assert.equal(db.rows.handover.length, 1);
});

test("reversal restores the item, claims and attributed lost-request closure", async () => {
  const { db, service } = setup();
  await service.create(user, ids.desk, input({ closeLostRequestId: ids.loss }), key());
  await assert.rejects(service.reverse(user, ids.desk, db.rows.handover[0].id, { expectedVersion: 4, reason: "Stale attempt." }, key(2)), (error) => error.code === "STALE_VERSION");
  const result = await service.reverse(user, ids.desk, db.rows.handover[0].id, { expectedVersion: 5, reason: "Verified handover was recorded in error." }, key(2));
  assert.equal(result.item.status, "HELD_AT_DESK");
  assert.equal(db.rows.foundItem[0].version, 6);
  assert.deepEqual(db.rows.claim.map((row) => row.status), ["ACTIVE", "ACTIVE"]);
  assert.equal(db.rows.lostRequest[0].status, "OPEN");
  assert.ok(db.rows.handover[0].reversedAt);
});

test("preview shows scoped proof and notices without writing", async () => {
  const { db, service } = setup();
  const result = await service.preview(user, ids.desk, { itemId: ids.item, recipientId: ids.collector });
  assert.equal(result.data.item.version, 4);
  assert.equal(result.data.hadClaim, true);
  assert.equal(result.data.otherActiveClaimCount, 1);
  assert.equal(result.data.activeClaims.length, 2);
  assert.equal(result.data.compatibleOpenLostRequests[0].id, ids.loss);
  assert.equal(db.rows.handover.length, 0);
  assert.equal(db.rows.auditEvent.length, 0);
});

test("wrong-collector correction keeps the old receipt and creates a replacement", async () => {
  const { db, service } = setup();
  await service.create(user, ids.desk, input(), key());
  const prior = db.rows.handover[0];
  const replacement = await service.correct(user, ids.desk, prior.id, { expectedVersion: 5, reason: "Collector identity was entered incorrectly.",
    recipientId: ids.other }, key(2));
  assert.equal(db.rows.handover.length, 2);
  assert.ok(db.rows.handover.find((row) => row.id === prior.id).reversedAt);
  assert.equal(db.rows.handover[1].replacesHandoverId, prior.id);
  assert.equal(db.rows.foundItem[0].status, "COLLECTED");
  assert.equal(db.rows.foundItem[0].version, 7);
  assert.equal(db.rows.claim.find((row) => row.id === ids.claim).status, "CLOSED");
  assert.equal(db.rows.claim.find((row) => row.id === ids.otherClaim).status, "FULFILLED");
  assert.equal(replacement.recipient.id, ids.other);
});

test("walk-in collection stores sensitive identity for staff detail and masks it in lists", async () => {
  const { db, service } = setup({ walkin: true });
  const result = await service.create(user, ids.desk, input({ recipientId: undefined, participantType: "VISITOR",
    recipientName: "Walk In", recipientIdType: "Campus card", recipientIdNumber: "VIS-12345678" }), key());
  assert.equal(result.recipient.idNumber, "VIS-12345678");
  const list = await service.list(user, ids.desk, { page: 1, pageSize: 25, status: "ALL", sort: "handedOverAt", direction: "desc" });
  assert.equal(list.data[0].recipient.idNumber, "••••5678");
  assert.equal(list.data[0].recipient.idType, undefined);
  assert.equal(db.rows.auditEvent.some((event) => JSON.stringify(event.details).includes("VIS-12345678")), false);
  const sensitiveKeys = new Set(["proof", "proofDetail", "verificationDetails", "recipientIdNumber"]);
  const visit = (value) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object") return;
    for (const [name, child] of Object.entries(value)) { assert.equal(sensitiveKeys.has(name), false); visit(child); }
  };
  visit(list);
});

test("desk scope hides foreign item IDs and lists are filterable and paginated", async () => {
  const { db, service } = setup();
  const foreignDesk = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  db.rows.desk.push({ id: foreignDesk, isActive: true, locationId: ids.location, schoolId: null });
  db.rows.foundItem[0].deskId = foreignDesk;
  await assert.rejects(service.create(user, ids.desk, input(), key()), (error) => error.status === 404);
  db.rows.foundItem[0].deskId = ids.desk;
  await service.create(user, ids.desk, input(), key(2));
  const page = await service.list(user, ids.desk, { page: 1, pageSize: 1, status: "CURRENT", sort: "handedOverAt", direction: "desc" });
  assert.equal(page.data.length, 1);
  assert.equal(page.pageInfo.total, 1);
  assert.equal(page.pageInfo.nextPage, null);
  await assert.rejects(service.get({ id: ids.other, role: "DESK_OPERATOR" }, ids.desk, db.rows.handover[0].id), (error) => error.status === 404);
});

test("HTTP roles, 404 scope behavior, reporter route absence, and server cleanup", async () => {
  const { db, service } = setup();
  const tokens = { operator: user, reporter: { id: ids.collector, role: "REPORTER", status: "ACTIVE" } };
  const authService = { authenticate: async (token) => tokens[token] ?? null };
  const app = express(); app.use(requestId); app.use(express.json());
  app.use("/api/v1", createHandoversRouter(service, authService)); app.use(notFound); app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    const root = `http://127.0.0.1:${server.address().port}/api/v1`;
    const post = (token, path, body) => fetch(`${root}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`,
      "content-type": "application/json", "idempotency-key": "http-handover-01" }, body: JSON.stringify(body) });
    const denied = await post("reporter", `/desks/${ids.desk}/handovers`, input());
    assert.equal(denied.status, 403);
    const absent = await fetch(`${root}/me/handovers`, { headers: { authorization: "Bearer reporter" } });
    assert.equal(absent.status, 404);
    db.rows.foundItem[0].deskId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const hidden = await post("operator", `/desks/${ids.desk}/handovers`, input());
    assert.equal(hidden.status, 404);
    assert.equal((await hidden.json()).error.code, "NOT_FOUND");
  } finally {
    if (server.listening) {
      const closed = new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      server.closeAllConnections();
      await closed;
    }
  }
  assert.equal(server.listening, false);
});
