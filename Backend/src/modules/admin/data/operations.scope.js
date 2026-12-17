import { foundItemDeskWhere } from "../../found-items/data/found-item.data.js";
import { requireDeskScope, servedDeskLocations } from "../../desks/data/desk-scope.js";
import { lostRequestDeskWhere } from "../../lost-requests/data/lost-request.scope.js";

export async function operationsScope(tx, user, deskId, options) {
  if (!deskId) return { items: {}, losses: {}, custody: {} };
  const desk = await requireDeskScope(tx, user, deskId, options);
  const service = await servedDeskLocations(tx, desk);
  return {
    items: foundItemDeskWhere(deskId, service.locationIds),
    losses: lostRequestDeskWhere(deskId, service),
    custody: { deskId },
  };
}

export function relatedPeople(scope) {
  return { role: "REPORTER", OR: [
    { foundItems: { some: scope.items } },
    { lostRequests: { some: scope.losses } },
    { claims: { some: { foundItem: scope.custody } } },
    { receivedItems: { some: { foundItem: scope.custody } } },
  ] };
}
