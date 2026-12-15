# Authentication module

All paths below are mounted below `/api/v1`. JSON success responses use `{ "data": ... }`. Errors use the shared `{ "error": { "code", "message", "fields?", "requestId" } }` format. Every JSON body is validated with Zod. No endpoint returns password hashes, refresh token values, or account-token hashes.

## Roles and account state

- Public signup creates only `REPORTER`. No public request can assign a role.
- `ParticipantType` is report metadata, not an account role. `DESK_OPERATOR` and `SUPER_ADMIN` accounts must be provisioned by the superadmin setup flow; this module does not expose staff signup or role changes.
- Login and protected routes require a verified email. `RESTRICTED` accounts can log in and use read-only routes; workflow write routes should combine `authenticate`, `requireRole(...)`, and `requireActive`. `DISABLED` accounts cannot log in, refresh, or use authenticated routes.
- `authenticate` verifies the HS256 access JWT, current `authVersion`, current account status, active refresh family, and staff idle lock. It populates `req.user` with safe account fields, assigned active desks, and `familyId`. Use `requireRole(...roles)` for role checks and `requireActive` for writes. `authenticateForUnlock` is reserved for the unlock route.

## Endpoints

| Method and path | Body | Success | Authentication / role |
|---|---|---|---|
| `POST /auth/signup` | `{ name, email, password, confirmPassword? }` | `201 { data: { user, verificationRequired: true } }` | Public; always creates `REPORTER` |
| `POST /auth/verify` | `{ token }` | `200 { data: { verified: true } }` | Public, one-time token (24 hours) |
| `POST /auth/resend-verification` | `{ email }` | `202 { data: { accepted: true } }` | Public; generic response, throttled |
| `POST /auth/login` | `{ email, password, rememberMe? }` | `200 { data: { user, accessToken, expiresIn, sessionExpiresAt } }` | Public; refresh and CSRF cookies set |
| `POST /auth/refresh` | Empty object or no body; requires refresh cookie and `X-CSRF-Token` | `200 { data: { user, accessToken, expiresIn, sessionExpiresAt, sessionLocked? } }` | Refresh cookie + CSRF check; rotates refresh cookie |
| `POST /auth/logout` | Empty object or no body; requires `X-CSRF-Token` when a refresh cookie exists | `204` | Public/idempotent; revokes that session family |
| `POST /auth/forgot` | `{ email }` | `202 { data: { accepted: true } }` | Public; generic response, throttled |
| `POST /auth/reset` | `{ token, password }` | `200 { data: { reset: true } }` | Public, one-time token (1 hour); revokes sessions |
| `POST /auth/change-password` | `{ currentPassword, newPassword }` | `204` | Verified authenticated user; revokes sessions |
| `POST /auth/unlock` | `{ password }` | `200 { data: { unlocked: true } }` | Verified staff session, including a locked session |
| `GET /me` | None | `200 { data: { id, name, email, emailVerifiedAt, role, status, deskAssignments, allowedActions } }` | Verified authenticated user |

Login and refresh return access tokens in the JSON response for clients to hold in memory. Refresh tokens are opaque, stored as SHA-256 hashes, and sent only in the `__Host-clf_refresh` Secure, HttpOnly, SameSite=Strict cookie. A readable `__Host-clf_csrf` cookie is mirrored in the `X-CSRF-Token` header for refresh/logout. Cookie-authenticated requests with an `Origin` header must be same-origin. Access JWTs last 10 minutes. Staff sessions expire eight hours after sign-in, and reporter sessions expire after eight hours without recorded activity. `rememberMe` controls cookie persistence.

Clients may send `X-Human-Activity: true` on a request directly caused by a user action. Authentication updates session idle time only for those requests. Background polling and silent refreshes must omit the header, so they do not extend reporter inactivity or prevent the 15-minute staff lock. A locked staff session must be unlocked with a password.

## Validation and throttling

Email addresses are trimmed and normalized to lowercase. Names are trimmed and limited to 2–80 characters. New passwords must be 12–128 characters; passwords are Argon2id hashed. Confirmation is accepted if supplied and must match. Login password validation allows 1–128 characters so validation does not disclose account policy.

Signup is limited to five attempts per IP per hour. Login is limited to 30 attempts per IP per 15 minutes and five incorrect passwords per normalized account email, which locks that email for 15 minutes. Verification and reset email requests are limited by IP and normalized email. Rate-limit keys are SHA-256 digests; counters use the existing `RateLimitBucket` table. Responses include `Retry-After` when throttled.

## Audit and email delivery

Successful signup, email verification, login success/failure/blocked attempts, logout, successful refresh, password reset/change requests and completions, refresh-token reuse, and staff unlock attempts write immutable `AuditEvent` rows. Unknown-email login failures use a random `AUTH_ATTEMPT` subject ID and retain only a hash of the normalized email. Passwords, raw auth tokens, and raw email addresses are excluded from audit details.

Verification and reset messages are queued as `EMAIL_VERIFY` and `EMAIL_PASSWORD_RESET` `OutboxJob`s. `AccountToken` stores the token hash, and the queued payload supplies the token and recipient to the separate `npm run worker:email` process. The worker leases due jobs and reuses the job's event key with Resend after a timeout or restart. It retries transient failures up to three times with backoff and clears the token and recipient after a terminal outcome. Completed rows retain the provider ID. Failed rows retain a safe reason code. [Worker setup](../../../../README.md#account-email)

## Assumptions and scope

- Older student/admin specifications require a university email, directory/CMS student match, and student/admin roles. `Specification-Changes.md` explicitly replaces those rules: signup uses one `User` table, any valid email is accepted, email is verified, and ordinary accounts use `REPORTER`. There is no student-ID constraint or campus-domain allowlist.
- No password length policy is specified in the current architecture/schema. This module assumes a 12-character minimum for new passwords, with a 128-character maximum.
- The schema has `RateLimitBucket`, `AccountToken`, `SessionFamily`, `RefreshToken`, `OutboxJob`, and `AuditEvent`, so no schema change is required. Rate limits and audit records use those models.
- `SessionFamily` has no explicit `rememberMe` column. The refresh token's opaque value therefore includes a one-character persistence marker before its 256-bit random component; only its full SHA-256 digest is stored. The marker controls browser cookie persistence and does not affect authorization.
- Staff sessions lock after 15 minutes without a request marked as human activity and expire absolutely after 8 hours. Reporter sessions expire after 8 hours without a request marked as human activity. A staff lock can be cleared only by password verification through `/auth/unlock`.

## Local commands

From `Backend/`, install the declared packages, generate the Prisma client from the existing schema, then run the API with `npm run dev` (or `npm start`). Run the database-isolated tests with `npm test` and lint with `npm run lint`. The tests use an in-memory Prisma-shaped mock and never connect to PostgreSQL.

