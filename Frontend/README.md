# Foundry · Frontend

The React single-page frontend for Foundry (NUST Campus Lost & Found). It provides account screens, reporter workflows and staff workspaces backed by the Express API in `Backend/`.

## Technologies

- React 19 with React Compiler (Babel preset)
- Vite 8 for development and production builds
- ESLint 10 with `@eslint/js`, `eslint-plugin-react-hooks` and `eslint-plugin-react-refresh`
- Plain CSS stylesheets co-located with pages

## Folder structure

```text
src/
├── main.jsx                React entry point
├── app/                    Route table, navigation, page shell and global styles
├── features/
│   ├── activity/           Reporter activity and report cards
│   ├── auth/               Sign-in, account email flows and staff unlock
│   ├── home/               Reporter dashboard
│   ├── report/             Lost-report page, wizard and step components
│   └── staff/              Desk and campus setup workspaces
│       ├── audit/          Audit history
│       ├── components/     Workspace forms, tables and controls
│       ├── desk/           Desk overview, queue, inventory and people
│       ├── records/        Record search, tables and detail
│       └── setup/          Reference data, accounts and settings
└── shared/
    ├── api/                HTTP client and API resource hook
    ├── session/            Session context and provider
    └── ui/                 Sitewide icons and logo
```

## Installation

Requires Node.js 22.12 or newer and npm. From `Frontend/`:

```bash
npm ci
```

## Development server

```bash
npm run dev
```

Or with an explicit host and port:

```bash
npm run dev -- --host localhost --port 5173 --strictPort
```

The dev server proxies `/api` to `http://127.0.0.1:3000`, so the backend must be running.

## Build

```bash
npm run build
```

To preview the production build (also proxies `/api`):

```bash
npm run preview -- --host localhost --port 4173 --strictPort
```

## Linting

```bash
npm run lint
```

## API communication

The HTTP client lives in [shared/api](src/shared/api/api.js).

- Requests use paths relative to `/api/v1` with `credentials: 'same-origin'`.
- The access token is held in memory and sent as `Authorization: Bearer …`; it is never stored in browser storage.
- Cookie-authenticated mutations send the `X-CSRF-Token` header read from the `__Host-clf_csrf` cookie.
- On reload, the session is restored with `POST /auth/refresh` followed by `GET /me`.
- Token refresh is single-flight and serialized across tabs with the Web Locks API; logout is broadcast across tabs with a `BroadcastChannel`.
- Human activity is reported with the `X-Human-Activity` header so idle reporter sessions expire correctly.
- In development, Vite proxies `/api` to the Express API on port 3000.

## Implemented pages

- **Home (`/home`)**: dashboard header, active-report count and recent lost reports for an active reporter account, plus navigation. Campus search and "Recently verified" are placeholders with unavailable states.
- **Sign in (`/sign-in`)**: email/password sign-in with "Keep me signed in", student/desk account-type copy, links to sign up, resend verification and forgot password.
- **Account forms**: sign up (`/sign-up`), verify email (`/verify-email` and resend variant), forgot password (`/forgot-password`) and reset password (`/reset-password`).
- **Report a lost item (`/report`)**: four-step wizard (report type, item details, when/where, review) for active reporter accounts. Loads `/reference`, submits `POST /lost-requests` with an idempotency key, and shows the returned reference.
- **My Activity (`/activity`)**: All activity / My reports / My claims tabs backed by `GET /me/lost-requests`, with pagination. The claims tab currently shows an unavailable message.
- **Staff session unlock**: when the API reports a locked staff session, the app shows the password unlock screen backed by `POST /auth/unlock`.

- **Staff workspace** (`/desk`, `/setup`) gives operators access to scoped queues, inventory, people and audit history. Superadmins can configure reference data, manage accounts and review campus records.

## Limitations and pending work

- Found-item reporting is not implemented in the frontend; the "I found an item" choice is shown as unavailable.
- No catalogue browsing, item detail or search integration; Home's search and recent finds are placeholders.
- No found-item history, editing or withdrawal screens in the frontend.
- Lost-report editing, closing, extending, reopening, photo uploads and match suggestions are not exposed in the frontend yet.
- Claims and claim management are not implemented in the frontend.
- Notifications/inbox and account profile management have no frontend screens.
- The background/design references in `ARCHITECTURE.md` describe the broader target; the pages above are what currently exist.
