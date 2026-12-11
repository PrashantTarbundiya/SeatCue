# 02 · Build roadmap

[Plan index](00-START-HERE.md) / [Next · API contract](03-api-contract.md)

Complete the milestones in order. For each feature, demonstrate a failing test, make it pass with the smallest change, and rerun after simplifying the code.

| Milestone | Start with a failing check | Implement | Exit evidence |
|---|---|---|---|
| M0 · Repository and database | Migration smoke test on an empty PostgreSQL database, P02 | Fresh Git repo, workspace setup, locked dependencies, local Postgres with a named volume, migration and CI entry points | A fresh checkout can install, migrate, connect and run the first test. P01-P04. |
| M1 · Accounts and permissions | A regular user cannot use an admin route and invalid credentials return 401, A02-A08 | Register and log in, hash passwords, issue and verify JWTs, seed admin, centralize auth errors | Integration tests cover token expiry, role enforcement and every protected route. |
| M2 · Catalogue | Create a duplicate event code and request events exactly at the cutoff, E02 and S01 | Create, list, search, update, delete and add seats through admin or signed-in routes as required | All filters and management actions work in PostgreSQL. Deletion with history is finished after M3. |
| M3 · Booking | Overbooking changes neither seats nor bookings, B04 | Implement the inventory transaction, price snapshot and private booking history | Valid and invalid quantities, cutoff, persisted receipt and user visibility verified. Add the reserved-event deletion and rescheduling tests once booking fixtures exist. |
| M4 · Cancellation and races | Two cancellations return inventory once, X02 | Owner-only cancellation, start cutoff and consistent row locks across mutations | Demonstrate price, inventory, race and rollback assertions against real PostgreSQL. C01-C07 and X01-X07. |
| M5 · Attendee SPA | An attendee can filter results, buy tickets and see the receipt, U01-U06 | React auth, route guards, dashboard, search form, quantity control, My Bookings and cancellation | Attendee completes the full flow on mobile and desktop. Empty, loading, error, expired and stale-stock states are exercised. |
| M6 · Admin SPA and review | Admin can edit inventory using the dedicated action, U08 | Admin catalogue forms, delete confirmations, validation and all admin feedback. Finish keyboard, mobile and API error review | Both roles succeed in the end-to-end smoke tests. U07-U12. |
| M7 · Evidence and hand-in | A clean checkout can reproduce the test report and demo | Run full CI, capture real screenshots, write README, include prompt exports and choose hand-in method | Release checklist D01-D07 passes. D08 applies only if deployed. |

## Build layout

| Path | Responsibility |
|---|---|
| `apps/api/src/` | Express composition, auth middleware, validation, feature services and PostgreSQL repositories. A route parses and responds, a service enforces policy, and repositories take the transaction client. |
| `apps/api/migrations/` | Versioned SQL migrations and indexes. Admin/demo provisioning lives in a separate script. |
| `apps/web/src/` | Application shell, auth, events, bookings, admin pages and shared accessible controls. |
| `tests/e2e/` | Playwright browser flows against the running app and a disposable database. |
| `docs/plans/` and `docs/screenshots/` | Plan files and final screenshots. |
| `reports/` and `prompts/` | Real test report and complete AI session exports or share links. |

## Local setup to implement

Use npm workspaces and commit the lockfile. Provide `.env.example` with placeholders for `DATABASE_URL`, `TEST_DATABASE_URL`, `JWT_SECRET`, issuer and audience, API port and local origin. Document how to start PostgreSQL using Docker Compose, wait for it, migrate the development and test databases, create the admin and optionally load a demo catalogue. Never seed a shared password in production. Use one documented root command to start each app and one command for each test layer. Add a simple README quick start after the commands have been verified on a clean checkout.

## Sequence risks

- Test cluster startup and migrations before working on forms.
- Use a named failing test for the last available ticket before building the booking dialog.
- Build the simplest successful browser journey before polishing. Add mobile and accessibility checks while fixing shared components.
- Keep optional live deployment behind the final local demo and submission checks.
