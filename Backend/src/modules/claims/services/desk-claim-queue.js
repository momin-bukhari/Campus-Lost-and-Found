import { Prisma } from "@prisma/client";
import { lazyPrisma as db } from "../../../config/lazy-prisma.js";
import { requireDeskScope, servedDeskLocations } from "../../desks/data/desk-scope.js";
import { foundPhotos, foundReference } from "../../found-items/data/found-item.data.js";
import { lostRequestDeskWhere } from "../../lost-requests/data/lost-request.scope.js";
import { lossReference } from "../../lost-requests/services/lost-request-presenter.js";

export function deskClaimQueue(user, deskId, query, schedule = false) {
  const { page, pageSize, itemId, includeClosed, includeUnclaimed } = query;
  return db.$transaction(async (tx) => {
    const desk = await requireDeskScope(tx, user, deskId);
    const claimFilter = includeClosed ? {} : { status: "ACTIVE" };
    const where = {
      deskId, ...(itemId ? { id: itemId } : {}), ...(schedule ? { status: "HELD_AT_DESK" } : {}),
      ...(includeUnclaimed ? {} : { claims: { some: claimFilter } }),
    };
    const total = await tx.foundItem.count({ where });
    const rows = await tx.$queryRaw`
      SELECT i.id, (COUNT(c.id) FILTER (WHERE c.status = 'ACTIVE'))::int AS "activeClaimCount",
        MIN(c."createdAt") FILTER (WHERE c.status = 'ACTIVE') AS "oldestActiveClaimAt"
      FROM campus."FoundItem" i LEFT JOIN campus."Claim" c ON c."foundItemId" = i.id
      WHERE i."deskId" = ${deskId}::uuid
        ${itemId ? Prisma.sql`AND i.id = ${itemId}::uuid` : Prisma.empty}
        ${schedule ? Prisma.sql`AND i.status = 'HELD_AT_DESK'` : Prisma.empty}
      GROUP BY i.id
      ${includeUnclaimed ? Prisma.empty : includeClosed ? Prisma.sql`HAVING COUNT(c.id) > 0`
        : Prisma.sql`HAVING COUNT(c.id) FILTER (WHERE c.status = 'ACTIVE') > 0`}
      ORDER BY (COUNT(c.id) FILTER (WHERE c.status = 'ACTIVE') >= 2) DESC,
        "oldestActiveClaimAt" ASC NULLS LAST, i.id
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    `;
    const records = await tx.foundItem.findMany({
      where: { ...where, id: { in: rows.map(({ id }) => id) } },
      select: {
        id: true, referenceNumber: true, status: true, version: true, shelf: true, physicalTag: true, categoryId: true,
        category: { select: { id: true, name: true } },
        photos: { where: { removedAt: null }, orderBy: { slot: "asc" }, take: 1, select: { id: true, slot: true } },
        claims: { where: claimFilter, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: {
          id: true, status: true, createdAt: true, proof: true, reporter: { select: { id: true, name: true } },
        } },
      },
    });
    const claimantIds = records.flatMap((item) => item.claims.map((claim) => claim.reporter.id));
    const losses = schedule || !claimantIds.length ? [] : await tx.lostRequest.findMany({
      where: {
        ...lostRequestDeskWhere(deskId, await servedDeskLocations(tx, desk)),
        requesterId: { in: claimantIds }, categoryId: { in: records.map((item) => item.categoryId).filter(Boolean) },
        status: "OPEN", expiresAt: { gt: new Date() },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, referenceNumber: true, requesterId: true, categoryId: true, proofDetail: true },
    });
    const byId = new Map(records.map((item) => [item.id, item]));
    const data = rows.map(({ id, activeClaimCount, oldestActiveClaimAt }) => {
      const item = byId.get(id);
      return {
        id, referenceNumber: foundReference(item.referenceNumber), status: item.status, version: item.version,
        category: item.category, shelf: item.shelf, physicalTag: item.physicalTag, photos: foundPhotos(item.photos, deskId),
        activeClaimCount, oldestActiveClaimAt, contested: activeClaimCount >= 2,
        claims: item.claims.map(({ reporter, ...claim }) => ({ ...claim, claimant: reporter, ...(schedule ? {} : {
          lostRequests: losses.filter((loss) => loss.requesterId === reporter.id && loss.categoryId === item.categoryId)
            .map((loss) => ({ id: loss.id, referenceNumber: lossReference(loss.referenceNumber), proofDetail: loss.proofDetail })),
        }) })),
      };
    });
    return { data, pageInfo: { page, pageSize, total, pages: Math.ceil(total / pageSize), nextPage: page * pageSize < total ? page + 1 : null } };
  }, { isolationLevel: "RepeatableRead" });
}
