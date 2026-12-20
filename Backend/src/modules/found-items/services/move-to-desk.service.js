import { AppError } from "../../../middleware/errors.js";
import { DAY_MS } from "../data/found-item.data.js";
import { deskItemInclude, presentDeskItem } from "../data/desk-item.data.js";
import { runDeskItemCommand } from "./desk-item-command.js";

export function moveToDesk(user, deskId, id, input, key) {
  return runDeskItemCommand(user, deskId, id, input, key, "move-to-desk", async (tx, item) => {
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
    return presentDeskItem(saved, deskId);
  });
}
