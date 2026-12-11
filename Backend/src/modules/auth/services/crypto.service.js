import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const base64url = (value) => Buffer.from(value).toString("base64url");
const digest = (value) => createHash("sha256").update(value).digest("hex");

export const hashOpaqueToken = digest;
export const hashRateLimitKey = (value) => digest(value);
export const generateOpaqueToken = (rememberMe = false) => `${rememberMe ? "p" : "s"}.${randomBytes(32).toString("base64url")}`;
export const isPersistentRefreshToken = (token) => token.startsWith("p.");

export function signAccessToken({ userId, authVersion, familyId, secret, now = Date.now() }) {
  if (!secret || secret.length < 32) throw new Error("JWT_SECRET must contain at least 32 characters.");
  const issuedAt = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({
      sub: userId,
      av: authVersion,
      fid: familyId,
      iat: issuedAt,
      exp: issuedAt + 10 * 60,
      iss: "campus-lost-and-found",
      aud: "campus-lost-and-found-api",
    }),
  );
  const unsigned = `${header}.${payload}`;
  const signature = createHmac("sha256", secret).update(unsigned).digest("base64url");
  return `${unsigned}.${signature}`;
}

export function verifyAccessToken(token, secret, now = Date.now()) {
  if (!secret || secret.length < 32 || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts;
  if (![headerPart, payloadPart, signaturePart].every((part) => /^[A-Za-z0-9_-]+$/.test(part))) return null;
  const unsigned = `${headerPart}.${payloadPart}`;
  const expected = createHmac("sha256", secret).update(unsigned).digest();
  let actual;
  try {
    actual = Buffer.from(signaturePart, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  if (actual.toString("base64url") !== signaturePart) return null;
  try {
    const header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8"));
    const claims = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
    if (
      header.alg !== "HS256" ||
      header.typ !== "JWT" ||
      claims.iss !== "campus-lost-and-found" ||
      claims.aud !== "campus-lost-and-found-api" ||
      typeof claims.sub !== "string" ||
      typeof claims.fid !== "string" ||
      !Number.isInteger(claims.av) ||
      !Number.isInteger(claims.exp) ||
      claims.exp <= Math.floor(now / 1000)
    ) return null;
    return claims;
  } catch {
    return null;
  }
}

export const createCsrfToken = () => randomBytes(32).toString("base64url");

