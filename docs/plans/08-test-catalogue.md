# 08 · Test catalogue

[Plan index](00-START-HERE.md) / [How to run the test process](06-tdd-and-ci.md)

This catalogue contains 72 planned checks. Each ID can cover several cases using parameterized tests. Start with the milestone’s first failing check, then verify the related cases. Use PostgreSQL integration tests to confirm persisted state after any inventory operation. The workbook adds editable status and evidence fields.

## P · Project and database

| ID | Milestone | Layer | Exercise | Expected result |
|---|---|---|---|---|
| P01 | M0 | Manual | Check fresh repository and first commit date | Separate repository. First commit follows assessment receipt. |
| P02 | M0 | Integration | Run migrations on an empty PostgreSQL database | Tables, indexes, foreign keys and checks exist. |
| P03 | M0 | Manual | Set up from a clean clone using README | API and web start. Test database is separate. Seeded admin can log in. |
| P04 | M7 | CI | Run the lockfile install and all required tasks | Lint, type checks, build and suites pass on the submitted tip. |

## A · Accounts and access

| ID | Milestone | Layer | Exercise | Expected result |
|---|---|---|---|---|
| A01 | M1 | Integration | Register a valid new account | 201, user role, persisted hash, no password fields in response. |
| A02 | M1 | Integration | Submit invalid input, a duplicate email or a role field | 400 invalid or 409 duplicate. No additional user or admin grant. |
| A03 | M1 | Integration | Log in with valid credentials | 200, expiring bearer token and sanitized user. |
| A04 | M1 | Integration | Use a wrong password or an unknown email | Same generic 401 message for both. |
| A05 | M1 | Integration | Call each of the nine protected routes without a token | 401 for every route, including upcoming events and search. |
| A06 | M1 | Integration | Use expired, malformed or invalid-signature tokens | 401 for every rejected token. No state changes. |
| A07 | M1 | Integration | Try each admin write as a regular user and then as an admin | Regular user receives 403. Valid admin requests succeed. |
| A08 | M1 | Integration | Exercise auth limits and log review | Throttled requests return 429. Passwords, hashes and tokens stay out of logs. |

## E · Event management

| ID | Milestone | Layer | Exercise | Expected result |
|---|---|---|---|---|
| E01 | M2 | Integration | Admin creates an event with valid details | 201 and all required fields. Availability equals capacity. |
| E02 | M2 | Integration | Create a code already used with different case or spaces | 409 EVENT_CODE_EXISTS and one matching row. |
| E03 | M2 | Integration | Update an event while keeping its own code | 200. ID and inventory stay fixed as editable details change. |
| E04 | M2 | Integration | Set one event’s code to another’s | 409 EVENT_CODE_EXISTS. Original details remain. |
| E05 | M2 | Integration | Delete an unused event, then address that ID again | 204. The event is gone and later access returns 404. |
| E06 | M3 | Integration | Delete an event with confirmed or cancelled history | 409 EVENT_HAS_BOOKINGS. Event and history survive. |
| E07 | M2 | Integration | Add 50 seats to an upcoming event | 200. Capacity and availability both increase by 50. |
| E08 | M2 | Integration | Add invalid quantities, exceed capacity or target a started event | 400 for invalid input. 409 for limit or cutoff. Counts unchanged. |
| E09 | M2 | Integration | Create or edit with invalid fields or try to overwrite stock | 400. A zero-price, zero-capacity future event is valid. |
| E10 | M3 | Integration | Move a booked event’s start or edit an event after it starts | 409 EVENT_START_LOCKED or EVENT_STARTED. Original values survive. |

## S · Event discovery

| ID | Milestone | Layer | Exercise | Expected result |
|---|---|---|---|---|
| S01 | M2 | Integration | List before, at and after the start boundary | Only future events. Include sold-out events. Sort by start and ID. |
| S02 | M2 | Integration | Search by name | Case-insensitive literal substring. Wildcards in the input remain literal. |
| S03 | M2 | Integration | Search by venue | Case-insensitive literal substring. |
| S04 | M2 | Integration | Search by category | Case-insensitive exact category match. |
| S05 | M2 | Integration | Search by time bounds with offset-aware values | Lower bound included. Upper excluded. Either bound works alone. |
| S06 | M2 | Integration | Search by price bounds | Both bounds inclusive. Either bound works alone. Zero works. |
| S07 | M2 | Integration | Combine filters, clear filters and request no matches | AND semantics. Empty filters mirror list. No matches returns an empty array. |
| S08 | M2 | Integration | Send invalid dates, prices or reversed ranges | 400 and field-specific feedback. |

## B · Ticket booking

| ID | Milestone | Layer | Exercise | Expected result |
|---|---|---|---|---|
| B01 | M3 | Integration | Book two of three available tickets | 201. One seat remains and a confirmed row has all booking fields. |
| B02 | M3 | Integration | Book exactly all remaining tickets | 201 and zero remaining. Further valid purchases receive 409. |
| B03 | M3 | Integration | Book a missing, zero, negative, fractional or nonnumeric quantity | 400. Booking count and availability remain unchanged. |
| B04 | M3 | Integration | Request a whole quantity above availability | 409 INSUFFICIENT_SEATS. No decrement or new row. |
| B05 | M3 | Integration | Try once just before start, then at and after start | Eligible before start. At and after return 409 EVENT_STARTED, without writes. |
| B06 | M3 | Integration | Change event price after an existing booking | Existing unit price and total stay fixed. A new booking uses the new price. |
| B07 | M3 | Integration | Restart API after creating a booking | Same account, catalogue, booking and inventory persist in PostgreSQL. |
| B08 | M3 | Integration | Book a valid UUID that does not identify an event | 404 EVENT_NOT_FOUND. No booking is created. |

## C · Booking history and cancellation

| ID | Milestone | Layer | Exercise | Expected result |
|---|---|---|---|---|
| C01 | M3 | Integration | List history for two different accounts | Each sees only their own confirmed and cancelled entries, including past events. |
| C02 | M4 | Integration | Cancel an owned confirmed booking before start | 200. Status and timestamp update. Original ticket count returns once. |
| C03 | M4 | Integration | Try cancellation as another attendee or an admin | 404 BOOKING_NOT_FOUND. The row and stock stay unchanged. |
| C04 | M4 | Integration | Cancel at the start instant and after it | 409 EVENT_STARTED. Booking remains confirmed and stock unchanged. |
| C05 | M4 | Integration | Repeat a successful cancellation before start | 409 BOOKING_ALREADY_CANCELLED and no second restoration. |
| C06 | M4 | Integration | Cancel a missing booking UUID | 404 BOOKING_NOT_FOUND without writes. |
| C07 | M4 | Integration | Read history after cancelling | Cancelled entry remains and preserves booked price and quantity. |

## X · Race and rollback tests

| ID | Milestone | Layer | Exercise | Expected result |
|---|---|---|---|---|
| X01 | M4 | Integration | Two buyers ask for the last seat on separate connections | One 201 and one 409. One row and zero available seats. |
| X02 | M4 | Integration | Send two cancellations for one booking concurrently | One 200, one 409 and one restoration. |
| X03 | M4 | Integration | Race two writers for the same normalized event code | One writer succeeds. The loser gets 409 with no partial edit. |
| X04 | M4 | Integration | Race a sale against a price edit | Receipt uses a complete pre-edit or post-edit unit price and total. |
| X05 | M4 | Integration | Race seat addition against a booking or cancellation | Final capacity, availability and confirmed ticket sum reconcile. |
| X06 | M4 | Integration | Force the second write in booking and cancellation to fail | Rollback leaves the prior availability and booking state intact. |
| X07 | M4 | Integration | Hold the event lock until the request crosses start time | A queued booking or cancellation is refused after the lock is released. |

## U · React experience

| ID | Milestone | Layer | Exercise | Expected result |
|---|---|---|---|---|
| U01 | M5 | Browser | Register, then sign in and open the protected dashboard | Forms guide input and the user reaches upcoming events. |
| U02 | M5 | Browser | Search and reset all five filter types | Results match the filters. Empty results explain how to clear them. |
| U03 | M5 | Component | Select a whole ticket quantity and submit once | Price preview and pending control are correct. Receipt follows success. |
| U04 | M5 | Component | View a sold-out or started event | Book action is disabled and its reason is readable. |
| U05 | M5 | Browser | Create, list and cancel an eligible booking | Views update stock and status. Ineligible entries have no active Cancel action. |
| U06 | M5 | Component | Submit when availability or time has changed | Explain the conflict, refresh data and preserve valid user input. |
| U07 | M6 | Browser | Create and edit as admin, then retry a duplicate code | Successful writes appear. Code conflict stays with the field. |
| U08 | M6 | Browser | Add seats and delete an unused event as admin | New inventory is visible. Confirmed delete removes the event. |
| U09 | M6 | Browser | Open admin navigation and its route as a regular user | Admin actions are hidden and direct navigation is denied. |
| U10 | M6 | Manual | Review keyboard, focus, labels and spoken feedback | Forms and dialogs work without a mouse. Status updates are announced. |
| U11 | M6 | Manual | Use phone and desktop viewports | Readable hierarchy, no horizontal overflow and controls fit the screen. |
| U12 | M6 | Component | Exercise expired session, loading, empty, network and retry states | Clear feedback. Safe navigation or retry. Unknown purchases reconcile in history. |

## D · Submission checks

| ID | Milestone | Layer | Exercise | Expected result |
|---|---|---|---|---|
| D01 | M7 | Manual | Inspect test-first commit history | Genuine Red, Green and Refactor progression for key backend flows. |
| D02 | M7 | Manual | Review each AI-assisted commit | Each includes the AI co-author trailer with the brief’s spacing. |
| D03 | M7 | Manual | Review original work and the complete session record | Root prompts folder contains permitted full exports, links or verbatim copies. |
| D04 | M7 | Manual | Follow README and review My AI Usage | Both apps start and the named tools, uses and reflection are present. |
| D05 | M7 | Manual | Review final screenshots and test report | Real images show workflows. Actual results reference the tested revision. |
| D06 | M7 | Manual | Rehearse the demo and interview | Explain inventory, TDD, decisions, responsible AI use and original contributions. |
| D07 | M7 | Manual | Verify the chosen delivery route | Signed-out public repo works or bundle is verified and clonable. |
| D08 | M7 | Optional | Open the live app if bonus deployment is attempted | HTTPS app reaches API and persistent database. Demo flows work. |
