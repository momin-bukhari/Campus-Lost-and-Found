import { env } from "../../../config/env.js";
import { AppError } from "../../../middleware/errors.js";
import { authService } from "../services/auth.service.js";

export const REFRESH_COOKIE = "__Host-clf_refresh";
export const CSRF_COOKIE = "__Host-clf_csrf";

function cookies(req) {
  const header = req.get("cookie") ?? "";
  return Object.fromEntries(header.split(";").map((part) => {
    const index = part.indexOf("=");
    if (index < 0) return ["", ""];
    return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([key]) => key));
}

function cookieOptions(maxAge) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    ...(maxAge === undefined ? {} : { maxAge }),
  };
}

function setSessionCookies(res, refreshToken, csrfToken, persistent = false, maxAge) {
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions(persistent ? maxAge : undefined));
  res.cookie(CSRF_COOKIE, csrfToken, {
    ...cookieOptions(persistent ? maxAge : undefined),
    httpOnly: false,
  });
}

function clearSessionCookies(res) {
  res.clearCookie(REFRESH_COOKIE, cookieOptions());
  res.clearCookie(CSRF_COOKIE, { ...cookieOptions(), httpOnly: false });
}

function assertSameOrigin(req) {
  const origin = req.get("origin");
  if (!origin) return;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new AppError(403, "INVALID_ORIGIN", "Request origin is not allowed.");
  }
  const requestHost = req.get("host");
  const expectedProtocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? req.protocol;
  const allowed = env.NODE_ENV === "production" && env.APP_ORIGIN
    ? origin === env.APP_ORIGIN
    : parsed.host === requestHost && parsed.protocol === `${expectedProtocol}:`;
  if (!allowed) {
    throw new AppError(403, "INVALID_ORIGIN", "Request origin is not allowed.");
  }
}

function assertCsrf(req) {
  assertSameOrigin(req);
  const cookie = cookies(req)[CSRF_COOKIE];
  const header = req.get("x-csrf-token");
  if (!cookie || !header || cookie !== header) {
    throw new AppError(403, "CSRF_FAILED", "A valid CSRF token is required.");
  }
}

function publicSession(session) {
  const { refreshToken, csrfToken, rememberMe, ...data } = session;
  return { data, cookieValues: { refreshToken, csrfToken, rememberMe, expiresAt: session.sessionExpiresAt } };
}

export function createAuthController(service = authService) {
  return {
    signup: async (req, res) => {
      const result = await service.signup(req.body, req.ip);
      res.status(201).json({ data: result });
    },
    verify: async (req, res) => {
      const result = await service.verifyEmail(req.body.token);
      res.status(200).json({ data: result });
    },
    resendVerification: async (req, res) => {
      await service.resendVerification(req.body.email, req.ip);
      res.status(202).json({ data: { accepted: true } });
    },
    login: async (req, res) => {
      const session = await service.login(req.body, req.ip);
      const { data, cookieValues } = publicSession(session);
      const remaining = Math.max(0, Date.parse(cookieValues.expiresAt) - Date.now());
      setSessionCookies(res, cookieValues.refreshToken, cookieValues.csrfToken, cookieValues.rememberMe, remaining);
      res.set("Cache-Control", "no-store");
      res.status(200).json({ data });
    },
    refresh: async (req, res) => {
      assertCsrf(req);
      const rawToken = cookies(req)[REFRESH_COOKIE];
      const session = await service.refresh(rawToken, req.ip, {
        humanActivity: req.get("x-human-activity") === "true",
      });
      const { data, cookieValues } = publicSession(session);
      const remaining = Math.max(0, Date.parse(cookieValues.expiresAt) - Date.now());
      setSessionCookies(res, cookieValues.refreshToken, cookieValues.csrfToken, cookieValues.rememberMe, remaining);
      res.set("Cache-Control", "no-store");
      res.status(200).json({ data });
    },
    logout: async (req, res) => {
      const rawToken = cookies(req)[REFRESH_COOKIE];
      if (rawToken) assertCsrf(req);
      await service.logout(rawToken);
      clearSessionCookies(res);
      res.status(204).end();
    },
    forgotPassword: async (req, res) => {
      await service.forgotPassword(req.body.email, req.ip);
      res.status(202).json({ data: { accepted: true } });
    },
    resetPassword: async (req, res) => {
      const result = await service.resetPassword(req.body.token, req.body.password);
      res.status(200).json({ data: result });
    },
    changePassword: async (req, res) => {
      await service.changePassword(req.user, req.body.currentPassword, req.body.newPassword);
      res.status(204).end();
    },
    unlock: async (req, res) => {
      const result = await service.unlock(req.user, req.user.familyId, req.body.password);
      res.status(200).json({ data: result });
    },
    me: async (req, res) => {
      const profile = await service.getProfile(req.user);
      res.set("Cache-Control", "no-store");
      res.status(200).json({ data: profile });
    },
  };
}

export const authController = createAuthController();

