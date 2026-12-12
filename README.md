# SeatCue | Event Ticket Booking System

**SeatCue** is a full-stack event ticket booking system built with strict test-driven development (TDD). Attendees register, sign in, search upcoming events across five filter dimensions, reserve whole numbers of tickets at locked point-in-time prices, review their private booking history, and cancel confirmed bookings before an event begins. Administrators create, update, and delete unused events and add ticket inventory.

## Overview & Domain Invariants

- **Strict inventory invariant:** For every event, `capacity = seats_available + SUM(tickets WHERE status = 'confirmed')`. Cancelled bookings stay in history and contribute zero tickets.
- **Row-locked PostgreSQL transactions:** Every booking, cancellation, edit, delete, and seat-addition runs in a single checked-out `pg` client transaction (`BEGIN` -> `SELECT ... FOR UPDATE` on `events` first -> sample `clock_timestamp()` after lock acquisition -> validate `sampledNow < starts_at` -> mutate -> `COMMIT` / `ROLLBACK`).
- **Immutable booking receipts:** Bookings store `unit_price_minor` and `total_price_minor` in integer INR paise (computed via `BigInt` with safe-integer bounds checking), so subsequent event price updates never alter past receipts.
- **Normalized canonical identities:** Emails are trimmed and lowercased (`users_email_unique`); event codes are trimmed and uppercased (`events_code_unique`).
- **Two distinct roles:**
  - **Attendee (`user`):** Register, sign in, browse and search upcoming events (including sold-out events), book tickets, view own confirmed/cancelled/past bookings (filterable by `All` / `Confirmed` / `Cancelled`), copy booking references, and cancel own confirmed bookings before start.
  - **Administrator (`admin`):** Seeded outside public registration via `npm run db:seed`; creates events, edits upcoming event details (with a proactive start-lock advisory once tickets are booked), adds seats via dedicated `/api/events/:id/add-seats` action, and deletes unused events (`409 EVENT_HAS_BOOKINGS` if any confirmed or cancelled booking exists).

## Architecture

SeatCue uses npm workspaces (`seatcue-event-booking`):

| Path | Purpose |
|---|---|
| [`apps/api`](apps/api/package.json) | TypeScript + Express 4 + `pg` REST API exposing 11 `/api` routes plus a live PostgreSQL-backed `GET /health` readiness probe (`200 { ok: true }` / `503 { ok: false }`), SQL migrations (`apps/api/migrations/`), Argon2id password hashing, HS256 JWT auth, pool error/timeout & graceful shutdown guards, optional demo catalogue seeder (`seedDemo.ts`), Zod/domain validation, and unit + PostgreSQL integration/race tests. |
| [`apps/web`](apps/web/package.json) | React 19 + TypeScript + Vite + Tailwind CSS v4 SPA styled with the **Hallmark `Ink`** design system ([`tokens.css`](apps/web/src/tokens.css) `@theme static` OKLCH tokens, [`base.css`](apps/web/src/base.css) `layer(base)` rules, [`index.css`](apps/web/src/index.css) `.sc-*` primitives, `Epilogue` + `IBM Plex Mono` fonts in [`index.html`](apps/web/index.html)), Vite `/api` dev/preview proxy, `ErrorBoundary` crash recovery, memory-only bearer auth (`AuthContext`), route guards, URL-synced five-filter catalogue, accessible focus-trapped dialogs (moving focus to `Done` on booking confirmation), `BookingsPage` status filter tabs + preserved cancelled references + clipboard copy, `Show characters` password toggles, `Intl.NumberFormat('en-IN')` currency formatting, and Vitest + React Testing Library suites. |
| [`tests/e2e`](tests/e2e/playwright.config.ts) | Playwright Chromium full-stack browser tests against real PostgreSQL (`TEST_DATABASE_URL`), live Express API, and live Vite SPA covering the Midnight Quartet demo, API restart persistence, `U01–U12`, keyboard a11y, and desktop/mobile viewports. |
| [`docs/plans`](docs/plans/00-START-HERE.md) | Scope, policy decisions, build roadmap, API contract, data integrity design, frontend plan, TDD/CI plan, submission rules, and 72-case test catalogue. |
| [`prompts`](prompts/README.md) | Complete redacted AI coordinator and swarm board session logs (`JSONL`). |
| [`reports`](reports/test-report.md) | Verified test report and populated 72-row `SeatCue-Test-Tracker.xlsx` evidence workbook. |

### Design System, Security & Published Limits

- **UI design system (Hallmark `Ink`, Tailwind CSS v4):** Built around OKLCH tokens (`--color-paper`, `--color-paper-2`, `--color-ink`, `--color-muted`, `--color-rule`, `--color-accent`, `--color-focus`, semantic error/warning/success pairs) declared once in [`apps/web/src/tokens.css`](apps/web/src/tokens.css) (`@theme static` + `:root`), paired with [`apps/web/src/base.css`](apps/web/src/base.css) (`overflow-x: clip`, `prefers-reduced-motion`, tabular numerals, instant `:focus-visible` outlines) and [`apps/web/src/index.css`](apps/web/src/index.css) (`.sc-input`, `.sc-btn`, `.sc-card`, `.sc-well`, `.sc-tag`, `.sc-link`). Verified via Hallmark `sloplint --scope app --genre editorial --render --kept` (`0 FAIL`, `0 WARN`).
- **Authentication & authorization:** Passwords are hashed with `argon2` (`argon2id`). JWTs are pinned to `HS256` with `JWT_ISSUER`, `JWT_AUDIENCE`, and `JWT_EXPIRES_IN_SECONDS` (`3600s` default). Protected routes reload the account `role` from PostgreSQL on every request. The React SPA stores the bearer token strictly in application memory (never `localStorage`, `sessionStorage`, or URLs); browser refresh requires a new login, and any protected `401` clears session state and redirects to `/login`.
- **Transport, resilience & abuse protection:** `helmet()`, normalized comma-separated `CORS_ORIGIN` (`http://localhost:5173,http://127.0.0.1:5173` default in `.env.example`), Vite `/api` dev/preview proxy (`apps/web/vite.config.ts`), independent `express-rate-limit` middleware on `POST /api/auth/register` and `POST /api/auth/login` (`429 RATE_LIMITED`), `express.json({ limit: '64kb' })` (`400 VALIDATION_ERROR` on malformed JSON, malformed URI params, and year `< 1` ISO dates; `413 PAYLOAD_TOO_LARGE` on oversized bodies), `pg` pool `connectionTimeoutMillis` + `error` listener, idempotent graceful shutdown, and safe `500 INTERNAL_ERROR` responses with a generated `requestId`.
- **Published field limits & policy choices:** Documented in [`docs/plans/01-scope-and-decisions.md`](docs/plans/01-scope-and-decisions.md) (`email`: 1..254, `password`: 8..128, `code`: 1..32, `name`: 1..120, `venue`: 1..160, `ticketPriceMinor`: 0..1,000,000,000 paise, `capacity`: 0..2,147,483,647, `tickets`/`seats`: 1..2,147,483,647).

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
npm run db:seed:demo   # Optional: idempotently seeds 6 upcoming demo events into seatcue_dev (no user passwords)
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

## Screenshots

All screenshots below were captured from the live Hallmark `Ink` SeatCue application running against PostgreSQL 16 via Playwright Chromium:

| Workflow | Screenshot |
|---|---|
| Upcoming events catalogue, five URL-synced filters, and sold-out card (Desktop `1280x800`) | ![Events discovery and filters](docs/screenshots/events-discovery.png) |
| Booking modal with whole-number quantity and live INR total estimate | ![Booking confirmation modal](docs/screenshots/booking-dialog.png) |
| Confirmed booking receipt showing UUID, `Copy reference`, and INR 1,500 snapshot for Midnight Quartet | ![Confirmed booking receipt](docs/screenshots/booking-receipt.png) |
| My Bookings history showing status filter pills, preserved `Booking reference`, `Copy reference`, and cancelled INR 1,500 receipt | ![My Bookings cancelled state](docs/screenshots/bookings-cancelled.png) |
| Admin create-event form with local date/time, INR price, and starting capacity | ![Admin create event form](docs/screenshots/admin-create-event.png) |
| Admin event management list with StrictMode-safe banner, Edit, Add seats, and Delete actions | ![Admin manage events list](docs/screenshots/admin-manage-events.png) |
| Mobile attendee view (`375x812`) with stacked filters and zero horizontal overflow | ![Mobile 375px events view](docs/screenshots/mobile-events.png) |

## My AI Usage

### Tools Used

- **Google Antigravity** (`gemini-4-hydrogen-xhigh` across coordinated agent roles: `coordinator`, `infra`, `api`, `api-2`, `web`, `web-2`, `verifier`, `verifier-2`, `verifier-3`, `fixer`, `fixer-2`, `designer`, `auditor`, and `monitor`).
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
7. **M7 Hand-in & Packaging (`infra`):** Exported full redacted session logs to [`prompts/`](prompts/README.md), generated [`reports/test-report.md`](reports/test-report.md) and [`reports/SeatCue-Test-Tracker.xlsx`](reports/SeatCue-Test-Tracker.xlsx), and verified clean-clone reproducibility from `seatcue-event-booking.bundle`.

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
  7. Caught and fixed `<StrictMode>` double-effect `statusNotice` wiping in `AdminEventsPage` (`b6f596e` -> `4d350aa`, missed by unit tests mounted outside `<StrictMode>`) and `<dl>` markup validity in `BookingsPage`.
- **Hallmark `sloplint` findings resolved:** Live render + static auditing against `/login` initially flagged `3 FAIL` (`40` low-contrast input border `1.49:1`, `48` hardcoded `bg-[#f7f5f0]`, `67` uppercase 14px input), `1 REFLEX` (`26b` missing `:active`), and `22 WARN` (`70`, `74`, `F2`). Consolidating everything into `tokens.css`, `base.css`, and `.sc-*` classes resolved all `FAIL` and `WARN` findings (`0 FAIL, 0 WARN, 3 WAIVED, 1 DISMISSED` across 34 files while keeping `15/15` fields, `50/50` handlers, `4/4` test hooks, and 100% passing Web/E2E suites).

### Reflection

AI-assisted multi-agent execution accelerated Red-Green-Refactor test authoring, principal engineering audits, and exhaustive concurrency/edge-case coverage, while separating independent verifiers (`verifier`, `verifier-2`, `verifier-3`) and running live Playwright + `sloplint --render` caught subtle issues mocked unit tests missed (such as `<StrictMode>` mount effects clearing `AdminEventsPage` notices, render-phase `AuthProvider` state updates, routing leaks, and contrast defects). Reviewing live browser runs, real PostgreSQL race barriers, rendered screenshots, and raw git commit metadata remained essential to proving correctness.

Complete session exports are preserved in [`prompts/`](prompts/README.md) ([`coordinator-session.jsonl`](prompts/coordinator-session.jsonl) and [`swarm-board.jsonl`](prompts/swarm-board.jsonl)).

## Test Report & CI

- Latest verified test report: [`reports/test-report.md`](reports/test-report.md)
- 72-case test tracker workbook: [`reports/SeatCue-Test-Tracker.xlsx`](reports/SeatCue-Test-Tracker.xlsx)
- GitHub Actions CI workflow: [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
