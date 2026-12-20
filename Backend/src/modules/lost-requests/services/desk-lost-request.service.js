import { AppError } from "../../../middleware/errors.js";
import { replayCommand, runSerializableCommand, saveCommand } from "../../../services/command-replay.js";
import { lostRequestStaffScope } from "../data/lost-request.scope.js";
import { includeRequest } from "../data/lost-request-select.js";
import { effectiveLossStatus, toPublicLostRequest } from "./lost-request-presenter.js";

export function createDeskLossCommands(db, now) {
  async function change(user, deskId, id, input, key, action) {
    const route = `POST:/desks/${deskId}/lost-requests/${id}/${action}`;
    return runSerializableCommand(db, async (tx) => {
      const scope = await lostRequestStaffScope(tx, user, deskId, { write: true });
      const record = await tx.lostRequest.findFirst({ where: { id, ...scope } });
      if (!record) throw new AppError(404, "NOT_FOUND", "Lost request was not found.");
      const cached = await replayCommand(tx, user.id, route, key, input);
      if (cached) return cached;
      const current = now();
      const closing = action === "close";
      if (record.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) {
        throw new AppError(409, "STALE_REQUEST", "This lost request changed. Reload and try again.");
      }
      if (closing && effectiveLossStatus(record, current) !== "OPEN") {
        throw new AppError(409, "INVALID_STATUS_TRANSITION", "Only an open lost request can be closed.");
      }
      const updatedAt = new Date(Math.max(current.getTime(), record.updatedAt.getTime() + 1));
      const status = input.reason === "FOUND" ? "CLOSED_FOUND" : "CLOSED_NOT_NEEDED";
      const saved = await tx.lostRequest.update({
        where: { id }, data: { updatedAt, ...(closing ? { status } : {}) },
        include: { ...includeRequest, requester: { select: { id: true, name: true, email: true } } },
      });
      const note = closing ? null : await tx.internalNote.create({ data: { lostRequestId: id, authorId: user.id, body: input.text },
        select: { id: true, body: true, createdAt: true, author: { select: { id: true, name: true } } } });
      await tx.auditEvent.create({ data: { actorId: user.id, actorRole: user.role, deskId, subjectType: "LOST_REQUEST", subjectId: id,
        action: closing ? "lost_request.close_" + input.reason.toLowerCase() : "lost_request.note_added",
        details: closing ? { from: record.status, to: status, reason: input.reason } : { noteId: note.id },
      } });
      const response = closing ? toPublicLostRequest(saved, { staff: true, deskId, now: current }) : { ...note, updatedAt: saved.updatedAt };
      await saveCommand(tx, user.id, route, key, input, response, closing ? 200 : 201);
      return response;
    });
  }
  return {
    closeForDesk: (user, deskId, id, input, key) => change(user, deskId, id, input, key, "close"),
    addDeskNote: (user, deskId, id, input, key) => change(user, deskId, id, input, key, "notes"),
  };
}
