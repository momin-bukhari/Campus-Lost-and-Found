# Foundry · Frontend

The React single-page frontend for Foundry (NUST Campus Lost & Found). It provides the public account screens and the reporter-facing lost-item flow. It talks to the Express API in `Backend/` and does not contain business logic of its own.

## Technologies

- React 19 with React Compiler (Babel preset)
- Vite 8 for development and production builds
- ESLint 10 with `@eslint/js`, `eslint-plugin-react-hooks` and `eslint-plugin-react-refresh`
- Plain CSS stylesheets co-located with pages

## Folder structure

```
Frontend/
├── index.html          # HTML entry point; mounts /src/main.jsx
├── vite.config.js      # React/Compiler plugins and /api proxy for dev and preview
├── eslint.config.js    # ESLint flat config
└── src/
    ├── main.jsx        # React root, wrapped in SessionProvider
    ├── App.jsx         # Route table, page shell, navigation and layout
    ├── navigation.js   # History-based client navigation for page links
    ├── api.js          # HTTP client for /api/v1, token refresh, CSRF, cross-tab logout
    ├── session.js      # Session context and useSession hook
    ├── SessionProvider.jsx # Session restore, sign in/out, idle activity, staff lock state
    ├── useApiResource.js   # Hook that fetches an API path for the signed-in user
    ├── Home.jsx        # Dashboard page
    ├── SignIn.jsx      # Sign-in page
    ├── AccountEmail.jsx # Sign-up, verification, resend and password reset forms
    ├── StaffUnlock.jsx # Password unlock screen for idle staff sessions
    ├── Report.jsx      # Four-step lost-item report wizard
    ├── Activity.jsx    # Personal activity/report list
    ├── ReportCard.jsx  # Card for a lost report
    ├── Icon.jsx        # Inline icon set
    ├── Logo.jsx        # Foundry logo
    └── *.css           # Page and shell styles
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

All API calls go through `src/api.js`:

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

## Limitations and pending work

- Found-item reporting is not implemented in the frontend; the "I found an item" choice is shown as unavailable.
- No catalogue browsing, item detail or search integration; Home's search and recent finds are placeholders.
- No found-item history, editing or withdrawal screens in the frontend.
- Lost-report editing, closing, extending, reopening, photo uploads and match suggestions are not exposed in the frontend yet.
- Claims and claim management are not implemented in the frontend.
- No desk operator, admin or superadmin screens exist in the frontend.
- Notifications/inbox and account profile management have no frontend screens.
- The background/design references in `ARCHITECTURE.md` describe the broader target; the pages above are what currently exist.
