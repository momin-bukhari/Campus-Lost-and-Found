import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { recipientEmail } from "../modules/matching/matches.js";
import { requestDeadlineKey } from "./activity-maintenance.js";
import { refreshMatches } from "./match-delivery.js";

const mailKinds = ["EMAIL_DROPOFF_OUTCOME", "EMAIL_LOSS_REMINDER"];
const delayByAttempt = [30_000, 120_000, 480_000];
const deliveryWindow = 23 * 3_600_000;
const identity = { select: { email: true, emailVerifiedAt: true, status: true } };

async function leaseJob(db, kinds, now) {
  const [job] = await db.$queryRaw`
    WITH next_job AS (
      SELECT id FROM campus."OutboxJob"
      WHERE status = 'QUEUED' AND kind IN (${Prisma.join(kinds)})
        AND "nextAttemptAt" <= ${now} AND ("leaseUntil" IS NULL OR "leaseUntil" <= ${now})
      ORDER BY "nextAttemptAt", id
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE campus."OutboxJob" AS job
    SET "leaseToken" = ${randomUUID()}::uuid, "leaseUntil" = ${new Date(now.getTime() + 60_000)}
    FROM next_job WHERE job.id = next_job.id
    RETURNING job.id, job."leaseToken", job.kind, job."eventKey", job.payload, job.attempts`;
  return job;
}

async function reminder(db, job, origin, now) {
  const loss = await db.lostRequest.findUnique({
    where: { id: job.payload.lostRequestId },
    select: {
      id: true, status: true, referenceNumber: true, expiresAt: true, contactEmail: true, requester: identity,
      filedAtDesk: { select: { name: true, location: { select: { name: true } } } },
    },
  });
  if (loss?.status !== "OPEN" || loss.expiresAt <= now || requestDeadlineKey(loss.id, loss.expiresAt) !== job.eventKey) return null;
  const to = recipientEmail(loss.requester, loss.contactEmail);
  if (!to) return null;
  const reference = `LR-${String(loss.referenceNumber).padStart(5, "0")}`;
  const directions = loss.requester
    ? `Sign in to review or extend your request: ${new URL("/activity", origin)}`
    : `Contact ${loss.filedAtDesk?.name ?? "a campus lost and found desk"} for help.`;
  return {
    to, subject: "Your lost request expires soon",
    text: `Your lost request ${reference} expires at ${loss.expiresAt.toISOString()}. ${directions}`,
  };
}

async function dropoff(db, job, origin) {
  const item = await db.foundItem.findUnique({
    where: { id: job.payload.foundItemId },
    select: {
      referenceNumber: true, contactEmail: true, finder: identity,
      desk: { select: { name: true, location: { select: { name: true } } } },
    },
  });
  if (!item) return null;
  const to = recipientEmail(item.finder, item.contactEmail);
  if (!to) return null;
  const reference = `FR-${String(item.referenceNumber).padStart(5, "0")}`;
  const confirmed = job.payload.type === "DROPOFF_CONFIRMED";
  const subject = confirmed ? "The desk confirmed your drop-off" : "The desk could not locate your drop-off";
  const directions = item.finder ? `Sign in to view your report: ${new URL("/activity", origin)}`
    : item.desk ? `Contact ${item.desk.name} at ${item.desk.location.name} for details.`
      : "Contact a campus lost and found desk for details.";
  return { to, subject, text: `${subject} (${reference}). ${directions}` };
}

export function createActivityOutboxWorkers({ db, sendEmail, appOrigin, now = () => new Date() }) {
  async function process(kinds, handle) {
    const job = await leaseJob(db, kinds, now());
    if (!job) return null;
    const where = { id: job.id, leaseToken: job.leaseToken, status: "QUEUED" };
    const settle = async (outcome, data) => db.$transaction(async (tx) => {
      const { count } = await tx.outboxJob.updateMany({ where, data: { leaseToken: null, leaseUntil: null, ...data } });
      if (count && mailKinds.includes(job.kind)) {
        const found = job.kind === "EMAIL_DROPOFF_OUTCOME";
        await tx.auditEvent.create({ data: {
          action: `notification.${outcome}`,
          subjectType: found ? "FOUND_ITEM" : "LOST_REQUEST",
          subjectId: found ? job.payload.foundItemId : job.payload.lostRequestId,
          details: { jobId: job.id, kind: job.kind },
        } });
      }
      return { jobId: job.id, outcome: count ? outcome : "lease_lost" };
    });
    const complete = (outcome) => settle(outcome, { status: "COMPLETED", completedAt: now(), payload: {} });
    const fail = (reason) => settle(reason, { status: "FAILED", payload: { reason }, attempts: { increment: 1 } });
    const retry = (reason, providerDelay = 0, deadline = Infinity) => {
      const delay = delayByAttempt[job.attempts];
      const nextTime = now().getTime() + Math.max(delay ?? 0, providerDelay);
      return delay && nextTime < deadline
        ? settle("retry_scheduled", { attempts: { increment: 1 }, nextAttemptAt: new Date(nextTime) })
        : fail(reason);
    };
    return handle(job, { where, complete, fail, retry });
  }

  return {
    processMatchRefresh: () => process(["REFRESH_MATCHES"], async (job, { complete, retry }) => {
      try {
        await refreshMatches(db, job.payload, now());
      } catch {
        return retry("match_refresh_failed");
      }
      return complete("refreshed");
    }),
    processNotificationMail: () => process(mailKinds, async (job, { where, complete, fail, retry }) => {
      const current = now();
      const startedAt = job.payload.deliveryStartedAt ?? current.toISOString();
      const deadline = Date.parse(startedAt) + deliveryWindow;
      if (current.getTime() >= deadline) return fail("delivery_expired");
      const message = job.kind === "EMAIL_LOSS_REMINDER"
        ? await reminder(db, job, appOrigin, current) : await dropoff(db, job, appOrigin);
      if (!message) return complete("no_eligible_recipient");
      const previous = job.payload.deliveryMessage;
      if (previous && (previous.to !== message.to || previous.subject !== message.subject || previous.text !== message.text)) {
        return fail("delivery_changed");
      }
      const { count } = await db.outboxJob.updateMany({ where, data: {
        payload: { ...job.payload, deliveryStartedAt: startedAt, deliveryMessage: message },
        leaseUntil: new Date(current.getTime() + 60_000),
      } });
      if (!count) return { jobId: job.id, outcome: "lease_lost" };
      const result = await sendEmail({ key: job.eventKey, ...message });
      if (result.id) return complete("sent");
      if (result.retryable) return retry(result.reason, result.retryAfterMs, deadline);
      return fail(result.reason);
    }),
  };
}
