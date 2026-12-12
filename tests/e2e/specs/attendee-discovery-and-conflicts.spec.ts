import { expect, test, type Route } from '@playwright/test';
import type { Pool } from 'pg';
import {
  API_URL,
  ApiServerController,
  attachBrowserErrorListeners,
  ensureTestMigrationsAndPool,
  loginViaUi,
  registerViaUi,
  resetAndSeedTestDb,
  saveEvidenceScreenshot,
  signOutViaUi,
  toLocalDateInputValue
} from '../support/harness';
import { installRazorpayE2EMock } from '../support/razorpayMock';

test.describe('Attendee Discovery Filters, Conflicts, Expiry & Error States (U02, U04, U06, U12)', () => {
  let pool: Pool;
  let apiServer: ApiServerController;
  let adminEmail: string;
  let adminPassword: string;

  test.beforeAll(async () => {
    pool = await ensureTestMigrationsAndPool();
    apiServer = new ApiServerController();
    await apiServer.start();
  });

  test.afterAll(async () => {
    await apiServer.stop();
    await pool.end();
  });

  test.beforeEach(async () => {
    const seeded = await resetAndSeedTestDb(pool);
    adminEmail = seeded.adminEmail;
    adminPassword = seeded.adminPassword;
  });

  async function loginApi(request: Parameters<typeof test>[0] extends never ? never : any, email: string, password: string) {
    const res = await request.post(`${API_URL}/auth/login`, { data: { email, password } });
    expect(res.status()).toBe(200);
    return ((await res.json()) as { accessToken: string }).accessToken;
  }

  test('reserves priced tickets without a payment provider and lists the buyer for admins', async ({ page, request }) => {
    const token = await loginApi(request, adminEmail, adminPassword);
    const created = await request.post(`${API_URL}/events`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        code: 'JAZZ-02', name: 'Coastal Jazz Quartet', venue: 'Harbour Hall',
        category: 'concert', startsAt: new Date(Date.now() + 86400000).toISOString(),
        ticketPriceMinor: 75000, capacity: 3
      }
    });
    expect(created.status()).toBe(201);
    const email = 'asha@seatcue.local';
    const password = 'AshaSeatCue!2026';
    await registerViaUi(page, email, password);
    await loginViaUi(page, email, password);
    await page.getByRole('button', { name: 'Book tickets' }).click();
    await page.getByRole('button', { name: 'Add one ticket' }).click();
    await expect(page.getByText(/no online payment will be taken/i)).toBeVisible();
    await saveEvidenceScreenshot(page, '18-reservation.png');
    await page.getByRole('button', { name: 'Confirm reservation' }).click();
    await expect(page.getByText('Booking confirmed')).toBeVisible();
    await page.getByRole('link', { name: 'View My Bookings' }).click();
    await expect(page.locator('article')).toContainText('₹1,500.00');
    await signOutViaUi(page);
    await loginViaUi(page, adminEmail, adminPassword);
    await expect(page.getByText('1 of 3 seats left')).toBeVisible();
    await page.getByRole('link', { name: 'Ticket sales' }).click();
    await expect(page.locator('article')).toContainText(email);
    await expect(page.getByLabel('Sales summary')).toContainText('₹1,500.00');
    await saveEvidenceScreenshot(page, '19-ticket-sales.png');
  });

  test('filters by all 5 dimensions, literal wildcards, URL sync, reversed ranges and empty matches (U02)', async ({
    page,
    request
  }) => {
    const { reactErrors, pageErrors } = attachBrowserErrorListeners(page);
    const adminJwt = await loginApi(request, adminEmail, adminPassword);

    await registerViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');

    const day1 = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    day1.setHours(19, 0, 0, 0);
    const day3 = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
    day3.setHours(20, 0, 0, 0);

    const createViaApi = async (body: Record<string, unknown>) => {
      const res = await request.post(`${API_URL}/events`, {
        headers: { Authorization: `Bearer ${adminJwt}` },
        data: body
      });
      expect(res.status()).toBe(201);
    };

    await createViaApi({
      code: 'MQ-100',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      category: 'concert',
      startsAt: day1.toISOString(),
      ticketPriceMinor: 75000,
      capacity: 10
    });
    await createViaApi({
      code: 'LIT-PCT',
      name: '100% Free_Showcase',
      venue: '100%_Arena',
      category: 'other',
      startsAt: day1.toISOString(),
      ticketPriceMinor: 0,
      capacity: 0
    });
    await createViaApi({
      code: 'TECH-2',
      name: 'Systems Summit',
      venue: 'Civic Theatre',
      category: 'conference',
      startsAt: day3.toISOString(),
      ticketPriceMinor: 150050,
      capacity: 25
    });

    // Past event inserted directly into DB must never show up in /events or /events/search
    await pool.query(
      `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available)
       VALUES ('PAST-SHOW', 'Past Quartet', 'Harbour Hall', 'concert', now() - interval '2 hours', 50000, 10, 10)`
    );

    await installRazorpayE2EMock(page, { prefillEmail: 'asha@seatcue.local' });
    await loginViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');
    await expect(page.getByText('Midnight Quartet')).toBeVisible();
    await expect(page.getByText('100% Free_Showcase')).toBeVisible();
    await expect(page.getByText('Systems Summit')).toBeVisible();
    await expect(page.getByText('Past Quartet')).toHaveCount(0);

    // Sold-out state on 100% Free_Showcase (U04)
    const soldOutCard = page.locator('article', { hasText: '100% Free_Showcase' });
    await expect(soldOutCard.getByText('Sold out', { exact: true })).toBeVisible();
    await expect(soldOutCard.getByText('Sold out — 0 seats remaining.')).toBeVisible();
    await expect(soldOutCard.getByRole('button', { name: 'Book tickets' })).toBeDisabled();

    await saveEvidenceScreenshot(page, '07-events-catalogue.png');

    // Literal % and _ wildcards in name and venue (S02, S03)
    await page.getByLabel('Event name').fill('100% Free_');
    await page.getByLabel('Venue').fill('%_Arena');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/name=100%25\+Free_/);
    await expect(page.getByText('100% Free_Showcase')).toBeVisible();
    await expect(page.getByText('Midnight Quartet')).toHaveCount(0);

    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByText('Showing 3 events')).toBeVisible();

    // Combined category + date range + decimal INR price range
    await page.getByLabel('Category').selectOption('conference');
    await page.getByLabel('From date').fill(toLocalDateInputValue(day3));
    await page.getByLabel('To date').fill(toLocalDateInputValue(day3));
    await page.getByLabel('Min price (INR)').fill('1500.50');
    await page.getByLabel('Max price (INR)').fill('1600');
    await page.getByRole('button', { name: 'Apply filters' }).click();

    await expect(page.getByText('Systems Summit')).toBeVisible();
    await expect(page.getByText('Midnight Quartet')).toHaveCount(0);

    // Zero matches recovery state
    await page.getByLabel('Event name').fill('NonexistentShow');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByText('No upcoming events match your filters')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).last().click();
    await expect(page.getByText('Showing 3 events')).toBeVisible();

    // Reversed date and price validation
    await page.getByLabel('From date').fill(toLocalDateInputValue(day3));
    await page.getByLabel('To date').fill(toLocalDateInputValue(day1));
    await page.getByLabel('Min price (INR)').fill('900');
    await page.getByLabel('Max price (INR)').fill('100');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByText('End date must be on or after start date.')).toBeVisible();
    await expect(page.getByText('Maximum price must be greater than or equal to minimum price.')).toBeVisible();

    expect(reactErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('handles live deadline expiry (U04), stale stock conflict refresh (U06), 401 session expiry, unknown outcome & sign-out->register notice (U12)', async ({
    page,
    request
  }) => {
    const { reactErrors, pageErrors } = attachBrowserErrorListeners(page);
    const adminJwt = await loginApi(request, adminEmail, adminPassword);

    await registerViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');
    await registerViaUi(page, 'dev@seatcue.local', 'DevSeatCue!2026');
    const devJwt = await loginApi(request, 'dev@seatcue.local', 'DevSeatCue!2026');

    const soon = new Date(Date.now() + 3000);
    const later = new Date(Date.now() + 2 * 60 * 60 * 1000);

    const soonRes = await request.post(`${API_URL}/events`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
      data: {
        code: 'SOON-1',
        name: 'About To Start',
        venue: 'Studio A',
        category: 'theatre',
        startsAt: soon.toISOString(),
        ticketPriceMinor: 50000,
        capacity: 5
      }
    });
    expect(soonRes.status()).toBe(201);

    const raceRes = await request.post(`${API_URL}/events`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
      data: {
        code: 'STALE-1',
        name: 'Limited Duo',
        venue: 'Studio B',
        category: 'concert',
        startsAt: later.toISOString(),
        ticketPriceMinor: 60000,
        capacity: 2
      }
    });
    expect(raceRes.status()).toBe(201);
    const raceEventId = ((await raceRes.json()) as { event: { id: string } }).event.id;

    await installRazorpayE2EMock(page, { prefillEmail: 'asha@seatcue.local' });
    await loginViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');

    // U04: Event starting soon dynamically flips to Started & disables Book button while page stays open
    const soonCard = page.locator('article', { hasText: 'About To Start' });
    await expect(soonCard.getByText('Started', { exact: true })).toBeVisible({ timeout: 8000 });
    await expect(soonCard.getByText('Booking closed — this event has started.')).toBeVisible();
    await expect(soonCard.getByRole('button', { name: 'Book tickets' })).toBeDisabled();

    // U06: Open booking dialog when 2 seats show available; Dev grabs 1 seat behind the scenes
    const raceCard = page.locator('article', { hasText: 'Limited Duo' });
    await raceCard.getByRole('button', { name: 'Book tickets' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Ticket quantity').fill('2');

    const devBook = await request.post(`${API_URL}/events/${raceEventId}/book`, {
      headers: { Authorization: `Bearer ${devJwt}` },
      data: { tickets: 1 }
    });
    expect(devBook.status()).toBe(201);

    // Asha clicks Pay with Razorpay -> conflict explained, availability refreshed to 1, input '2' preserved
    await dialog.getByRole('button', { name: 'Pay ₹1,200.00 with Razorpay' }).click();
    await expect(dialog.getByRole('alert').filter({ hasText: 'Only 1 ticket remains.' })).toBeVisible();
    await expect(dialog.getByText('1 of 2 seats left')).toBeVisible();
    await expect(dialog.getByLabel('Ticket quantity')).toHaveValue('2');

    // Correct quantity to 1 and succeed!
    await dialog.getByLabel('Ticket quantity').fill('1');
    await dialog.getByRole('button', { name: 'Pay ₹600.00 with Razorpay' }).click();
    await expect(dialog.getByText('Booking confirmed')).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();

    // U12: Unknown outcome during booking directs user to Check My Bookings
    await request.post(`${API_URL}/events/${raceEventId}/add-seats`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
      data: { seats: 2 }
    });
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await raceCard.getByRole('button', { name: 'Book tickets' }).click();

    const abortOrderRoute = async (route: Route) => {
      await route.abort('failed');
    };
    await page.route('**/api/payments/razorpay/order', abortOrderRoute);
    await dialog.getByLabel('Ticket quantity').fill('1');
    await dialog.getByRole('button', { name: 'Pay ₹600.00 with Razorpay' }).click();
    await expect(dialog.getByRole('link', { name: 'Check My Bookings' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Pay ₹600.00 with Razorpay' })).toBeDisabled();
    await page.unroute('**/api/payments/razorpay/order', abortOrderRoute);
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // U12: 401 session expiry clears state and sends user to /login
    await page.route('**/api/bookings/me', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'INVALID_TOKEN', message: 'Invalid or expired access token.' }
        })
      });
    });
    await page.getByRole('link', { name: 'My Bookings' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(
      page.getByRole('status').getByText('Your session has expired. Please sign in again.')
    ).toBeVisible();
    await page.unroute('**/api/bookings/me');

    // Sign-out -> click Register link (SPA nav) -> Register -> Login notice check
    await installRazorpayE2EMock(page, { prefillEmail: 'asha@seatcue.local' });
    await loginViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');
    await signOutViaUi(page);
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Register' }).click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByRole('heading', { name: 'Create an attendee account' })).toBeVisible();
    await page.getByLabel('Email address').fill('third@seatcue.local');
    await page.getByLabel('Password').fill('ThirdUser!2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('Account created. Sign in with your new credentials.')).toBeVisible();

    expect(reactErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
