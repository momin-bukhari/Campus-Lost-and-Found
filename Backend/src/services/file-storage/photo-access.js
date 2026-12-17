import { AppError } from "../../middleware/errors.js";
import { foundItemDeskWhere } from "../../modules/found-items/data/found-item.data.js";
import { requireDeskScope, servedDeskLocations } from "../../modules/desks/data/desk-scope.js";
import { lostRequestDeskWhere } from "../../modules/lost-requests/data/lost-request.scope.js";

export async function readPhoto({ db, store, user, photoId, deskId, size }) {
  const missing = new AppError(404, "NOT_FOUND", "The requested photo was not found.");
  const record = await db.$transaction(async (tx) => {
    let parentScope;
    if (user.role === "REPORTER" && !deskId) {
      parentScope = [{ lostRequest: { requesterId: user.id } }, { foundItem: { finderId: user.id } }];
    } else if (user.role === "SUPER_ADMIN" && !deskId) {
      parentScope = [{ lostRequestId: { not: null } }, { foundItemId: { not: null } }];
    } else if (deskId && user.role !== "REPORTER") {
      const desk = await requireDeskScope(tx, user, deskId);
      const coverage = await servedDeskLocations(tx, desk);
      parentScope = [
        { lostRequest: lostRequestDeskWhere(deskId, coverage) },
        { foundItem: foundItemDeskWhere(deskId, coverage.locationIds) },
      ];
    } else {
      throw missing;
    }
    return tx.reportPhoto.findFirst({
      where: { id: photoId, removedAt: null, OR: parentScope },
      select: { storagePath: true },
    });
  }, { isolationLevel: "RepeatableRead" });

  if (!record) throw missing;
  try {
    return await store.read(record.storagePath, size);
  } catch (error) {
    if (error.code === "ENOENT") throw missing;
    throw error;
  }
}
