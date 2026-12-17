import { AppError } from "../../../middleware/errors.js";
import { decodeCursor } from "../../found-items/validation/found-item.validation.js";

export const inboxSelect = { id: true, type: true, target: true, readAt: true, createdAt: true };

export function inboxCard(entry) {
  const { lostRequestId, foundItemId, claimId } = entry.target ?? {};
  let destination = "/me/activity";
  switch (entry.type) {
    case "MATCH":
      destination = `/lost-requests/${lostRequestId}/matches`;
      break;
    case "DROPOFF_CONFIRMED":
    case "DROPOFF_NOT_FOUND":
      destination = `/me/found-items/${foundItemId}`;
      break;
    case "REQUEST_EXPIRING":
    case "REQUEST_EXPIRED":
      destination = `/lost-requests/${lostRequestId}`;
      break;
    case "CLAIM_FULFILLED":
    case "CLAIM_CLOSED":
      destination = `/claims/${claimId}`;
      break;
  }
  return { ...entry, destination };
}

export async function getInbox(db, userId, { pageSize, cursor, unread }) {
  const [at, id] = cursor ? decodeCursor(cursor) : [];
  const where = { userId, ...(unread ? { readAt: null } : {}) };
  return db.$transaction(async (tx) => {
    const [rows, total, unreadCount] = await Promise.all([
      tx.inboxEntry.findMany({
        where: { ...where, ...(at ? { OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: id } }] } : {}) },
        select: inboxSelect, take: pageSize + 1, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      tx.inboxEntry.count({ where }),
      tx.inboxEntry.count({ where: { userId, readAt: null } }),
    ]);
    const anchor = rows[pageSize - 1];
    return {
      data: rows.slice(0, pageSize).map(inboxCard),
      unreadCount,
      pageInfo: { total, nextCursor: rows.length > pageSize
        ? Buffer.from(JSON.stringify([anchor.createdAt, anchor.id])).toString("base64url") : null },
    };
  }, { isolationLevel: "RepeatableRead" });
}

export async function markRead(db, userId, id, now) {
  return db.$transaction(async (tx) => {
    await tx.inboxEntry.updateMany({ where: { id, userId, readAt: null }, data: { readAt: now } });
    const entry = await tx.inboxEntry.findFirst({ where: { id, userId }, select: inboxSelect });
    if (!entry) throw new AppError(404, "NOT_FOUND", "The notification was not found.");
    return inboxCard(entry);
  });
}
