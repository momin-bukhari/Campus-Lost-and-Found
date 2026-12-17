import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../config/prisma.js";
import { requireActive } from "../../../middleware/auth.js";
import { revokeSessions } from "../../auth/services/account-email.js";
import { validate } from "../../../middleware/validate.js";
import { audit, change, conflict, idParams, invalid, missing, reason, send, uuid } from "../admin.shared.js";

const router = Router();
const common = { name: z.string().trim().min(2).max(100), isActive: z.boolean().optional() };
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,24}$/).optional();
const schoolId = uuid.nullable().optional();
const resources = {
  schools: { model: "school", schema: z.object({ ...common, code }).strict() },
  locations: { model: "location", schema: z.object({ ...common, schoolId }).strict() },
  desks: { model: "desk", schema: z.object({
    ...common, code, schoolId, locationId: uuid, serviceLocationIds: z.array(uuid).max(500).optional(),
  }).strict() },
  categories: { model: "category", schema: z.object({
    ...common, icon: z.string().trim().min(1).max(80).nullable().optional(),
  }).strict() },
};

async function saveReference(tx, req, kind, model) {
  const id = req.params.id;
  const { serviceLocationIds, ...data } = req.body;
  const include = kind === "desks" ? { servedLocations: { where: { removedAt: null }, select: { locationId: true } } } : undefined;
  const before = id ? await tx[model].findUnique({ where: { id }, include }) : null;
  if (id && !before) throw missing();
  if (data.schoolId && data.schoolId !== before?.schoolId && !await tx.school.findFirst({ where: { id: data.schoolId, isActive: true } })) {
    throw invalid("Select an active school.");
  }
  if (data.locationId && data.locationId !== before?.locationId && !await tx.location.findFirst({ where: { id: data.locationId, isActive: true } })) {
    throw invalid("Select an active pickup location.");
  }
  if (kind === "desks" && data.isActive === true && !await tx.location.findFirst({
    where: { id: data.locationId ?? before?.locationId, isActive: true },
  })) throw conflict("Activate the pickup location first.");
  if (id && kind === "desks" && data.isActive === false && before.isActive) {
    if (await tx.foundItem.count({ where: { deskId: id, status: { in: ["PENDING_DESK", "HELD_AT_DESK"] } } })) {
      throw conflict("Clear the pending queue and held inventory before retiring this desk.");
    }
    const assignments = await tx.deskAssignment.findMany({ where: { deskId: id, removedAt: null }, select: { userId: true } });
    const now = new Date();
    await tx.deskAssignment.updateMany({ where: { deskId: id, removedAt: null }, data: { removedAt: now } });
    for (const { userId } of assignments) await revokeSessions(tx, userId, now);
  }
  if (id && kind === "locations" && data.isActive === false && await tx.desk.count({
    where: { locationId: id, isActive: true },
  })) throw conflict("Move or retire active desks that use this pickup location first.");

  const record = id ? await tx[model].update({ where: { id }, data }) : await tx[model].create({ data });
  if (serviceLocationIds !== undefined) {
    const selected = [...new Set(serviceLocationIds)].filter((locationId) => locationId !== record.locationId);
    if (await tx.location.count({ where: { id: { in: selected }, isActive: true } }) !== selected.length) {
      throw invalid("Select active service locations.");
    }
    await tx.deskServiceLocation.updateMany({
      where: { deskId: record.id, removedAt: null, locationId: { notIn: selected } }, data: { removedAt: new Date() },
    });
    for (const locationId of selected) {
      await tx.deskServiceLocation.upsert({
        where: { deskId_locationId: { deskId: record.id, locationId } },
        create: { deskId: record.id, locationId }, update: { removedAt: null },
      });
    }
  }
  const after = include ? await tx[model].findUnique({ where: { id: record.id }, include }) : record;
  await audit(tx, req.user, `admin.reference.${kind}`, model.toUpperCase(), record.id, { before, after });
  return after;
}

for (const [kind, { model, schema }] of Object.entries(resources)) {
  router.get(`/reference/${kind}`, send(() => prisma[model].findMany({
    orderBy: [{ name: "asc" }, { id: "asc" }],
    include: kind === "desks" ? { servedLocations: { where: { removedAt: null }, select: { locationId: true } } } : undefined,
  })));
  router.post(`/reference/${kind}`, requireActive, validate(schema), send((req) =>
    change((tx) => saveReference(tx, req, kind, model)), 201));
  router.patch(`/reference/${kind}/:id`, requireActive, validate(idParams, "params"),
    validate(schema.partial().refine((body) => Object.keys(body).length > 0)),
    send((req) => change((tx) => saveReference(tx, req, kind, model))));
}

const positive = (max) => z.number().int().min(1).max(max);
const settings = z.object({
  visibilityDays: positive(365), requestDays: positive(365), reminderDays: positive(364),
  pendingWarningHours: positive(8760), pendingUrgentHours: positive(8760),
  maxOpenLosses: positive(1000), maxDailyFinds: positive(1000), maxActiveClaims: positive(1000),
  confidenceThreshold: z.number().min(0).max(1),
});
router.get("/settings", send(() => prisma.campusSettings.findUniqueOrThrow({ where: { id: 1 } })));
router.patch("/settings", requireActive, validate(settings.partial().extend({ version: z.number().int().positive() }).strict()),
  send((req) => change(async (tx) => {
    const { version, ...data } = req.body;
    const before = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
    if (version !== before.version) throw conflict("Settings changed. Reload and try again.");
    const next = { ...before, ...data };
    if (next.reminderDays >= next.requestDays || next.pendingWarningHours >= next.pendingUrgentHours) {
      throw invalid("The reminder must be shorter than the request lifetime and the warning must precede the urgent threshold.");
    }
    const after = await tx.campusSettings.update({ where: { id: 1 }, data: { ...data, version: { increment: 1 } } });
    await audit(tx, req.user, "admin.settings.update", "CAMPUS_SETTINGS", "00000000-0000-4000-8000-000000000001", { before, after });
    return after;
  })));

router.post("/flags/:id/resolve", requireActive, validate(idParams, "params"), validate(z.object({ reason }).strict()),
  send((req) => change(async (tx) => {
    const before = await tx.userFlag.findUnique({ where: { id: req.params.id } });
    if (!before) throw missing();
    if (before.resolvedAt) throw conflict("This flag is already resolved.");
    const flag = await tx.userFlag.update({ where: { id: before.id }, data: {
      resolvedAt: new Date(), resolvedById: req.user.id, resolution: req.body.reason,
    } });
    await audit(tx, req.user, "admin.flag.resolve", "USER_FLAG", flag.id, { participantId: flag.userId }, flag.deskId);
    return flag;
  })));

export default router;
