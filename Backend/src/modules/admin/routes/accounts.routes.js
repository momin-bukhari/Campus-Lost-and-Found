import { Router } from "express";
import argon2 from "argon2";
import { z } from "zod";
import { prisma } from "../../../config/prisma.js";
import { requireActive } from "../../../middleware/auth.js";
import { validate } from "../../../middleware/validate.js";
import { revokeSessions } from "../../auth/services/auth-user.js";
import { email, password } from "../../auth/validation/auth.validation.js";
import { audit, change, conflict, idParams, invalid, missing, page, reason, send, uuid } from "../admin.shared.js";

const router = Router();
const roles = z.enum(["REPORTER", "DESK_OPERATOR", "SUPER_ADMIN"]);
const statuses = z.enum(["ACTIVE", "RESTRICTED", "DISABLED"]);
const desks = z.object({ deskIds: z.array(uuid).max(100).transform((ids) => [...new Set(ids)]) }).strict();
const accountSelect = { id: true, name: true, email: true, role: true, status: true, emailVerifiedAt: true };

async function getAccount(tx, id) {
  const user = await tx.user.findUnique({ where: { id }, select: accountSelect });
  if (!user) throw missing();
  return user;
}

async function setDesks(tx, staff, userId, deskIds, now) {
  if (await tx.desk.count({ where: { id: { in: deskIds }, isActive: true } }) !== deskIds.length) {
    throw invalid("Select active desks.");
  }
  const prior = await tx.deskAssignment.findMany({ where: { userId, removedAt: null }, select: { deskId: true } });
  const before = prior.map(({ deskId }) => deskId);
  if (before.length === deskIds.length && before.every((id) => deskIds.includes(id))) return;
  await tx.deskAssignment.updateMany({
    where: { userId, deskId: { notIn: deskIds }, removedAt: null }, data: { removedAt: now },
  });
  for (const deskId of deskIds.filter((id) => !before.includes(id))) {
    await tx.deskAssignment.upsert({
      where: { deskId_userId: { deskId, userId } },
      create: { deskId, userId }, update: { removedAt: null },
    });
  }
  await revokeSessions(tx, userId, now);
  await audit(tx, staff, "admin.operator.desks", "USER", userId, { before, after: deskIds });
}

router.get("/users", validate(z.object({
  ...page, q: z.string().trim().max(254).optional(), role: roles.optional(), status: statuses.optional(),
  flagged: z.enum(["true", "false"]).optional(),
}), "query"), send(({ validatedQuery: { q, role, status, flagged, limit, offset } }) => prisma.user.findMany({
  where: {
    role, status, OR: q ? [{ name: { contains: q, mode: "insensitive" } }, { email: q.toLowerCase() }] : undefined,
    flagsReceived: flagged ? { [flagged === "true" ? "some" : "none"]: { resolvedAt: null } } : undefined,
  },
  orderBy: [{ name: "asc" }, { id: "asc" }], take: limit, skip: offset, select: accountSelect,
})));

router.get("/users/:id", validate(idParams, "params"), send(async ({ params: { id } }) => {
  const user = await prisma.user.findUnique({ where: { id }, select: {
    ...accountSelect,
    deskAssignments: { where: { removedAt: null }, select: { desk: { select: { id: true, name: true, isActive: true } } } },
    flagsReceived: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
  } });
  if (!user) throw missing();
  return user;
}));

router.post("/operators", requireActive, validate(desks.extend({
  email, password, name: z.string().trim().min(2).max(80),
})), send(({ user: staff, body: { name, email, password, deskIds } }) => change(async (tx) => {
  const now = new Date();
  const user = await tx.user.create({
    data: { name, email, role: "DESK_OPERATOR", passwordHash: await argon2.hash(password, { type: argon2.argon2id }) },
    select: accountSelect,
  });
  await setDesks(tx, staff, user.id, deskIds, now);
  await audit(tx, staff, "admin.operator.create", "USER", user.id, {});
  return user;
}), 201));

router.put("/operators/:id/desks", requireActive, validate(idParams, "params"), validate(desks), send((req) =>
  change(async (tx) => {
    const user = await getAccount(tx, req.params.id);
    if (user.role !== "DESK_OPERATOR") throw missing();
    await setDesks(tx, req.user, user.id, req.body.deskIds, new Date());
    return { deskIds: req.body.deskIds };
  })));

router.patch("/users/:id/status", requireActive, validate(idParams, "params"),
  validate(z.object({ status: statuses, reason }).strict()), send((req) => change(async (tx) => {
    const user = await getAccount(tx, req.params.id);
    const { status, reason } = req.body;
    if (user.status === status) return user;
    if (user.role === "SUPER_ADMIN" && user.status === "ACTIVE"
      && await tx.user.count({ where: { role: "SUPER_ADMIN", status: "ACTIVE" } }) === 1) {
      throw conflict("Keep at least one active superadmin.");
    }
    const now = new Date();
    await revokeSessions(tx, user.id, now, { status });
    await audit(tx, req.user, "admin.user.status", "USER", user.id, { before: user.status, after: status, reason });
    return { ...user, status };
  })));

router.post("/users/:id/password", requireActive, validate(idParams, "params"),
  validate(z.object({ password }).strict()), send(async (req) => {
    const passwordHash = await argon2.hash(req.body.password, { type: argon2.argon2id });
    return change(async (tx) => {
      const user = await getAccount(tx, req.params.id);
      if (user.role === "SUPER_ADMIN" || user.status === "DISABLED") {
        throw conflict("Select an enabled reporter or desk operator.");
      }
      await revokeSessions(tx, user.id, new Date(), { passwordHash });
      await audit(tx, req.user, "admin.user.reset_password", "USER", user.id, {});
      return { reset: true };
    });
  }));

export default router;
