import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, describe, it } from "node:test";
import { requireIntegrationDatabase } from "./fixtures.js";

describe("account email with PostgreSQL", () => {
  let prisma;
  let server;
  const password = "first test password";

  before(async () => {
    requireIntegrationDatabase();
    ({ prisma } = await import("../../src/config/prisma.js"));
    const { createApp } = await import("../../src/app.js");
    server = createApp().listen(0, "127.0.0.1");
    await once(server, "listening");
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

  async function post(path, body, status) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/auth/${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json();
    assert.equal(response.status, status, result.error?.code);
    return result.data;
  }

  function register(email) {
    return post("signup", { name: "Integration Reporter", email, password }, 201);
  }

  it("migrates a pending signup and preserves login on repeated migration", async () => {
    const email = randomUUID() + "@example.test";
    const { user } = await register(email);
    await prisma.$executeRaw`UPDATE campus."User" SET email = ${email} WHERE id = ${user.id}::uuid`;
    await import("../../src/db/encrypt-emails.js");
    await import("../../src/db/encrypt-emails.js?retry");
    const session = await post("login", { email, password }, 200);
    assert.equal(session.user.id, user.id);
    assert.equal(session.user.emailVerifiedAt, null);
  });

  it("stores encrypted addresses, signs in immediately and retires link endpoints", async () => {
    const email = randomUUID() + "@example.test";
    const { user } = await register(email);
    const [stored] = await prisma.$queryRaw`SELECT email FROM campus."User" WHERE id = ${user.id}::uuid`;
    assert.match(stored.email, /^siv1:[0-9a-f]+$/);
    assert.equal(user.email, email);
    const session = await post("login", { email: email.toUpperCase(), password }, 200);
    assert.equal(session.user.email, email);
    await post("signup", { email, password, name: "Duplicate account" }, 409);
    for (const path of ["verify", "resend-verification", "forgot", "reset"]) {
      await post(path, {}, 404);
    }
  });

  it("returns 429 when a registration window fills", async () => {
    await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: "signup-ip:" } } });
    for (let count = 0; count < 6; count++) {
      await post("signup", { name: "Test", email: randomUUID() + "@example.test", password }, count < 5 ? 201 : 429);
    }
  });
});
