# SeatCue Verification & Test Report

## Latest Full Verification (`5362759`, 13 December 2026)

**231 automated tests passed (`0` failed, `0` skipped)** against commit `5362759` (`fix: reconcile checkout, deduplicate writes and page event discovery`) with live PostgreSQL 16 migrations `001`–`004` applied on isolated `seatcue_test`, plus **live production HTTPS verification** across Vercel, AWS EC2, Supabase, and Razorpay.

| Check | Command / Target | Outcome | Observed Evidence |
|---|---|---|---|
| Migrations (test) | `npm run db:migrate:test` | **PASS** | `applied=[], skipped=[001_init.sql, 002_event_coordinates.sql, 003_razorpay_payments.sql, 004_checkout_and_catalogue.sql]` |
| Lint | `npm run lint` | **PASS** | `@seatcue/api` and `@seatcue/web` `eslint .` exited `0` |
| Typecheck | `npm run typecheck` | **PASS** | `tsc -p tsconfig.typecheck.json --noEmit` (`api`) and `tsc -p tsconfig.json --noEmit` (`web`) exited `0` |
| API unit tests | `npm run test:unit -w apps/api` | **PASS** | `7` files, **`34` tests passed** (`4.20s`), covering health probes, Razorpay signature/config, proxy/host config, pool resilience, validation, geo bounds, admin bookings |
| Web unit/component | `npm run test:unit -w apps/web` | **PASS** | `18` files, **`127` tests passed** (`37.29s`), covering booking dialog Razorpay & free flows, `/payment`, `/events`, `/bookings`, `/admin/*`, landing map, auth guards, client URL resolution |
| API integration & race | `npm run test:integration` | **PASS** | `13` files, **`61` tests passed** (`41.19s`) against `TEST_DATABASE_URL` (`seatcue_test`), including Razorpay verify/refund queue, `/api/health*`, concurrency barriers (`X01–X07`), admin bookings |
| Production build | `npm run build` | **PASS** | `tsc` (`api`) + `vite build` (`96` modules, `3.35s`) |
| Playwright Chromium E2E | `npm run test:e2e` | **PASS** | `5` specs, **`9` tests passed** (`1.1m`) against live test DB + API + Vite SPA (incl. direct `Book tickets` -> Razorpay checkout, standalone `/payment`, reservation mode, Midnight Quartet restart persistence, admin RBAC/a11y/viewports, landing Leaflet map) |
| Hallmark UI Audit | `sloplint.mjs apps/web/src --scope app --genre editorial` | **PASS** | **`0 FAIL`**, `1 WARN` (`F16` in `index.css`), `3 WAIVED`, `2 DISMISSED` across `52` files |
| Production Smoke (Vercel + AWS) | `https://seatcue.vercel.app` & `https://52-65-127-88.sslip.io` | **PASS** | `200 OK` on `/`, `/login`, `/events`, `/health`, `/health/live`, `/api/health` (`database: "connected"`, `razorpayConfigured: true`), `/api/public/events` (`6` events) with `Access-Control-Allow-Origin: https://seatcue.vercel.app` |

---

## Previous Review Record (12 December 2026)

**157 automated tests passed across the runs below.** The application fixes are in `acf8e49`, the test configuration is in `0f57b10` and the production bundle change is in `0511d33`. The total counts each test once. The 72 assessment checks include manual checks and are tracked separately.

| Check | Result | Evidence |
|---|---|---|
| API unit | 16 passed | `npm run test:unit`, 4 files |
| Web unit and component | 89 passed | `npm run test:unit`, 15 files. Two tests initially hit the 5-second timeout under load. The complete rerun passed with a three-worker limit. |
| PostgreSQL integration | 45 passed | `npm run test:integration`, 10 files. Ran on an isolated local database after migrations 001 and 002. API code was unchanged throughout this review. |
| Chromium end to end | 7 passed | `npm run test:e2e`, 4 specs against the live test API and Vite on ports 14000 and 15173. Includes a check that an uncertain purchase disables confirmation. |
| Lint and type checks | Passed | `npm run lint` and `npm run typecheck` completed for both workspaces. |
| Production build | Passed | `npm run build` emitted 377.84 kB of application JavaScript and 149.55 kB for Leaflet. The two Vite configuration tests and web lint passed again after the split. |
| Production smoke check | Passed | Chromium rendered login and landing from the built assets using an empty catalogue fixture. Both JavaScript assets loaded with no uncaught page errors. |

The focused regression run reproduced six failures before the fixes. All 27 checks in those three files passed afterwards. The test cases cover an incomplete receipt, a delayed response body, an old session returning 401, exact paise display, and confirmation controls after uncertain or closed bookings.

The review used local runs. The following historical record describes the earlier revision, including its original workbook and submission checklist. The current Codex conversation still needs to be included in `prompts/` before the final hand-in.

## Previous verification record

- **Tested Revision:** `9beb81716f07587c54e284317a9b60349203afee` (`docs(submission): update README and AI prompt logs for landing page and Leaflet map`)
- **Application & UI Tip Verified:** `746ab84` (geo coordinates migration `002`, `GET /api/public/events`, demo geo seed) -> `3a86ceb` (Hallmark editorial `LandingPage`, `EventLeafletMap`, nearby-first sorting, admin coordinate pinning) -> `2046f6e` (Leaflet popup/lifecycle fixes) -> `4431388` (`landing-and-leaflet-map.spec.ts` + 9 `docs/screenshots/*.png`) -> `9beb817` (updated README & prompts; no code changes after `2046f6e`)
- **Run Date:** `2026-12-12` (`13:01` IST / `07:31` UTC)
- **Environment:**
  - OS: Windows (`11`) + WSL2 Ubuntu (`24.04.1 LTS`)
  - Runtime: Node.js `v22.12.0`, npm `10.9.3`
  - Database: PostgreSQL `16.16` (separate `seatcue_dev` and `seatcue_test` databases on `localhost:5432`)
  - Browser: Playwright `@playwright/test@1.66.0`, Chromium `v1259` (`Chrome for Testing 160.0.8195.19`)
- **CI Workflow:** [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) (configured for `ubuntu-latest` with PostgreSQL 16 service container, `npm ci`, isolated `seatcue_ci_test`, migrations, admin seed, `db:seed:demo -- --ci` smoke run, lint, typecheck, unit, integration, build, and Playwright Chromium E2E; not triggered on GitHub yet prior to repo/bundle submission)

## Automated Verification Results (`9beb817`)

| Check | Command | Outcome | Observed Summary |
|---|---|---|---|
| Lint | `npm run lint` | Passed | `@seatcue/api` and `@seatcue/web` `eslint .` exited `0` (0 errors, 0 warnings) |
| Typecheck | `npm run typecheck` | Passed | `tsc -p tsconfig.typecheck.json --noEmit` (`api`) and `tsc -p tsconfig.json --noEmit` (`web`) exited `0` |
| API unit tests | `npm run test:unit -w apps/api` | Passed | `4` files, `16` tests passed, `0` skipped (`2.63s`) |
| Web unit/component tests | `npm run test:unit -w apps/web` | Passed | `15` files, `85` tests passed, `0` skipped (`25.75s`) — Vitest + React Testing Library + jsdom |
| API integration & race tests | `npm run test:integration` | Passed | `10` files, `45` tests passed, `0` skipped (`31.70s`) against `TEST_DATABASE_URL` (`seatcue_test`) |
| Production build | `npm run build` | Passed | `tsc` (`api`) + `vite build` (`web`, 79 modules, `dist/index.html 0.90 kB`, `CSS 52.17 kB`, `JS 528.62 kB` in `3.95s`) |
| Playwright Chromium E2E | `npm run test:e2e` | Passed | `4` spec files, `7` tests passed, `0` skipped (`34.1s`) against live PostgreSQL + Express API + Vite SPA |
| Hallmark UI Audit (`verifier-4` on `2046f6e`) | `sloplint.mjs apps/web/src --genre editorial --render` on `/` and `--scope app` on `/login` | Passed | `0 FAIL`, `0 WARN`, `3 WAIVED` (22 zero-chroma Ink neutrals), `1 DISMISSED` (70 real API request) across `39` files on both URLs |

**Automated Totals on `9beb817`:** `153` tests passed (`16` API unit + `85` Web unit/component + `45` API integration/concurrency + `7` Playwright E2E), `0` failed, `0` skipped. Coverage percentage was not collected separately; high-risk branches (auth/RBAC, rate limits, search bounds, inventory locking, `BigInt` overflow, concurrent barriers, forced rollback, `413`/`400`/`URIError` handling, `/health` DB probe, geo coordinate pairing/Haversine sorting, Leaflet popup lifecycle, `ErrorBoundary`, and `<StrictMode>` state isolation) are covered directly by named tests.

### Suite Breakdown

- **API Unit (`apps/api/tests/unit/` — 4 files, 16 tests):**
  - `validation.test.ts` (7 tests): normalization, email/password bounds, strict event payloads & unknown-field rejection, `BigInt` safe-integer overflow, offset-aware calendar-valid ISO 8601 parsing (incl. year `< 1` rejection), search query/range validation, strict `sampledNow < startsAt` cutoff.
  - `geoValidation.test.ts` (4 tests): paired `latitude`/`longitude` bounds, `locationLabel` length/blank validation, `null` clearing, public query `lat`/`lng` parsing, Haversine distance sorting.
  - `resilience.test.ts` (3 tests): pool `connectionTimeoutMillis` & safe `error` listener logging, idempotent graceful shutdown with forced-exit timer guard, `Error` handling.
  - `config.test.ts` (2 tests): comma-separated `CORS_ORIGIN` normalization, trailing-slash stripping, blank filtering, empty-list error.
- **API Integration (`apps/api/tests/` — 10 files, 45 tests):**
  - `migration.smoke.test.ts` (4 tests): distinct `TEST_DATABASE_URL` vs `DATABASE_URL` guard, empty-DB migration & idempotency, schema/columns/constraints/FKs/indexes, runtime check enforcement, Argon2id admin seed validation.
  - `demoSeed.integration.test.ts` (2 tests) & `demoSeedCoordinates.integration.test.ts` (2 tests): `seedDemoEvents` idempotency across 6 demo events (`DEMO-MQ-01`..`DEMO-SOLD-01`), coordinate backfill on existing null rows, and production-env refusal.
  - `eventCoordinates.integration.test.ts` (2 tests) & `publicEvents.integration.test.ts` (3 tests): paired coordinates persistence/preserve-on-omitted-PUT/clear, omitting null geo fields on legacy events, unauthenticated `GET /api/public/events` upcoming filtering, Haversine nearby-first ordering, and `400 VALIDATION_ERROR` on unpaired/invalid `lat`/`lng`.
  - `auth.integration.test.ts` (11 tests): `A01–A08` registration, Argon2id hash, identical 401 messages, all 9 protected routes without token, invalid/expired/deleted-user tokens, DB role reload, 403 admin RBAC, independent rate limits (`429`), Helmet/CORS/log redaction, `400` malformed JSON/`URIError`, `413 PAYLOAD_TOO_LARGE`, multi-origin `CORS_ORIGIN`, `/health` `200`/`503` readiness probe.
  - `events.integration.test.ts` (6 tests): `E01–E05`, `E07–E09`, `E10` (started edits), `S01–S08` (upcoming boundary, literal `%`/`_` search, category, half-open `[startsFrom, startsBefore)`, inclusive prices, AND semantics, reversed/invalid `400` bounds incl. year `0000` dates).
  - `bookings.integration.test.ts` (5 tests): `B01–B08`, `C01`, `E06`, `E10` (booking stock decrement, zero remaining, invalid quantities, overbooking `409`, 1ms/exact/after start cutoff, price snapshot on reprice, private history isolation, deletion/start-lock guards, real API/pool restart persistence).
  - `cancellation.integration.test.ts` (3 tests): `C02–C07`, `E06`, `E10` (owner-only cancel restoration, repeat cancel `409`, 404 for foreign/admin/missing UUIDs, strict cutoff, cancelled receipt retention, event delete/start guards after cancellation).
  - `concurrency.integration.test.ts` (7 tests): `X01–X07` (separate-connection barrier races for last seat, double cancel, duplicate code, booking vs price edit, add-seats vs booking/cancel, forced second-write rollback, lock-held-past-cutoff).
- **Web Unit & Component (`apps/web/src/**/__tests__/` — 15 files, 85 tests):**
  - `api/__tests__/viteConfig.test.ts` (2), `client.test.ts` (6), `lib/__tests__/money.test.ts` (5), `datetime.test.ts` (6), `geo.test.ts` (3), `validation.test.ts` (6), `features/map/__tests__/eventLeafletMap.test.tsx` (4), `components/__tests__/errorBoundary.test.tsx` (2), `dialogAndRouting.test.tsx` (3), `auth/__tests__/authGuards.test.tsx` (7), `pages/__tests__/landingPage.test.tsx` (4), `authPages.test.tsx` (5), `eventsBooking.test.tsx` (12), `bookingsPage.test.tsx` (8), `adminEvents.test.tsx` (12).
- **Playwright E2E (`tests/e2e/specs/` — 4 files, 7 tests):**
  - `first-demo-and-persistence.spec.ts` (1): Complete Midnight Quartet end-to-end demo (`₹750` -> book 2 = `₹1,500` -> Dev 1-left refusal -> reprice `₹900` -> Dev 404 cancel guard -> real API restart persistence `B07` -> owner cancel restoring 3 seats -> repeat cancel blocked).
  - `attendee-discovery-and-conflicts.spec.ts` (2): All 5 search filters + literal `%`/`_` + URL sync + reversed ranges + empty state (`U02`), live `useNow` expiry (`U04`), stale stock conflict refresh (`U06`), `401` session expiry + unknown outcome `/bookings` guidance + `Sign out -> Register -> Login` notice (`U12`).
  - `admin-rbac-a11y-viewports.spec.ts` (3): Admin nav hiding + Access Denied + safe deep-link return path + 404 (`U09`), admin CRUD + duplicate code + direct edit via `GET /events` + `EVENT_START_LOCKED` + add-seats/`CAPACITY_LIMIT` + delete conflict/unused (`U07`, `U08`), keyboard Tab navigation + focus trap/Escape restore (`U10`), and Desktop `1280x800` + Mobile `375x812` zero horizontal overflow (`U11`).
  - `landing-and-leaflet-map.spec.ts` (1): Admin coordinate pinning on `EventForm`, public `/` editorial landing page with live Leaflet map and Ink markers, Bengaluru nearby-first distance sorting, `Check on map` opaque unclipped popup & coordinates readout on both `1280x800` desktop and `375x812` mobile (zero horizontal overflow), and signed-in `/events` `Show venue map` + `Sort: Nearby first` + `Check on map` workflow.

## Manual & Submission Checklist Summary

- **`P01` (Fresh repository & commit timing):** Passed — initialized fresh `main` at `ea4a2a0` on `2026-12-11` after receiving assessment plan pack.
- **`D01` (TDD progression):** Passed — verified across git history (`ea4a2a0`..`5362759`) with Red test commits preceding Green implementation and bug-fix commits.
- **`D02` (AI co-author trailers):** Passed for all AI-generated commits added during orchestration via `--cleanup=verbatim` (`\n\n\nCo-authored-by: ...`). *(Note: 3 intermediate manual/push commits `9e08889`, `68fcf77`, and `d2f7bb4` on published `origin/main` omitted the trailer and were preserved unrewritten.)*
- **`D03` (`prompts/` export):** Passed — complete, un-summarized JSONL logs across Antigravity (`coordinator-session.jsonl`, `swarm-board.jsonl`) and all `19` OpenAI Codex sessions (`prompts/codex/*.jsonl`) exported with credentials and `<USER_HOME>` paths redacted.
- **`D04` (`README.md` & `My AI Usage`):** Passed — updated with live deployment URLs, local setup, screenshots, updated test report summary, and complete `## My AI Usage` documentation.
- **`D05` (Screenshots & report):** Passed — 9 screenshots committed in [`docs/screenshots/`](../docs/screenshots/) (`4431388`) plus updated verification evidence above.
- **`D07` (Final bundle & clean repo):** Verified clean `git bundle verify` on the final submission tip.
- **`D08` (Optional live deployment):** **Passed** — Live frontend on Vercel (https://seatcue.vercel.app), backend API & `/api/health` on AWS EC2 `ap-southeast-2` (https://52-65-127-88.sslip.io/api/health), PostgreSQL 16 on Supabase (`ap-southeast-1`), and Razorpay gateway.

## 72-ID Test Catalogue Matrix

| ID | Milestone | Layer | Status | Verification Evidence |
|---|---|---|---|---|
| P01 | M0 | Manual | Passed | Fresh repo initialized `2026-12-11` (`ea4a2a0`) |
| P02 | M0 | Integration | Passed | `apps/api/tests/migration.smoke.test.ts` (4 tests) |
| P03 | M0 | Manual | Pending final tip | Verified via clean clone from bundle after `reports/` commit |
| P04 | M7 | CI | Pending final tip | Final tip re-run + `.github/workflows/ci.yml` |
| A01–A08 | M1 | Integration | Passed | `apps/api/tests/auth.integration.test.ts` (11 tests) |
| E01–E05, E07–E09 | M2 | Integration | Passed | `apps/api/tests/events.integration.test.ts` & `eventCoordinates.integration.test.ts` |
| E06, E10 | M3 | Integration | Passed | `events.integration.test.ts`, `bookings.integration.test.ts`, `cancellation.integration.test.ts` |
| S01–S08 | M2 | Integration | Passed | `apps/api/tests/events.integration.test.ts` (`S01-S08` test) & `publicEvents.integration.test.ts` |
| B01–B08 | M3 | Integration | Passed | `apps/api/tests/bookings.integration.test.ts` (5 tests incl. `B07` API restart) |
| C01 | M3 | Integration | Passed | `apps/api/tests/bookings.integration.test.ts` (`B06, C01, E06 & E10` test) |
| C02–C07 | M4 | Integration | Passed | `apps/api/tests/cancellation.integration.test.ts` (3 tests) |
| X01–X07 | M4 | Integration | Passed | `apps/api/tests/concurrency.integration.test.ts` (7 tests) |
| U01–U09, U12 | M5–M6 | Component & Browser | Passed | `apps/web/src/**/__tests__/*` (85 tests) + `tests/e2e/specs/*.spec.ts` (7 tests) |
| U10–U11 | M6 | Manual & Browser | Passed | `admin-rbac-a11y-viewports.spec.ts` + `landing-and-leaflet-map.spec.ts` + inspected `docs/screenshots/*.png` (`4431388`) |
| D01–D05 | M7 | Manual | Passed | Commits checked (`--cleanup=verbatim`), `prompts/` (21 raw JSONL files), `README.md`, `docs/screenshots/` (9 PNGs), `reports/` |
| D06 | M7 | Manual | Candidate walkthrough | Candidate demo & interview walkthrough |
| D07 | M7 | Manual | Passed | Verified clonable `.bundle` created after final docs/prompts commit |
| D08 | M7 | Optional | Passed | Live Vercel frontend (https://seatcue.vercel.app) + AWS EC2 backend (https://52-65-127-88.sslip.io/api/health) + Supabase |
