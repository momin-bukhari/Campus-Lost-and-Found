import { prisma } from "../../../config/prisma.js";
import { ageFilter, pendingAtDeskWhere } from "../../found-items/services/pending-items.service.js";
import { DAY_MS, foundItemInclude, foundPhotos } from "../../found-items/data/found-item.data.js";
import { operationsScope } from "../data/operations.scope.js";
import { itemCard, items, latest, readOptions } from "../data/records.data.js";
import { auditHistory, auditWhere } from "./audit.service.js";

export function deskDashboard(user, deskId) {
  return prisma.$transaction(async (tx) => {
    const scope = await operationsScope(tx, user, deskId);
    const now = new Date();
    const { pendingWarningHours, pendingUrgentHours } = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    const settings = { pendingWarningHours, pendingUrgentHours };
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", dateStyle: "short" });
    const parts = Object.fromEntries(date.formatToParts(now).map(({ type, value }) => [type, value]));
    const today = new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00+05:00`);
    const held = { deskId, status: "HELD_AT_DESK" };
    const activeClaim = { status: "ACTIVE", foundItem: held };
    const queue = pendingAtDeskWhere(deskId);
    const auditScope = await auditWhere(tx, scope, deskId, {});
    const [waiting, warning, urgent, preview, inventory, claimsByItem, newLosses, expiring, general, recent, daily] = await Promise.all([
      tx.foundItem.count({ where: queue }),
      tx.foundItem.count({ where: { ...queue, createdAt: ageFilter("WARNING", now, settings) } }),
      tx.foundItem.count({ where: { ...queue, createdAt: ageFilter("URGENT", now, settings) } }),
      tx.foundItem.findMany({ where: queue, select: {
        ...items, safeDisplayText: true, photos: { ...foundItemInclude.photos, take: 1 },
      }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 5 }),
      tx.foundItem.count({ where: held }),
      tx.claim.groupBy({ by: ["foundItemId"], where: activeClaim, _count: { _all: true } }),
      tx.lostRequest.count({ where: { AND: [scope.losses, { createdAt: { gte: today, lte: now } }] } }),
      tx.foundItem.count({ where: { ...scope.items, status: { in: ["HELD_AT_DESK", "IN_PLACE"] },
        visibleUntil: { gt: now, lte: new Date(now.getTime() + 7 * DAY_MS) } } }),
      tx.foundItem.count({ where: { ...scope.items, categoryId: null, status: { in: ["PENDING_DESK", "HELD_AT_DESK", "IN_PLACE"] } } }),
      tx.auditEvent.findMany({ where: auditScope, take: 20, orderBy: latest }),
      tx.auditEvent.findMany({ where: { ...auditScope, createdAt: { gte: today, lte: now } }, select: { createdAt: true, action: true } }),
    ]);
    const hourly = Array(24).fill(0);
    const outcomes = {};
    for (const { createdAt, action } of daily) {
      hourly[Math.floor((createdAt - today) / 3_600_000)]++;
      outcomes[action] = (outcomes[action] ?? 0) + 1;
    }
    return {
      counts: { pending: waiting, warning, urgent, inventory, awaitingCollection: claimsByItem.length, newLosses, expiring, general,
        activeClaims: claimsByItem.reduce((total, row) => total + row._count._all, 0),
        contested: claimsByItem.filter((row) => row._count._all > 1).length },
      oldestPendingHours: preview.length ? (now - preview[0].createdAt) / 3_600_000 : null,
      pendingPreview: preview.map(({ photos, ...row }) => ({
        ...itemCard(row), photos: foundPhotos(photos, deskId),
      })),
      outcomes, hourly, recent: await auditHistory(tx, scope, deskId, recent),
    };
  }, readOptions);
}
