# Lost requests module

All paths are mounted below `/api/v1`. Success JSON uses `{ "data": ... }` for a single record and `{ "data": [...], "pageInfo": ... }` for lists. Errors use the shared `{ "error": { "code", "message", "fields?", "requestId" } }` format. Private responses set `Cache-Control: no-store`.

## Endpoints

Every JSON body is Zod validated. IDs are UUIDs. Write commands require an `Idempotency-Key` header (8–128 characters); replaying the same key and input returns the original response, while reusing the key with changed input returns `409 IDEMPOTENCY_CONFLICT`. Updates and lifecycle commands also require `expectedUpdatedAt`.

| Method and path | Required role | Request | Response |
|---|---|---|---|
| `POST /lost-requests` | Active `REPORTER` | `{categoryId, areas, description?, proofDetail?, approximateLoss?, photos?}`. `areas` has 1–20 entries, each `{schoolId, note?}` or `{locationId, note?}`. | `201 {data: LostRequest}`. Starts `OPEN`, expires 60 days after creation. |
| `GET /me/lost-requests` | `REPORTER` | Query: `page` or `cursor`, `pageSize` (1–100), `status`, `categoryId`, `locationId`, `reference` (`LR-00001` or numeric suffix), `from`, `to`, `sort` (`createdAt`, `updatedAt`, `expiresAt`, `referenceNumber`), `direction`. | `200 {data: LostRequest[], pageInfo: {page, pageSize, total, pages, nextPage, nextCursor}}`. Only requests linked to the current account are listed. |
| `GET /lost-requests/{id}` | `REPORTER` | None | `200 {data: LostRequest}`. A request owned by another reporter returns the same `404` as an unknown ID. |
| `PATCH /lost-requests/{id}` | Active owning `REPORTER` | At least one of `categoryId`, `areas`, `description`, `proofDetail`, `approximateLoss`, `photos`, plus `expectedUpdatedAt`. Supplying `areas` replaces the active area set; old rows are soft-removed. | `200 {data: LostRequest}`. Only an unexpired `OPEN` request can be edited. |
| `POST /lost-requests/{id}/close` | Active owning `REPORTER` | `{expectedUpdatedAt, reason: "FOUND" | "NOT_NEEDED"}` | `200 {data: LostRequest}` with `CLOSED_FOUND` or `CLOSED_NOT_NEEDED`. |
| `POST /lost-requests/{id}/extend` | Active owning `REPORTER` | `{expectedUpdatedAt}` | `200 {data: LostRequest}` with a fresh 60-day expiry. Only unexpired `OPEN` requests can be extended. |
| `POST /lost-requests/{id}/reopen` | Active owning `REPORTER` | `{expectedUpdatedAt}` | `200 {data: LostRequest}` with `OPEN` and a fresh 60-day expiry. |
| `GET /desks/{deskId}/lost-requests` | `DESK_OPERATOR` assigned to that desk, or `SUPER_ADMIN` | Same list query, plus `requesterId` to search a linked reporter account. `locationId` includes requests whose location area matches or whose school-wide area contains that location. | `200` list and `pageInfo`; returns requests filed at the selected desk or whose active areas cover a location served by that desk. |
| `GET /desks/{deskId}/lost-requests/{id}` | `DESK_OPERATOR` assigned to that desk, or `SUPER_ADMIN` | None | `200 {data: LostRequest}` including safe requester/contact details and private proof for scoped staff. Unassigned desk and out-of-scope record IDs return `404`. |
| `POST /desks/{deskId}/lost-requests` | Active `DESK_OPERATOR` assigned to that desk, or active `SUPER_ADMIN` | Reporter create fields plus optional `requesterId`, `participantType`, `contactName`, `contactEmail`, `contactPhone`. A walk-in without `requesterId` must have `contactName`; email and phone are optional. | `201 {data: LostRequest}`. A linked account must be a non-disabled `REPORTER`; `filedAtDeskId` and `filedById` are derived from the path/session. |
| `GET /super/records/lost-requests` | `SUPER_ADMIN` | Same list query. | `200` campus-wide list and `pageInfo`. |
| `GET /super/records/lost-requests/{id}` | `SUPER_ADMIN` | None | `200 {data: LostRequest}` campus-wide. |

`LostRequest` responses are built by an explicit allowlist serializer. They include the display reference, status, category label, description, proof detail, approximate loss time, expiry and timestamps, active area references, and active photo IDs, slots, and private URLs. Staff responses additionally include the linked reporter's name/email or report-local contact and the filing desk. Password/auth fields, filing actor ID, photo storage paths, and soft-removal fields are never serialized.

The original `/admin/desks/{deskId}/lost-requests` and `/admin/lost-requests` routes remain available. To continue by cursor, send `pageInfo.nextCursor` with the same filters and sort. Cursor continuations return `{ total, nextCursor }`.

## Photos

Stage each optional photo with `POST /uploads` using multipart `file` and `purpose=lost`. On create, pass up to three `photos` entries as `{ handle }`. On edit, pass the final ordered set of `{ id }` entries for retained photos and `{ handle }` entries for new uploads. An empty array removes active photos. Omitting the field preserves the active set. Handles must belong to the actor submitting the report, including desk operators filing on behalf. The report, audit, and handle consumption commit together.

Retrieve a photo with a bearer token at its returned URL. Desk URLs include the selected desk, and the server rechecks the parent record on every read. [Storage and cleanup setup](../../../../README.md#private-photos)

## Status transitions

| Action | From | To | Rules |
|---|---|---|---|
| Create | — | `OPEN` | Category and at least one valid active area are required; set expiry to now + 60 days. Reporters are limited to 10 effective open requests. |
| Edit | `OPEN` | `OPEN` | Must be before `expiresAt`; compare `expectedUpdatedAt`. |
| Close, reason `FOUND` | `OPEN` | `CLOSED_FOUND` | Stops future matching at the API state boundary. |
| Close, reason `NOT_NEEDED` | `OPEN` | `CLOSED_NOT_NEEDED` | Stops future matching at the API state boundary. |
| Extend | Unexpired `OPEN` | `OPEN` | Reset expiry to now + 60 days. |
| Reopen | `EXPIRED` or `CLOSED_NOT_NEEDED` | `OPEN` | Recheck the 10-request cap and reset expiry to now + 60 days. |
| Deadline | Effective `OPEN` after `expiresAt` | `EXPIRED` | Returned as `EXPIRED`; the scheduled persistence sweep is outside this module. |
| Pickup closure | `OPEN` | `CLOSED_COLLECTED` | Reserved for the handover workflow; this module does not expose the transition. |

Invalid transitions and stale updates return `409 INVALID_STATUS_TRANSITION` or `409 STALE_REQUEST`. The [command service](services/lost-request-commands.js) defines the transition rules in `LOST_REQUEST_TRANSITIONS`.

## Role and terminology mapping

- The older Student specification's “student” account maps to schema role `REPORTER`; `ParticipantType` (`STUDENT`, `FACULTY_OR_STAFF`, `VISITOR`) is report metadata, not an authorization role.
- The older Admin specification's desk “admin” maps to `DESK_OPERATOR`. Scope follows the current architecture's active desk assignment and served-location rules, which override the older school-only scope. `SUPER_ADMIN` can read campus-wide lists or choose a desk for desk-filed operations.
- The older `closed_handed_over` status maps to schema enum `CLOSED_COLLECTED`. Pickup closure belongs to handovers and is not accepted by the reporter close endpoint.
- Older lost areas described a school plus optional location. The current architecture and schema-design changes define each area as exactly one whole school or one specific location; this module follows that contract.

## Assumptions and boundaries

- A `DESK_OPERATOR` can file a request for a linked reporter or a walk-in at an assigned desk. The Admin specification explicitly allows desk filing on behalf of a student; the agreed schema changes extend walk-in contacts to lost requests. No separate staff edit/close command is specified, so status changes remain reporter-owned except collection closure through handover.
- For a desk operator, a request is in scope when that desk filed it or an active area is served by the selected desk. A school-wide area is in scope when the desk's pickup location or an active extra service location belongs to that school. This follows the current desk-scoping architecture and supersedes the older school-only admin rule.
- The old Admin filter by student CMS ID is replaced with `requesterId`; the current schema has no CMS ID or directory model. `locationId` filtering matches both that exact location and whole-school areas covering the location.
- Area notes are limited to 300 characters and a request can include up to 20 areas. Page sizes are capped at 100.
- Expiry is enforced immediately in read projections and writes, while the database row remains `OPEN` until a scheduled sweep persists `EXPIRED`. The daily persistence job is outside the requested module boundary. Reopen accepts the effective expired state and retains optimistic concurrency on the last stored `updatedAt`.
- `CLOSED_FOUND` is terminal through these routes because the architecture permits reopen only from `EXPIRED` and `CLOSED_NOT_NEEDED`.
- Matched-item computation, reminders, notification delivery, matching, handover closure, and photo decoding are extension points owned by their respective modules/jobs and are not implemented here.
