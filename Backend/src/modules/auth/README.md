# Authentication module

All paths below are mounted below `/api/v1`. JSON success responses use `{ "data": ... }`. Errors use the shared `{ "error": { "code", "message", "fields?", "requestId" } }` format. Every JSON body is validated with Zod. No endpoint returns password hashes, refresh token values, or account-token hashes.

## Roles and account state

- Public signup creates only `REPORTER`. No public request can assign a role.
- `ParticipantType` is report metadata, not an account role. `DESK_OPERATOR` and `SUPER_ADMIN` accounts must be provisioned by the superadmin setup flow; this module does not expose staff signup or role changes.
- Reporters can sign in immediately with their email and password. `RESTRICTED` accounts can log in and use read-only routes; workflow write routes should combine `authenticate`, `requireRole(...)`, and `requireActive`. `DISABLED` accounts cannot log in, refresh, or use authenticated routes.
- `authenticate` verifies the HS256 access JWT, current `authVersion`, current account status, active refresh family, and staff idle lock. It populates `req.user` with safe account fields, assigned active desks, and `familyId`. Use `requireRole(...roles)` for role checks and `requireActive` for writes. `authenticateForUnlock` is reserved for the unlock route.

## Endpoints

| Method and path | Body | Success | Authentication / role |
|---|---|---|---|
| `POST /auth/signup` | `{ name, email, password, confirmPassword? }` | `201 { data: { user } }` | Public; always creates `REPORTER` |
| `POST /auth/login` | `{ email, password, rememberMe? }` | `200 { data: { user, accessToken, expiresIn, sessionExpiresAt } }` | Public; refresh and CSRF cookies set |
| `POST /auth/refresh` | Empty object or no body; requires refresh cookie and `X-CSRF-Token` | `200 { data: { user, accessToken, expiresIn, sessionExpiresAt, sessionLocked? } }` | Refresh cookie + CSRF check; rotates refresh cookie |
| `POST /auth/logout` | Empty object or no body; requires `X-CSRF-Token` when a refresh cookie exists | `204` | Public/idempotent; revokes that session family |
| `POST /auth/change-password` | `{ currentPassword, newPassword }` | `204` | Authenticated user; revokes sessions |
| `POST /auth/unlock` | `{ password }` | `200 { data: { unlocked: true } }` | Authenticated staff session, including a locked session |
| `GET /me` | None | `200 { data: { id, name, email, emailVerifiedAt, role, status, deskAssignments, allowedActions } }` | Authenticated user |

Login and refresh return access tokens in the JSON response for clients to hold in memory. Refresh tokens are opaque, stored as SHA-256 hashes, and sent only in the `__Host-clf_refresh` Secure, HttpOnly, SameSite=Strict cookie. A readable `__Host-clf_csrf` cookie is mirrored in the `X-CSRF-Token` header for refresh/logout. Cookie-authenticated requests with an `Origin` header must be same-origin. Access JWTs last 10 minutes. Staff sessions expire eight hours after sign-in, and reporter sessions expire after eight hours without recorded activity. `rememberMe` controls cookie persistence.

Clients may send `X-Human-Activity: true` on a request directly caused by a user action. Authentication updates session idle time only for those requests. Background polling and silent refreshes must omit the header, so they do not extend reporter inactivity or prevent the 15-minute staff lock. A locked staff session must be unlocked with a password.

## Validation and throttling

Email addresses are trimmed and normalized to lowercase. Names are trimmed and limited to 2–80 characters. New passwords must be 12–128 characters; passwords are Argon2id hashed. Confirmation is accepted if supplied and must match. Login password validation allows 1–128 characters so validation does not disclose account policy.

Signup is limited to five attempts per IP per hour. Login is limited to 30 attempts per IP per 15 minutes and five incorrect passwords per normalized account email, which locks that email for 15 minutes. Rate-limit keys are SHA-256 digests; counters use the existing `RateLimitBucket` table. Responses include `Retry-After` when throttled.

## Password management

A superadmin creates operators with a password and assigned desks. After checking identity, the superadmin can use `POST /super/users/:id/password` with a new password for an enabled reporter or operator. This revokes every session and records the actor in the audit log. Signed-in users can change their own password using their current password.

[Email encryption and migration](../../../../README.md#email-storage-and-migration)

## Local commands

From `Backend/`, install the declared packages, configure the encryption key, run `npm run db:generate` and `npm run db:migrate`, then run the API with `npm run dev` (or `npm start`). Run the database-isolated tests with `npm test` and lint with `npm run lint`. The tests use an in-memory Prisma-shaped mock and never connect to PostgreSQL.

