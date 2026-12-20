import { prisma } from "../../../config/prisma.js";
import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import { requireDeskScope, servedDeskLocations } from "../../desks/data/desk-scope.js";
import { foundItemDeskWhere } from "../data/found-item.data.js";
import { presentDeskItem } from "../data/desk-item.data.js";

export function runDeskItemCommand(user, deskId, id, input, key, action, apply) {
  const route = `POST:/desks/${deskId}/items/${id}/${action}`;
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
    const saved = await apply(tx, item);
    const response = presentDeskItem(saved, deskId);
    await saveCommand(tx, user.id, route, key, input, response);
    return response;
  });
}
