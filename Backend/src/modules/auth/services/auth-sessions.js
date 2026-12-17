import { randomUUID } from "node:crypto";
import { AppError } from "../../../middleware/errors.js";
import { enforceWindow, makeRateKey, recordLoginFailure, throwRateLimit } from "./auth-rate-limit.js";
import { audit, toPublicUser } from "./auth-user.js";
import {
  createCsrfToken, generateOpaqueToken, hashOpaqueToken, isPersistentRefreshToken,
  signAccessToken, verifyAccessToken,
} from "./crypto.service.js";

const ACCESS_SECONDS = 10 * 60;
const SESSION_MS = 8 * 60 * 60 * 1000;
const STAFF_IDLE_MS = 15 * 60 * 1000;
const INVALID_CREDENTIALS = new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");

function sessionDeadline(family, role) {
  return role === "REPORTER"
    ? new Date(family.lastActivityAt.getTime() + SESSION_MS)
    : family.absoluteExpiresAt;
}

function accessToken(user, familyId, secret, now) {
  return signAccessToken({ userId: user.id, authVersion: user.authVersion, familyId, secret, now: now.getTime() });
}

export function createSessionWorkflows({ db, now, secret, passwordHasher }) {
  return {
    async login(input, ip = "unknown") {
      const current = now();
      const email = input.email.trim().toLowerCase();
      const user = await db.user.findUnique({ where: { email } });
      const accountKey = makeRateKey("login-account", email);
      const accountBucket = await db.rateLimitBucket.findUnique({ where: { key: accountKey } });
      if (accountBucket?.blockedUntil && accountBucket.blockedUntil > current) {
        const error = new AppError(429, "ACCOUNT_LOCKED", "Too many failed attempts. Try again in 15 minutes.");
        error.retryAfterSeconds = Math.ceil((accountBucket.blockedUntil - current) / 1000);
        throw error;
      }
      let matches = false;
      try {
        matches = Boolean(user && await passwordHasher.verify(user.passwordHash, input.password));
      } catch {
        matches = false;
      }
      if (!matches) {
        const failure = await db.$transaction(async (tx) => {
          const ipLimited = await enforceWindow(tx, makeRateKey("login-ip", ip), {
            limit: 30, windowMs: 15 * 60 * 1000, now: current, message: "Too many login attempts. Try again later.",
          });
          if (ipLimited) return ipLimited;
          return recordLoginFailure(tx, user, email, current);
        }, { isolationLevel: "Serializable" });
        throwRateLimit(failure, failure?.code === "ACCOUNT_LOCKED" ? "ACCOUNT_LOCKED" : "RATE_LIMITED");
        throw INVALID_CREDENTIALS;
      }
      if (user.status === "DISABLED") {
        await audit(db, { subjectId: user.id, action: "auth.login.disabled" });
        throw new AppError(403, "ACCOUNT_DISABLED", "This account is disabled.");
      }
      if (!user.emailVerifiedAt) {
        await audit(db, { subjectId: user.id, action: "auth.login.unverified" });
        throw new AppError(403, "EMAIL_NOT_VERIFIED", "Verify your email before signing in.");
      }

      const familyId = randomUUID();
      const refreshToken = generateOpaqueToken(input.rememberMe);
      const expiresAt = new Date(current.getTime() + SESSION_MS);
      const loginResult = await db.$transaction(async (tx) => {
        const limited = await enforceWindow(tx, makeRateKey("login-ip", ip), {
          limit: 30, windowMs: 15 * 60 * 1000, now: current, message: "Too many login attempts. Try again later.",
        });
        if (limited) return { rateLimited: limited };
        await tx.sessionFamily.create({
          data: {
            id: familyId,
            userId: user.id,
            createdAt: current,
            lastActivityAt: current,
            absoluteExpiresAt: user.role === "REPORTER" ? null : expiresAt,
          },
        });
        await tx.refreshToken.create({
          data: { userId: user.id, familyId, tokenHash: hashOpaqueToken(refreshToken), expiresAt },
        });
        await tx.rateLimitBucket.deleteMany({ where: { key: accountKey } });
        await audit(tx, { actorId: user.id, subjectId: user.id, action: "auth.login.success" });
        return { ok: true };
      }, { isolationLevel: "Serializable" });
      throwRateLimit(loginResult.rateLimited);
      return {
        user: toPublicUser(user),
        accessToken: accessToken(user, familyId, secret(), current),
        refreshToken,
        csrfToken: createCsrfToken(),
        expiresIn: ACCESS_SECONDS,
        sessionExpiresAt: expiresAt.toISOString(),
        rememberMe: input.rememberMe,
      };
    },

    async refresh(rawToken, ip = "unknown", { humanActivity = false } = {}) {
      if (!rawToken) throw new AppError(401, "INVALID_SESSION", "A valid refresh session is required.");
      const current = now();
      const tokenHash = hashOpaqueToken(rawToken);
      const result = await db.$transaction(async (tx) => {
        const row = await tx.refreshToken.findUnique({ where: { tokenHash }, include: { user: true, family: true } });
        if (!row) throw new AppError(401, "INVALID_SESSION", "A valid refresh session is required.");
        if (row.rotatedAt || row.revokedAt) {
          await tx.refreshToken.updateMany({ where: { familyId: row.familyId, userId: row.userId }, data: { revokedAt: current } });
          await audit(tx, { subjectId: row.userId, action: "auth.refresh.reuse", details: { familyId: row.familyId } });
          return { error: "SESSION_REVOKED" };
        }
        const isStaff = row.user.role !== "REPORTER";
        const deadline = sessionDeadline(row.family, row.user.role);
        if (!deadline || deadline <= current || (isStaff && row.expiresAt <= current) || row.user.status === "DISABLED") {
          await tx.refreshToken.update({ where: { id: row.id }, data: { revokedAt: current } });
          return { error: "SESSION_EXPIRED" };
        }
        if (!row.user.emailVerifiedAt) throw new AppError(403, "EMAIL_NOT_VERIFIED", "Verify your email before continuing.");

        const idle = current.getTime() - row.family.lastActivityAt.getTime();
        const locked = isStaff && (row.family.lockedAt || idle >= STAFF_IDLE_MS);
        const expiresAt = !isStaff && humanActivity ? new Date(current.getTime() + SESSION_MS) : deadline;
        const limited = await enforceWindow(tx, makeRateKey("refresh-ip", ip), {
          limit: 120, windowMs: 15 * 60 * 1000, now: current, message: "Too many session refreshes.",
        });
        if (limited) return { rateLimited: limited };
        const rememberMe = isPersistentRefreshToken(rawToken);
        const nextToken = generateOpaqueToken(rememberMe);
        await tx.refreshToken.update({ where: { id: row.id }, data: { rotatedAt: current, revokedAt: current } });
        await tx.refreshToken.create({
          data: {
            userId: row.userId,
            familyId: row.familyId,
            tokenHash: hashOpaqueToken(nextToken),
            expiresAt,
          },
        });
        if (!locked && humanActivity) {
          await tx.sessionFamily.update({
            where: { id_userId: { id: row.familyId, userId: row.userId } },
            data: { lastActivityAt: current },
          });
        } else if (locked && !row.family.lockedAt) {
          await tx.sessionFamily.update({
            where: { id_userId: { id: row.familyId, userId: row.userId } },
            data: { lockedAt: current },
          });
        }
        await audit(tx, { actorId: row.userId, subjectId: row.userId, action: "auth.refresh", details: { familyId: row.familyId } });
        return {
          user: toPublicUser(row.user),
          accessToken: accessToken(row.user, row.familyId, secret(), current),
          refreshToken: nextToken,
          csrfToken: createCsrfToken(),
          expiresIn: ACCESS_SECONDS,
          sessionExpiresAt: expiresAt.toISOString(),
          sessionLocked: Boolean(locked),
          rememberMe,
        };
      }, { isolationLevel: "Serializable" });
      if (result.error === "SESSION_REVOKED") {
        throw new AppError(401, "SESSION_REVOKED", "This session is no longer valid. Please sign in again.");
      }
      if (result.error === "SESSION_EXPIRED") {
        throw new AppError(401, "SESSION_EXPIRED", "Your session has expired. Please sign in again.");
      }
      throwRateLimit(result.rateLimited);
      return result;
    },

    async logout(rawToken) {
      const current = now();
      if (!rawToken) return;
      await db.$transaction(async (tx) => {
        const row = await tx.refreshToken.findUnique({ where: { tokenHash: hashOpaqueToken(rawToken) } });
        if (!row) return;
        await tx.refreshToken.updateMany({
          where: { familyId: row.familyId, userId: row.userId, revokedAt: null },
          data: { revokedAt: current },
        });
        await audit(tx, { actorId: row.userId, subjectId: row.userId, action: "auth.logout" });
      });
    },

    async unlock(user, familyId, password) {
      const current = now();
      const [account, family] = await Promise.all([
        db.user.findUnique({ where: { id: user.id } }),
        db.sessionFamily.findUnique({ where: { id_userId: { id: familyId, userId: user.id } } }),
      ]);
      if (!account || !(await passwordHasher.verify(account.passwordHash, password))) {
        if (account) await audit(db, { subjectId: user.id, action: "auth.session.unlock.failure" });
        throw new AppError(401, "INVALID_CREDENTIALS", "Password is incorrect.");
      }
      if (!family || !family.absoluteExpiresAt || family.absoluteExpiresAt <= current) {
        throw new AppError(401, "SESSION_EXPIRED", "Your session has expired. Please sign in again.");
      }
      if (account.role !== "DESK_OPERATOR" && account.role !== "SUPER_ADMIN") {
        throw new AppError(403, "FORBIDDEN", "Only staff sessions can be unlocked.");
      }
      await db.$transaction(async (tx) => {
        await tx.sessionFamily.update({
          where: { id_userId: { id: familyId, userId: user.id } },
          data: { lockedAt: null, lastActivityAt: current },
        });
        await audit(tx, { actorId: user.id, subjectId: user.id, action: "auth.session.unlock" });
      });
      return { unlocked: true };
    },

    async authenticate(token, { allowLocked = false, humanActivity = false } = {}) {
      const claims = verifyAccessToken(token, secret(), now().getTime());
      if (!claims) throw new AppError(401, "INVALID_TOKEN", "A valid access token is required.");
      const [user, family, activeRefresh] = await Promise.all([
        db.user.findUnique({
          where: { id: claims.sub },
          select: {
            id: true,
            name: true,
            email: true,
            emailVerifiedAt: true,
            role: true,
            status: true,
            authVersion: true,
            deskAssignments: {
              where: { removedAt: null, desk: { isActive: true } },
              select: { desk: { select: { id: true, name: true, code: true, locationId: true } } },
            },
          },
        }),
        db.sessionFamily.findUnique({ where: { id_userId: { id: claims.fid, userId: claims.sub } } }),
        db.refreshToken.findFirst({
          where: {
            userId: claims.sub,
            familyId: claims.fid,
            revokedAt: null,
            rotatedAt: null,
          },
          select: { expiresAt: true },
        }),
      ]);
      const current = now();
      if (!user || user.status === "DISABLED" || !user.emailVerifiedAt || user.authVersion !== claims.av || !family || !activeRefresh) {
        throw new AppError(401, "SESSION_INVALID", "Your session is no longer valid. Please sign in again.");
      }
      const isStaff = user.role !== "REPORTER";
      const deadline = sessionDeadline(family, user.role);
      if (!deadline || deadline <= current || (isStaff && activeRefresh.expiresAt <= current)) {
        throw new AppError(401, "SESSION_EXPIRED", "Your session has expired. Please sign in again.");
      }
      const idle = current.getTime() - family.lastActivityAt.getTime();
      let locked = Boolean(family.lockedAt);
      if (isStaff && idle >= STAFF_IDLE_MS && !locked) {
        await db.sessionFamily.update({
          where: { id_userId: { id: claims.fid, userId: claims.sub } },
          data: { lockedAt: current },
        });
        locked = true;
      }
      if (locked && !allowLocked) throw new AppError(401, "SESSION_LOCKED", "Your staff session is locked. Unlock it to continue.");
      if (humanActivity && !locked) {
        await db.sessionFamily.updateMany({
          where: { id: claims.fid, userId: claims.sub, lastActivityAt: { lt: current }, lockedAt: null },
          data: { lastActivityAt: current },
        });
      }
      return {
        ...toPublicUser(user),
        deskAssignments: user.deskAssignments.map(({ desk }) => desk),
        familyId: claims.fid,
        sessionLocked: locked,
      };
    },
  };
}
