import { prisma } from "../../../config/prisma.js";
import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import { requireDeskScope, servedDeskLocations } from "../../desks/data/desk-scope.js";

const hour = 3_600_000;

export function recordSighting(user, id, input, key, deskId = null) {
  const route = `POST:${deskId ? `/desks/${deskId}` : ""}/items/${id}/sightings`;
  return runSerializableCommand(prisma, async (tx) => {
    let locationIds;
    if (deskId) {
      const desk = await requireDeskScope(tx, user, deskId, { write: true });
      ({ locationIds } = await servedDeskLocations(tx, desk));
    }
    const [item] = await tx.$queryRaw`
      SELECT status::text, version, "foundLocationId", "deskId", "visibleUntil", "mergedIntoId"
      FROM campus."FoundItem" WHERE id = ${id}::uuid FOR UPDATE
    `;
    if (!item || (deskId && !locationIds.includes(item.foundLocationId))) {
      throw new AppError(404, "NOT_FOUND", "The item is unavailable.");
    }
    const replay = await replayCommand(tx, user.id, route, key, input);
    if (replay) return replay;

    const now = new Date();
    if (item.mergedIntoId || item.deskId || (item.status !== "IN_PLACE" && !(deskId && item.status === "GONE"))
      || (!deskId && item.visibleUntil <= now)) {
      throw new AppError(404, "NOT_FOUND", "The item is unavailable.");
    }
    if (item.version !== input.expectedVersion) {
      throw new AppError(409, "STALE_VERSION", "This item has changed. Reload it and try again.");
    }
    if (!deskId) {
      const previous = await tx.sighting.findFirst({
        where: { foundItemId: id, actorId: user.id, createdAt: { gt: new Date(now.getTime() - hour) } },
        orderBy: { createdAt: "desc" }, select: { createdAt: true },
      });
      if (previous) {
        const error = new AppError(429, "RATE_LIMITED", "You can record one sighting per item per hour.");
        error.retryAfterSeconds = Math.ceil((previous.createdAt.getTime() + hour - now.getTime()) / 1000);
        throw error;
      }
    }

    const latest = await tx.sighting.findFirst({
      where: { foundItemId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { result: true, actorId: true, createdAt: true },
    });
    // While visible, consecutive GONE reports can only be from one reporter:
    // the second distinct reporter hides the item, and staff restoration records STILL_THERE.
    const corroborated = latest?.result === "GONE" && latest.actorId !== user.id;
    const status = input.result === "GONE" && (deskId || corroborated) ? "GONE" : "IN_PLACE";
    const createdAt = latest && latest.createdAt >= now ? new Date(latest.createdAt.getTime() + 1) : now;
    const sighting = await tx.sighting.create({
      data: { foundItemId: id, actorId: user.id, result: input.result, createdAt },
      select: { id: true, result: true, createdAt: true },
    });
    const saved = await tx.foundItem.update({
      where: { id }, data: { status, version: { increment: 1 } }, select: { status: true, version: true },
    });
    await tx.auditEvent.create({ data: {
      actorId: user.id, actorRole: user.role, deskId, action: "found_item.sighting", subjectType: "FOUND_ITEM", subjectId: id,
      details: { sightingId: sighting.id, result: input.result, from: item.status, to: status, version: saved.version },
    } });
    const response = { foundItemId: id, ...sighting, ...saved };
    await saveCommand(tx, user.id, route, key, input, response, 201);
    return response;
  });
}
