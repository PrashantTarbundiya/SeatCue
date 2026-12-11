# SeatCue | Event Ticket Booking System

**SeatCue** is a full-stack event ticket booking system built with strict test-driven development (TDD). Attendees register, sign in, search upcoming events across five filter dimensions, reserve whole numbers of tickets at locked point-in-time prices, review their private booking history, and cancel confirmed bookings before an event begins. Administrators create, update, and delete unused events and add ticket inventory.

## Overview & Domain Invariants

- **Strict inventory invariant:** For every event, `capacity = seats_available + SUM(tickets WHERE status = 'confirmed')`. Cancelled bookings stay in history and contribute zero tickets.
- **Row-locked PostgreSQL transactions:** Every booking, cancellation, edit, delete, and seat-addition runs in a single checked-out `pg` client transaction (`BEGIN` -> `SELECT ... FOR UPDATE` on `events` first -> sample `clock_timestamp()` after lock acquisition -> validate `sampledNow < starts_at` -> mutate -> `COMMIT` / `ROLLBACK`).
- **Immutable booking receipts:** Bookings store `unit_price_minor` and `total_price_minor` in integer INR paise (computed via `BigInt` with safe-integer bounds checking), so subsequent event price updates never alter past receipts.
- **Normalized canonical identities:** Emails are trimmed and lowercased (`users_email_unique`); event codes are trimmed and uppercased (`events_code_unique`).
- **Two distinct roles:**
  - **Attendee (`user`):** Register, sign in, browse and search upcoming events (including sold-out events), book tickets, view own confirmed/cancelled/past bookings, and cancel own confirmed bookings before start.
  - **Administrator (`admin`):** Seeded outside public registration via `npm run db:seed`; creates events, edits upcoming event details (start time locks once any booking exists), adds seats via dedicated `/api/events/:id/add-seats` action, and deletes unused events (`409 EVENT_HAS_BOOKINGS` if any confirmed or cancelled booking exists).

## Architecture

SeatCue uses npm workspaces (`seatcue-event-booking`):

| Path | Purpose |
|---|---|
| [`apps/api`](apps/api/package.json) | TypeScript + Express 4 + `pg` REST API exposing 11 `/api` routes plus `GET /health`, SQL migrations (`apps/api/migrations/`), Argon2id password hashing, HS256 JWT auth, Zod/domain validation, and unit + PostgreSQL integration/race tests. |
| [`apps/web`](apps/web/package.json) | React 19 + TypeScript + Vite + Tailwind CSS v4 SPA with memory-only bearer auth (`AuthContext`), route guards, URL-synced five-filter catalogue, accessible focus-trapped dialogs, `Intl.NumberFormat('en-IN')` currency formatting, and Vitest + React Testing Library suites. |
| [`tests/e2e`](tests/e2e/playwright.config.ts) | Playwright Chromium full-stack browser tests against real PostgreSQL (`TEST_DATABASE_URL`), live Express API, and live Vite SPA covering the Midnight Quartet demo, API restart persistence, `U01–U12`, keyboard a11y, and desktop/mobile viewports. |
| [`docs/plans`](docs/plans/00-START-HERE.md) | Scope, policy decisions, build roadmap, API contract, data integrity design, frontend plan, TDD/CI plan, submission rules, and 72-case test catalogue. |
| [`prompts`](prompts/README.md) | Complete redacted AI coordinator and swarm board session logs (`JSONL`). |
| [`reports`](reports/test-report.md) | Verified test report and populated 72-row `SeatCue-Test-Tracker.xlsx` evidence workbook. |

### Security & Published Limits

- **Authentication & authorization:** Passwords are hashed with `argon2` (`argon2id`). JWTs are pinned to `HS256` with `JWT_ISSUER`, `JWT_AUDIENCE`, and `JWT_EXPIRES_IN_SECONDS` (`3600s` default). Protected routes reload the account `role` from PostgreSQL on every request. The React SPA stores the bearer token strictly in application memory (never `localStorage`, `sessionStorage`, or URLs); browser refresh requires a new login, and any protected `401` clears session state and redirects to `/login`.
- **Transport & abuse protection:** `helmet()`, strict `CORS_ORIGIN`, independent `express-rate-limit` middleware on `POST /api/auth/register` and `POST /api/auth/login` (`429 RATE_LIMITED`), `express.json({ limit: '64kb' })` (`400 VALIDATION_ERROR` on malformed JSON, `413 PAYLOAD_TOO_LARGE` on oversized bodies), and safe `500 INTERNAL_ERROR` responses with a generated `requestId`.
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

Edit `.env` to provide a non-placeholder `JWT_SECRET` (at least 32 characters) and `ADMIN_PASSWORD`. Keep `DATABASE_URL` (`seatcue_dev`) and `TEST_DATABASE_URL` (`seatcue_test`) pointing to **separate** databases; the migration runner and test suite explicitly reject matching or aliased URLs.

### 2. Start PostgreSQL 16 (Docker Compose or WSL2 Ubuntu)

With Docker Desktop running:

```powershell
docker compose up -d
```

On Windows hosts without Docker Desktop administrative permissions, see [`docs/database-setup.md`](docs/database-setup.md) for the active WSL2 Ubuntu PostgreSQL 16 setup (`seatcue_dev` and `seatcue_test` on `localhost:5432`).

### 3. Run migrations and seed the administrator

```powershell
npm run db:migrate
npm run db:migrate:test
npm run db:seed
```

### 4. Start the API and Web apps

In two separate terminals:

```powershell
npm run dev:api   # Express API on http://localhost:4000 (health: GET /health)
npm run dev:web   # Vite React SPA on http://localhost:5173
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

All screenshots below were captured from the live SeatCue application running against PostgreSQL 16 via Playwright Chromium:

| Workflow | Screenshot |
|---|---|
| Upcoming events catalogue, five URL-synced filters, and sold-out card (Desktop `1280x800`) | ![Events discovery and filters](docs/screenshots/events-discovery.png) |
| Booking modal with whole-number quantity and live INR total estimate | ![Booking confirmation modal](docs/screenshots/booking-dialog.png) |
| Confirmed booking receipt showing INR 1,500 snapshot for Midnight Quartet | ![Confirmed booking receipt](docs/screenshots/booking-receipt.png) |
| My Bookings history showing cancelled INR 1,500 receipt after inventory restoration | ![My Bookings cancelled state](docs/screenshots/bookings-cancelled.png) |
| Admin create-event form with local date/time, INR price, and starting capacity | ![Admin create event form](docs/screenshots/admin-create-event.png) |
| Admin event management list with Edit, Add seats, and Delete actions | ![Admin manage events list](docs/screenshots/admin-manage-events.png) |
| Mobile attendee view (`375x812`) with stacked filters and zero horizontal overflow | ![Mobile 375px events view](docs/screenshots/mobile-events.png) |

## My AI Usage

### Tools Used

- **Google Antigravity** (`gemini-4-hydrogen-xhigh` across coordinated agent roles: `coordinator`, `infra`, `api`, `web`, `verifier`, `fixer`, and `monitor`).

### Specific Uses

1. **M0 Repository & Infrastructure (`infra`):** Scaffolded npm workspaces, Docker Compose + WSL2 PostgreSQL 16 fallback setup, GitHub Actions CI, and wrote the failing M0 migration smoke test followed by `001_init.sql`, `pool.ts`, `migrate.ts`, and `seedAdmin.ts`.
2. **M1–M4 Backend API (`api`):** Implemented domain validation, Argon2id + HS256 JWT auth, rate limiters, event CRUD + five-filter search, row-locked booking and owner-only cancellation transactions, and full Vitest + Supertest + multi-connection PostgreSQL concurrency tests (`A01–A08`, `E01–E10`, `S01–S08`, `B01–B08`, `C01–C07`, `X01–X07`) using Red -> Green TDD commits.
3. **M5–M6 React SPA (`web`):** Built the typed in-memory API client, route guards, guest/attendee/admin pages, exact BigInt INR-paise and local day-boundary utilities, focus-trapped accessible dialogs, and 52 Vitest + React Testing Library unit/component tests (`U01–U12`).
4. **Independent Verification, Bug Fixes & M7 Hand-in (`verifier`, `fixer`, `infra`):** Audited every API/UI invariant, built the live Playwright E2E suite (`tests/e2e/specs/`), inspected desktop and mobile screenshots, resolved all runtime/UX issues found in live testing, exported redacted session logs to [`prompts/`](prompts/README.md), and produced [`reports/test-report.md`](reports/test-report.md).

### What We Reviewed, Caught & Changed

- **Git co-author spacing:** Early verification caught that Git's default `--cleanup=strip` collapses consecutive blank lines, turning `\n\n\nCo-authored-by:` into a single blank line. We amended the initial commit and enforced `--cleanup=verbatim` across every commit in the repository.
- **WSL2 PostgreSQL persistence:** Because Docker Desktop could not start without elevated privileges on this Windows host, we fell back to WSL2 Ubuntu PostgreSQL 16 and caught that Windows auto-stops idle WSL2 distros shortly after short `wsl.exe` commands exit; we added a keepalive pattern and documented it in [`docs/database-setup.md`](docs/database-setup.md).
- **Live Playwright & code-audit defects fixed before hand-in:**
  1. Moved `setCachedEvents` / `setCachedBookings` out of `setEvents` / `setBookings` updater callbacks in `EventsPage`, `BookingsPage`, and `AdminEventsPage` to eliminate React's `Cannot update a component (AuthProvider) while rendering a different component` error.
  2. Updated `<GuestOnly>` to honor safe internal `location.state.from` return paths while suppressing return-path capture on manual sign-out so a subsequent user does not inherit the previous user's route.
  3. Cleared stale `sessionNotice` during `Register -> Login` handoff so the account-created banner is not overwritten by `"You have been signed out."`.
  4. Snapshotted the event summary in `BookingDialog` / `EventsPage` so a confirmed receipt remains readable even if a post-booking refresh removes the event from upcoming/filtered results.
  5. Preserved sub-minute `startsAt` instants when admins edit price without changing date/time (`EVENT_START_LOCKED` parity), aligned web `EMAIL_PATTERN` with the API, and added `validity.badInput` handling on `capacity`.
  6. Added explicit `413 PAYLOAD_TOO_LARGE` JSON error handling in `apps/api/src/middleware/errorHandler.ts`, bound Vite `host: true` for Node 22 IPv4/IPv6 compatibility, and added `E2E_BASE_URL` / `E2E_API_URL` to `.github/workflows/ci.yml`.

### Reflection

AI-assisted multi-agent execution accelerated Red-Green-Refactor test authoring and exhaustive concurrency/edge-case coverage, while separating an independent `verifier` from the `api`/`web` authors caught subtle cross-component React runtime warnings, routing edge cases, and Windows host binding quirks that unit tests with mocked fetch had missed. Reviewing live browser runs, real PostgreSQL race barriers, and raw git commit metadata remained essential to proving correctness.

Complete session exports are preserved in [`prompts/`](prompts/README.md) ([`coordinator-session.jsonl`](prompts/coordinator-session.jsonl) and [`swarm-board.jsonl`](prompts/swarm-board.jsonl)).

## Test Report & CI

- Latest verified test report: [`reports/test-report.md`](reports/test-report.md)
- 72-case test tracker workbook: [`reports/SeatCue-Test-Tracker.xlsx`](reports/SeatCue-Test-Tracker.xlsx)
- GitHub Actions CI workflow: [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
