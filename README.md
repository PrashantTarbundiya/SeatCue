# SeatCue | Event Ticket Booking System

**SeatCue** is a full-stack event ticket booking system built with strict test-driven development (TDD). Visitors land on a public editorial showcase at `/` with an interactive Leaflet venue map and nearby-first discovery (`Use my location` or quick city presets), then register or sign in to filter upcoming events across five dimensions, inspect venue pins on the map, book tickets cleanly through **Razorpay Checkout** (or instant free-ticket confirmation), review their private booking history, and cancel confirmed bookings before an event begins. Administrators create, update, and delete unused events, pin optional venue coordinates on the map, add ticket inventory, monitor customer ticket purchases on `/admin/bookings`, and reconcile pending refunds.

## Live Deployment

| Tier | Platform | Live Endpoint |
|---|---|---|
| **Frontend SPA** | Vercel (`apps/web`) | https://seatcue.vercel.app |
| **Backend REST API** | AWS EC2 (`ap-southeast-2`, HTTPS via Caddy) | https://52-65-127-88.sslip.io |
| **Healthcheck API** | AWS EC2 (`GET /api/health`, `/health`, `/health/live`) | https://52-65-127-88.sslip.io/api/health |
| **Database** | Supabase PostgreSQL 16 (`ap-southeast-1`) | Session Pooler (port `5432`, TLS + RLS enabled) |

See [`docs/deployment.md`](docs/deployment.md) for deployment architecture and production environment details.

## Overview & Domain Invariants

- **Strict inventory invariant:** For every event, `capacity = seats_available + SUM(tickets WHERE status = 'confirmed')`. Cancelled bookings stay in history and contribute zero tickets.
- **Row-locked PostgreSQL transactions:** Every booking, cancellation, edit, delete, and seat-addition runs in a single checked-out `pg` client transaction (`BEGIN` -> `SELECT ... FOR UPDATE` on `events` first -> sample `clock_timestamp()` after lock acquisition -> validate `sampledNow < starts_at` -> mutate -> `COMMIT` / `ROLLBACK`).
- **Immutable booking receipts:** Bookings store `unit_price_minor` and `total_price_minor` in integer INR paise (computed via `BigInt` with safe-integer bounds checking), so subsequent event price updates never alter past receipts.
- **Normalized canonical identities:** Emails are trimmed and lowercased (`users_email_unique`); event codes are trimmed and uppercased (`events_code_unique`).
- **Location-aware discovery with preserved API ordering:** Migration `002_event_coordinates.sql` adds optional paired `latitude`/`longitude` and `location_label` columns on `events` (`events_coordinates_pair_check`, `events_location_label_nonblank`). Public `GET /api/public/events` supports optional paired `lat`/`lng` query params (`400 VALIDATION_ERROR` if invalid/unpaired) and sorts pinned nearby events first via Haversine `distanceKm` (2 decimals), followed by unpinned events, while protected `GET /api/events` and `GET /api/events/search` keep strict `(startsAt, id)` ordering per [`03-api-contract.md`](docs/plans/03-api-contract.md).
- **Two distinct roles:**
  - **Attendee (`user`):** Register, sign in, explore public `/` nearby map or signed-in `/events` five-filter catalogue (including sold-out events), inspect venue pins via `Check on map`, book tickets, view own confirmed/cancelled/past bookings (filterable by `All` / `Confirmed` / `Cancelled`), copy booking references, and cancel own confirmed bookings before start.
  - **Administrator (`admin`):** Seeded outside public registration via `npm run db:seed`; creates events, optionally pins venue coordinates on an interactive Leaflet picker (`mode="picker"` or city presets), edits upcoming event details (with a proactive start-lock advisory once tickets are booked), adds seats via dedicated `/api/events/:id/add-seats` action, and deletes unused events (`409 EVENT_HAS_BOOKINGS` if any confirmed or cancelled booking exists).

## Architecture

SeatCue uses npm workspaces (`seatcue-event-booking`):

| Path | Purpose |
|---|---|
| [`apps/api`](apps/api/package.json) | TypeScript + Express 4 + `pg` REST API exposing the 11 `/api` contract routes, public `GET /api/public/events` nearby-discovery & pagination route, `GET /api/admin/bookings` sales & refund-reconciliation routes, `/api/payments/razorpay/{config,order,verify}` + webhook signature routes, and unauthenticated readiness/liveness healthcheck routes (`GET /health`, `GET /api/health`, `GET /health/live`); SQL migrations (`001_init.sql` through `004_checkout_and_catalogue.sql`); Argon2id password hashing; HS256 JWT auth; `TRUST_PROXY` & `HOST` configuration; Docker packaging ([`Dockerfile`](apps/api/Dockerfile)) and AWS [`apprunner.yaml`](apprunner.yaml); and Vitest + PostgreSQL integration/concurrency tests. |
| [`apps/web`](apps/web/package.json) | React 19 + TypeScript + Vite + Tailwind CSS v4 SPA styled with the **Hallmark `Ink`** design system ([`index.css`](apps/web/src/index.css) OKLCH tokens & `@theme static`, [`ui.ts`](apps/web/src/components/ui.ts) shared component primitives, `Epilogue` + `IBM Plex Mono` fonts in [`index.html`](apps/web/index.html)), public [`LandingPage`](apps/web/src/pages/LandingPage.tsx) at `/`, [`EventLeafletMap`](apps/web/src/features/map/EventLeafletMap.tsx) (OpenStreetMap tiles, Ink SVG markers, nearby sorting, `Check on map`, admin coordinate picker), unified `Book tickets` -> Razorpay Checkout flow in [`BookingDialog`](apps/web/src/features/events/BookingDialog.tsx) & standalone [`PaymentPage`](apps/web/src/pages/PaymentPage.tsx) at `/payment`, [`AdminBookingsPage`](apps/web/src/pages/AdminBookingsPage.tsx) sales ledger & refund queue, Vercel SPA config ([`apps/web/vercel.json`](apps/web/vercel.json)), memory-only auth (`AuthContext`), route guards, and Vitest + React Testing Library suites. |
| [`tests/e2e`](tests/e2e/playwright.config.ts) | Playwright Chromium full-stack browser tests against real PostgreSQL (`TEST_DATABASE_URL`), live Express API, and live Vite SPA covering Midnight Quartet persistence, catalogue discovery & conflicts, admin RBAC/a11y/viewports, Landing + Leaflet map, and direct Razorpay checkout. |
| [`docs/plans`](docs/plans/00-START-HERE.md) | Scope, policy decisions, build roadmap, API contract, data integrity design, frontend plan, TDD/CI plan, submission rules, and 72-case test catalogue. |
| [`prompts`](prompts/README.md) | Complete redacted Antigravity coordinator/swarm logs and OpenAI Codex `JSONL` session exports. |
| [`reports`](reports/test-report.md) | Verified test report (`231` automated tests passing) and 72-row `SeatCue-Test-Tracker.xlsx` workbook. |

### Design System, Map, Security & Published Limits

- **UI design system (Hallmark `Ink`, Tailwind CSS v4):** Built around OKLCH tokens (`--color-paper`, `--color-paper-2`, `--color-ink`, `--color-muted`, `--color-rule`, `--color-accent`, `--color-focus`, semantic error/warning/success pairs) declared in [`apps/web/src/index.css`](apps/web/src/index.css) (`@theme static` + `@layer base`), shared class presets in [`apps/web/src/components/ui.ts`](apps/web/src/components/ui.ts), and `sloplint` verified (`0 FAIL` static across `52` source files).
- **Interactive Leaflet map (`leaflet@^1.9.4`):** Uses OpenStreetMap tiles and inline Ink SVG `L.divIcon` markers (no broken Leaflet PNG asset URLs in Vite bundles), user location pin + radius circle, instant opaque popups (`fadeAnimation: false`, `zoomAnimation: false`) triggered on `Check on map` with a fallback selected-venue coordinates readout, `Sort: Nearby first` toggle, and an interactive `mode="picker"` map inside `EventForm`.
- **Authentication & authorization:** Passwords are hashed with `argon2` (`argon2id`). JWTs are pinned to `HS256` with `JWT_ISSUER`, `JWT_AUDIENCE`, and `JWT_EXPIRES_IN_SECONDS` (`3600s` default). All 9 protected API routes reload the account `role` from PostgreSQL on every request. The React SPA stores the bearer token strictly in application memory (never `localStorage`, `sessionStorage`, or URLs); browser refresh requires a new login, and any protected `401` clears session state and redirects to `/login`.
- **Transport, resilience & abuse protection:** `helmet()`, normalized comma-separated `CORS_ORIGIN` (`http://localhost:5173,http://127.0.0.1:5173` default in `.env.example`), Vite `/api` dev/preview proxy (`apps/web/vite.config.ts`), independent `express-rate-limit` middleware on `POST /api/auth/register` and `POST /api/auth/login` (`429 RATE_LIMITED`), `express.json({ limit: '64kb' })` (`400 VALIDATION_ERROR` on malformed JSON, malformed URI params, and year `< 1` ISO dates; `413 PAYLOAD_TOO_LARGE` on oversized bodies), `pg` pool `connectionTimeoutMillis` + `error` listener, idempotent graceful shutdown, and safe `500 INTERNAL_ERROR` responses with a generated `requestId`.
- **Published field limits & policy choices:** Documented in [`docs/plans/01-scope-and-decisions.md`](docs/plans/01-scope-and-decisions.md) (`email`: 1..254, `password`: 8..128, `code`: 1..32, `name`: 1..120, `venue`: 1..160, `ticketPriceMinor`: 0..1,000,000,000 paise, `capacity`: 0..2,147,483,647, `tickets`/`seats`: 1..2,147,483,647, paired `latitude`: `-90..90`, `longitude`: `-180..180`, `locationLabel`: `1..160`).

## Local Setup & Verification

### Prerequisites

- **Node.js** `>= 22` (verified on `v22.12.0`)
- **npm** `>= 10` (verified on `10.9.3`)
- **PostgreSQL 16** running locally on port `5432` with two separate databases (`seatcue_dev` and `seatcue_test`)

### 1. Install dependencies and configure environment

```powershell
npm ci
Copy-Item .env.example .env
```

Edit `.env` to provide a non-placeholder `JWT_SECRET` (at least 32 characters) and `ADMIN_PASSWORD`. Keep `DATABASE_URL` (`seatcue_dev`) and `TEST_DATABASE_URL` (`seatcue_test`) pointing to **separate** databases; the migration runner and test suite explicitly reject matching or aliased URLs. `.env.example` configures `CORS_ORIGIN=http://localhost:5173,http://127.0.0.1:5173` so both `localhost` and `127.0.0.1` work directly (and `apps/web/vite.config.ts` also proxies `/api` when `VITE_API_URL=/api`).

### 2. Start PostgreSQL 16 (Docker Compose or WSL2 Ubuntu)

With Docker Desktop running:

```powershell
docker compose up -d
```

On Windows hosts without Docker Desktop administrative permissions, see [`docs/database-setup.md`](docs/database-setup.md) for the active WSL2 Ubuntu PostgreSQL 16 setup (`seatcue_dev` and `seatcue_test` on `localhost:5432`).

### 3. Run migrations, seed admin, and optionally load demo events

```powershell
npm run db:migrate
npm run db:migrate:test
npm run db:seed
npm run db:seed:demo   # Optional: idempotently seeds 6 geo-pinned upcoming demo events into seatcue_dev (no user passwords)
```

### 4. Start the API and Web apps

In two separate terminals:

```powershell
npm run dev:api   # Express API on http://localhost:4000 (health probe: GET /health -> SELECT 1)
npm run dev:web   # Vite React SPA on http://localhost:5173 (proxies /api -> VITE_API_PROXY_TARGET or localhost:4000)
```

### 5. Run all checks and test suites

```powershell
npm run lint
npm run typecheck
npm run test:unit
npm run test:integration
npm run build
npx playwright install chromium   # once per machine if browser binary is not installed
npm run test:e2e
```

> **Note for `npm run test:e2e`:** Run `npm run db:migrate:test` (and optionally `npm run build` so the E2E harness launches compiled `apps/api/dist/index.js`) before executing Playwright. The Playwright suite resets and seeds only `TEST_DATABASE_URL`, never `DATABASE_URL`.

If the development servers are already running, start the browser tests on two free local ports. The Playwright configuration reads these environment variables for the browser, Vite, the API and CORS. In PowerShell, use a dedicated terminal for the test run.

```powershell
$env:E2E_BASE_URL = 'http://localhost:15173'
$env:E2E_API_URL = 'http://localhost:14000/api'
npm run test:e2e
```

### If a booking request times out

Open **Check My Bookings** to see whether the server saved the purchase. The current dialog disables confirmation when the response is missing or unreadable. If a ticket quantity exceeds the remaining stock, the dialog refreshes the count and lets you adjust it.

## Production Deployment

For deploying SeatCue across **Vercel** (`apps/web`), **AWS** (App Runner / ECS Fargate / EC2 Docker for `apps/api`), and **Supabase** (PostgreSQL 16 IPv4 Session Pooler), see [`docs/deployment.md`](docs/deployment.md) and [`.env.production.example`](.env.production.example).

## Screenshots

All screenshots below were captured from the live Hallmark `Ink` SeatCue application running against PostgreSQL 16 via Playwright Chromium:

| Workflow | Screenshot |
|---|---|
| Public `/` landing page with editorial hero, nearby city sorting, and interactive Leaflet venue map (`1280x800`) | ![Landing page and interactive Leaflet venue map](docs/screenshots/landing-nearby-map.png) |
| Mobile `/` landing page and Leaflet popup (`375x812`) with zero horizontal overflow | ![Mobile landing page and venue map](docs/screenshots/mobile-landing-map.png) |
| Upcoming events catalogue, five URL-synced filters, nearby map strip, and sold-out card (`1280x800`) | ![Events discovery and filters](docs/screenshots/events-discovery.png) |
| Booking modal with whole-number quantity and live INR total estimate | ![Booking confirmation modal](docs/screenshots/booking-dialog.png) |
| Confirmed booking receipt showing UUID, `Copy reference`, and INR 1,500 snapshot for Midnight Quartet | ![Confirmed booking receipt](docs/screenshots/booking-receipt.png) |
| My Bookings history showing status filter pills, preserved `Booking reference`, `Copy reference`, and cancelled INR 1,500 receipt | ![My Bookings cancelled state](docs/screenshots/bookings-cancelled.png) |
| Admin create-event form with local date/time, INR price, capacity, and optional map coordinate picker | ![Admin create event form](docs/screenshots/admin-create-event.png) |
| Admin event management list with StrictMode-safe banner, Edit, Add seats, and Delete actions | ![Admin manage events list](docs/screenshots/admin-manage-events.png) |
| Mobile attendee view (`375x812`) with stacked filters and zero horizontal overflow | ![Mobile 375px events view](docs/screenshots/mobile-events.png) |

## My AI Usage

### Tools Used

- **OpenAI Codex** helped plan the kata and review the booking flow. It added regression tests, fixed receipt handling, session expiry and currency formatting, and verified the changes against a disposable PostgreSQL database and Chromium.
- **Google Antigravity** (`gemini-4-hydrogen-xhigh` across coordinated agent roles: `coordinator`, `infra`, `api`, `api-2`, `api-3`, `web`, `web-2`, `web-3`, `verifier`, `verifier-2`, `verifier-3`, `verifier-4`, `fixer`, `fixer-2`, `fixer-3`, `designer`, `auditor`, and `monitor`).
- **Hallmark (`nutlope/hallmark` v2.0.0)** design skill and automated `sloplint.mjs` / `theme.mjs` verification scripts installed globally (`~/.agents/skills/hallmark`).

### Specific Uses

1. **M0 Repository & Infrastructure (`infra`):** Scaffolded npm workspaces, Docker Compose + WSL2 PostgreSQL 16 fallback setup, GitHub Actions CI, and wrote the failing M0 migration smoke test followed by `001_init.sql`, `pool.ts`, `migrate.ts`, and `seedAdmin.ts`.
2. **M1–M4 Backend API (`api`):** Implemented domain validation, Argon2id + HS256 JWT auth, rate limiters, event CRUD + five-filter search, row-locked booking and owner-only cancellation transactions, and full Vitest + Supertest + multi-connection PostgreSQL concurrency tests (`A01–A08`, `E01–E10`, `S01–S08`, `B01–B08`, `C01–C07`, `X01–X07`) using Red -> Green TDD commits.
3. **M5–M6 React SPA (`web`):** Built the typed in-memory API client, route guards, guest/attendee/admin pages, exact BigInt INR-paise and local day-boundary utilities, focus-trapped accessible dialogs, and initial Vitest + React Testing Library unit/component suites (`U01–U12`).
4. **Independent Verification & Initial Fixes (`verifier`, `fixer`):** Audited every API/UI invariant, built the live Playwright E2E suite (`tests/e2e/specs/`), inspected desktop and mobile screenshots, and resolved all runtime/UX issues found in live testing.
5. **Hallmark UI Polish & Re-Verification (`designer`, `verifier-2`):** Applied the Hallmark `Ink` Tailwind CSS v4 design system across `apps/web` (`tokens.css` `@theme static` + `:root` OKLCH palette, `base.css` `layer(base)`, `index.css` `.sc-*` primitives, `Epilogue` + `IBM Plex Mono` fonts in `index.html`), removed literal colors, stock utility palette sprawl, and copy em-dashes, verified `sloplint --scope app --genre editorial --render --kept` (`0 FAIL`, `0 WARN`), and refreshed `docs/screenshots/`.
6. **Principal Audit, P0/P1/P2 Hardening & Regression Fixes (`auditor`, `api-2`, `web-2`, `verifier-3`, `fixer-2`):**
   - `auditor` performed a read-only engineering audit identifying pool/shutdown/health-probe resilience, `URIError`/year-`0000` edge cases, multi-origin `CORS_ORIGIN`, optional `db:seed:demo`, Vite `/api` proxy, React `ErrorBoundary`, `BookingsPage` cancelled booking reference visibility + status filter tabs + clipboard copy, receipt focus continuity, `Show characters` password toggles, validation focus management, and proactive edit start-lock advisories.
   - `api-2` and `web-2` implemented these via Red -> Green TDD commits without breaking API contracts or Hallmark `sloplint` rules (`0 FAIL`, `0 WARN`).
   - `verifier-3` caught a live E2E regression where React `<StrictMode>` double-invoked `AdminEventsPage` mount effects (`seq > 1`) and cleared the post-create success banner, plus invalid `<div>` wrapping inside a `<dl>` on `BookingsPage`. `fixer-2` resolved both via Red -> Green TDD (`b6f596e` -> `4d350aa`), and `verifier-3` confirmed all tests, `sloplint`, and refreshed screenshots (`e9eefd6`) passed with zero issues remaining.
7. **Hallmark Landing Page & Leaflet Geo Map (`api-3`, `web-3`, `verifier-4`, `fixer-3`):**
   - `api-3` added migration `002_event_coordinates.sql` (paired `latitude`/`longitude` and `location_label`), `GET /api/public/events` with Haversine nearby-first sorting, optional coordinate fields on event create/update (omitted when null to preserve existing API tests), and geo-pinned demo events (`bd70b23` -> `746ab84`).
   - `web-3` built the Hallmark editorial `LandingPage` at `/`, `EventLeafletMap` (`leaflet` + OpenStreetMap + Ink SVG `L.divIcon` markers + `mode="picker"`), geolocation/city nearby sorting, `Check on map` buttons on `/` and `/events`, and admin coordinate pinning (`1748093` -> `3a86ceb`, keeping existing `Layout` route labels intact per existing E2E selectors).
   - `verifier-4` authored `tests/e2e/specs/landing-and-leaflet-map.spec.ts` and caught two real Leaflet runtime/CSS issues in live Chromium: (a) `leaflet.css` `.leaflet-popup-content p { margin: 1.3em 0; }` overriding `.sc-map-popup-*` and `fadeAnimation`/`zoomAnimation` causing clipped translucent popups, and (b) `selectedEventId` inside marker-recreation `useEffect` leaving stale `.leaflet-popup` elements across selection/city resets. `fixer-3` resolved both via Red -> Green TDD (`280eda7` -> `2046f6e`), and `verifier-4` committed the passing E2E spec and refreshed desktop/mobile screenshots (`4431388`).
8. **Admin Ticket Sales, Razorpay Payment Gateway & Production Cloud Deployment (`api-4..api-6`, `web-4..web-7`, `fixer-4..fixer-6`, `verifier-5..verifier-11`, `OpenAI Codex`):**
   - Migrated runtime database target to **Supabase PostgreSQL 16** (`ap-southeast-1`) with Row-Level Security (`RLS`) enabled and anonymous/authenticated PostgREST table grants revoked across all tables (`001`–`004`).
   - Added `GET /api/admin/bookings` sales overview + `/admin/bookings` page (`web-4`) and Razorpay Orders + timing-safe HMAC-SHA256 verification (`/api/payments/razorpay/{config,order,verify}` + `003_razorpay_payments.sql`), unified `Book tickets` -> Razorpay Checkout directly in `BookingDialog` (`web-6`), and idempotent mutation receipts + webhook/refund reconciliation (`004_checkout_and_catalogue.sql`, `OpenAI Codex`).
   - Added multi-tier healthcheck endpoints (`/health`, `/health/live`, `/health/ready`, `/api/health`), `TRUST_PROXY` & optional `HOST` dual-stack server binding (`fixer-6`), `apps/api/Dockerfile`, `apprunner.yaml`, Vercel SPA configs (`vercel.json`, `apps/web/vercel.json`), and [`docs/deployment.md`](docs/deployment.md), then deployed and verified live across **Vercel** (https://seatcue.vercel.app) and **AWS EC2** (https://52-65-127-88.sslip.io).
9. **M7 Hand-in & Packaging (`infra`, `coordinator`):** Exported full redacted Antigravity (`coordinator-session.jsonl`, `swarm-board.jsonl`) and all `19` OpenAI Codex `JSONL` sessions to [`prompts/`](prompts/README.md), updated [`reports/test-report.md`](reports/test-report.md), and generated a verified submission Git bundle.

### What We Reviewed, Caught & Changed

- **Git co-author spacing:** Early verification caught that Git's default `--cleanup=strip` collapses consecutive blank lines, turning `\n\n\nCo-authored-by:` into a single blank line. We amended the initial commit and enforced `--cleanup=verbatim` across every commit in the repository.
- **WSL2 PostgreSQL persistence:** Because Docker Desktop could not start without elevated privileges on this Windows host, we fell back to WSL2 Ubuntu PostgreSQL 16 and caught that Windows auto-stops idle WSL2 distros shortly after short `wsl.exe` commands exit; we added a keepalive pattern and documented it in [`docs/database-setup.md`](docs/database-setup.md).
- **Live Playwright & code-audit defects fixed:**
  1. Moved `setCachedEvents` / `setCachedBookings` out of `setEvents` / `setBookings` updater callbacks in `EventsPage`, `BookingsPage`, and `AdminEventsPage` to eliminate React's `Cannot update a component (AuthProvider) while rendering a different component` error.
  2. Updated `<GuestOnly>` to honor safe internal `location.state.from` return paths while suppressing return-path capture on manual sign-out so a subsequent user does not inherit the previous user's route.
  3. Cleared stale `sessionNotice` during `Register -> Login` handoff so the account-created banner is not overwritten by `"You have been signed out."`.
  4. Snapshotted the event summary in `BookingDialog` / `EventsPage` so a confirmed receipt remains readable even if a post-booking refresh removes the event from upcoming/filtered results, and moved focus to `Done` when the receipt opens.
  5. Preserved sub-minute `startsAt` instants when admins edit price without changing date/time (`EVENT_START_LOCKED` parity), aligned web `EMAIL_PATTERN` with the API, and added `validity.badInput` handling on `capacity`.
  6. Added explicit `413 PAYLOAD_TOO_LARGE` and `URIError` `400 VALIDATION_ERROR` handling in `apps/api/src/middleware/errorHandler.ts`, rejected year `< 1` ISO timestamps (`parseOffsetIsoDateTime`), added `SELECT 1` readiness probing to `GET /health` (`200`/`503`), added `pool.on('error')` + graceful shutdown guards, normalized multi-origin `CORS_ORIGIN`, bound Vite `host: true` + `/api` proxy, and added `E2E_BASE_URL` / `E2E_API_URL` + `db:seed:demo` smoke checks to `.github/workflows/ci.yml`.
  7. Caught and fixed `<StrictMode>` double-effect `statusNotice` wiping in `AdminEventsPage` (`b6f596e` -> `4d350aa`) and `<dl>` markup validity in `BookingsPage`.
  8. Fixed Leaflet popup CSS specificity (`leaflet.css` `.leaflet-popup-content p`), `fadeAnimation: false` / `zoomAnimation: false` opacity/pan timing, in-place `marker.setIcon(...)` updates without clearing layers on selection, and selection reset on city/location changes (`280eda7` -> `2046f6e`).
- **Hallmark `sloplint` findings resolved:** Live render + static auditing against `/login` initially flagged `3 FAIL` (`40` low-contrast input border `1.49:1`, `48` hardcoded `bg-[#f7f5f0]`, `67` uppercase 14px input), `1 REFLEX` (`26b` missing `:active`), and `22 WARN` (`70`, `74`, `F2`). Consolidating into `tokens.css`, `base.css`, and `.sc-*` / `.sc-leaflet-map` rules kept both `/` and `/login` at `0 FAIL, 0 WARN, 3 WAIVED, 1 DISMISSED` across 39 files while preserving `15/15` fields, `50/50` handlers, `4/4` test hooks, and 100% passing unit/integration/E2E suites.

### Reflection

AI-assisted multi-agent execution accelerated Red-Green-Refactor test authoring, principal engineering audits, Leaflet/PostgreSQL geo integration, and exhaustive concurrency/edge-case coverage, while separating independent verifiers (`verifier`, `verifier-2`, `verifier-3`, `verifier-4`) and running live Playwright + `sloplint --render` caught subtle issues mocked unit tests missed (such as `<StrictMode>` mount effects clearing notices, Leaflet's stylesheet specificity inflating popups, stale `.leaflet-popup` fade layers, render-phase `AuthProvider` state updates, and contrast defects). Reviewing live browser runs, real PostgreSQL race barriers, rendered desktop/mobile screenshots, and raw git commit metadata remained essential to proving correctness.

The review exposed a gap in the previous network failure tests. They checked the warning text while the purchase button was still active. The new checks also verify that a second click cannot send another request from that dialog.

See the [AI session records](prompts/README.md) for the complete Antigravity and OpenAI Codex JSONL exports.

## Test Report & CI

- **Latest Verified Automated Suite (`5362759`):** `231` automated tests passed (`34` API unit across `7` files, `127` Web unit/component across `18` files, `61` PostgreSQL integration/race tests across `13` files, and `9` Playwright Chromium E2E tests across `5` specs; `0` failed, `0` skipped), plus `npm run lint`, `npm run typecheck`, `npm run build`, and static Hallmark `sloplint` (`0 FAIL`).
- Detailed verified test report: [`reports/test-report.md`](reports/test-report.md)
- 72-case test tracker workbook: [`reports/SeatCue-Test-Tracker.xlsx`](reports/SeatCue-Test-Tracker.xlsx)
- GitHub Actions CI workflow: [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
