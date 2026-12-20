import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "../../../config/env.js";
import { AppError } from "../../../middleware/errors.js";
import { foundItemInclude, foundReference } from "../../found-items/data/found-item.data.js";

const visibleStatuses = ["IN_PLACE", "PENDING_DESK", "HELD_AT_DESK"];
const seenTokenLifetime = 15 * 60 * 1000;
const seenClaims = z.tuple([z.string().uuid(), z.string().uuid(), z.number().int()]);

export function visibleItemWhere(now) {
  return { status: { in: visibleStatuses }, visibleUntil: { gt: now }, mergedIntoId: null };
}

export const catalogueSelect = {
  ...foundItemInclude,
  version: true,
  sightings: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1,
    select: { result: true, createdAt: true } },
  id: true,
  referenceNumber: true,
  categoryId: true,
  status: true,
  safeDisplayText: true,
  foundAt: true,
  desk: { select: { id: true, name: true, location: { select: { id: true, name: true } } } },
};

export function catalogueCard(item) {
  return {
    id: item.id,
    referenceNumber: foundReference(item.referenceNumber),
    title: item.safeDisplayText || item.category?.name || "General",
    category: item.category,
    foundLocation: item.foundLocation,
    foundAt: item.foundAt,
    desk: item.desk,
    status: item.status,
    version: item.version,
    latestSighting: item.sightings[0] ?? null,
    awaitingConfirmation: item.status === "PENDING_DESK",
    photos: item.photos.map(({ id, slot }) => ({
      id, slot,
      url: `/api/v1/items/${item.id}/photos/${id}?size=full`,
      thumbnailUrl: `/api/v1/items/${item.id}/photos/${id}?size=thumb`,
    })),
  };
}

function signature(payload) {
  return createHmac("sha256", env.JWT_SECRET).update(`seen-item:${payload}`).digest();
}

export function issueSeenItemToken(userId, itemId, now) {
  const payload = Buffer.from(JSON.stringify([userId, itemId, now.getTime() + seenTokenLifetime])).toString("base64url");
  return `${payload}.${signature(payload).toString("base64url")}`;
}

export function verifySeenItemToken(token, userId, now) {
  const [payload, mac, extra] = token.split(".");
  if (payload && mac && extra === undefined && /^[\w-]+$/.test(payload) && /^[\w-]+$/.test(mac)) {
    const expected = signature(payload);
    const actual = Buffer.from(mac, "base64url");
    if (actual.length === expected.length && timingSafeEqual(actual, expected)) {
      try {
        const [viewerId, itemId, expiresAt] = seenClaims.parse(JSON.parse(Buffer.from(payload, "base64url")));
        if (viewerId === userId && expiresAt > now.getTime()) return itemId;
      } catch {
        // Malformed claims share the response for an unavailable token.
      }
    }
  }
  throw new AppError(422, "INVALID_SEEN_ITEM", "Open the item again to use its seen-item token.");
}

export async function getCatalogueItem(db, userId, id, now) {
  const item = await db.foundItem.findFirst({
    where: { id, ...visibleItemWhere(now) },
    select: {
      ...catalogueSelect,
      claims: { where: { reporterId: userId }, orderBy: [{ status: "asc" }, { createdAt: "desc" }, { id: "desc" }],
        take: 1, select: { id: true, status: true } },
    },
  });
  if (!item) throw new AppError(404, "NOT_FOUND", "The item is unavailable.");
  return {
    ...catalogueCard(item),
    claim: item.claims[0] ?? null,
    seenItemToken: issueSeenItemToken(userId, id, now),
  };
}
