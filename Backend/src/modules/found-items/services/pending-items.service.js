import { prisma } from "../../../config/prisma.js";
import { requireDeskScope } from "../../desks/data/desk-scope.js";
import { deskListFilters } from "../data/found-item.data.js";
import { decodeCursor } from "../validation/found-item.validation.js";
import { deskItemInclude, presentDeskItem } from "../data/desk-item.data.js";

const HOUR_MS = 3_600_000;

export const pendingAtDeskWhere = (deskId) => ({ deskId, status: "PENDING_DESK" });

export function ageFilter(age, now, settings) {
  const warning = new Date(now - settings.pendingWarningHours * HOUR_MS);
  const urgent = new Date(now - settings.pendingUrgentHours * HOUR_MS);
  if (age === "NEW") return { gt: warning };
  if (age === "WARNING") return { lte: warning, gt: urgent };
  if (age === "URGENT") return { lte: urgent };
  return {};
}

export function pendingAtDesk(user, deskId, query) {
  const now = new Date();
  const [createdAt, id] = query.cursor ? decodeCursor(query.cursor) : [];
  return prisma.$transaction(async (tx) => {
    await requireDeskScope(tx, user, deskId);
    const settings = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    const where = {
      ...pendingAtDeskWhere(deskId),
      ...deskListFilters(query),
      AND: [{ createdAt: ageFilter(query.age, now, settings) }],
    };
    const [records, total] = await Promise.all([
      tx.foundItem.findMany({
        where: {
          ...where,
          ...(query.cursor ? { OR: [{ createdAt: { gt: createdAt } }, { createdAt, id: { gt: id } }] } : {}),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: query.pageSize + 1,
        include: deskItemInclude,
      }),
      tx.foundItem.count({ where }),
    ]);
    const anchor = records[query.pageSize - 1];
    return {
      data: records.slice(0, query.pageSize).map((record) => {
        const ageHours = Math.max(0, (now - record.createdAt) / HOUR_MS);
        return {
          ...presentDeskItem(record, deskId),
          ageHours,
          ageBand: ageHours >= settings.pendingUrgentHours ? "URGENT" : ageHours >= settings.pendingWarningHours ? "WARNING" : "NEW",
        };
      }),
      pageInfo: {
        total,
        nextCursor: records.length > query.pageSize
          ? Buffer.from(JSON.stringify([anchor.createdAt, anchor.id])).toString("base64url")
          : null,
      },
    };
  }, { isolationLevel: "RepeatableRead" });
}
