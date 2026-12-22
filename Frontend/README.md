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

- **Home and Browse** show reporter counts, recent finds, search and filters, item detail, sightings, and private claims.
- **Report and My Activity** cover lost and found records, private photo uploads, personal history, eligible changes, and claim withdrawal.
- **Matches and Notifications** show suggestions with reasons, dismissals, unread updates, and read controls.
- **Account entry** includes sign-in, sign-up, email verification and resend, password reset, and staff unlock.
- **Desk workspace** provides intake, drop-off verification, inventory and custody changes, lost reports filed on behalf, grouped claim review, pickup and receipt management, scoped records, audit, and exports.
- **Campus setup** covers desks and reference data, policies, account access and flags, campus records, and audit.

Run `node --test` in `Frontend/` for the frontend unit checks. The browser acceptance scenarios and staging checks are tracked in the [MVP implementation plan](../Backend/MVP-IMPLEMENTATION-PLAN.md).
