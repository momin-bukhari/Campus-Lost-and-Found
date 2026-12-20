import { AppError } from "../../../middleware/errors.js";
import { DAY_MS } from "../data/found-item.data.js";
import { deskItemInclude, presentDeskItem } from "../data/desk-item.data.js";
import { runDeskItemCommand } from "./desk-item-command.js";

export function relistAtDesk(user, deskId, id, input, key) {
  return runDeskItemCommand(user, deskId, id, input, key, "relist", async (tx, item) => {
    const now = new Date();
    if (item.mergedIntoId || !["HELD_AT_DESK", "IN_PLACE"].includes(item.status) || item.visibleUntil > now) {
      throw new AppError(409, "INVALID_TRANSITION", "Only expired held or in-place items can be relisted.");
    }
    const settings = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    const visibleUntil = new Date(now.getTime() + settings.visibilityDays * DAY_MS);
    const saved = await tx.foundItem.update({
      where: { id }, data: { visibleUntil, version: { increment: 1 } }, include: deskItemInclude,
    });
    await tx.auditEvent.create({ data: {
      actorId: user.id, actorRole: user.role, deskId, subjectType: "FOUND_ITEM", subjectId: id,
      action: "found_item.relisted", details: {
        reason: input.reason, status: item.status, version: saved.version,
        previousVisibleUntil: item.visibleUntil, visibleUntil,
      },
    } });
    return presentDeskItem(saved, deskId);
  });
}
