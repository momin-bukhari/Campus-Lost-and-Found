import { AppError } from "../../../middleware/errors.js";
import { foundItemDeskWhere, foundPhotos } from "../../found-items/data/found-item.data.js";
import { requireDeskScope, servedDeskLocations } from "../../desks/data/desk-scope.js";
import { lostRequestDeskWhere } from "../../lost-requests/data/lost-request.scope.js";
import { catalogueCard, catalogueSelect, verifySeenItemToken, visibleItemWhere } from "./catalogue.js";

const identity = { select: { id: true, email: true, emailVerifiedAt: true, status: true } };
export const matchLossSelect = {
  id: true, requesterId: true, categoryId: true, status: true, expiresAt: true,
  approximateLoss: true, referenceNumber: true, contactEmail: true, requester: identity,
  areas: { where: { removedAt: null }, select: { schoolId: true, locationId: true } },
};
export const matchItemSelect = { ...catalogueSelect, finderId: true, finder: identity, contactEmail: true };

export const normalizeEmail = (email) => email?.trim().toLowerCase() || null;
export const openLossWhere = (now) => ({ status: "OPEN", expiresAt: { gt: now } });

export function recipientEmail(account, contactEmail) {
  if (account) return account.emailVerifiedAt && account.status !== "DISABLED" ? normalizeEmail(account.email) : null;
  return normalizeEmail(contactEmail);
}

function isSelfMatch(loss, item) {
  if (loss.requesterId) return loss.requesterId === item.finderId;
  const finderEmail = normalizeEmail(item.finder?.email ?? item.contactEmail);
  return Boolean(finderEmail && finderEmail === normalizeEmail(loss.contactEmail));
}

export function areaItemWhere(areas) {
  return { OR: [
    { foundLocationId: { in: areas.map(({ locationId }) => locationId).filter(Boolean) } },
    { foundLocation: { schoolId: { in: areas.map(({ schoolId }) => schoolId).filter(Boolean) } } },
  ] };
}

function activeLoss(loss, now) {
  return loss.status === "OPEN" && loss.expiresAt > now && loss.requester?.status !== "DISABLED";
}

function matchingItemWhere(loss, now) {
  return {
    categoryId: loss.categoryId, ...visibleItemWhere(now),
    dismissals: { none: { lostRequestId: loss.id } },
  };
}

export async function countReporterMatches(db, loss, now) {
  if (!activeLoss(loss, now)) return 0;
  return db.foundItem.count({
    where: {
      ...matchingItemWhere(loss, now),
      AND: [areaItemWhere(loss.areas), {
        OR: [{ finderId: null }, { finderId: { not: loss.requesterId } }],
      }],
    },
  });
}

export async function eligibleItems(db, loss, now, scope = {}, itemId) {
  if (!activeLoss(loss, now)) return [];
  const items = await db.foundItem.findMany({
    where: {
      id: itemId, ...matchingItemWhere(loss, now),
      AND: [scope, areaItemWhere(loss.areas)],
    },
    select: matchItemSelect,
  });
  return items.filter((item) => !isSelfMatch(loss, item));
}

export async function eligibleLosses(db, item, now) {
  if (!item.categoryId) return [];
  const losses = await db.lostRequest.findMany({
    where: {
      ...openLossWhere(now), categoryId: item.categoryId,
      OR: [{ requesterId: null }, { requester: { status: { not: "DISABLED" } } }],
      areas: { some: { removedAt: null, OR: [
        { locationId: item.foundLocation.id },
        ...(item.foundLocation.schoolId ? [{ schoolId: item.foundLocation.schoolId }] : []),
      ] } },
      dismissals: { none: { foundItemId: item.id } },
    },
    select: matchLossSelect,
    orderBy: { referenceNumber: "asc" },
  });
  return losses.filter((loss) => !isSelfMatch(loss, item));
}

export async function matchCards(db, loss, now, { scope = {}, heldFirst = false, deskId = null } = {}) {
  const items = await eligibleItems(db, loss, now, scope);
  const ranked = items.map((item) => ({
    item,
    exact: loss.areas.some(({ locationId }) => locationId === item.foundLocation.id),
    distance: loss.approximateLoss ? Math.abs(item.foundAt - loss.approximateLoss) : 0,
  }));
  ranked.sort((a, b) => (
    (heldFirst ? Number(b.item.status === "HELD_AT_DESK") - Number(a.item.status === "HELD_AT_DESK") : 0)
    || Number(b.exact) - Number(a.exact)
    || a.distance - b.distance
    || b.item.foundAt - a.item.foundAt
    || a.item.id.localeCompare(b.item.id)
  ));
  return ranked.map(({ item, exact, distance }) => ({
    ...catalogueCard(item),
    ...(deskId ? { photos: foundPhotos(item.photos, deskId) } : {}),
    reasons: {
      category: item.category.name,
      location: exact ? "EXACT_LOCATION" : "WHOLE_SCHOOL",
      locationName: item.foundLocation.name,
      timeDifferenceHours: loss.approximateLoss ? distance / 3_600_000 : null,
    },
  }));
}

const missing = () => new AppError(404, "NOT_FOUND", "The lost request or match was not found.");

export async function getMatchList(tx, user, lossId, now, deskId = null) {
  const desk = deskId ? await requireDeskScope(tx, user, deskId) : null;
  const locations = desk ? await servedDeskLocations(tx, desk) : null;
  const loss = await tx.lostRequest.findFirst({
    where: { id: lossId, ...(desk ? lostRequestDeskWhere(deskId, locations) : { requesterId: user.id }) },
    select: matchLossSelect,
  });
  if (!loss) throw missing();
  const scope = desk ? foundItemDeskWhere(deskId, locations.locationIds) : {};
  return {
    items: await matchCards(tx, loss, now, { scope, heldFirst: Boolean(desk), deskId }),
    generalLink: desk ? null : `/api/v1/items?categoryId=general&areaRequestId=${loss.id}`,
  };
}

export async function dismissMatch(tx, userId, lossId, itemId, now) {
  const loss = await tx.lostRequest.findFirst({ where: { id: lossId, requesterId: userId }, select: matchLossSelect });
  if (!loss) throw missing();
  const pair = { lostRequestId: lossId, foundItemId: itemId };
  if (await tx.dismissedMatch.findUnique({ where: { lostRequestId_foundItemId: pair } })) return;
  if (!(await eligibleItems(tx, loss, now, {}, itemId)).length) throw missing();
  const { count } = await tx.dismissedMatch.createMany({ data: [pair], skipDuplicates: true });
  if (count) await tx.auditEvent.create({ data: {
    actorId: userId, actorRole: "REPORTER", action: "match.dismiss",
    subjectType: "LOST_REQUEST", subjectId: lossId, details: { foundItemId: itemId },
  } });
}

export async function suppressSeenMatch(tx, lossId, userId, token, now) {
  const itemId = verifySeenItemToken(token, userId, now);
  const loss = await tx.lostRequest.findUnique({ where: { id: lossId }, select: matchLossSelect });
  // Match delivery and suppression acquire the item lock before modifying delivery intent.
  await tx.$queryRaw`SELECT id FROM campus."FoundItem" WHERE id = ${itemId}::uuid FOR UPDATE`;
  if (!(await eligibleItems(tx, loss, now, {}, itemId)).length) {
    throw new AppError(422, "INVALID_SEEN_ITEM", "This item no longer matches the lost request.");
  }
  const email = recipientEmail(loss.requester, null);
  if (!email) throw new AppError(422, "INVALID_SEEN_ITEM", "A verified account is required to use this token.");
  const where = { foundItemId: itemId, recipientEmail: email };
  const inserted = await tx.matchNotification.createMany({ data: [{ ...where, emailStatus: "SUPPRESSED" }], skipDuplicates: true });
  const changed = await tx.matchNotification.updateMany({
    where: { ...where, emailStatus: "QUEUED", sendAttempts: 0, deliveryStartedAt: null },
    data: { emailStatus: "SUPPRESSED", leaseToken: null, leaseUntil: null },
  });
  const notification = await tx.matchNotification.findUnique({ where: { foundItemId_recipientEmail: where } });
  await tx.matchNotification.update({
    where: { id: notification.id }, data: { lostRequests: { connect: { id: loss.id } } },
  });
  await tx.inboxEntry.createMany({ data: [{
    userId, type: "MATCH", sourceKey: `match:${lossId}:${itemId}`,
    target: { lostRequestId: lossId, foundItemId: itemId },
  }], skipDuplicates: true });
  if (inserted.count || changed.count) await tx.auditEvent.create({ data: {
    actorId: userId, actorRole: "REPORTER", action: "match.suppressed",
    subjectType: "FOUND_ITEM", subjectId: itemId, details: { notificationId: notification.id },
  } });
}
