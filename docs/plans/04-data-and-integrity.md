# 04 · Data and booking integrity

[Plan index](00-START-HERE.md) / [Next · Frontend](05-frontend.md)

## What must always be true

For each event, **capacity = available seats + tickets in confirmed bookings**. A cancelled booking stays in history and contributes zero tickets to that sum. Check the equation from a fresh database connection after successful requests, failed requests and competing writes.

| Action | Capacity | Available | Confirmed tickets | Receipt |
|---|---:|---:|---:|---|
| Create an event at ₹750 per ticket | 3 | 3 | 0 | None |
| Book two | 3 | 1 | 2 | ₹1,500 |
| Change the current price to ₹900 | 3 | 1 | 2 | Still ₹1,500 |
| Add five seats | 8 | 6 | 2 | Still ₹1,500 |
| Cancel once | 8 | 8 | 0 | Cancelled, original ₹1,500 retained |
| Attempt a second cancellation | 8 | 8 | 0 | Unchanged |

## PostgreSQL schema

Create versioned migrations in dependency order. Use UUID primary keys and require every field except `cancelled_at`. Map database names to the [JSON contract](03-api-contract.md) at the API boundary.

| Table | Columns and constraints |
|---|---|
| `users` | `id`, normalized unique `email`, `password_hash`, `role` limited to `user` or `admin` with default `user`. |
| `events` | `id`, unique `code` stored trimmed and uppercase, nonblank `name` and `venue`, allowed `category`, `starts_at timestamptz`, nonnegative `ticket_price_minor`, `capacity` and `seats_available`. Check availability never exceeds capacity. |
| `bookings` | `id`, `user_id` and `event_id` foreign keys with restricted deletion, positive `tickets`, nonnegative `unit_price_minor`, `total_price_minor`, `booked_at timestamptz`, `status` and nullable `cancelled_at timestamptz`. Require either confirmed with no cancellation time or cancelled with a cancellation time. |

Store counts as integers and money as bigint paise. Check `total_price_minor = unit_price_minor * tickets`. In TypeScript, validate safe integer inputs, multiply using `BigInt` and verify the result fits the safe JSON integer range before converting to a number. Check capacity growth before either count changes. Keep a distinct constraint name for each unique key so a collision maps to the correct API error.

Index events by `(starts_at, id)`, bookings by `(user_id, booked_at DESC, id DESC)` and bookings by `event_id` for history checks. Use bound SQL parameters. For literal substring search, use `strpos(lower(name), lower($1)) > 0` and the equivalent for venue. Scope history to the authenticated user and join event details while reading both prices from the booking.

## One transaction per change

Use a checked-out `pg` client for the full transaction at PostgreSQL’s default Read Committed isolation. Start with `BEGIN`, commit before sending success, roll back on any failure and release the client in `finally`. Pass that client to each repository method. Separate pool queries may run on different connections. [node-postgres transactions](https://node-postgres.com/features/transactions)

1. Authenticate, authorize and validate the request before taking locks. For cancellation, first look up the event ID by booking ID and owner without locking. Return the same 404 for missing and foreign bookings.
2. Lock the target event with `SELECT … FOR UPDATE`. Every writer touching an existing event follows this order. For cancellation, lock the booking second and recheck the event, owner and status. [PostgreSQL row locks](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS)
3. After all locks are held, read `clock_timestamp()` once in a separate statement. Use that instant for eligibility and the receipt timestamp. PostgreSQL’s `now()` is fixed at transaction start and can be stale after waiting. An event is closed when the sampled instant reaches its start. [PostgreSQL time functions](https://www.postgresql.org/docs/current/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT)
4. Apply the relevant operation below. If a precondition fails, roll back and return the matching [API error](03-api-contract.md). Check affected row counts before committing.

| Operation | Inside the transaction |
|---|---|
| Book | Require an upcoming event and enough seats. Calculate the receipt from the locked price. Decrement availability, then insert one confirmed booking with the authenticated user and sampled time. |
| Cancel | Require a confirmed booking and an upcoming event. Set status and cancellation time only where status is confirmed. Restore the stored ticket count only if exactly one row changed. |
| Add seats | Require an upcoming event. Add the validated quantity to capacity and availability in one update. |
| Edit | Require an upcoming event and future proposed start. Before changing the start, check for any booking, including cancelled ones. Update only editable fields. Let the database settle concurrent code collisions. |
| Delete | Check for any booking history and reject if present. Keep the foreign key restriction as a second safeguard. |

## Prove the design

- **X01–X05** use independent database connections and committed fixtures. Coordinate requests at a barrier, await both and inspect the final rows. Verify the exact outcomes in the [test catalogue](08-test-catalogue.md), including price consistency and the inventory equation.
- **X06** deliberately fail the second write in each two-write flow against a disposable database. Assert both the booking and the event match their earlier state.
- **X07** hold the event lock in one session, observe the second session waiting and release only after database time reaches the cutoff. Verify that neither a queued purchase nor a queued cancellation changes any row.
- **P02, P03 and B07** migrate an empty database, seed a development administrator from environment values, book tickets and restart the API against the same persistent database. Log in again and compare the booking ID, totals and remaining seats. Keep test resets confined to a dedicated test database.
