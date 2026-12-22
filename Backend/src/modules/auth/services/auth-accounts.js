import { AppError } from "../../../middleware/errors.js";
import { enforceWindow, makeRateKey, throwRateLimit } from "./auth-rate-limit.js";
import { audit, revokeSessions, toPublicUser } from "./auth-user.js";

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
          await audit(tx, { actorId: user.id, subjectId: user.id, action: "auth.signup" });
          return { user: toPublicUser(user) };
        }, { isolationLevel: "Serializable" });
        if (result.rateLimited) throwRateLimit(result.rateLimited);
        if (result.conflict) throw new AppError(409, "ACCOUNT_EXISTS", "An account with this email already exists.");
        return result;
      } catch (error) {
        if (error.code === "P2002") throw new AppError(409, "ACCOUNT_EXISTS", "An account with this email already exists.");
        throw error;
      }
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
        await revokeSessions(tx, user.id, current, { passwordHash });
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
