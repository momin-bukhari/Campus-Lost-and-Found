# Foundry · NUST Campus Lost & Found

CS344 semester project for the NUST campus. Foundry is a campus lost-and-found application with a React frontend and an Express API backed by PostgreSQL through Prisma.

## Architecture

- **Frontend (`Frontend/`)**: React + Vite single-page application. Covers account screens, reporter workflows, desk operations and campus setup. See [Frontend/README.md](Frontend/README.md).
- **Backend (`Backend/`)**: Express API with Prisma and PostgreSQL (schema `campus`). It owns authentication, authorization, custody workflows, private photo storage, audit events and the email outbox. See [Backend/ARCHITECTURE.md](Backend/ARCHITECTURE.md).

## Implemented functionality

The backend currently implements:

- Reporter authentication (immediate signup, login, refresh rotation, logout, password changes, staff unlock and `GET /me`).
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
- Optional email delivery for operational notifications.
- Campus administration, desk dashboards, scoped record and participant search, audit history and CSV exports.

## Staff setup

After applying the migrations, bootstrap the first superadmin from a trusted terminal in `Backend/` with the target database configured. Supply its password through stdin.

```bash
read -rs -p 'Superadmin password: ' foundry_bootstrap_password
printf '\n'
printf '%s\n' "$foundry_bootstrap_password" | npm run db:bootstrap-superadmin -- 'Campus Administrator' admin@example.edu
unset foundry_bootstrap_password
```

Sign in and open `/setup` to configure school and location labels, desk pickup and service coverage, and campus policies. Use **Accounts** to create an operator with an initial password and assign desks. A superadmin can reset an enabled reporter or operator password after confirming identity in person. Password resets and assignment changes invalidate the affected account’s existing sessions.

The desk workspace provides tag lookup, record and participant search, flags, printable records and scoped audit history. Pending, handover and audit views export filtered CSV. Campus setup provides campus-wide search, audit and flag resolution.

## Remaining work

The [MVP implementation plan](Backend/MVP-IMPLEMENTATION-PLAN.md) tracks the remaining end-to-end acceptance and release checks.

- Complete the browser acceptance walkthrough for competing claims, receipt correction, and scope across multiple desks.
- Verify operational emails with a real test mailbox.
- Verify workers, backups, and the same-origin HTTPS deployment in staging.

Embedding-based image similarity and editable email templates are deferred.

## Deploy to Render and Vercel

### Render API

Create a **Blueprint** from this repository and set **Blueprint Path** to [`Backend/render.yaml`](Backend/render.yaml). The Blueprint sets the service root to `Backend`, generates the Prisma client, downloads and verifies the pinned CLIP model, applies the checked-in migrations to Supabase during build, and checks `/health`. The `foundry-api` service uses the Free plan and binds to `0.0.0.0` on Render's `PORT`.

Use the existing credentials from the Git-ignored `Backend/.env` in Render's environment settings. Render receives only the variables you configure there. Use the existing hosted Supabase values and set `APP_ORIGIN` to the deployed frontend.

| Render variable | Value |
| --- | --- |
| `DATABASE_URL` | Supabase PostgreSQL connection string with `schema=campus` and `sslmode=require`. |
| `DIRECT_URL` | Supabase session pooler on port 5432 or a reachable direct connection for migrations, with the same schema and SSL settings. The session pooler works for both URLs. |
| `EMAIL_ENCRYPTION_KEY` | Generate once per database with `openssl rand -hex 32`. Back up separately and share with all backend processes that access that database. |
| `JWT_SECRET` | The existing backend signing secret. |
| `APP_ORIGIN` | The exact public Vercel HTTPS origin, such as `https://your-project.vercel.app`. Use the domain users will visit. |
| `SUPABASE_URL`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_SECRET_KEY` | Supabase project URL, private photo bucket name, and server-side secret key. This keeps uploads available across Render redeploys. |

Use the service URL to verify `https://<render-service>.onrender.com/health`, then follow [staff setup](#staff-setup) against the deployed database. Use `npm run worker:uploads` for separate upload cleanup. Photo classification runs inside the web service by default.

### Vercel frontend

Import the same repository with **Root Directory** set to `Frontend` and **Node.js Version** set to `22.x`. In the Production environment, set `FOUNDRY_API_TARGET` to the Render service origin, such as `https://your-api.onrender.com`, with no trailing slash. [Frontend/vercel.json](Frontend/vercel.json) sends `/api/*` to Render and serves the React app on direct visits to client routes. Set Render's `APP_ORIGIN` to the Vercel domain before testing sign-in. If you enable authenticated previews, pair each preview with an API configured for that preview's origin.

After both deploys, open `/sign-in` directly on Vercel and confirm `/api/v1/me` returns a JSON `401` while signed out. Sign in and reload the page to verify that the refresh cookie works through the proxy.

## Run the local demo

Use Node.js 22.12 or newer, npm, OpenSSL, and a local PostgreSQL 16 instance. The example uses Podman. Replace `podman` with `docker` if your Docker daemon is available to your user. Run commands from the repository root unless noted.

### 1. Start PostgreSQL and create the local configuration

Use this block once for a fresh installation. It creates ignored environment files and binds PostgreSQL to loopback.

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
  cat > Backend/.env.local <<EOF_BACKEND
NODE_ENV=development
HOST=127.0.0.1
PORT=3000
DATABASE_URL=${foundry_db_url}
DIRECT_URL=${foundry_db_url}
JWT_SECRET=$(openssl rand -hex 32)
EMAIL_ENCRYPTION_KEY=$(openssl rand -hex 32)
DEV_REPORTER_PASSWORD=$(openssl rand -hex 18)
DEV_STAFF_PASSWORD=$(openssl rand -hex 18)
APP_ORIGIN=http://localhost:5173
MAIL_FROM=
RESEND_API_KEY=
SUPABASE_URL=
SUPABASE_SECRET_KEY=
SUPABASE_STORAGE_BUCKET=
UPLOAD_ROOT=
EOF_BACKEND
  podman run -d --name campus-lost-found-postgres \
    --env-file Backend/.env.podman \
    -p 127.0.0.1:55432:5432 \
    -v campus-lost-found-postgres-data:/var/lib/postgresql/data \
    docker.io/library/postgres:16
)
```

On later runs, start the container if needed with `podman start campus-lost-found-postgres`. Check readiness with `podman exec campus-lost-found-postgres pg_isready -U foundry -d campus_lost_found`.

For an existing local PostgreSQL instance, copy `Backend/.env.example` to `Backend/.env.local`. Point both database URLs to a dedicated loopback database and include `?schema=campus`. Generate separate values for `JWT_SECRET` and `EMAIL_ENCRYPTION_KEY` with `openssl rand -hex 32` and set both demo passwords to 12–128 characters. Leave the three Supabase settings blank to use local storage.

### 2. Start the API and frontend

In the first terminal:

```bash
cd Backend
npm ci
npm run local:setup
npm run local:dev
```

In a second terminal:

```bash
cd Frontend
npm ci
npm run dev -- --host localhost --port 5173 --strictPort
```

Open [Foundry](http://localhost:5173/). Vite forwards `/api` to `http://127.0.0.1:3000` and preserves the browser Host for session checks. The HTTPS deployment also needs a same-origin `/api` route. For a quick API check, `curl http://127.0.0.1:3000/health` returns `{"data":{"status":"ok"}}`.

If another API already uses port 3000, set `PORT=3001` in `Backend/.env.local` and `FOUNDRY_API_TARGET=http://127.0.0.1:3001` in `Frontend/.env.local`. Start the API with `npm run local:dev` and restart Vite to load the new target. This also works for `npm run preview`.

### 3. Sign in and test the demo

| Role | Email | Password in `Backend/.env.local` |
| --- | --- | --- |
| Reporter | `reporter@example.test` | `DEV_REPORTER_PASSWORD` |
| Desk operator | `desk@example.test` | `DEV_STAFF_PASSWORD` |
| Superadmin | `admin@example.test` | `DEV_STAFF_PASSWORD` |

Use **Student** for the reporter and **Desk administrator** for staff. You can run the seed again with the same credentials. It creates verified accounts and assigns the operator to **Library Lost & Found**. Use separate browser profiles if you want the roles open at the same time.

1. As the reporter, open **Report** and submit a lost report for **Central Library**. Open **My Activity** and reload the page. The original reference should still appear.
2. File a found report with a photo and select **Library Lost & Found** as the drop-off desk. The receipt should show **Awaiting desk verification**.
3. As the operator, open the desk's **Drop-offs** queue, open the found report, and record a verification. Confirm the item appears in **Item register** with a physical tag. Use **Handovers** to record a walk-in pickup and view the receipt.
4. As the superadmin, open **Campus setup** and review the seeded desk. With the reporter or operator account, `/setup` should show **Access denied**.

The demo accounts work on the local database. Set up real staff access through the [staff account setup](#staff-setup) when you deploy.

## Email storage and migration

Set `EMAIL_ENCRYPTION_KEY` before deploying. Back up the database and pause older API and worker versions during the first upgrade. Run `npm run db:migrate` from Backend (included in the Render build). It retires pending auth links and encrypts existing account addresses, report contacts, match recipients and saved command response fields. The migration can be rerun with the same key. Changing or losing this key prevents access to existing encrypted addresses.

The Prisma client uses deterministic AES-SIV encryption. Equal normalized addresses in the same field have equal ciphertext, enabling unique constraints and exact lookup. Staff search accepts partial names and complete email addresses. Free text and historical backups are outside field encryption. Existing reporters can sign in with their original passwords. For a previously invited operator who never set a password, use the superadmin reset form.

## Optional notification email

Signup and login use the database directly. Run `npm run worker:email` alongside the API for match processing, operational notifications and scheduled checks. Account email delivery is limited to previously verified addresses. New accounts use the in-app inbox.

Use a verified sending domain and a Resend API key with sending access. Set `RESEND_API_KEY`, `MAIL_FROM` (for example, `Foundry <notifications@example.edu>`), and `APP_ORIGIN` in `Backend/.env`. Use the URL where recipients open Foundry, such as `http://localhost:5173` for a local browser or the site's HTTPS origin in staging. Keep the sender and origin consistent across worker instances so a retry sends the same request. [Resend sending setup](https://resend.com/docs/api-reference/emails/send-email)



## Photo suggestions and found-item classification

Start the backend normally with `npm start` or `npm run local:dev`. The API checks for queued work and loads CLIP in a child process managed by the API when needed. It processes one job at a time and releases the model after about 15 seconds of inactivity. The API and classifier share the same database and photo storage settings.

The Render Blueprint runs `npm run model:cache` during build. For an existing manually configured service, use `npm ci --include=dev && npm run db:generate && npm run model:cache && npm run db:migrate` as the build command and `node src/server.js` as the start command. The Blueprint also sets `MALLOC_ARENA_MAX=2` and `MALLOC_TRIM_THRESHOLD_=65536` to reduce retained memory on Linux. Check memory under load, especially when uploads or logins overlap classification.

On the Item details step of a lost or found report, the first uploaded photo is used for suggestions. Wait for the model score, review the category and short item description, then enter the location and circumstances and review the report before submitting. The form combines scores for labels in the leading item’s category. Below the campus threshold, choose **Use suggestion** to accept the proposed category or enter the details manually. Missing categories and timeouts leave manual entry available. Found reports submitted without a category use the original background classification flow.

To check inference from `Backend/`, run `npm run model:cache`, then `node --test tests/integration/clip-offline.js`. This test uses the cached text and image encoders and verifies a restart with network access disabled for CLIP.

For a dedicated worker instead, set `CLASSIFICATION_EMBEDDED=false` on the API and run `npm run worker:classification` with matching database and storage settings. Without a cached model, the first classification downloads files from Hugging Face and may exceed the form's 30-second wait. Set `CLASSIFICATION_MODEL_CACHE` to a persistent directory to reuse that download, and set `CLASSIFICATION_OFFLINE=true` once the cache is populated if the worker runs without internet access. The model receives sanitized thumbnails locally. Photos stay in the application environment. Confirmed classifications can generate matches as soon as the email worker processes the resulting job. [CLIP model](https://huggingface.co/Xenova/clip-vit-base-patch32)

## Private photos

To store report photos in Supabase, create a private Storage bucket that allows `image/jpeg` and set `SUPABASE_URL`, `SUPABASE_STORAGE_BUCKET`, and `SUPABASE_SECRET_KEY` in `Backend/.env` or the backend deployment secrets. Use the same settings for the API and cleanup worker. The API authorizes each photo read and serves the bytes itself. Keep the bucket closed to direct client access.

With all three Supabase settings empty, new uploads use `Backend/.private-uploads` or the directory given by `UPLOAD_ROOT`. If you enable Supabase on an existing deployment, keep that private directory available for earlier photos. Run `npm run worker:uploads` alongside the API to sweep expired handles and orphaned files every five minutes. Run `npm run uploads:cleanup` for a single pass.

The authenticated `POST /api/v1/uploads` endpoint accepts one JPEG, PNG, WebP, or HEIC file up to 8 MiB. Use multipart `file` and `purpose=lost` or `purpose=found`. For a lost request, include up to three `{ "handle": "…" }` entries in `photos`. The handles expire after one hour. Fetch the returned photo URLs with a bearer token. [Lost request API](Backend/src/modules/lost-requests/README.md#photos)

## Checks

Run `npm test` and `npm run lint` from `Backend/`. The default backend tests use in-memory data. Run `node --test`, `npm run lint`, and `npm run build` from `Frontend/`. To check the built site with the API running, run `npm run preview -- --host localhost --port 4173 --strictPort` in `Frontend/` and open [http://localhost:4173/](http://localhost:4173/).

Run `npm run test:integration` from `Backend/` after `npm ci` to test lost requests, private photos, account email, matching, notifications, reporter activity, and classification against PostgreSQL 16. The command starts a temporary database on a random loopback port, applies the checked-in migrations, runs the checks, and removes the container. The email tests simulate Resend, so they need no provider credentials. The command uses Podman when installed and otherwise uses Docker. Set `CONTAINER_ENGINE=docker` to select Docker explicitly.
