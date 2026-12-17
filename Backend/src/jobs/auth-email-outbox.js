import { randomUUID } from "node:crypto";
import { URLSearchParams } from "node:url";
import { hashOpaqueToken } from "../modules/auth/services/crypto.service.js";

const LEASE_MS = 60_000;
const RETRY_DELAYS_MS = [30_000, 120_000, 480_000];
// Keep recovery inside Resend's 24-hour idempotency window, including the send timeout.
const DELIVERY_WINDOW_MS = 23 * 60 * 60 * 1_000;
const templates = {
  EMAIL_OPERATOR_INVITE: { purpose: "OPERATOR_INVITE", path: "/reset-password", subject: "Set up your Foundry operator account" },
  EMAIL_VERIFY: { purpose: "VERIFY_EMAIL", path: "/verify-email", subject: "Verify your Foundry email" },
  EMAIL_PASSWORD_RESET: { purpose: "RESET_PASSWORD", path: "/reset-password", subject: "Reset your Foundry password" },
};

async function claim(db, now) {
  const [job] = await db.$queryRaw`
    WITH next_job AS (
      SELECT id FROM campus."OutboxJob"
      WHERE status = 'QUEUED' AND kind IN ('EMAIL_VERIFY', 'EMAIL_PASSWORD_RESET', 'EMAIL_OPERATOR_INVITE')
        AND "nextAttemptAt" <= ${now} AND ("leaseUntil" IS NULL OR "leaseUntil" <= ${now})
      ORDER BY "nextAttemptAt", id
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE campus."OutboxJob" AS job
    SET "leaseToken" = ${randomUUID()}::uuid, "leaseUntil" = ${new Date(now.getTime() + LEASE_MS)}
    FROM next_job WHERE job.id = next_job.id
    RETURNING job.id, job."eventKey", job.kind, job.payload, job.attempts, job."createdAt", job."leaseToken"`;
  return job;
}

export function createAuthEmailWorker({ db, sendEmail, appOrigin, now = () => new Date() }) {
  return async function processNext() {
    const job = await claim(db, now());
    if (!job) return null;

    async function settle(outcome, data) {
      const { count } = await db.outboxJob.updateMany({
        where: { id: job.id, status: "QUEUED", leaseToken: job.leaseToken },
        data: { leaseToken: null, leaseUntil: null, ...data },
      });
      return { jobId: job.id, outcome: count ? outcome : "lease_lost" };
    }

    function fail(reason, attempts = job.attempts) {
      return settle(reason, { status: "FAILED", payload: { reason }, attempts });
    }

    const { token, to } = job.payload ?? {};
    if (typeof token !== "string" || !token || typeof to !== "string" || !to) return fail("invalid_payload");

    const template = templates[job.kind];
    const accountToken = await db.accountToken.findUnique({
      where: { tokenHash: hashOpaqueToken(token) },
      select: {
        purpose: true, usedAt: true, expiresAt: true,
        user: { select: { email: true, status: true, emailVerifiedAt: true } },
      },
    });
    if (accountToken?.purpose !== template.purpose || accountToken.usedAt || accountToken.user.email !== to
      || accountToken.user.status === "DISABLED" || (template.purpose !== "RESET_PASSWORD" && accountToken.user.emailVerifiedAt)) {
      return fail("token_unavailable");
    }
    const deadline = Math.min(accountToken.expiresAt.getTime(), job.createdAt.getTime() + DELIVERY_WINDOW_MS);
    if (now().getTime() >= deadline) return fail("delivery_expired");

    const link = new URL(template.path, appOrigin);
    link.hash = new URLSearchParams({ token }).toString();
    const result = await sendEmail({
      key: job.eventKey, to, subject: template.subject,
      text: `${template.subject}\n\nOpen this one-time link to continue:\n${link}\n\nIf you did not request this email, you can ignore it.`,
    });
    const attempts = job.attempts + 1;
    if (result.id) {
      return settle("sent", { status: "COMPLETED", completedAt: now(), attempts, payload: { providerId: result.id } });
    }

    const delay = RETRY_DELAYS_MS[job.attempts];
    const nextAttemptAt = now().getTime() + Math.max(delay ?? 0, result.retryAfterMs ?? 0);
    if (result.retryable && delay && nextAttemptAt < deadline) {
      return settle("retry_scheduled", { attempts, nextAttemptAt: new Date(nextAttemptAt) });
    }
    return fail(result.reason, attempts);
  };
}
