import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { runSerializableCommand } from "../services/command-replay.js";
import { visibleItemWhere } from "../modules/matching/services/catalogue.js";
import { eligibleItems, eligibleLosses, matchItemSelect, matchLossSelect, recipientEmail } from "../modules/matching/services/matches.js";

const parkedUntil = new Date("9999-01-01T00:00:00Z");
const deliveryWindow = 23 * 3_600_000;
const retryDelays = [30_000, 120_000, 480_000];

function matchAudit(tx, itemId, action, details) {
  return tx.auditEvent.create({ data: {
    action: `match.${action}`, subjectType: "FOUND_ITEM", subjectId: itemId, details,
  } });
}

async function refreshItem(db, id, now) {
  await runSerializableCommand(db, async (tx) => {
    await tx.$queryRaw`SELECT id FROM campus."FoundItem" WHERE id = ${id}::uuid FOR UPDATE`;
    const item = await tx.foundItem.findFirst({
      where: { id, categoryId: { not: null }, ...visibleItemWhere(now) }, select: matchItemSelect,
    });
    if (!item) return;
    const groups = new Map();
    const matches = await eligibleLosses(tx, item, now);
    const linked = matches.filter((loss) => loss.requesterId && loss.requester?.status !== "DISABLED");
    if (linked.length) {
      await tx.inboxEntry.createMany({
        data: linked.map((loss) => ({
          userId: loss.requesterId, type: "MATCH", sourceKey: `match:${loss.id}:${id}`,
          target: { lostRequestId: loss.id, foundItemId: id },
        })),
        skipDuplicates: true,
      });
    }
    for (const loss of matches) {
      const email = recipientEmail(loss.requester, loss.contactEmail);
      if (!email) continue;
      if (!groups.has(email)) groups.set(email, []);
      groups.get(email).push(loss);
    }
    for (const [recipient, losses] of groups) {
      const pair = { foundItemId: id, recipientEmail: recipient };
      const inserted = await tx.matchNotification.createMany({ data: [pair], skipDuplicates: true });
      const notification = await tx.matchNotification.findUnique({ where: { foundItemId_recipientEmail: pair } });
      await tx.matchNotification.update({
        where: { id: notification.id },
        data: {
          lostRequests: { connect: losses.map(({ id }) => ({ id })) },
          ...(notification.emailStatus === "QUEUED" && notification.nextAttemptAt >= parkedUntil
            ? { nextAttemptAt: now } : {}),
        },
      });
      if (inserted.count) await matchAudit(tx, id, "queued", { notificationId: notification.id });
    }
  });
}

export async function refreshMatches(db, { subject, id }, now) {
  if (subject === "item") return refreshItem(db, id, now);
  const loss = await db.lostRequest.findUnique({ where: { id }, select: matchLossSelect });
  if (!loss) return;
  const items = await eligibleItems(db, loss, now);
  for (const item of items) await refreshItem(db, item.id, now);
}

async function leaseMatch(db, now) {
  const [job] = await db.$queryRaw`
    WITH next_job AS (
      SELECT id FROM campus."MatchNotification"
      WHERE "emailStatus" = 'QUEUED' AND "nextAttemptAt" <= ${now}
        AND ("leaseUntil" IS NULL OR "leaseUntil" <= ${now})
      ORDER BY "nextAttemptAt", id
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE campus."MatchNotification" AS job
    SET "leaseToken" = ${randomUUID()}::uuid, "leaseUntil" = ${new Date(now.getTime() + 60_000)}
    FROM next_job WHERE job.id = next_job.id
    RETURNING job.id, job."leaseToken"`;
  return job;
}

async function prepareMatch(db, lease, appOrigin, now) {
  return db.$transaction(async (tx) => {
    const job = await tx.matchNotification.findFirst({ where: { ...lease, emailStatus: "QUEUED" } });
    if (!job) return null;
    const update = (data) => tx.matchNotification.updateMany({ where: lease, data });
    const finish = async (outcome, data) => {
      const { count } = await update({ leaseToken: null, leaseUntil: null, ...data });
      if (count) await matchAudit(tx, job.foundItemId, outcome, { notificationId: job.id });
      return { jobId: job.id, outcome: count ? outcome : "lease_lost" };
    };
    if (job.deliveryStartedAt && now - job.deliveryStartedAt >= deliveryWindow) {
      return finish("delivery_expired", { emailStatus: "FAILED", deliveryPayload: Prisma.DbNull });
    }

    const item = await tx.foundItem.findFirst({
      where: { id: job.foundItemId, ...visibleItemWhere(now) }, select: matchItemSelect,
    });
    const losses = item ? (await eligibleLosses(tx, item, now))
      .filter((loss) => recipientEmail(loss.requester, loss.contactEmail) === job.recipientEmail) : [];
    if (!losses.length) return finish("no_eligible_loss", { nextAttemptAt: parkedUntil });

    const hasAccountLoss = losses.some((loss) => loss.requesterId);
    const references = losses.map((loss) => `LR-${String(loss.referenceNumber).padStart(5, "0")}`);
    const stored = job.deliveryPayload;
    const destination = item.desk ? `Contact ${item.desk.name} at ${item.desk.location.name}.`
      : `The item was reported at ${item.foundLocation.name}. Contact a campus lost and found desk.`;
    const text = hasAccountLoss
      ? `An item may match your lost report. Sign in to review your matches: ${new URL("/activity", appOrigin)}`
      : `An item may match your lost report (${references.join(", ")}). Category: ${item.category.name}. ${destination}`;
    if (stored && (stored.account !== hasAccountLoss || (!hasAccountLoss
      && (stored.destination !== destination || stored.category !== item.category.name
        || stored.references.some((reference) => !references.includes(reference)))))) {
      return finish("delivery_changed", { emailStatus: "FAILED", deliveryPayload: Prisma.DbNull });
    }
    const message = stored ?? { account: hasAccountLoss, text, destination, category: item.category.name, references };
    const { count } = await update({
      deliveryStartedAt: job.deliveryStartedAt ?? now,
      deliveryPayload: message,
      // Refresh the lease just before calling the bounded provider.
      leaseUntil: new Date(now.getTime() + 60_000),
    });
    return count ? { job, message } : null;
  }, { isolationLevel: "RepeatableRead" });
}

export function createMatchDeliveryWorker({ db, sendEmail, appOrigin, now = () => new Date() }) {
  return async () => {
    const lease = await leaseMatch(db, now());
    if (!lease) return null;
    const prepared = await prepareMatch(db, lease, appOrigin, now());
    if (!prepared || prepared.outcome) return prepared;
    const { job, message } = prepared;
    const result = await sendEmail({
      key: `match:${job.id}`, to: job.recipientEmail, subject: "Possible match for your lost report", text: message.text,
    });
    const current = now();
    const delay = retryDelays[job.sendAttempts];
    const nextAttemptAt = new Date(current.getTime() + Math.max(delay ?? 0, result.retryAfterMs ?? 0));
    const canRetry = result.retryable && delay
      && nextAttemptAt.getTime() < (job.deliveryStartedAt ?? current).getTime() + deliveryWindow;
    const outcome = result.id ? "sent" : canRetry ? "retry_scheduled" : "failed";
    return db.$transaction(async (tx) => {
      const { count } = await tx.matchNotification.updateMany({
        where: lease,
        data: {
          sendAttempts: { increment: 1 }, leaseToken: null, leaseUntil: null,
          ...(result.id ? { emailStatus: "SENT", sentAt: current, deliveryPayload: Prisma.DbNull }
            : canRetry ? { nextAttemptAt } : { emailStatus: "FAILED", deliveryPayload: Prisma.DbNull }),
        },
      });
      if (count) await matchAudit(tx, job.foundItemId, outcome, { notificationId: job.id });
      return { jobId: job.id, outcome: count ? outcome : "lease_lost" };
    });
  };
}
