import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../config/prisma.js";
import { authenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { AppError } from "../../../middleware/errors.js";
import { validate } from "../../../middleware/validate.js";
import { runSerializableCommand } from "../../../services/command-replay.js";
import { decodeCursor } from "../../found-items/validation/found-item.validation.js";
import { deskIdAndIdParamsSchema, idParamsSchema } from "../../lost-requests/validation/lost-request.validation.js";
import { catalogueCard, catalogueSelect, getCatalogueItem, visibleItemWhere } from "../services/catalogue.js";
import { areaItemWhere, dismissMatch, getMatchList, matchLossSelect } from "../services/matches.js";

const router = Router();
const reporter = [authenticate, requireRole("REPORTER")];
const staff = [authenticate, requireRole("DESK_OPERATOR", "SUPER_ADMIN")];
const itemIdBody = z.object({ itemId: z.string().uuid() }).strict();
const catalogueQuery = z.object({
  categoryId: z.union([z.string().uuid(), z.literal("general")]).optional(),
  areaRequestId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  schoolId: z.string().uuid().optional(),
  q: z.string().trim().min(1).max(100).optional(),
  type: z.enum(["in_place", "at_desk"]).optional(),
  since: z.enum(["24h", "7d", "30d"]).optional(),
  sort: z.enum(["newest", "oldest"]).default("newest"),
  cursor: z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
const day = 86_400_000;
const readOptions = { isolationLevel: "RepeatableRead" };

router.get("/items", ...reporter, validate(catalogueQuery, "query"), async (req, res) => {
  const query = req.validatedQuery;
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const scope = [];
    if (query.areaRequestId) {
      const loss = await tx.lostRequest.findFirst({
        where: { id: query.areaRequestId, requesterId: req.user.id }, select: matchLossSelect,
      });
      if (!loss) throw new AppError(404, "NOT_FOUND", "The lost request was not found.");
      scope.push(areaItemWhere(loss.areas));
    }
    if (query.type) scope.push({ status: query.type === "in_place" ? "IN_PLACE" : { in: ["PENDING_DESK", "HELD_AT_DESK"] } });
    if (query.q) {
      const label = { contains: query.q, mode: "insensitive" };
      scope.push({ OR: [
        { safeDisplayText: label }, { category: { name: label } }, { foundLocation: { name: label } },
        ...("general".includes(query.q.toLowerCase()) ? [{ categoryId: null }] : []),
      ] });
    }
    const where = {
      ...visibleItemWhere(now),
      foundLocationId: query.locationId,
      foundLocation: query.schoolId ? { schoolId: query.schoolId } : undefined,
      foundAt: query.since ? { gte: new Date(now - { "24h": 1, "7d": 7, "30d": 30 }[query.since] * day) } : undefined,
      AND: scope,
    };
    const filtered = { ...where, categoryId: query.categoryId === "general" ? null : query.categoryId };
    const order = query.sort === "oldest" ? "asc" : "desc";
    const op = order === "asc" ? "gt" : "lt";
    const [anchorTime, anchorId] = query.cursor ? decodeCursor(query.cursor) : [];
    const [records, total, counts] = await Promise.all([
      tx.foundItem.findMany({
        where: { ...filtered, ...(anchorTime ? { OR: [
          { foundAt: { [op]: anchorTime } }, { foundAt: anchorTime, id: { [op]: anchorId } },
        ] } : {}) },
        orderBy: [{ foundAt: order }, { id: order }], take: query.pageSize + 1, select: catalogueSelect,
      }),
      tx.foundItem.count({ where: filtered }),
      tx.foundItem.groupBy({ by: ["categoryId"], where, _count: { _all: true } }),
    ]);
    const anchor = records[query.pageSize - 1];
    return {
      data: records.slice(0, query.pageSize).map(catalogueCard),
      categoryCounts: counts.map(({ categoryId, _count }) => ({ categoryId, count: _count._all })),
      pageInfo: { total, nextCursor: records.length > query.pageSize
        ? Buffer.from(JSON.stringify([anchor.foundAt, anchor.id])).toString("base64url") : null },
    };
  }, readOptions);
  res.set("Cache-Control", "no-store").json(result);
});

router.get("/items/:id", ...reporter, validate(idParamsSchema, "params"), async (req, res) => {
  const data = await getCatalogueItem(prisma, req.user.id, req.params.id, new Date());
  res.set("Cache-Control", "no-store").json({ data });
});

router.get("/lost-requests/:id/matches", ...reporter, validate(idParamsSchema, "params"), async (req, res) => {
  const data = await prisma.$transaction((tx) => getMatchList(tx, req.user, req.params.id, new Date()), readOptions);
  res.set("Cache-Control", "no-store").json({ data });
});

router.post("/lost-requests/:id/dismiss-match", ...reporter, requireActive,
  validate(idParamsSchema, "params"), validate(itemIdBody), async (req, res) => {
    await runSerializableCommand(prisma, (tx) => dismissMatch(tx, req.user.id, req.params.id, req.body.itemId, new Date()));
    res.set("Cache-Control", "no-store").status(204).end();
  });

router.get("/desks/:deskId/lost-requests/:id/matches", ...staff,
  validate(deskIdAndIdParamsSchema, "params"), async (req, res) => {
    const { id, deskId } = req.params;
    const data = await prisma.$transaction((tx) => getMatchList(tx, req.user, id, new Date(), deskId), readOptions);
    res.set("Cache-Control", "no-store").json({ data });
  });

export default router;
