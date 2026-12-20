import { prisma } from "../../../config/prisma.js";
import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import { requireDeskScope, servedDeskLocations } from "../../desks/data/desk-scope.js";
import { DAY_MS, foundItemDeskWhere } from "../data/found-item.data.js";
import { deskItemInclude, presentDeskItem } from "../data/desk-item.data.js";

export function moveToDesk(user, deskId, id, input, key) {
  const route = `POST:/desks/${deskId}/items/${id}/move-to-desk`;
  return runSerializableCommand(prisma, async (tx) => {
    const desk = await requireDeskScope(tx, user, deskId, { write: true });
    const { locationIds } = await servedDeskLocations(tx, desk);
    const item = await tx.foundItem.findFirst({
      where: { id, ...foundItemDeskWhere(deskId, locationIds) },
      select: { id: true, deskId: true, status: true, version: true, mergedIntoId: true, visibleUntil: true },
    });
    if (!item) throw new AppError(404, "NOT_FOUND", "The item is unavailable at this desk.");
    const cached = await replayCommand(tx, user.id, route, key, input);
    if (cached) return cached;
    await tx.$queryRaw`SELECT id FROM campus."FoundItem" WHERE id = ${id}::uuid FOR UPDATE`;
    if (item.version !== input.expectedVersion) {
      throw new AppError(409, "STALE_VERSION", "The item has changed. Reload it and try again.");
    }
    if (item.deskId || item.mergedIntoId || !["IN_PLACE", "GONE"].includes(item.status)) {
      throw new AppError(409, "INVALID_TRANSITION", "Only an in-place or gone item can be received.");
    }
    const settings = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    const verifiedAt = new Date();
    const saved = await tx.foundItem.update({
      where: { id }, include: deskItemInclude,
      data: {
        deskId, status: "HELD_AT_DESK", verifiedAt,
        visibleUntil: new Date(verifiedAt.getTime() + settings.visibilityDays * DAY_MS),
        shelf: input.shelf, version: { increment: 1 },
      },
    });
    await tx.auditEvent.create({ data: {
      actorId: user.id, actorRole: user.role, deskId, subjectType: "FOUND_ITEM", subjectId: id,
      action: "found_item.moved_to_desk", details: {
        from: item.status, to: saved.status, version: saved.version, physicalTag: saved.physicalTag,
        previousVisibleUntil: item.visibleUntil, visibleUntil: saved.visibleUntil, verifiedAt,
      },
    } });
    const response = presentDeskItem(saved, deskId);
    await saveCommand(tx, user.id, route, key, input, response);
    return response;
  });
}
