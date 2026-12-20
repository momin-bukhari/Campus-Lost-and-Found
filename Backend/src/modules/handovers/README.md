# Handovers

Routes are below `/api/v1`; private responses set `Cache-Control: no-store`. Single-record responses use `{data}`, lists use `{data, pageInfo}` and errors use `{error:{code,message,fields?,requestId}}`. All commands require `Idempotency-Key` (8–128 characters). Completion, reversal and correction require the current item `expectedVersion`; the item version is the concurrency token because `Handover` has no version column.

## Endpoints

| Method and path | Required role | Request | Response |
|---|---|---|---|
| `POST /desks/{deskId}/handover-preview` | `DESK_OPERATOR` assigned to desk, or `SUPER_ADMIN` | `{itemId, recipientId}` or complete walk-in collector fields | `200 {data}` with current item version, active claims/proof, notices and compatible open losses; performs no write |
| `POST /desks/{deskId}/handovers` | Active assigned `DESK_OPERATOR`, or active `SUPER_ADMIN` | `{itemId, expectedVersion, recipientId}` for a linked collector, and optional `note` and `closeLostRequestId`, or `{itemId, expectedVersion, participantType, recipientName, recipientIdType, recipientIdNumber, note}` for a walk-in. The walk-in note records the ownership check | `201 {data: receipt}`; completes collection atomically |
| `GET /desks/{deskId}/handovers` | `DESK_OPERATOR` assigned to desk, or `SUPER_ADMIN` | `page`, `pageSize` (1–100), `from`, `to`, `operatorId`, `recipientId`, `itemId`, `categoryId`, `q`, `status` (`CURRENT`, `REVERSED`, `ALL`), `sort`, `direction` | `200 {data, pageInfo}`; walk-in ID is masked to its last four characters |
| `GET /desks/{deskId}/handovers/{id}` | Same staff roles | — | `200 {data}`; scoped detail including the collector’s private ID fields |
| `PATCH /desks/{deskId}/handovers/{id}` | Active staff | `{expectedVersion, reason, recipientId}` or full walk-in identity | `200 {data: replacement receipt}`; reverses the old receipt and records its replacement atomically |
| `POST /desks/{deskId}/handovers/{id}/reverse` | Active staff | `{expectedVersion, reason}` | `200 {data: reversed receipt summary}`; restores item and attributed claim/loss states |
| `GET /super/records/handovers`, `GET /super/records/handovers/{id}` | `SUPER_ADMIN` | Same filters / — | Campus-wide list / detail |

Out-of-scope item and receipt IDs return 404. Desk operators require an active assignment. Superadmins can read campus-wide records or use a desk route to perform desk operations. No reporter handover route is exposed.

## Transitions

| Command | From | To | Preconditions |
|---|---|---|---|
| Complete | Item `HELD_AT_DESK`; no current handover | `COLLECTED` | Expected item version matches, selected item is in desk custody, collector is a valid reporter or complete walk-in identity is provided |
| Reverse | Item `COLLECTED`; receipt is the current, non-reversed handover | `HELD_AT_DESK` | Expected item version matches; reason required |
| Correct collector | Same as reverse, followed by completion | Old receipt reversed; replacement current; item `COLLECTED` | Expected item version matches; reason and replacement collector required |

There is no draft, in-progress or cancellation state. Reversal preserves the original receipt. Correction creates a replacement linked by `replacesHandoverId`.

## Completion side effects

| Record | Atomic change |
|---|---|
| Found item | `HELD_AT_DESK` → `COLLECTED`; increment `FoundItem.version` |
| Collector’s active claim | `ACTIVE` → `FULFILLED` and linked from the receipt |
| Other active claims on item | `ACTIVE` → `CLOSED`; `WITHDRAWN` claims are untouched |
| Optional selected lost request | `OPEN` → `CLOSED_COLLECTED` only when still unexpired, same category, owned by linked collector, and in desk scope |
| Handover | Store operator, collector/account or walk-in identity, time, note and decision snapshot (claim counts/states, finder match, restricted-account notice and active desk-flag notice) |
| Audit / inbox | Record completion and create `CLAIM_FULFILLED` / `CLAIM_CLOSED` inbox entries for affected claimants in the same transaction |

The optional lost request is explicitly selected; `Claim` has no lost-request relation and no request is inferred from proof or matching text. Reversal restores the claim states captured by the handover, reopens a selected loss only while it remains `CLOSED_COLLECTED` with the closure timestamp still attributable to this handover, increments item version, marks the receipt reversed and audits the command. Correction performs that reversal and then completes a replacement under the same transaction and item lock. Database serialization retries reuse the same idempotency key.

## Field visibility

| Field | Scoped staff detail | Staff list | Reporter |
|---|---|---|---|
| Receipt, item, operator, collector name/account, time, status, note, decision snapshot | Yes | Yes | No endpoint |
| Walk-in participant type and ID type | Yes | Hidden | No endpoint |
| Walk-in ID number | Yes | Last four characters only | No endpoint |
| Other claimants and proof | No handover projection | No | No endpoint |
| Found-item verification details | No handover projection | No | No endpoint |
| Raw ID number in audit details or application logs | Never | Never | Never |

The decision snapshot contains claim IDs and prior workflow states, not claim proof. The ID number is stored only in the handover row and the private idempotency response needed for replay; audit details contain no raw ID values.

## Role and status mapping

The older Admin spec’s “admin” maps to schema role `DESK_OPERATOR`; “super admin” maps to `SUPER_ADMIN`; “student” maps to `REPORTER`. Participant types (`STUDENT`, `FACULTY_OR_STAFF`, `VISITOR`) describe a handover participant and do not grant permissions. Older `handed_over` means schema status `COLLECTED`; `closed_handed_over` means `CLOSED_COLLECTED`. The older CMS/directory scan flow is replaced by a linked `User` account or manually recorded walk-in details.

## Needs coordination

This module owns the transaction and directly updates `FoundItem`, `Claim`, and optional `LostRequest` state. It does not call or modify those modules. It duplicates these invariants from their contracts: only held items are collectible; handover fulfills the collector’s active claim and closes competing claims, and marking stock missing closes all active claims; lost-request pickup closure requires an eligible open scoped request; item version increments when stock state changes; all effects and audit commit together. Claim creation and withdrawal lock and version the item so a pickup sees current claims. Keep these invariants aligned if the source modules change.

Personal in-app notices use existing `InboxEntry` types. Existing `OutboxJob` workers only process account verification/reset messages, so this module does not enqueue an unsupported email job. A future delivery worker can subscribe to the named `HANDOVER_COMPLETED`, `HANDOVER_REVERSED`, and `HANDOVER_CORRECTED` audit actions after commit.

## Needs schema decision

- The Admin spec calls for a reporter’s own safe handover history; the architecture permits safe personal history, but there is no agreed reporter projection contract. Per decision, this module exposes no reporter handover endpoint.
- `Handover` has no `updatedAt`/version field. Lifecycle concurrency therefore uses the related `FoundItem.version` and requires it on each command.
- `Claim` has no `lostRequestId`; the optional loss closure is an explicit request ID supplied at collection, validated by owner/category/scope/state.
- There is no handover cancellation state. Reversal and wrong-collector replacement are the supported correction path.
