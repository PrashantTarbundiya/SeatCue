# 01 · Scope and decisions

[Plan index](00-START-HERE.md) / [Next · Build roadmap](02-build-roadmap.md)

## Product boundary

A signed-in attendee can find upcoming events, reserve a whole number of tickets, see what they paid and cancel their own booking before the start. An administrator maintains the catalogue and adds inventory. There are no assigned seat numbers. One booking covers one event and is cancelled in full.

## Trace the brief to evidence

IDs refer to the [catalogue](08-test-catalogue.md). Each row describes an outcome to demonstrate. The design choices in the next section make edge cases testable.

| Brief area | Acceptance condition | Planned evidence |
|---|---|---|
| Fresh work and workflow | Start after receipt, write original code, commit meaningful test-first changes and keep the AI evidence. | P01, D01-D03 |
| REST API and database | Use an allowed backend and a persistent database. Migrations work on a clean database and data survives restart. | P02-P04, B07 |
| Authentication | Register and log in. Enforce token checks on all nine protected routes. Only admins perform the four management actions. | A01-A08 |
| Event identity and management | Persist unique ID, unique code, name, venue, category, date/time, price and available seats. Admins can create, update, delete and add seats. | E01-E10, X03 |
| Upcoming events and search | Show all upcoming events, including sold-out ones. Filter by name, venue, category, date range and price range, alone or together. | S01-S08 |
| Booking | Accept positive whole quantities up to stock, reject late or invalid requests without changes, save the full booking and price snapshot. | B01-B08, X01, X04-X07 |
| History and cancellation | Only the owner sees their history and may cancel once before the start. Restore exactly the original quantity. | C01-C07, X02, X05-X07 |
| React SPA | Use HTML5, CSS3 and Tailwind. Supply forms, dashboard, all filters, quantity choice, availability states, My Bookings and every admin action. | U01-U12 |
| Quality | Keep responsibilities small, write meaningful tests first, review branches, run the app from a fresh checkout and produce a test report. | P03-P04, X01-X07, D01, D04-D06 |
| Hand-in | Publish a public GitHub link or deliver a verified Git bundle. Include README, real screenshots, test report, complete AI history and reflection. | D02-D08 |

## Proposed choices for this build

The brief permits several backend stacks and leaves the following policies open. Record changes here and update the contract and tests together.

| Decision | Proposed rule | Reason |
|---|---|---|
| Runtime | Node.js and TypeScript with Express, PostgreSQL and parameterized SQL through `pg`. React with TypeScript, Vite, HTML5, CSS3 and Tailwind. | One language across the app, with transactional SQL visible to reviewers. |
| Code identity | Trim and uppercase codes before writing. Compare canonical codes under a database unique constraint. Keep the generated ID stable through edits. | Spaces and case cannot create near-duplicates. Saving an event’s own code works. |
| Time | Store offset-aware instants, compare in UTC and display dates with an explicit local zone. A request is eligible only when `now < startsAt` after locking. | A tab left open and a request that waited on a lock must obey the same cutoff. |
| Currency | One currency, INR, with integer paise. Accept zero-price events. The server calculates and saves each total. | Avoid rounding and keep receipts stable after price edits. |
| Search | Combine active filters with AND. Match name and venue by literal, case-insensitive substring and category by case-insensitive equality. Price endpoints are inclusive. Use a half-open time interval. | A selected final calendar day is fully included without losing a fractional second. |
| Inventory | Permit zero initial seats. Allow positive additions before the start. Change stock through booking, cancellation or the add-seats action only. | A stale edit form cannot overwrite a sale. |
| Event edits | Create events in the future. Edit upcoming details and price. Once any booking exists, keep the start fixed. Reject changes to a started event. | Avoid silently changing a purchaser’s cancellation deadline. |
| Deletion | Hard-delete an unused event. If any booking references it, including a cancelled one, return a clear conflict. | Preserve the history required by My Bookings. |
| Session | Short-lived bearer token in application memory. Refresh requires a new login. Seed an admin outside public registration. | Keep the trust boundary simple and easy to explain. |
| Repeated requests | Separate intentional purchases are allowed. Disable double-submit in the UI and reconcile unknown results via My Bookings. | A lost response cannot safely be retried without a request key. |

## Keep the scope small

The only optional bonus named in the brief is a live deployment. Payments, seat maps, QR codes, email, waitlists, social login, recommendations and microservices can wait. If a production retry guarantee becomes important, introduce idempotency keys with a unique user/key pair and replay the original response. Keep that change separate from the base assessment.

## Risks worth testing early

- **Lost seats or negative stock.** Lock one event per transaction. Check the inventory equation after success, conflict and rollback.
- **Cross-user access.** Derive identity from the verified token. Try a different owner and an administrator against the same booking.
- **History rewritten by edits.** Reprice a booked event and read the saved total again.
- **Missing evidence.** Save exports and real Red-Green-Refactor commits as work happens. No final documentation pass can recreate them faithfully.

## Published limits and runtime defaults

Field length and numeric bounds are enforced identically by [`apps/api/src/domain/validation.ts`](../../apps/api/src/domain/validation.ts) and [`apps/web/src/lib/validation.ts`](../../apps/web/src/lib/validation.ts):

| Field | Rule and bounds |
|---|---|
| `email` | Trimmed, lowercased, `1..254` characters, pattern `/^[^\s@]+@(?:[^\s@.]+\.)+[^\s@.]+$/` |
| `password` | Non-blank (`trim().length > 0`), `8..128` characters on registration (max `128` on login), exact characters preserved for Argon2id |
| `event.code` | Trimmed, uppercased, `1..32` characters, unique constraint `events_code_unique` |
| `event.name` | Trimmed, `1..120` characters |
| `event.venue` | Trimmed, `1..160` characters |
| `event.category` | Exact `'concert' \| 'conference' \| 'sports' \| 'theatre' \| 'other'` on write; case-insensitive exact match on search |
| `event.ticketPriceMinor` | Safe integer `0..1,000,000,000` paise (`₹0.00` to `₹1,00,00,000.00`) |
| `event.capacity` | Safe integer `0..2,147,483,647` (PostgreSQL `integer`) |
| `booking.tickets`, `add-seats.seats` | Safe integer `1..2,147,483,647`; booking total checked via `BigInt` `<= Number.MAX_SAFE_INTEGER` (`400 VALIDATION_ERROR`); seat addition checked `capacity + seats <= 2,147,483,647` (`409 CAPACITY_LIMIT`) |
| Timestamps | Offset-aware ISO 8601 (`Z` or `±HH:MM`), calendar-validated and serialized in UTC (`.toISOString()`) |

API security and transport defaults ([`apps/api/src/config.ts`](../../apps/api/src/config.ts), [`apps/api/src/app.ts`](../../apps/api/src/app.ts), [`apps/api/src/middleware/errorHandler.ts`](../../apps/api/src/middleware/errorHandler.ts)):

- **JWT**: `HS256` pinned algorithm, `JWT_ISSUER` default `seatcue-api`, `JWT_AUDIENCE` default `seatcue-web`, `JWT_EXPIRES_IN_SECONDS` default `3600`. Protected routes reload `role` from PostgreSQL on every request (`401 INVALID_TOKEN` if user missing).
- **Rate limiting**: Independent `express-rate-limit` limiters on `POST /api/auth/register` and `POST /api/auth/login`, default `50` requests per `15` minutes (`900,000 ms`) window, returning `429 RATE_LIMITED`. Configurable via `RATE_LIMIT_REGISTER_*` / `RATE_LIMIT_LOGIN_*` env vars or `createApp(...)` options.
- **JSON body limit**: `express.json({ limit: '64kb' })`. Malformed JSON returns `400 VALIDATION_ERROR`; oversized bodies return `413 PAYLOAD_TOO_LARGE`.
- **Database startup**: See [`docs/database-setup.md`](../database-setup.md) for Docker Compose (`docker-compose.yml`) and WSL2 Ubuntu PostgreSQL 16 instructions (`seatcue_dev` and `seatcue_test`).
