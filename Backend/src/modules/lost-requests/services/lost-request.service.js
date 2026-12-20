import { createDeskLossCommands } from "./desk-lost-request.service.js";
import { lazyPrisma } from "../../../config/lazy-prisma.js";
import { createLostRequestCommands } from "./lost-request-commands.js";
import { createLostRequestReads } from "./lost-request-reads.js";

export { LOST_REQUEST_TRANSITIONS } from "./lost-request-commands.js";
export { toPublicLostRequest } from "./lost-request-presenter.js";

export function createLostRequestService({ db = lazyPrisma, now = () => new Date(), loadStaffMatches } = {}) {
  return {
    ...createDeskLossCommands(db, now),
    ...createLostRequestCommands({ db, now }),
    ...createLostRequestReads({ db, now, loadStaffMatches }),
  };
}

export const lostRequestService = createLostRequestService({
  async loadStaffMatches(...args) {
    const { getMatchList } = await import("../../matching/services/matches.js");
    return getMatchList(...args);
  },
});
