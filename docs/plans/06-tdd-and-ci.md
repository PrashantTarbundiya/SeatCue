# 06 · TDD and CI

[Plan index](00-START-HERE.md) / [Next · Submission](07-submission.md)

## Test one behavior at a time

1. **Red.** Write the next assertion in terms of observable behavior. Run it and check the intended failure. Commit it clearly, for example `test(booking): reproduce last-seat race`.
2. **Green.** Make the smallest correct change and run the new test and related suite. Commit it, for example `feat(booking): serialize event inventory changes`.
3. **Refactor.** Simplify the code with behavior unchanged. Rerun the suite. Commit improvements when there is a meaningful refactor. Record AI attribution on every assisted commit.

Keep genuine Red commits reviewable in the delivered history. Make the submitted tip green. Preserve the individual commits when merging and avoid squashing the development history.

## Test at the right boundary

| Layer | Recommended tools | What to verify |
|---|---|---|
| Domain unit | Vitest | Time cutoffs with a controlled clock, whole-number checks, money and code normalization. |
| API integration | Vitest, Supertest and PostgreSQL | All 11 routes, responses, authorization, actual persisted rows and database constraints. Run migrations against a clean test DB. |
| Concurrent integration | PostgreSQL with separate clients and controlled coordination | Oversell, double cancel, code uniqueness, price/edit ordering, seat additions, rollback and a call waiting beyond the start time. |
| React component | Vitest and Testing Library | Accessible forms, filters, pending state, disabled actions, expired session and recoverable errors. |
| Browser and manual | Playwright plus keyboard and viewport review | Complete attendee and admin flows against a running API. Confirm accessibility and visual behavior on mobile and desktop. |

## Keep outcomes predictable

- Use a dedicated test database and reject configurations where it aliases the dev or production database. Use isolated fixtures per suite, or serialize integration files if they share cleanup. When required, isolate each CI run with its own schema or database.
- Give each test its own event, users and tokens. Use relative demo dates for screenshots. Use a controlled clock for business boundary tests, and explicit database/client coordination for race tests. Avoid relying on sleeps to make a race occur.
- Query the database after errors, races and rollbacks. Assert ticket totals, final inventory, booking count and status, and isolation between users.
- Review coverage with attention to high-risk branches and error paths. No numeric threshold appears in the brief. A percentage can supplement behavior evidence once the suite runs.

## CI and test report

On pushes and pull requests, use the repository’s pinned tool versions and lockfile. Start a healthy PostgreSQL service, migrate an isolated database, install dependencies, then run lint, type checks, unit, integration, browser and production build checks. Publish runner output and browser traces on failure. Keep production credentials out of test jobs. Fail the job if a required command fails.

Save a report from the revision being submitted. Include the Git commit SHA and run date, environment, test commands, results per suite, skipped tests and reasons, coverage output if collected, and a CI run link or saved output where available. Record manual checks separately. Use the [test catalogue](08-test-catalogue.md) and workbook as a checklist. A compliance review or test case changes to Passed only after evidence exists.
