import argon2 from "argon2";
import { randomUUID } from "node:crypto";
import { AppError } from "../../../middleware/errors.js";
import { queuePasswordLink, revokeSessions } from "./account-email.js";
import { authRepository } from "../models/auth.repository.js";
import {
  createCsrfToken,
  generateOpaqueToken,
  hashOpaqueToken,
  hashRateLimitKey,
  isPersistentRefreshToken,
  signAccessToken,
  verifyAccessToken,
} from "./crypto.service.js";

const ACCESS_SECONDS = 10 * 60;
const SESSION_MS = 8 * 60 * 60 * 1000;
const STAFF_IDLE_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const VERIFICATION_MS = 24 * 60 * 60 * 1000;
const INVALID_CREDENTIALS = new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");

const hashPassword = (value) => argon2.hash(value, { type: argon2.argon2id });
const verifyPassword = (encoded, value) => argon2.verify(encoded, value);
export const toPublicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  status: user.status,
  emailVerifiedAt: user.emailVerifiedAt,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

function audit(tx, { actorId = null, subjectId, action, details = {} }) {
  return tx.auditEvent.create({
    data: {
      actorId,
      action,
      subjectType: "USER",
      subjectId,
      details,
    },
  });
}

function makeRateKey(purpose, dimension) {
  return `${purpose}:${hashRateLimitKey(dimension)}`;
}

async function enforceWindow(tx, key, { limit, windowMs, now, message }) {
  const bucket = await tx.rateLimitBucket.findUnique({ where: { key } });
  if (bucket?.blockedUntil && bucket.blockedUntil > now) {
    return { code: "RATE_LIMITED", message, retryAfterSeconds: Math.max(1, Math.ceil((bucket.blockedUntil - now) / 1000)) };
  }
  if (!bucket || bucket.expiresAt <= now) {
    await tx.rateLimitBucket.upsert({
      where: { key },
      create: { key, attempts: 1, expiresAt: new Date(now.getTime() + windowMs) },
      update: { attempts: 1, expiresAt: new Date(now.getTime() + windowMs), blockedUntil: null },
    });
    return;
  }
  const attempts = bucket.attempts + 1;
  const blockedUntil = attempts > limit ? new Date(now.getTime() + windowMs) : null;
  await tx.rateLimitBucket.update({
    where: { key },
    data: { attempts, ...(blockedUntil ? { blockedUntil } : {}) },
  });
  if (attempts > limit) {
    return { code: "RATE_LIMITED", message, retryAfterSeconds: Math.ceil(windowMs / 1000) };
  }
  return null;
}

function throwRateLimit(limited, code = "RATE_LIMITED") {
  if (!limited) return;
  const error = new AppError(429, limited.code ?? code, limited.message);
  error.retryAfterSeconds = limited.retryAfterSeconds;
  throw error;
}

async function recordLoginFailure(tx, user, email, now) {
  const accountKey = makeRateKey("login-account", email);
  const bucket = await tx.rateLimitBucket.findUnique({ where: { key: accountKey } });
  if (bucket?.blockedUntil && bucket.blockedUntil > now) {
    const error = new AppError(429, "ACCOUNT_LOCKED", "Too many failed attempts. Try again in 15 minutes.");
    error.retryAfterSeconds = Math.ceil((bucket.blockedUntil - now) / 1000);
    throw error;
  }
  const attempts = bucket && bucket.expiresAt > now ? bucket.attempts + 1 : 1;
  const blockedUntil = attempts >= 5 ? new Date(now.getTime() + LOGIN_LOCK_MS) : null;
  await tx.rateLimitBucket.upsert({
    where: { key: accountKey },
    create: {
      key: accountKey,
      attempts,
      expiresAt: new Date(now.getTime() + LOGIN_LOCK_MS),
      blockedUntil,
    },
    update: {
      attempts,
      expiresAt: new Date(now.getTime() + LOGIN_LOCK_MS),
      blockedUntil,
    },
  });
  if (user) {
    await audit(tx, {
      subjectId: user.id,
      action: "auth.login.failure",
      details: { emailHash: hashRateLimitKey(email), attempt: attempts },
    });
  } else {
    await tx.auditEvent.create({
      data: {
        action: "auth.login.failure",
        subjectType: "AUTH_ATTEMPT",
        subjectId: randomUUID(),
        details: { emailHash: hashRateLimitKey(email), attempt: attempts },
      },
    });
  }
  return blockedUntil ? { code: "ACCOUNT_LOCKED", message: "Too many failed attempts. Try again in 15 minutes.", retryAfterSeconds: 15 * 60 } : null;
}

function sessionDeadline(family, role) {
  return role === "REPORTER"
    ? new Date(family.lastActivityAt.getTime() + SESSION_MS)
    : family.absoluteExpiresAt;
}

function accessToken(user, familyId, secret, now) {
  return signAccessToken({ userId: user.id, authVersion: user.authVersion, familyId, secret, now: now.getTime() });
}

function outboxJob({ eventKey, kind, email, token, now = new Date() }) {
  return {
    eventKey,
    kind,
    payload: { to: email, token },
    status: "QUEUED",
    nextAttemptAt: now,
  };
}

export function createAuthService({
  db = authRepository,
  now = () => new Date(),
  secret = () => process.env.JWT_SECRET,
  passwordHasher = { hash: hashPassword, verify: verifyPassword },
} = {}) {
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

export const authService = createAuthService();

