# Foundry · NUST Campus Lost & Found

CS344 semester project for the NUST campus. Foundry is a campus lost-and-found application with a React frontend and an Express API backed by PostgreSQL through Prisma.

## Architecture

- **Frontend (`Frontend/`)**: React + Vite single-page application. Covers public account screens, the reporter lost-item flow, desk operations and campus setup. See [Frontend/README.md](Frontend/README.md).
- **Backend (`Backend/`)**: Express API with Prisma and PostgreSQL (schema `campus`). It owns authentication, authorization, custody workflows, private photo storage, audit events and the email outbox. See [Backend/ARCHITECTURE.md](Backend/ARCHITECTURE.md).

## Implemented functionality

The backend currently implements:

- Reporter authentication and account verification (signup, email verification and password reset tokens, login, refresh rotation, logout, password changes, staff unlock and `GET /me`).
- Lost-request creation and management (reporter create, list, detail, edit, close, extend and reopen; scoped desk and superadmin reads).
- Authenticated image staging/upload, private photo storage and parent-scoped photo access control.
- Reporter found-item filing and history (in-place finds and pending drop-offs, own list/detail).
- Found-item editing and withdrawal before verification.
- Single and bulk drop-off verification, sightings, move-to-desk, missing and recovery checks, relisting and duplicate merges.
- Direct desk intake and on-behalf filing for linked accounts, walk-ins or an unknown finder.
- Desk inventory reads, tag lookup, photo and metadata edits, reclassification, internal notes and verification history.
- Catalogue search, match suggestions, reporter activity and inbox notifications.
- Reporter claims, grouped desk review, pickup queues, handovers, receipts, corrections and reversals.
- Desk-scoped authorization and exact-email account lookup for filing and pickup.
- Email outbox and worker infrastructure for account verification, operator invitations and password reset messages.
- Campus administration, desk dashboards, scoped record and participant search, audit history and CSV exports.

## Staff setup

After applying the migrations, bootstrap the first superadmin from a trusted terminal in `Backend/` with the target database configured. Supply its password through stdin.

```bash
read -rs -p 'Superadmin password: ' foundry_bootstrap_password
printf '\n'
printf '%s\n' "$foundry_bootstrap_password" | npm run db:bootstrap-superadmin -- 'Campus Administrator' admin@example.edu
unset foundry_bootstrap_password
```

Sign in and open `/setup` to configure school and location labels, desk pickup and service coverage, and campus policies. Use **Accounts** to invite an operator and assign desks. Run the email worker to deliver the one-time setup link. After the operator sets a password, they can sign in and select a desk in `/desk`. Assignment changes invalidate the operator’s existing sessions.

The desk workspace provides tag lookup, record and participant search, flags, printable records and scoped audit history. Pending, handover and audit views export filtered CSV. Campus setup provides campus-wide search, audit and flag resolution.

## Remaining work

The [MVP implementation plan](Backend/MVP-IMPLEMENTATION-PLAN.md) is the main roadmap. Remaining areas include:

- Frontend found-item reporting and history integration.
- Frontend catalogue browsing, item detail, claim management, pickup and receipt workflows.
- Frontend integration for matches and the reporter inbox.
- Final integration and release testing.

Notes on current scope:

- The email outbox and worker exist, but real email delivery to a test mailbox has not been verified yet.
- Backend functionality does not mean the corresponding frontend screens are complete.
- Deferred items (such as embedding-based image-similarity ranking and editable email templates) are not part of the current MVP.

## Local setup on Fedora

You need Node.js 22.12 or newer, npm, Podman and OpenSSL. The commands below start from the repository root.

### 1. Start PostgreSQL

If a suitable PostgreSQL container already exists, start it and set both database URLs in `Backend/.env` to its published local port and development database. Both URLs need `?schema=campus`.

For a fresh setup, run this block once. It writes ignored local environment files with generated credentials and starts PostgreSQL 16 on loopback.

```bash
(
  set -euC
  umask 077
  foundry_db_password="$(openssl rand -hex 24)"
  foundry_db_url="postgresql://foundry:${foundry_db_password}@127.0.0.1:55432/campus_lost_found?schema=campus"
  cat > Backend/.env.podman <<EOF_PODMAN
POSTGRES_USER=foundry
POSTGRES_PASSWORD=${foundry_db_password}
POSTGRES_DB=campus_lost_found
EOF_PODMAN
  cat > Backend/.env <<EOF_BACKEND
NODE_ENV=development
PORT=3000
DATABASE_URL=${foundry_db_url}
DIRECT_URL=${foundry_db_url}
JWT_SECRET=$(openssl rand -hex 32)
DEV_REPORTER_PASSWORD=$(openssl rand -hex 18)
EOF_BACKEND
  podman run -d --name campus-lost-found-postgres \
    --env-file Backend/.env.podman \
    -p 127.0.0.1:55432:5432 \
    -v campus-lost-found-postgres-data:/var/lib/postgresql/data \
    docker.io/library/postgres:16
)
```

On later runs, use `podman start campus-lost-found-postgres` if the container is stopped. The named volume retains the database. Check readiness with `podman exec campus-lost-found-postgres pg_isready -U foundry -d campus_lost_found`.

If configuring an existing container, copy `Backend/.env.example` to `Backend/.env`, set the two database URLs, generate a random `JWT_SECRET` with `openssl rand -hex 32`, and choose a `DEV_REPORTER_PASSWORD` of 12–128 characters. Keep the same reporter password for repeat seed runs.

### 2. Install, migrate and seed

```bash
cd Backend
npm ci
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

The API listens on port 3000. The seed makes a verified `reporter@example.test` account with the password from `Backend/.env`, three categories, and school and location choices. It can be rerun with the same credentials. It creates no sample lost reports.

### 3. Start the frontend

From the repository root in a second terminal:

```bash
cd Frontend
npm ci
npm run dev -- --host localhost --port 5173 --strictPort
```

Open [http://localhost:5173/](http://localhost:5173/). If port 5173 is occupied, choose another port in the command and URL, such as 5174. Use the Vite URL for every page so the browser and API share an origin through the proxy. On localhost, the browser can accept the Secure session cookies over HTTP. The proxy forwards `/api` to `http://127.0.0.1:3000` and preserves the browser Host. A deployed frontend needs HTTPS and the same-origin API route.

Sign in as `reporter@example.test` using `DEV_REPORTER_PASSWORD` from the local environment file. Open **Report**, choose a category and area, review the draft, and submit. The wizard displays the reference returned by the API. Open **My activity** and refresh to verify that the same reference persists. **Home** shows the current active-report count and the latest personal reports.

## Account email

Use a verified sending domain and a Resend API key with sending access. Set `RESEND_API_KEY`, `MAIL_FROM` (for example, `Foundry <notifications@example.edu>`), and `APP_ORIGIN` in `Backend/.env`. Use the URL where recipients open Foundry, such as `http://localhost:5173` for a local browser or the site's HTTPS origin in staging. Keep the sender and origin consistent across worker instances so a retry sends the same request. [Resend sending setup](https://resend.com/docs/api-reference/emails/send-email)

Start `npm run worker:email` from `Backend/` alongside the API. The worker processes queued account verification and password reset emails, live match notification jobs, finder outcome emails, and lost-request reminders. It checks loss deadlines and pending drop-off age daily and reports live listing counts hourly. To check real delivery, create an account using a test mailbox, open the verification email, confirm in the browser, and sign in. Then use **Forgot password?**, open that email, set a new password, and sign in with it. Real email delivery has not yet been verified.

## Found-item classification

Run `npm run worker:classification` from `Backend/` with the same database and private photo storage settings as the API. The worker uses a pinned CLIP model on CPU. The first start downloads model files from Hugging Face. Set `CLASSIFICATION_MODEL_CACHE` to a persistent directory to reuse that download, and set `CLASSIFICATION_OFFLINE=true` once the cache is populated if the worker runs without internet access. The model receives sanitized thumbnails locally. Photos stay in the application environment. Confirmed classifications can generate matches as soon as the email worker processes the resulting job. [CLIP model](https://huggingface.co/Xenova/clip-vit-base-patch32)

## Private photos

To store report photos in Supabase, create a private Storage bucket that allows `image/jpeg` and set `SUPABASE_URL`, `SUPABASE_STORAGE_BUCKET`, and `SUPABASE_SECRET_KEY` in `Backend/.env` or the backend deployment secrets. Use the same settings for the API and cleanup worker. The API authorizes each photo read and serves the bytes itself. Keep the bucket closed to direct client access.

With all three Supabase settings empty, new uploads use `Backend/.private-uploads` or the directory given by `UPLOAD_ROOT`. If you enable Supabase on an existing deployment, keep that private directory available for earlier photos. Run `npm run worker:uploads` alongside the API to sweep expired handles and orphaned files every five minutes. Run `npm run uploads:cleanup` for a single pass.

The authenticated `POST /api/v1/uploads` endpoint accepts one JPEG, PNG, WebP, or HEIC file up to 8 MiB. Use multipart `file` and `purpose=lost` or `purpose=found`. For a lost request, include up to three `{ "handle": "…" }` entries in `photos`. The handles expire after one hour. Fetch the returned photo URLs with a bearer token. [Lost request API](Backend/src/modules/lost-requests/README.md#photos)

## Checks

Run `npm test` and `npm run lint` from `Backend/`. The default backend tests use in-memory data. Run `npm run lint` and `npm run build` from `Frontend/`. To check the built site with the API running, run `npm run preview -- --host localhost --port 4173 --strictPort` in `Frontend/` and open [http://localhost:4173/](http://localhost:4173/).

Run `npm run test:integration` from `Backend/` after `npm ci` to test lost requests, private photos, account email, matching, notifications, reporter activity, and classification against PostgreSQL 16. The command starts a temporary database on a random loopback port, applies the checked-in migrations, runs the checks, and removes the container. The email tests simulate Resend, so they need no provider credentials. The command uses Podman when installed and otherwise uses Docker. Set `CONTAINER_ENGINE=docker` to select Docker explicitly.

The API also supports reporter found-item filing and history, pre-verification edits and withdrawal, desk pending verification, direct desk intake and on-behalf filing, and desk inventory reads. The corresponding frontend found-item screens, catalogue browsing, claims, handovers, matching, notifications, remaining desk operations and admin workflows are still pending.
