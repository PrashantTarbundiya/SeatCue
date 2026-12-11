# 03 · API contract

[Plan index](00-START-HERE.md) / [Next · Data integrity](04-data-and-integrity.md)

Paths below are relative to `/api`. JSON requests use `Content-Type: application/json`. Protected operations require `Authorization: Bearer <token>`. Authorize on the API even when the corresponding React control is hidden.

| Method and path | Access | Request | Success |
|---|---|---|---|
| POST `/auth/register` | Public | `{email,password}` | `201` and `{user}`. Role defaults to `user`. |
| POST `/auth/login` | Public | `{email,password}` | `200` and `{accessToken,expiresIn,user}`. `expiresIn` is seconds. |
| POST `/events` | Admin | `{code,name,venue,category,startsAt,ticketPriceMinor,capacity}` | `201` and `{event}`. Server sets availability to capacity. |
| GET `/events` | Signed in | None | `200` and `{events}`, upcoming only. |
| GET `/events/search` | Signed in | Optional `name`, `venue`, `category`, `startsFrom`, `startsBefore`, `minPriceMinor`, `maxPriceMinor` | `200` and `{events}`. An empty result is an empty array. |
| PUT `/events/:id` | Admin | Full editable details `{code,name,venue,category,startsAt,ticketPriceMinor}` | `200` and `{event}`. Code may stay unchanged. |
| DELETE `/events/:id` | Admin | None | `204` with an empty body when the event has no booking history. |
| POST `/events/:id/book` | Signed in | `{"tickets":2}` | `201` and `{booking,seatsAvailable}`. |
| POST `/events/:id/add-seats` | Admin | `{"seats":50}` | `200` and `{event}` with new capacity and availability. |
| GET `/bookings/me` | Signed in | None | `200` and `{bookings}` with this user’s confirmed and cancelled history, newest first with ID as tiebreaker. |
| POST `/bookings/:id/cancel` | Owner | None | `200` and `{booking,seatsAvailable}` after one complete restoration. |

## Response fields and validation

- `user` contains `id`, `email` and `role`. Never return password hashes.
- `event` contains `id`, `code`, `name`, `venue`, `category`, `startsAt`, `ticketPriceMinor`, `capacity` and `seatsAvailable`. Use UUIDs and ISO 8601 timestamps with offsets. Return UTC timestamps.
- `booking` contains `id`, `userId`, `eventId`, `tickets`, `unitPriceMinor`, `totalPriceMinor`, `bookedAt`, `status`, nullable `cancelledAt` and an event summary with `id`, `code`, `name`, `venue` and `startsAt`. History includes past events. Read the monetary fields from the booking row.
- Trim required strings, reject empty values and publish field length limits. Use categories `concert`, `conference`, `sports`, `theatre` and `other`. Normalize email and event code. Accept valid offset-aware future timestamps for create/update. Check UUIDs and the complete body shape before calling services.
- Require nonnegative integer minor units and initial capacity. Use the PostgreSQL integer range for seat counts and a maximum ticket price of 1,000,000,000 paise for this kata. Require positive whole quantities for tickets and additions. Reject numeric strings, booleans, fractions, unsafe integers and any computed total outside the safe JSON integer range. Reject unknown write fields so callers cannot set role, ownership, status, price snapshot or availability.
- Return a deterministic catalogue ordered by `startsAt` and then `id`. Upcoming means `startsAt > now`. Sold-out upcoming events remain visible. With no search filters, return the same results as the list. Apply all active filters with AND. Match dates as `[startsFrom, startsBefore)` and prices inclusively. Allow either bound on its own. Reject reversed price ranges, and equal or reversed time bounds. Treat search text literally.

## Error contract

Use `{"error":{"code":"INSUFFICIENT_SEATS","message":"Only 1 ticket remains."}}`. Field validation may also return `fieldErrors` inside `error`. The SPA branches on `code` and uses the message for feedback.

| Status | Meaning and codes |
|---|---|
| `400` | `VALIDATION_ERROR` for invalid bodies, query bounds, IDs or a total outside the supported integer range. |
| `401` | `AUTH_REQUIRED` or `INVALID_TOKEN` for absent or invalid credentials. `INVALID_CREDENTIALS` for wrong password or unknown email, with the same message. |
| `403` | `ADMIN_REQUIRED` when a signed-in non-admin attempts an admin operation. |
| `404` | `EVENT_NOT_FOUND` or `BOOKING_NOT_FOUND`. Return the latter for a booking owned by another account, even when requested by an admin. |
| `409` | `EMAIL_EXISTS`, `EVENT_CODE_EXISTS`, `INSUFFICIENT_SEATS`, `EVENT_STARTED`, `BOOKING_ALREADY_CANCELLED`, `EVENT_HAS_BOOKINGS`, `EVENT_START_LOCKED` or `CAPACITY_LIMIT`. |
| `429` | `RATE_LIMITED` on throttled auth requests. |
| `500` | `INTERNAL_ERROR` with a safe message and request ID. Log diagnostic details server-side. |

## Auth and logging

Use Argon2id with a maintained package and JWTs with a fixed accepted signing algorithm, a secret from the environment, an expiration and expected issuer/audience. Retrieve the account role from the database on protected requests. Run with HTTPS when hosted. Keep bearer tokens and credentials out of URLs, logs, reports and screenshots. Allow only the configured web origin when using CORS. Apply rate limits to registration and login. [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [OWASP REST security](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html)
