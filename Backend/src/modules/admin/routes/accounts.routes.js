import { Router } from "express";
import { randomBytes } from "node:crypto";
import argon2 from "argon2";
import { z } from "zod";
import { prisma } from "../../../config/prisma.js";
import { requireActive } from "../../../middleware/auth.js";
import { validate } from "../../../middleware/validate.js";
import { queuePasswordLink, revokeSessions } from "../../auth/services/account-email.js";
import { emailSchema } from "../../auth/validation/auth.validation.js";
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
    role, status, OR: q ? ["name", "email"].map((field) => ({ [field]: { contains: q, mode: "insensitive" } })) : undefined,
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
  ...emailSchema.shape, name: z.string().trim().min(2).max(80),
})), send(({ user: staff, body: { name, email, deskIds } }) => change(async (tx) => {
  const now = new Date();
  const user = await tx.user.create({
    data: { name, email, role: "DESK_OPERATOR", passwordHash: await argon2.hash(randomBytes(32)) },
    select: accountSelect,
  });
  await setDesks(tx, staff, user.id, deskIds, now);
  await queuePasswordLink(tx, user, now, true);
  await audit(tx, staff, "admin.operator.invite", "USER", user.id, {});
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
    if (user.role === "SUPER_ADMIN" && user.status === "ACTIVE" && user.emailVerifiedAt
      && await tx.user.count({ where: { role: "SUPER_ADMIN", status: "ACTIVE", emailVerifiedAt: { not: null } } }) === 1) {
      throw conflict("Keep at least one active superadmin.");
    }
    const now = new Date();
    await revokeSessions(tx, user.id, now, { status });
    if (status === "DISABLED") {
      await tx.accountToken.updateMany({ where: { userId: user.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
    }
    await audit(tx, req.user, "admin.user.status", "USER", user.id, { before: user.status, after: status, reason });
    return { ...user, status };
  })));

router.post("/users/:id/send-reset", requireActive, validate(idParams, "params"), send((req) => change(async (tx) => {
  const user = await getAccount(tx, req.params.id);
  if (user.status === "DISABLED") throw conflict("Restore the account before sending a password link.");
  const invite = user.role === "DESK_OPERATOR" && !user.emailVerifiedAt;
  await queuePasswordLink(tx, user, new Date(), invite);
  await audit(tx, req.user, "admin.user.send_reset", "USER", user.id, {});
  return { accepted: true };
}), 202));

export default router;
