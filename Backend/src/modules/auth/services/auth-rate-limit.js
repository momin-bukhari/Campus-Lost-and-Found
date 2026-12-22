import { randomUUID } from "node:crypto";
import { AppError } from "../../../middleware/errors.js";
import { audit } from "./auth-user.js";
import { hashRateLimitKey } from "./crypto.service.js";

const LOGIN_LOCK_MS = 15 * 60 * 1000;

export function makeRateKey(purpose, dimension) {
  return `${purpose}:${hashRateLimitKey(dimension)}`;
}

export async function enforceWindow(tx, key, { limit, windowMs, now, message }) {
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
    data: { attempts, ...(blockedUntil ? { blockedUntil, expiresAt: blockedUntil } : {}) },
  });
  if (attempts > limit) {
    return { code: "RATE_LIMITED", message, retryAfterSeconds: Math.ceil(windowMs / 1000) };
  }
  return null;
}

export function throwRateLimit(limited, code = "RATE_LIMITED") {
  if (!limited) return;
  const error = new AppError(429, limited.code ?? code, limited.message);
  error.retryAfterSeconds = limited.retryAfterSeconds;
  throw error;
}

export async function recordLoginFailure(tx, user, email, now) {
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
