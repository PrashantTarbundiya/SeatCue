# 05 · Frontend plan

[Plan index](00-START-HERE.md) / [Next · TDD and CI](06-tdd-and-ci.md)

Build SeatCue as a React and TypeScript SPA with Vite, semantic HTML5, CSS3 and Tailwind. Keep authentication, filters, event cards, booking forms and booking history as separate features. Share the API client, form controls, layout and formatters across features.

## Routes and access

| Route | Access | Primary action |
|---|---|---|
| `/register` | Guest | Create an attendee account, then open sign-in with the email prefilled. |
| `/login` | Guest | Sign in, then return to a safe internal destination or open Events. |
| `/events` | Signed in | Browse upcoming events, filter results and choose a ticket quantity. |
| `/bookings` | Signed in | View confirmed and cancelled bookings and cancel eligible bookings. |
| `/admin/events` | Administrator | List upcoming events and open the edit, delete or add-seats action. |
| `/admin/events/new` | Administrator | Add an event and set its initial inventory. |
| `/admin/events/:id/edit` | Administrator | Edit event details using the selected event. Read the catalogue again on a direct visit or show an unavailable state. |

Redirect the root to Events or Login based on session state. Provide a simple page for unknown routes. Hide admin navigation for attendees and handle direct visits with an access-denied screen. The API enforces access on every protected request.

## Attendee experience

1. **Register and sign in.** Use labelled email and password inputs with appropriate autocomplete. Preserve the email if a request fails and keep credentials out of logs. Store the short-lived bearer token in memory. Add it through the API client. Sign-out and a protected request returning 401 clear session state and request caches, then send the visitor to sign-in. Refreshing the browser requires a new login.
2. **Find an event.** List cards with category, name, venue, start date and time, ticket price and available seats. Keep sold-out upcoming events visible. Provide independent name, venue and category controls, plus date and price ranges. Keep applied filters in URL query parameters. Provide Apply and Clear actions and validate reversed ranges. Convert selected calendar days into offset-aware local day boundaries with an exclusive upper bound. Convert decimal INR inputs into paise without floating-point rounding.
3. **Book tickets.** Open an accessible dialog or inline form with whole-number quantity, current availability and an INR estimate. Format prices from paise using `Intl.NumberFormat`. Disable Book on sold-out or started events and explain why next to the control. Disable submit during the request. Apply the API’s confirmed total and refresh catalogue availability and My Bookings on success. On stale inventory or a crossed start time, explain the conflict, refresh the event list and keep eligible input for correction. On an unknown result, send the attendee to My Bookings to verify the outcome before making another purchase.
4. **Manage bookings.** Show each booking’s event, start time, quantity, saved total, booking timestamp and status. Display cancelled and past bookings in history. Offer Cancel only when the booking is confirmed and the event has yet to start. Ask for confirmation before submitting. After success, refresh history and inventory. If the booking has already been cancelled or the start time has passed, explain the outcome and refresh eligibility.

## Administrator experience

- Use one form for create and edit with code, name, venue, category, local date and time, and decimal ticket price. Collect starting capacity on create. Show inventory as read-only while editing. Explain why the start is locked if it cannot be edited.
- Put Add seats on the event row as a separate action. Require a positive whole-number increase. Show the current count and refresh it after success.
- Name the affected event in the delete confirmation. If bookings prevent deletion, leave the event visible and show the API’s conflict message. Refresh after successful deletion.
- Surface duplicate codes, malformed input and authorization failures beside the action. Keep form values when correction is possible. Send only editable fields with an update and use the API’s response to show the result.

## Layout and interaction

- Use a clear event-list hierarchy with generous spacing, accessible contrast and visible focus. On small screens, show a single card column and stack filter fields. On wider screens, use a compact filter row and a card grid. Test a narrow viewport and a wide viewport.
- Use headings, landmarks, real buttons and associated labels. Keep a visible text status beside sold-out and cancelled items. Make dialogs keyboard operable, keep focus within them while open and restore focus to the trigger. Announce asynchronous status through a live region and associate field errors with their inputs.
- Distinguish initial loading, refresh, empty catalogue, no filter matches, no bookings, request failure and permission denied. Preserve the applied filters through retry and discard stale responses after a filter change. Use the server as the authority for eligibility and recheck time-sensitive controls as the page remains open.
- Verify the React flows and mobile layout using cases U01–U12 in the [test catalogue](08-test-catalogue.md). Include keyboard-only filtering, booking and cancellation, normal and admin navigation, all four admin mutations, session expiry and a sold-out conflict after the catalogue loads.
