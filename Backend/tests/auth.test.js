import assert from "node:assert/strict";
import express from "express";
import { after, before, describe, it } from "node:test";
import { errorHandler, notFound } from "../src/middleware/errors.js";
import { requestId } from "../src/middleware/request-id.js";
import { requireRole } from "../src/middleware/auth.js";
import { createAuthRouter } from "../src/modules/auth/routes/auth.routes.js";
import { createAuthService } from "../src/modules/auth/services/auth.service.js";
import { signupSchema } from "../src/modules/auth/validation/auth.validation.js";
import { createAuthMemoryDb } from "./helpers/auth-memory-db.js";

const TEST_SECRET = "test-secret-long-enough-for-hmac-signing-123";
const passwordHasher = {
  hash: async (value) => `$argon2id$test$${value}`,
  verify: async (encoded, value) => encoded === `$argon2id$test$${value}`,
};

function assertNoAuthInternals(value) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    assert.doesNotMatch(key, /(?:passwordHash|tokenHash|resetToken|verificationToken|failedLogin|failedAttempts|lockout|authVersion|familyId|refreshToken|csrfToken)/i);
    assertNoAuthInternals(child);
  }
}

async function responseJson(response) {
  const body = await response.json();
  assertNoAuthInternals(body);
  return body;
}

describe("auth module without a database", () => {
  let server;
  let baseUrl;
  let db;
  let service;

  before(async () => {
    db = createAuthMemoryDb();
    service = createAuthService({ db, passwordHasher, secret: () => TEST_SECRET });
    const app = express();
    app.use(requestId);
    app.use(express.json());
    app.use("/api/v1", createAuthRouter(service));
    app.use(notFound);
    app.use(errorHandler);
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  it("registers, verifies and logs in without returning password data", async () => {
    const registered = await fetch(`${baseUrl}/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "A Reporter", email: " Person@Example.edu ", password: "a-very-long-password" }),
    });
    assert.equal(registered.status, 201);
    const registration = await responseJson(registered);
    assert.equal(registration.data.user.role, "REPORTER");
    assert.equal(registration.data.user.email, "person@example.edu");
    assert.equal("password" in registration.data.user, false);
    assert.match(db.rows.user[0].passwordHash, /^\$argon2id\$/);

    const verificationToken = db.rows.outboxJob[0].payload.token;
    const verified = await fetch(`${baseUrl}/auth/verify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: verificationToken }),
    });
    assert.equal(verified.status, 200);
    await responseJson(verified);

    const login = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "person@example.edu", password: "a-very-long-password" }),
    });
    assert.equal(login.status, 200);
    const loginResult = await responseJson(login);
    assert.ok(loginResult.data.accessToken);
    assert.equal("refreshToken" in loginResult.data, false);
    assert.match(login.headers.get("set-cookie"), /__Host-clf_refresh=/);
    const [family] = db.rows.sessionFamily;
    assert.deepEqual(family.createdAt, family.lastActivityAt);
  });

  it("rejects duplicate accounts and wrong passwords", async () => {
    const duplicate = await fetch(`${baseUrl}/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Another Person", email: "person@example.edu", password: "a-very-long-password" }),
    });
    assert.equal(duplicate.status, 409);
    assert.equal((await responseJson(duplicate)).error.code, "ACCOUNT_EXISTS");

    const wrongPassword = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "person@example.edu", password: "incorrect" }),
    });
    assert.equal(wrongPassword.status, 401);
    assert.equal((await responseJson(wrongPassword)).error.code, "INVALID_CREDENTIALS");
  });

  it("rejects invalid input", async () => {
    const invalid = await fetch(`${baseUrl}/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "X", email: "not-an-email", password: "short" }),
    });
    assert.equal(invalid.status, 422);
    assert.equal((await responseJson(invalid)).error.code, "VALIDATION_ERROR");
    assert.equal(signupSchema.safeParse({ name: "X", email: "no", password: "short" }).success, false);
  });

  it("protects profile access with a bearer token", async () => {
    const anonymous = await fetch(`${baseUrl}/me`);
    assert.equal(anonymous.status, 401);

    const tokenResponse = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "person@example.edu", password: "a-very-long-password" }),
    });
    const { data } = await responseJson(tokenResponse);
    const authenticated = await fetch(`${baseUrl}/me`, {
      headers: { authorization: `Bearer ${data.accessToken}` },
    });
    assert.equal(authenticated.status, 200);
    const profile = (await responseJson(authenticated)).data;
    assert.equal(profile.role, "REPORTER");
  });

  it("enforces roles in shared middleware", async () => {
    const app = express();
    app.use(requestId);
    app.get("/desk", (req, _res, next) => {
      req.user = { id: "reporter-id", role: "REPORTER", status: "ACTIVE" };
      next();
    }, requireRole("DESK_OPERATOR", "SUPER_ADMIN"), (_req, res) => res.sendStatus(204));
    app.use(errorHandler);
    const roleServer = app.listen(0);
    await new Promise((resolve) => roleServer.once("listening", resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${roleServer.address().port}/desk`);
      assert.equal(response.status, 403);
      assert.equal((await responseJson(response)).error.code, "FORBIDDEN");
    } finally {
      await new Promise((resolve, reject) => roleServer.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("keeps an active reporter signed in past the original deadline and expires idle sessions", async () => {
    const sessionDb = createAuthMemoryDb();
    let clock = new Date("2026-12-15T00:00:00Z");
    const auth = createAuthService({ db: sessionDb, passwordHasher, now: () => clock, secret: () => TEST_SECRET });
    const credentials = { email: "session-reporter@example.test", password: "test password", rememberMe: true };
    const account = await sessionDb.user.create({ data: { email: credentials.email, role: "REPORTER", status: "ACTIVE", passwordHash: await passwordHasher.hash(credentials.password) } });
    await sessionDb.user.update({ where: { id: account.id }, data: { emailVerifiedAt: clock } });
    const initial = await auth.login(credentials);
    clock = new Date("2026-12-15T07:00:00Z");
    const active = await auth.refresh(initial.refreshToken, "test", { humanActivity: true });
    assert.equal(active.sessionExpiresAt, "2026-12-15T15:00:00.000Z");
    clock = new Date("2026-12-15T08:00:00Z");
    const background = await auth.refresh(active.refreshToken);
    assert.equal(background.sessionExpiresAt, active.sessionExpiresAt);
    clock = new Date("2026-12-15T15:00:00Z");
    await assert.rejects(auth.refresh(background.refreshToken, "test", { humanActivity: true }), { code: "SESSION_EXPIRED" });
  });

  it("locks a staff session on idle, unlocks with a password and preserves the absolute deadline", async () => {
    const sessionDb = createAuthMemoryDb();
    let clock = new Date("2026-12-15T00:00:00Z");
    const auth = createAuthService({ db: sessionDb, passwordHasher, now: () => clock, secret: () => TEST_SECRET });
    const credentials = { email: "session-staff@example.test", password: "test password" };
    const account = await sessionDb.user.create({ data: { email: credentials.email, role: "DESK_OPERATOR", status: "ACTIVE", passwordHash: await passwordHasher.hash(credentials.password) } });
    await sessionDb.user.update({ where: { id: account.id }, data: { emailVerifiedAt: clock } });
    const initial = await auth.login(credentials);
    clock = new Date("2026-12-15T00:15:00Z");
    const locked = await auth.refresh(initial.refreshToken, "test", { humanActivity: true });
    assert.equal(locked.sessionLocked, true);
    await assert.rejects(auth.authenticate(locked.accessToken), { code: "SESSION_LOCKED" });
    const actor = await auth.authenticate(locked.accessToken, { allowLocked: true });
    await assert.rejects(auth.unlock(actor, actor.familyId, "wrong"), { code: "INVALID_CREDENTIALS" });
    assert.deepEqual(await auth.unlock(actor, actor.familyId, credentials.password), { unlocked: true });
    assert.equal((await auth.authenticate(locked.accessToken)).sessionLocked, false);
    clock = new Date("2026-12-15T08:00:00Z");
    await assert.rejects(auth.refresh(locked.refreshToken), { code: "SESSION_EXPIRED" });
  });
});
