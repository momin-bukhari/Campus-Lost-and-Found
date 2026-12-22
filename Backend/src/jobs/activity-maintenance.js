import { visibleItemWhere } from "../modules/matching/services/catalogue.js";
import { recipientEmail } from "../modules/matching/services/matches.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const BATCH_SIZE = 100;

export function requestDeadlineKey(id, expiresAt) {
  return `lost-request.deadline:${id}:${expiresAt.toISOString()}`;
}

async function notifyDeadline(tx, loss, type, now) {
  const sourceKey = requestDeadlineKey(loss.id, loss.expiresAt);
  const to = recipientEmail(loss.requester, loss.contactEmail);
  const target = { lostRequestId: loss.id, expiresAt: loss.expiresAt.toISOString() };
  if (loss.requesterId && loss.requester?.status !== "DISABLED") {
    await tx.inboxEntry.createMany({
      data: [{ userId: loss.requesterId, type, sourceKey, target }], skipDuplicates: true,
    });
  }
  if (type === "REQUEST_EXPIRING") {
    await tx.outboxJob.createMany({
      data: [{
        eventKey: sourceKey, kind: to ? "EMAIL_LOSS_REMINDER" : "LOSS_REMINDER_CHECKED",
        payload: target, ...(to ? {} : { status: "COMPLETED", completedAt: now }),
      }],
      skipDuplicates: true,
    });
  }
}

export async function checkLostDeadlines(db, now) {
  for (;;) {
    const count = await db.$transaction(async (tx) => {
      const settings = await tx.campusSettings.findUnique({ where: { id: 1 } });
      const cutoff = new Date(now.getTime() + (settings?.reminderDays ?? 5) * DAY);
      const batch = await tx.$queryRaw`
        SELECT loss.id FROM campus."LostRequest" loss
        WHERE loss.status = 'OPEN' AND loss."expiresAt" <= ${cutoff}
          AND (loss."expiresAt" <= ${now} OR NOT EXISTS (
            SELECT 1 FROM campus."OutboxJob" job
            WHERE job."eventKey" = 'lost-request.deadline:' || loss.id || ':'
              || to_char(loss."expiresAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          ))
        ORDER BY loss."expiresAt", loss.id
        LIMIT ${BATCH_SIZE} FOR UPDATE OF loss SKIP LOCKED`;
      if (!batch.length) return 0;
      const rows = await tx.lostRequest.findMany({
        where: { id: { in: batch.map(({ id }) => id) } },
        select: {
          id: true, expiresAt: true, requesterId: true, contactEmail: true,
          requester: { select: { email: true, emailVerifiedAt: true, status: true } },
        },
      });
      for (const loss of rows) {
        if (loss.expiresAt <= now) {
          await tx.lostRequest.update({ where: { id: loss.id }, data: { status: "EXPIRED" } });
          await tx.auditEvent.create({ data: {
            action: "lost_request.expire", subjectType: "LOST_REQUEST", subjectId: loss.id,
            details: { expiresAt: loss.expiresAt.toISOString() },
          } });
          await notifyDeadline(tx, loss, "REQUEST_EXPIRED", now);
        } else {
          await notifyDeadline(tx, loss, "REQUEST_EXPIRING", now);
        }
      }
      return batch.length;
    }, { timeout: 20_000 });
    if (count < BATCH_SIZE) break;
  }
}

export async function checkPendingAge(db, now) {
  const settings = await db.campusSettings.findUnique({ where: { id: 1 } });
  const cutoff = new Date(now.getTime() - (settings?.pendingUrgentHours ?? 48) * HOUR);
  for (;;) {
    const count = await db.$transaction(async (tx) => {
      const pending = await tx.$queryRaw`
        SELECT item.id, item."deskId" FROM campus."FoundItem" item
        WHERE item.status = 'PENDING_DESK' AND item."createdAt" <= ${cutoff}
          AND NOT EXISTS (
            SELECT 1 FROM campus."AuditEvent" event
            WHERE event."subjectType" = 'FOUND_ITEM' AND event."subjectId" = item.id
              AND event.action = 'found_item.pending_urgent'
          )
        ORDER BY item."createdAt", item.id
        LIMIT ${BATCH_SIZE} FOR UPDATE OF item SKIP LOCKED`;
      if (pending.length) {
        await tx.auditEvent.createMany({ data: pending.map(({ id, deskId }) => ({
          action: "found_item.pending_urgent", subjectType: "FOUND_ITEM", subjectId: id, deskId,
        })), skipDuplicates: true });
      }
      return pending.length;
    });
    if (count < BATCH_SIZE) break;
  }
}

export async function visibilityMetrics(db, now) {
  return db.$transaction(async (tx) => {
    const visible = visibleItemWhere(now);
    const groups = await tx.foundItem.groupBy({ by: ["status"], where: visible, _count: { _all: true } });
    const general = await tx.foundItem.count({ where: { ...visible, categoryId: null } });
    return { visibleByStatus: Object.fromEntries(groups.map((row) => [row.status, row._count._all])), general };
  }, { isolationLevel: "RepeatableRead" });
}
