import { AppError } from "../../../middleware/errors.js";

export async function requireDeskScope(tx, user, deskId, { write = false } = {}) {
  if (!deskId || !["DESK_OPERATOR", "SUPER_ADMIN"].includes(user.role)) {
    throw new AppError(404, "NOT_FOUND", "The requested desk was not found.");
  }
  const desk = await tx.desk.findUnique({ where: { id: deskId }, select: { id: true, isActive: true, locationId: true, schoolId: true } });
  if (!desk || (!desk.isActive && (write || user.role !== "SUPER_ADMIN"))) {
    throw new AppError(404, "NOT_FOUND", "The requested desk was not found.");
  }
  if (user.role === "SUPER_ADMIN") return desk;
  const assignment = await tx.deskAssignment.findUnique({ where: { deskId_userId: { deskId, userId: user.id } }, select: { removedAt: true } });
  if (!assignment || assignment.removedAt) throw new AppError(404, "NOT_FOUND", "The requested desk was not found.");
  return desk;
}

export async function servedDeskLocations(tx, desk) {
  const pickupLocation = await tx.location.findUnique({ where: { id: desk.locationId }, select: { schoolId: true, isActive: true } });
  const served = await tx.deskServiceLocation.findMany({
    where: { deskId: desk.id, removedAt: null, location: { isActive: true } },
    select: { locationId: true, location: { select: { schoolId: true } } },
  });
  const locationIds = [...new Set([...(pickupLocation?.isActive ? [desk.locationId] : []), ...served.map((entry) => entry.locationId)])];
  const schoolIds = [...new Set([...(pickupLocation?.isActive ? [pickupLocation.schoolId] : []), ...served.map((entry) => entry.location?.schoolId)].filter(Boolean))];
  return { locationIds, schoolIds };
}

export function lostRequestDeskWhere(deskId, { locationIds, schoolIds }) {
  return {
    OR: [
      { filedAtDeskId: deskId },
      { areas: { some: { removedAt: null, OR: [
        { locationId: { in: locationIds } },
        ...(schoolIds.length ? [{ schoolId: { in: schoolIds } }] : []),
      ] } } },
    ],
  };
}

export async function lostRequestStaffScope(tx, user, deskId) {
  if (user.role === "SUPER_ADMIN" && !deskId) return {};
  const desk = await requireDeskScope(tx, user, deskId);
  return lostRequestDeskWhere(deskId, await servedDeskLocations(tx, desk));
}
