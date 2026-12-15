import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, describe, it } from "node:test";
import { URLSearchParams } from "node:url";
import { createAuthEmailWorker } from "../../src/jobs/auth-email-outbox.js";
import { createResendSender } from "../../src/services/email/resend.js";
import { requireIntegrationDatabase } from "./fixtures.js";

describe("account email with PostgreSQL", () => {
  let prisma;
  let server;
  const origin = "https://foundry.example.test";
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

  function worker(fetchEmail, now = () => new Date(), db = prisma) {
    return createAuthEmailWorker({
      db, now, appOrigin: origin,
      sendEmail: createResendSender({ apiKey: "test-key", from: "Foundry <mail@example.test>", fetchEmail }),
    });
  }

  function tokenFrom(text, path) {
    const link = new URL(text.split("\n").find((line) => line.startsWith(origin)));
    assert.equal(link.pathname, path);
    assert.equal(link.search, "");
    const token = new URLSearchParams(link.hash.slice(1)).get("token");
    assert.ok(token);
    return token;
  }

  it("delivers verification and retries password reset with the same key, then redeems both links", async () => {
    const email = "auth-delivery@example.test";
    await register(email);
    const sent = [];
    let retry = false;
    let clock = Date.now();
    const processNext = worker(async (url, request) => {
      assert.equal(url, "https://api.resend.com/emails");
      assert.equal(request.headers.Authorization, "Bearer test-key");
      const body = JSON.parse(request.body);
      sent.push({ ...body, key: request.headers["Idempotency-Key"] });
      if (retry) {
        retry = false;
        return Response.json({ name: "rate_limit_exceeded" }, { status: 429, headers: { "retry-after": "60" } });
      }
      return Response.json({ id: `mail-${sent.length}` });
    }, () => new Date(clock));
    const verified = await processNext();
    assert.equal(verified.outcome, "sent");
    assert.deepEqual(sent[0].to, [email]);
    assert.deepEqual(await post("resend-verification", { email }, 202), { accepted: true });
    assert.deepEqual(await post("verify", { token: tokenFrom(sent[0].text, "/verify-email") }, 200), { verified: true });
    clock = Date.now();
    assert.equal((await processNext()).outcome, "token_unavailable");

    await post("forgot", { email }, 202);
    clock = Date.now();
    retry = true;
    const scheduled = await processNext();
    assert.equal(scheduled.outcome, "retry_scheduled");
    clock += 59_000;
    assert.equal(await processNext(), null);
    clock += 1_001;
    assert.equal((await processNext()).outcome, "sent");
    assert.deepEqual(sent[1], sent[2]);
    const newPassword = "changed test password";
    await post("reset", { token: tokenFrom(sent[2].text, "/reset-password"), password: newPassword }, 200);
    await post("login", { email, password: newPassword }, 200);

    for (const [jobId, id, attempts] of [[verified.jobId, "mail-1", 1], [scheduled.jobId, "mail-3", 2]]) {
      const job = await prisma.outboxJob.findUnique({ where: { id: jobId } });
      assert.equal(job.status, "COMPLETED");
      assert.equal(job.leaseToken, null);
      assert.equal(job.attempts, attempts);
      assert.deepEqual(job.payload, { providerId: id });
    }
  });

  it("reclaims an abandoned lease and replays the provider request after an interrupted send", async () => {
    await register("auth-recovery@example.test");
    const accepted = new Map();
    let calls = 0;
    const fetchEmail = async (_url, request) => {
      calls++;
      const key = request.headers["Idempotency-Key"];
      if (accepted.has(key)) assert.equal(request.body, accepted.get(key));
      else accepted.set(key, request.body);
      return Response.json({ id: "same-provider-id" });
    };
    let clock = Date.now();
    const now = () => new Date(clock);
    const recover = worker(fetchEmail, now);
    const interrupted = worker(fetchEmail, now, {
      $queryRaw: prisma.$queryRaw.bind(prisma),
      accountToken: prisma.accountToken,
      outboxJob: {
        async updateMany() {
          assert.equal(await recover(), null);
          throw new Error("worker stopped before saving the provider result");
        },
      },
    });
    await assert.rejects(interrupted(), /worker stopped/);
    clock += 60_001;
    assert.equal((await recover()).outcome, "sent");
    assert.equal(await recover(), null);
    assert.equal(calls, 2);
    assert.equal(accepted.size, 1);
  });

  it("redacts expired tokens and terminal failures", async () => {
    const old = await register("auth-expired@example.test");
    const expiresAt = new Date(Date.now() + 1_000);
    await prisma.accountToken.updateMany({ where: { userId: old.user.id }, data: { expiresAt } });
    const expired = await worker(async () => assert.fail("expired token reached the provider"), () => expiresAt)();
    assert.equal(expired.outcome, "delivery_expired");

    await register(`${randomUUID()}@example.test`);
    const failed = await worker(async () => Response.json({ name: "invalid_idempotent_request", message: "private provider detail" }, { status: 409 }))();
    assert.equal(failed.outcome, "provider_http_409");
    for (const { jobId, outcome } of [expired, failed]) {
      const job = await prisma.outboxJob.findUnique({ where: { id: jobId } });
      assert.equal(job.status, "FAILED");
      assert.deepEqual(job.payload, { reason: outcome });
    }
  });
});
