import { prisma } from "../../../config/prisma.js";
import { AppError } from "../../../middleware/errors.js";
import { requireDeskScope, servedDeskLocations } from "../../desks/data/desk-scope.js";
import { deskItemInclude, presentDeskItem } from "../data/desk-item.data.js";
import { deskListFilters, foundItemDeskWhere } from "../data/found-item.data.js";
import { decodeCursor } from "../validation/found-item.validation.js";

async function inventoryScope(tx, user, deskId) {
  const desk = await requireDeskScope(tx, user, deskId);
  const { locationIds } = await servedDeskLocations(tx, desk);
  return foundItemDeskWhere(deskId, locationIds);
}

export function inventoryAtDesk(user, deskId, query) {
  const [createdAt, id] = query.cursor ? decodeCursor(query.cursor) : [];
  const cursorScope = query.cursor ? { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] } : {};
  return prisma.$transaction(async (tx) => {
    const where = {
      ...(await inventoryScope(tx, user, deskId)),
      ...deskListFilters(query),
      status: query.status,
      physicalTag: query.tag,
      claims: query.claimantId ? { some: { reporterId: query.claimantId, status: "ACTIVE" } } : undefined,
    };
    const [records, total] = await Promise.all([
      tx.foundItem.findMany({
        where: { AND: [where, cursorScope] },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: query.pageSize + 1,
        include: deskItemInclude,
      }),
      tx.foundItem.count({ where }),
    ]);
    const anchor = records[query.pageSize - 1];
    return {
      data: records.slice(0, query.pageSize).map((record) => presentDeskItem(record, deskId)),
      pageInfo: {
        total,
        nextCursor: records.length > query.pageSize
          ? Buffer.from(JSON.stringify([anchor.createdAt, anchor.id])).toString("base64url")
          : null,
      },
    };
  }, { isolationLevel: "RepeatableRead" });
}

export function inventoryItemAtDesk(user, deskId, id) {
  return prisma.$transaction(async (tx) => {
    const scope = await inventoryScope(tx, user, deskId);
    const record = await tx.foundItem.findFirst({
      where: { ...scope, id },
      include: {
        ...deskItemInclude,
        predictedCategory: { select: { id: true, name: true, icon: true } },
        notes: {
          select: { id: true, body: true, createdAt: true, author: { select: { id: true, name: true } } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        },
      },
    });
    if (!record) throw new AppError(404, "NOT_FOUND", "Found report was not found at this desk.");
    const verificationHistory = await tx.auditEvent.findMany({
      where: {
        subjectType: "FOUND_ITEM",
        subjectId: id,
        action: { in: ["found_item.direct_receipt", "found_item.moved_to_desk", "found_item.relisted", "found_item.merged", "found_item.dropoff_confirmed", "found_item.dropoff_not_found", "found_item.marked_missing", "found_item.found_again"] },
      },
      select: {
        id: true, action: true, createdAt: true, deskId: true, details: true, actor: { select: { id: true, name: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      ...presentDeskItem(record, deskId),
      mergedIntoId: record.mergedIntoId,
      safeDisplayText: record.safeDisplayText,
      prediction: record.predictedCategory ? {
        category: record.predictedCategory,
        confidence: record.predictionConfidence,
        model: record.predictionModel,
        predictedAt: record.predictedAt,
      } : null,
      notes: record.notes,
      verificationHistory,
    };
  }, { isolationLevel: "RepeatableRead" });
}
