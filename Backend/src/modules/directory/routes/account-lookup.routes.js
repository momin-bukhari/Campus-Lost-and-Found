import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../config/prisma.js";
import { authenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { AppError } from "../../../middleware/errors.js";
import { validate } from "../../../middleware/validate.js";
import { hashRateLimitKey } from "../../auth/services/crypto.service.js";
import { requireDeskScope } from "../../lost-requests/models/lost-request.scope.js";

const params = z.object({ deskId: z.string().uuid() }).strict();
const input = z.object({
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  purpose: z.enum(["FILING", "PICKUP"]),
}).strict();
const LOOKUP_LIMIT = 30;
const WINDOW_MS = 15 * 60 * 1000;

async function countLookup(tx, actorId) {
  const key = `desk-account-lookup:${hashRateLimitKey(actorId)}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + WINDOW_MS);
  const [allowed] = await tx.$queryRaw`
    INSERT INTO campus."RateLimitBucket" AS bucket (key, attempts, "expiresAt")
    VALUES (${key}, 1, ${expiresAt})
    ON CONFLICT (key) DO UPDATE
    SET attempts = CASE WHEN bucket."expiresAt" <= ${now} THEN 1 ELSE bucket.attempts + 1 END,
        "expiresAt" = CASE WHEN bucket."expiresAt" <= ${now} THEN EXCLUDED."expiresAt" ELSE bucket."expiresAt" END
    WHERE bucket."expiresAt" <= ${now} OR bucket.attempts < ${LOOKUP_LIMIT}
    RETURNING attempts
  `;
  if (allowed) return;

  const bucket = await tx.rateLimitBucket.findUniqueOrThrow({ where: { key }, select: { expiresAt: true } });
  const error = new AppError(429, "RATE_LIMITED", "Too many account lookups. Try again shortly.");
  error.retryAfterSeconds = Math.max(1, Math.ceil((bucket.expiresAt - now) / 1000));
  throw error;
}

const router = Router();
router.post("/desks/:deskId/account-lookup",
  authenticate, requireRole("DESK_OPERATOR", "SUPER_ADMIN"), requireActive,
  validate(params, "params"), validate(input), async (req, res) => {
    const { deskId } = req.params;
    const { email, purpose } = req.body;
    const account = await prisma.$transaction(async (tx) => {
      await requireDeskScope(tx, req.user, deskId, { write: true });
      await countLookup(tx, req.user.id);
      const match = await tx.user.findFirst({
        where: { email, role: "REPORTER", emailVerifiedAt: { not: null } },
        select: { id: true, name: true, status: true },
      });
      await tx.auditEvent.create({ data: {
        actorId: req.user.id,
        actorRole: req.user.role,
        deskId,
        action: "desk.account_lookup",
        subjectType: "DESK",
        subjectId: deskId,
        details: { purpose, reporterId: match?.id ?? null },
      } });
      return match;
    });
    res.set("Cache-Control", "no-store").json({ data: account });
  });

export default router;
