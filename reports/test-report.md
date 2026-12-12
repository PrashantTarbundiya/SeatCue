# SeatCue Verification & Test Report

- **Tested Revision:** `bd5aa3d2cd55173cf2b07e33b2cf47f16e2b2972` (`docs(submission): update README and AI prompt logs after audit hardening`)
- **Application & UI Tip Verified:** `6e764ef` (P0/P2 API/DB resilience & demo seed) -> `4d350aa` (P0/P1 Web SPA UX/proxy/a11y improvements & `<StrictMode>`/`<dl>` fixes) -> `e9eefd6` (refreshed screenshots) -> `bd5aa3d` (updated README & prompts; no code changes after `4d350aa`)
- **Run Date:** `2026-12-12` (`11:00` IST / `05:30` UTC)
- **Environment:**
  - OS: Windows (`11`) + WSL2 Ubuntu (`24.04.1 LTS`)
  - Runtime: Node.js `v22.12.0`, npm `10.9.3`
  - Database: PostgreSQL `16.16` (separate `seatcue_dev` and `seatcue_test` databases on `localhost:5432`)
  - Browser: Playwright `@playwright/test@1.66.0`, Chromium `v1259` (`Chrome for Testing 160.0.8195.19`)
- **CI Workflow:** [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) (configured for `ubuntu-latest` with PostgreSQL 16 service container, `npm ci`, isolated `seatcue_ci_test`, migrations, admin seed, `db:seed:demo -- --ci` smoke run, lint, typecheck, unit, integration, build, and Playwright Chromium E2E; not triggered on GitHub yet prior to repo/bundle submission)

## Automated Verification Results (`bd5aa3d`)

| Check | Command | Outcome | Observed Summary |
|---|---|---|---|
| Lint | `npm run lint` | Passed | `@seatcue/api` and `@seatcue/web` `eslint .` exited `0` (0 errors, 0 warnings) |
| Typecheck | `npm run typecheck` | Passed | `tsc -p tsconfig.typecheck.json --noEmit` (`api`) and `tsc -p tsconfig.json --noEmit` (`web`) exited `0` |
| API unit tests | `npm run test:unit -w apps/api` | Passed | `3` files, `12` tests passed, `0` skipped (`2.93s`) |
| Web unit/component tests | `npm run test:unit -w apps/web` | Passed | `12` files, `70` tests passed, `0` skipped (`14.07s`) — Vitest + React Testing Library + jsdom |
| API integration & race tests | `npm run test:integration` | Passed | `7` files, `38` tests passed, `0` skipped (`32.83s`) against `TEST_DATABASE_URL` (`seatcue_test`) |
| Production build | `npm run build` | Passed | `tsc` (`api`) + `vite build` (`web`, 70 modules, `dist/index.html 0.90 kB`, `CSS 29.18 kB`, `JS 345.83 kB` in `2.79s`) |
| Playwright Chromium E2E | `npm run test:e2e` | Passed | `3` spec files, `6` tests passed, `0` skipped (`39.4s`) against live PostgreSQL + Express API + Vite SPA |
| Hallmark UI Audit (`verifier-3` on `4d350aa`) | `sloplint.mjs apps/web/src --scope app --genre editorial --render --kept --url http://127.0.0.1:5173/login` | Passed | `0 FAIL`, `0 WARN`, `3 WAIVED` (22 zero-chroma Ink neutrals), `1 DISMISSED` (70 real API request) across `34` files; `15/15` fields, `50/50` handlers, `4/4` test hooks preserved |

**Automated Totals on `bd5aa3d`:** `126` tests passed (`12` API unit + `70` Web unit/component + `38` API integration/concurrency + `6` Playwright E2E), `0` failed, `0` skipped. Coverage percentage was not collected separately; high-risk branches (auth/RBAC, rate limits, search bounds, inventory locking, `BigInt` overflow, concurrent barriers, forced rollback, `413`/`400`/`URIError` handling, `/health` DB probe, `ErrorBoundary`, and `<StrictMode>` state isolation) are covered directly by named tests.

### Suite Breakdown

- **API Unit (`apps/api/tests/unit/` — 3 files, 12 tests):**
  - `validation.test.ts` (7 tests): normalization, email/password bounds, strict event payloads & unknown-field rejection, `BigInt` safe-integer overflow, offset-aware calendar-valid ISO 8601 parsing (incl. year `< 1` rejection), search query/range validation, strict `sampledNow < startsAt` cutoff.
  - `resilience.test.ts` (3 tests): pool `connectionTimeoutMillis` & safe `error` listener logging, idempotent graceful shutdown with forced-exit timer guard, `Error` handling.
  - `config.test.ts` (2 tests): comma-separated `CORS_ORIGIN` normalization, trailing-slash stripping, blank filtering, empty-list error.
- **API Integration (`apps/api/tests/` — 7 files, 38 tests):**
  - `migration.smoke.test.ts` (4 tests): distinct `TEST_DATABASE_URL` vs `DATABASE_URL` guard, empty-DB migration & idempotency, schema/columns/constraints/FKs/indexes, runtime check enforcement, Argon2id admin seed validation.
  - `demoSeed.integration.test.ts` (2 tests): `seedDemoEvents` idempotency across 6 demo events (`DEMO-MQ-01`..`DEMO-SOLD-01`) and production-env refusal.
  - `auth.integration.test.ts` (11 tests): `A01–A08` registration, Argon2id hash, identical 401 messages, all 9 protected routes without token, invalid/expired/deleted-user tokens, DB role reload, 403 admin RBAC, independent rate limits (`429`), Helmet/CORS/log redaction, `400` malformed JSON/`URIError`, `413 PAYLOAD_TOO_LARGE`, multi-origin `CORS_ORIGIN`, `/health` `200`/`503` readiness probe.
  - `events.integration.test.ts` (6 tests): `E01–E05`, `E07–E09`, `E10` (started edits), `S01–S08` (upcoming boundary, literal `%`/`_` search, category, half-open `[startsFrom, startsBefore)`, inclusive prices, AND semantics, reversed/invalid `400` bounds incl. year `0000` dates).
  - `bookings.integration.test.ts` (5 tests): `B01–B08`, `C01`, `E06`, `E10` (booking stock decrement, zero remaining, invalid quantities, overbooking `409`, 1ms/exact/after start cutoff, price snapshot on reprice, private history isolation, deletion/start-lock guards, real API/pool restart persistence).
  - `cancellation.integration.test.ts` (3 tests): `C02–C07`, `E06`, `E10` (owner-only cancel restoration, repeat cancel `409`, 404 for foreign/admin/missing UUIDs, strict cutoff, cancelled receipt retention, event delete/start guards after cancellation).
  - `concurrency.integration.test.ts` (7 tests): `X01–X07` (separate-connection barrier races for last seat, double cancel, duplicate code, booking vs price edit, add-seats vs booking/cancel, forced second-write rollback, lock-held-past-cutoff).
- **Web Unit & Component (`apps/web/src/**/__tests__/` — 12 files, 70 tests):**
  - `api/__tests__/viteConfig.test.ts` (2), `api/__tests__/client.test.ts` (5), `lib/__tests__/money.test.ts` (5), `datetime.test.ts` (6), `validation.test.ts` (5), `components/__tests__/errorBoundary.test.tsx` (2), `dialogAndRouting.test.tsx` (3), `auth/__tests__/authGuards.test.tsx` (7), `pages/__tests__/authPages.test.tsx` (5), `eventsBooking.test.tsx` (11), `bookingsPage.test.tsx` (8), `adminEvents.test.tsx` (11).
- **Playwright E2E (`tests/e2e/specs/` — 3 files, 6 tests):**
  - `first-demo-and-persistence.spec.ts` (1): Complete Midnight Quartet end-to-end demo (`₹750` -> book 2 = `₹1,500` -> Dev 1-left refusal -> reprice `₹900` -> Dev 404 cancel guard -> real API restart persistence `B07` -> owner cancel restoring 3 seats -> repeat cancel blocked).
  - `attendee-discovery-and-conflicts.spec.ts` (2): All 5 search filters + literal `%`/`_` + URL sync + reversed ranges + empty state (`U02`), live `useNow` expiry (`U04`), stale stock conflict refresh (`U06`), `401` session expiry + unknown outcome `/bookings` guidance + `Sign out -> Register -> Login` notice (`U12`).
  - `admin-rbac-a11y-viewports.spec.ts` (3): Admin nav hiding + Access Denied + safe deep-link return path + 404 (`U09`), admin CRUD + duplicate code + direct edit via `GET /events` + `EVENT_START_LOCKED` + add-seats/`CAPACITY_LIMIT` + delete conflict/unused (`U07`, `U08`), keyboard Tab navigation + focus trap/Escape restore (`U10`), and Desktop `1280x800` + Mobile `375x812` zero horizontal overflow (`U11`).

## Manual & Submission Checklist Summary

- **`P01` (Fresh repository & commit timing):** Passed — initialized fresh `main` at `ea4a2a0` on `2026-12-11` after receiving assessment plan pack.
- **`D01` (TDD progression):** Passed — verified across git history (`ea4a2a0`..`bd5aa3d`) with Red test commits preceding Green implementation and bug-fix commits.
- **`D02` (AI co-author trailers):** Passed — verified programmatically across all commits (`git log --pretty=%B`) with exact `\n\n\nCo-authored-by: Google Antigravity <antigravity@users.noreply.github.com>` trailer.
- **`D03` (`prompts/` export):** Passed — full 434-line coordinator transcript and 71-line swarm board exported as valid redacted JSONL under [`prompts/`](../prompts/README.md).
- **`D04` (`README.md` & `My AI Usage`):** Passed — authored with overview, Hallmark `Ink` design system details, audit hardening notes, verified setup/demo-seed commands, screenshots, and `## My AI Usage` reflection.
- **`D05` (Screenshots & report):** Passed — 7 refreshed screenshots committed in [`docs/screenshots/`](../docs/screenshots/) (`e9eefd6`) and this report + [`SeatCue-Test-Tracker.xlsx`](SeatCue-Test-Tracker.xlsx) recorded against `bd5aa3d`.
- **`U10` & `U11` (Accessibility & viewports):** Verified automatically in Playwright (`admin-rbac-a11y-viewports.spec.ts`) and visually inspected across desktop (`1280x800`) and mobile (`375x812`) screenshots (`e9eefd6`) with zero console/page errors and zero horizontal overflow (`scrollWidth <= innerWidth`).
- **`P03`, `P04`, `D07` (Final tip verification, bundle & clean clone):** Executed immediately after committing `reports/` on the final repository tip commit.
- **`D06` (Interview rehearsal):** Manual candidate walkthrough ahead of submission.
- **`D08` (Live deployment):** `N/A` — optional bonus deployment not attempted.

## 72-ID Test Catalogue Matrix

| ID | Milestone | Layer | Status | Verification Evidence |
|---|---|---|---|---|
| P01 | M0 | Manual | Passed | Fresh repo initialized `2026-12-11` (`ea4a2a0`) |
| P02 | M0 | Integration | Passed | `apps/api/tests/migration.smoke.test.ts` (4 tests) |
| P03 | M0 | Manual | Pending final tip | Verified via clean clone from bundle after `reports/` commit |
| P04 | M7 | CI | Pending final tip | Final tip re-run + `.github/workflows/ci.yml` |
| A01–A08 | M1 | Integration | Passed | `apps/api/tests/auth.integration.test.ts` (11 tests) |
| E01–E05, E07–E09 | M2 | Integration | Passed | `apps/api/tests/events.integration.test.ts` |
| E06, E10 | M3 | Integration | Passed | `events.integration.test.ts`, `bookings.integration.test.ts`, `cancellation.integration.test.ts` |
| S01–S08 | M2 | Integration | Passed | `apps/api/tests/events.integration.test.ts` (`S01-S08` test) |
| B01–B08 | M3 | Integration | Passed | `apps/api/tests/bookings.integration.test.ts` (5 tests incl. `B07` API restart) |
| C01 | M3 | Integration | Passed | `apps/api/tests/bookings.integration.test.ts` (`B06, C01, E06 & E10` test) |
| C02–C07 | M4 | Integration | Passed | `apps/api/tests/cancellation.integration.test.ts` (3 tests) |
| X01–X07 | M4 | Integration | Passed | `apps/api/tests/concurrency.integration.test.ts` (7 tests) |
| U01–U09, U12 | M5–M6 | Component & Browser | Passed | `apps/web/src/**/__tests__/*` (70 tests) + `tests/e2e/specs/*.spec.ts` (6 tests) |
| U10–U11 | M6 | Manual & Browser | Passed | `admin-rbac-a11y-viewports.spec.ts` + inspected `docs/screenshots/*.png` (`e9eefd6`) |
| D01–D05 | M7 | Manual | Passed | Commits checked (`--cleanup=verbatim`), `prompts/` (434+71 lines), `README.md`, `docs/screenshots/`, `reports/` |
| D06 | M7 | Manual | Pending | Candidate demo & interview walkthrough |
| D07 | M7 | Manual | Pending final tip | Verified clonable `.bundle` created after `reports/` commit |
| D08 | M7 | Optional | N/A | Optional live deployment not attempted |
