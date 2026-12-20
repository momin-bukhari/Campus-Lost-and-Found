import { requireDeskScope, servedDeskLocations } from "../../desks/data/desk-scope.js";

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

export async function lostRequestStaffScope(tx, user, deskId, options) {
  if (user.role === "SUPER_ADMIN" && !deskId) return {};
  const desk = await requireDeskScope(tx, user, deskId, options);
  return lostRequestDeskWhere(deskId, await servedDeskLocations(tx, desk));
}
