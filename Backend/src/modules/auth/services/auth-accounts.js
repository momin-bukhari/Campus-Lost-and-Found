import { AppError } from "../../../middleware/errors.js";
import { queuePasswordLink, revokeSessions } from "./account-email.js";
import { enforceWindow, makeRateKey, throwRateLimit } from "./auth-rate-limit.js";
import { audit, toPublicUser } from "./auth-user.js";
import { generateOpaqueToken, hashOpaqueToken } from "./crypto.service.js";

const VERIFICATION_MS = 24 * 60 * 60 * 1000;

function outboxJob({ eventKey, kind, email, token, now = new Date() }) {
  return {
    eventKey,
    kind,
    payload: { to: email, token },
    status: "QUEUED",
    nextAttemptAt: now,
  };
}

export function createAccountWorkflows({ db, now, passwordHasher }) {
  return {
    async signup(input, ip = "unknown") {
      const current = now();
      const email = input.email.trim().toLowerCase();
      try {
        const result = await db.$transaction(async (tx) => {
          const limited = await enforceWindow(tx, makeRateKey("signup-ip", ip), {
            limit: 5,
            windowMs: 60 * 60 * 1000,
            now: current,
            message: "Too many registration attempts. Try again later.",
          });
          if (limited) return { rateLimited: limited };
          const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
          if (existing) return { conflict: true };
          const passwordHash = await passwordHasher.hash(input.password);
          const user = await tx.user.create({
            data: { name: input.name.trim(), email, passwordHash, role: "REPORTER", status: "ACTIVE" },
            select: { id: true, name: true, email: true, role: true, status: true, emailVerifiedAt: true },
          });
          const token = generateOpaqueToken();
          const tokenRow = await tx.accountToken.create({
            data: {
              userId: user.id,
              purpose: "VERIFY_EMAIL",
              tokenHash: hashOpaqueToken(token),
              expiresAt: new Date(current.getTime() + VERIFICATION_MS),
            },
          });
          await tx.outboxJob.create({
            data: outboxJob({
              eventKey: `auth.verify:${tokenRow.id}`,
              kind: "EMAIL_VERIFY",
              email,
              token,
              now: current,
            }),
          });
          await audit(tx, { actorId: user.id, subjectId: user.id, action: "auth.signup" });
          return { user: toPublicUser(user), verificationRequired: true };
        }, { isolationLevel: "Serializable" });
        if (result.rateLimited) throwRateLimit(result.rateLimited);
        if (result.conflict) throw new AppError(409, "ACCOUNT_EXISTS", "An account with this email already exists.");
        return result;
      } catch (error) {
        if (error.code === "P2002") throw new AppError(409, "ACCOUNT_EXISTS", "An account with this email already exists.");
        throw error;
      }
    },

    async verifyEmail(token) {
      const current = now();
      return db.$transaction(async (tx) => {
        const row = await tx.accountToken.findUnique({
          where: { tokenHash: hashOpaqueToken(token) },
          include: { user: true },
        });
        if (!row || row.purpose !== "VERIFY_EMAIL" || row.usedAt || row.expiresAt <= current) {
          throw new AppError(400, "INVALID_TOKEN", "This verification link is invalid or expired.");
        }
        if (row.user.emailVerifiedAt) {
          await tx.accountToken.update({ where: { id: row.id }, data: { usedAt: current } });
          return { verified: true };
        }
        await tx.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: current } });
        await tx.accountToken.update({ where: { id: row.id }, data: { usedAt: current } });
        await audit(tx, { actorId: row.userId, subjectId: row.userId, action: "auth.email.verify" });
        return { verified: true };
      }, { isolationLevel: "Serializable" });
    },

    async resendVerification(emailInput, ip = "unknown") {
      const current = now();
      const email = emailInput.trim().toLowerCase();
      const result = await db.$transaction(async (tx) => {
        const ipLimited = await enforceWindow(tx, makeRateKey("verify-ip", ip), {
          limit: 10, windowMs: 60 * 60 * 1000, now: current, message: "Too many email requests. Try again later.",
        });
        if (ipLimited) return { rateLimited: ipLimited };
        const emailLimited = await enforceWindow(tx, makeRateKey("verify-email", email), {
          limit: 3, windowMs: 60 * 60 * 1000, now: current, message: "Too many email requests. Try again later.",
        });
        if (emailLimited) return { rateLimited: emailLimited };
        const user = await tx.user.findUnique({ where: { email }, select: { id: true, role: true, status: true, emailVerifiedAt: true } });
        if (!user || user.role !== "REPORTER" || user.status === "DISABLED" || user.emailVerifiedAt) return {};
        const token = generateOpaqueToken();
        const row = await tx.accountToken.create({
          data: {
            userId: user.id,
            purpose: "VERIFY_EMAIL",
            tokenHash: hashOpaqueToken(token),
            expiresAt: new Date(current.getTime() + VERIFICATION_MS),
          },
        });
        await tx.outboxJob.create({
          data: outboxJob({ eventKey: `auth.verify:${row.id}`, kind: "EMAIL_VERIFY", email, token, now: current }),
        });
        return {};
      }, { isolationLevel: "Serializable" });
      throwRateLimit(result.rateLimited);
      return { accepted: true };
    },

    async forgotPassword(emailInput, ip = "unknown") {
      const email = emailInput.trim().toLowerCase();
      const current = now();
      const result = await db.$transaction(async (tx) => {
        const ipLimited = await enforceWindow(tx, makeRateKey("reset-ip", ip), {
          limit: 10, windowMs: 60 * 60 * 1000, now: current, message: "Too many password reset requests.",
        });
        if (ipLimited) return { rateLimited: ipLimited };
        const emailLimited = await enforceWindow(tx, makeRateKey("reset-email", email), {
          limit: 3, windowMs: 60 * 60 * 1000, now: current, message: "Too many password reset requests.",
        });
        if (emailLimited) return { rateLimited: emailLimited };
        const user = await tx.user.findUnique({ where: { email }, select: { id: true, email: true, role: true, status: true, emailVerifiedAt: true } });
        if (!user || user.status === "DISABLED") return {};
        await queuePasswordLink(tx, user, current, user.role === "DESK_OPERATOR" && !user.emailVerifiedAt);
        await audit(tx, { actorId: user.id, subjectId: user.id, action: "auth.password.reset.request" });
        return {};
      }, { isolationLevel: "Serializable" });
      throwRateLimit(result.rateLimited);
      return { accepted: true };
    },

    async resetPassword(token, newPassword) {
      const current = now();
      const passwordHash = await passwordHasher.hash(newPassword);
      return db.$transaction(async (tx) => {
        const row = await tx.accountToken.findUnique({ where: { tokenHash: hashOpaqueToken(token) } });
        const invite = row?.purpose === "OPERATOR_INVITE";
        if (!row || (!invite && row.purpose !== "RESET_PASSWORD") || row.usedAt || row.expiresAt <= current) {
          throw new AppError(400, "INVALID_TOKEN", "This password reset link is invalid or expired.");
        }
        if (invite) {
          const operator = await tx.user.findUnique({ where: { id: row.userId } });
          if (operator?.role !== "DESK_OPERATOR" || operator.status === "DISABLED" || operator.emailVerifiedAt) {
            throw new AppError(400, "INVALID_TOKEN", "This setup link is invalid or expired.");
          }
        }
        await revokeSessions(tx, row.userId, current, { passwordHash, ...(invite && { emailVerifiedAt: current }) });
        await tx.accountToken.updateMany({
          where: { userId: row.userId, purpose: row.purpose, usedAt: null, expiresAt: { gt: current } },
          data: { usedAt: current },
        });
        await audit(tx, { actorId: row.userId, subjectId: row.userId, action: invite ? "auth.operator.accepted" : "auth.password.reset" });
        return { reset: true };
      }, { isolationLevel: "Serializable" });
    },

    async changePassword(user, currentPassword, newPassword) {
      const current = now();
      const existing = await db.user.findUnique({ where: { id: user.id } });
      if (!existing || !(await passwordHasher.verify(existing.passwordHash, currentPassword))) {
        if (existing) await audit(db, { subjectId: user.id, action: "auth.password.change.failure" });
        throw new AppError(401, "INVALID_CREDENTIALS", "Current password is incorrect.");
      }
      const passwordHash = await passwordHasher.hash(newPassword);
      await db.$transaction(async (tx) => {
        await tx.user.update({ where: { id: user.id }, data: { passwordHash, authVersion: { increment: 1 } } });
        await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: current } });
        await audit(tx, { actorId: user.id, subjectId: user.id, action: "auth.password.change" });
      }, { isolationLevel: "Serializable" });
    },

    async getProfile(user) {
      const record = await db.user.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          name: true,
          email: true,
          emailVerifiedAt: true,
          role: true,
          status: true,
          deskAssignments: {
            where: { removedAt: null, desk: { isActive: true } },
            select: { desk: { select: { id: true, name: true, code: true, locationId: true } } },
          },
        },
      });
      if (!record) throw new AppError(401, "SESSION_INVALID", "Your account is no longer available.");
      const reporterActions = ["browse", "report", "claim", "accountSecurity", "logout"];
      const staffActions = ["deskOperations", "accountSecurity", "logout"];
      const allowedActions = record.status === "RESTRICTED"
        ? ["read", "accountSecurity", "logout"]
        : record.role === "REPORTER" ? reporterActions : staffActions;
      return {
        ...toPublicUser(record),
        deskAssignments: record.deskAssignments.map(({ desk }) => desk),
        allowedActions,
      };
    },
  };
}
