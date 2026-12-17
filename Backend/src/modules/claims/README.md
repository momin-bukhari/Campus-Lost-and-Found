# Claims

All routes are below `/api/v1`; private responses use `Cache-Control: no-store`. Errors use the shared `{error:{code,message,fields?,requestId}}` format. IDs are UUIDs. Writes require an `Idempotency-Key` (8–128 characters). Withdrawal also requires `expectedUpdatedAt`.

## Endpoints

| Method and path | Role | Request | Response |
|---|---|---|---|
| `POST /items/{id}/claims` | Active `REPORTER` | `{proof}` (trimmed, 10–300 chars) | `201 {data: Claim}`; visible item must be `HELD_AT_DESK`, have a custody desk, and be within `visibleUntil` |
| `GET /me/claims` | `REPORTER` | `page`, `pageSize`, `status`, `foundItemId`, `sort` (`createdAt`,`status`), `direction` | `200 {data, pageInfo}`; own claims only |
| `GET /claims/{id}` | `REPORTER` | — | `200 {data}`; foreign ID is `404` |
| `POST /claims/{id}/withdraw` | Active owning `REPORTER` | `{expectedUpdatedAt}` | `200 {data}`; only `ACTIVE` may be withdrawn |
| `GET /desks/{deskId}/claims` | Assigned `DESK_OPERATOR` or `SUPER_ADMIN` | Pagination plus `status`, `reporterId`, `foundItemId`, `q`, sort | `200 {data, pageInfo}`; item custody desk scope |
| `GET /desks/{deskId}/claims/{id}` | Assigned `DESK_OPERATOR` or `SUPER_ADMIN` | — | `200 {data}`; out-of-scope IDs are `404` |
| `GET /super/records/claims` | `SUPER_ADMIN` | Same list filters | Campus-wide list |
| `GET /super/records/claims/{id}` | `SUPER_ADMIN` | — | Campus-wide detail |

No staff decision endpoints are exposed.

## Lifecycle

| Action | From | To | Owner |
|---|---|---|---|
| Submit | — | `ACTIVE` | Claims |
| Withdraw | `ACTIVE` | `WITHDRAWN` | Claims |
| Handover to claimant | `ACTIVE` | `FULFILLED` | Handover extension point |
| Handover to another claimant / item closure | `ACTIVE` | `CLOSED` | Handover extension point |

Claims do not reserve an item and never write found-item state. A reporter is limited to five concurrent active claims but can claim an item already claimed by other reporters. Duplicate active claims by the same reporter for one item are rejected. `CLOSED` and `FULFILLED` cannot be written here.

## Visibility

| Field | Reporter (own claim) | Scoped staff |
|---|---|---|
| Claim ID, status, submitted time, item ID and item status/category/desk label | Yes | Yes |
| Claim proof | Own only | Yes |
| Claimant ID and name | No | Yes |
| Found-item verification details, shelf/tag, internal notes | No | No (claims API) |

Older “student” maps to `REPORTER`; older desk “admin” maps to `DESK_OPERATOR`; superadmin maps to `SUPER_ADMIN`. The current role enum and active desk assignments control access.

## Needs schema decision

- `Claim` has no `lostRequestId` relation, so claims cannot be associated with a lost request or support the Admin specification's comparison of claimant proof with lost-request proof. No relation is inferred from matching accounts or text.
- `Claim` has no `updatedAt`. For the required optimistic token, this implementation accepts the claim's immutable `createdAt` as `expectedUpdatedAt`; consequently it does not provide a true mutable-row version. Add a claim `updatedAt` field in a reviewed schema change before claiming stronger optimistic concurrency semantics.
- Claim records do not snapshot a desk ID. Scope is derived from the related found item's current `deskId`.

## Assumptions and extension points

Eligibility follows current item visibility: `HELD_AT_DESK`, non-null custody desk, and `visibleUntil` later than the server clock. This module does not call found-item services because it only reads those conditions. Idempotency records and audit events are committed in the same serializable transaction as claim writes. The claim response contains allowlisted item fields; verification data and internal notes are never selected.
