# Campus Lost & Found · MVP implementation plan

The MVP is complete when a reporter can verify their email, file or discover a report, and receive updates, and a desk operator can verify custody, review competing claims, and record an in-person pickup. A superadmin must be able to configure desks and operator access, and staff must be able to trace actions through scoped history. The checklist follows the [backend contract](ARCHITECTURE.md), [frontend page map](../Frontend/ARCHITECTURE.md), and [agreed scope changes](../Context/Specification-Changes.md).

## Already implemented

- [x] Set up the Express API, health endpoint, environment validation, request IDs, shared errors, Prisma schema, core and MVP migrations, and a local development seed. [API entry point](src/app.js) · [Migrations](src/db/migrations/) · [Seed](src/db/seeds/development.js)
- [x] Implement signup, verification and password-reset tokens, login, refresh rotation, logout, password changes, staff unlock, and `GET /me`. Verification and reset requests write email jobs to the outbox. [Auth module](src/modules/auth/README.md)
- [x] Serve authenticated reference data for categories, schools, locations, desks, and filters through `GET /reference`. [Reference route](src/modules/reference-data/routes/reference.routes.js)
- [x] Implement core lost requests. Reporters can create, list, read, edit, close, extend, and reopen their own requests. Staff can file for a linked reporter or walk-in and read requests in scope. Superadmins can read campus-wide. The service handles idempotency, stale writes, the open-request cap, and effective expiry at request time. [Lost requests module](src/modules/lost-requests/README.md)
- [x] Write audit events for authentication and lost-request changes. Add in-memory automated tests for auth and lost requests and a smoke test for API health. [Backend tests](tests/)
- [x] Connect the Assignment 3 sign-in, lost-report wizard, and personal report views to the API. [Local setup and walkthrough](../README.md)

## 1. Prepare shared infrastructure and finish account entry

Start here. Email delivery and private uploads can be developed independently once a local PostgreSQL test environment is available.

- [x] Add a repeatable PostgreSQL integration environment that applies the checked-in migrations and seeds reporters in different account states, operators with overlapping and disjoint assignments, a superadmin, and a shared desk with no school affiliation. Run `npm run test:integration` from `Backend/` to check lost-request persistence, replay, stale edits, and desk scope through the API. [Integration suite](tests/integration/lost-requests.js)
- [x] Reuse authorization and desk scope for lost-request lists, counts, direct reads, and private photos. Share command replay and keep photo writes with the report's optimistic check and audit. Apply the same scope to exports when they ship in Step 5.
- [x] Expose lost requests through the `/desks` and `/super` paths with cursor pagination and preserve the existing `/admin` routes and numbered pages. Expire reporter sessions after eight hours of inactivity and staff sessions eight hours after sign-in.
- [x] Build the PostgreSQL outbox worker with Resend, leased jobs, retries, stable delivery keys, and token payload redaction. Wire signup, verification, and password reset into the frontend. [Worker setup](../README.md#account-email)
- [x] Wire staff unlock into the frontend and verify password unlock from a locked session in Chrome.
- [ ] Verify delivery to a test mailbox using the configured provider.
- [x] Implement authenticated staging and parent-scoped photo reads. Sanitize and store images privately, expire uploader- and purpose-bound handles, and consume them atomically in lost-request writes. Verify ownership, scope, expiry, replay, and rollback against PostgreSQL. [Storage and cleanup](../README.md#private-photos)

Advance when signup and password reset messages reach a test mailbox, migrations apply to a clean database, and staged photos pass ownership, expiry, and rollback checks.

## 2. Deliver reporting, catalogue, and desk verification

Build the found-item data path on top of uploads. Catalogue and desk screens can share the same item states and use their respective read projections.

- [x] Provide nonblocking similar-loss checks, owner-safe history, allowed actions, desk notes and close-on-behalf. Persist expired rows in the deadline worker.
- [x] Connect lost-request photo uploads and editing to reporter screens.
- [x] Implement exact-email account lookup for desk filing and pickup. Return a minimal account card, record the lookup, and keep unlinked walk-in details on their report.
- [x] Implement reporter found-item filing, own list/detail, pre-verification edit and withdrawal. Support in-place finds and pending drop-offs, require a photo, preserve original find location separately from custody desk, and queue classification on intake.
- [x] Implement the desk pending queue and single verification with physical tags, shelf text, optional notes, and versioned audit and finder outcomes.
- [x] Implement desk direct receipt and on-behalf filing with linked accounts or report-local walk-in details. Support an unknown finder for physical receipts.
- [x] Implement desk inventory list and detail with scoped counts, tag lookup, photos, notes, and verification history.
- [x] Implement desk missing and recovery checks, including claim closure, inbox notices, and audited custody changes.
- [x] Implement bulk desk verification with independent, replayable results for each item.
- [x] Implement reporter and scoped staff sightings, hourly reporter limits, and corroborated disappearance and restoration.
- [x] Receive an in-place or gone item at a scoped desk while preserving its original report and issuing its physical tag.
- [x] Relist expired held or in-place items with a fresh visibility deadline and an audited reason.
- [x] Edit desk item details and photos, record attributed internal notes, and queue versioned reclassification.
- [x] Merge duplicate found reports with photo selection, claim closure and scoped history.
- [x] Implement the classification worker. Keep uncertain or pending items available under General where otherwise eligible, store the prediction and model metadata, and guard against stale photo results overwriting desk corrections.
- [x] Implement authenticated catalogue search and item detail, safe labels and photos, visibility checks, and signed seen-item tokens.
- [x] Wire report uploads, browse, found-item history, and desk intake and verification screens to the API.

Advance when a reporter can submit a find with photos and a desk operator can physically verify it, assign a tag, and see an accurate inventory record. Verify that the original find location stays intact and that catalogue views expose only approved fields.

## 3. Deliver claims and in-person collection

Build claims against visible, verified stock. Build handovers on the same item version and transaction rules used for desk verification.

- [x] Add reporter claim creation, own claim history and withdrawal. Enforce one active claim per reporter and item and the active-claim cap. Build scoped desk review and pickup queues with private proof and competing claims.
- [x] Implement handover preview and atomic pickup for a linked account or walk-in, including pickup with no prior claim. Record the operator’s ownership check, fulfill the collector’s claim, close competing claims, optionally close an eligible linked lost request, and return a receipt.
- [x] Implement handover history, masked receipts, wrong-collector correction, and reversal. Preserve original receipts and reconcile claim and lost-request states affected by the handover.
- [x] Wire reporter claim actions and desk review, pickup, receipt printing, and correction screens.

PostgreSQL acceptance coverage includes competing pickup attempts, a two-claimant correction and reversal, recovery of an eligible linked loss, and walk-in pickup after catalogue expiry.

## 4. Deliver matching, notifications, and reporter activity

Matching can start once found-item visibility, classification, and loss areas are available. Claim outcomes and pickup events can connect to the same inbox once those workflows emit events.

- [x] Implement live match suggestions and dismissals using category, original find location or whole-school coverage, and dates. Show reasons for each match. Keep staff matches scoped and include walk-ins with no email.
- [x] Group match email by found item and normalized recipient, recheck eligibility before sending, and suppress duplicate sends after retries, corrections, or new matching losses. Support seen-item suppression while retaining the applicable inbox entry.
- [x] Add reporter inbox reads and read markers, finder verification outcomes, claim outcomes, expiry notices, and reminders keyed to the lost request and its deadline. Extend worker scheduling to handle abandoned leases, pending-age checks, and visibility-dependent aggregates.
- [x] Implement the campus return count, reporter dashboard, and combined activity API.
- [x] Wire match cards, inbox, home, and activity screens to those endpoints.

Advance when two eligible losses for one recipient produce one email for the same find, a no-email walk-in has desk matches, and an extension starts a new reminder cycle.

## 5. Complete desk operations and campus administration

The first superadmin bootstrap and basic desk configuration can start alongside the earlier workflows. Complete the cross-workflow dashboards, search and exports once the records they depend on are available.

- [x] Add controlled first-superadmin bootstrap, operator invitations, desk assignment and revocation, user status changes, reset initiation, and session invalidation when access changes. [Account administration](src/modules/admin/routes/accounts.routes.js)
- [x] Implement reference and settings management, desk service coverage, safe deactivation of desks and labels, scoped participant flags and resolution, and campus-wide operational records. [Reference and settings](src/modules/admin/routes/setup.routes.js)
- [x] Implement desk dashboards, scoped search and people views, audit history, and safe CSV exports. Add the corresponding desk and superadmin screens with scoped history, tag lookup, and printing. [Staff workspace](../Frontend/src/features/staff/StaffWorkspace.jsx)
- [x] Wire item edits, reclassification, custody commands, duplicate merging, and desk-filed lost requests to the staff workspace.

PostgreSQL integration checks cover desk setup, operator invitation, access changes on the next request, pending-stock retirement, scoped history, and CSV exports. The Chrome walkthrough covered sign-in, reference creation, desk dashboards, CSV download, and operator invitation. [Administration integration suite](tests/integration/admin.js)

## 6. Verify and release the MVP

- [ ] Run backend tests and lint, Prisma migrations against a clean PostgreSQL instance, database-backed integration tests, and frontend lint and build. Exercise report creation through the UI and confirm persistence after refresh.
- [ ] Run the [MVP acceptance scenarios](ARCHITECTURE.md#mvp-acceptance-and-boundaries) with active, unverified, restricted and disabled reporters, scoped operators, and a superadmin. Include direct-ID access, counts, photos and exports, deadline boundaries before workers run, stale writes, bulk verification, replay, and competing handovers.
- [ ] Test worker timeouts, job recovery after an interrupted send, and rollback after a failed photo or area commit. Confirm held inventory remains available for authorized pickup after catalogue expiry.
- [ ] Deploy the SPA and API behind one HTTPS origin. Configure PostgreSQL, private object storage, mail, classification, and workers. Verify provider delivery and queue monitoring in staging, restore a backup of the database and photos, and measure representative browse, queue, and search flows against the 200-concurrent-user and under-three-second page targets.

Local verification covers backend lint and unit tests, all three migrations on fresh PostgreSQL 16 databases, and database-backed integration suites. Staging delivery, restoration and load checks remain outstanding.
