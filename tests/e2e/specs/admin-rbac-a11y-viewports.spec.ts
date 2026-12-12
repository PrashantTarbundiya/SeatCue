import { expect, test } from '@playwright/test';
import type { Pool } from 'pg';
import {
  API_URL,
  ApiServerController,
  assertNoHorizontalOverflow,
  attachBrowserErrorListeners,
  ensureTestMigrationsAndPool,
  loginViaUi,
  registerViaUi,
  resetAndSeedTestDb,
  saveEvidenceScreenshot,
  signOutViaUi,
  toLocalDateTimeInputValue
} from '../support/harness';
import { installRazorpayE2EMock } from '../support/razorpayMock';

test.describe('Admin Flows, RBAC, Keyboard Accessibility & Mobile/Desktop Viewports (U07-U11)', () => {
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

  test('enforces admin RBAC (U09) including deep-link post-login return path and 404 page', async ({
    page
  }) => {
    const { reactErrors, pageErrors } = attachBrowserErrorListeners(page);

    await installRazorpayE2EMock(page, { prefillEmail: 'asha@seatcue.local' });
    await registerViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');
    await loginViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');

    // U09: Admin nav hidden for regular attendee and SPA /admin/* routes denied
    await expect(page.getByRole('link', { name: 'Admin events' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Ticket sales' })).toHaveCount(0);
    await page.evaluate(() => {
      window.history.pushState({}, '', '/admin/events');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();

    await page.evaluate(() => {
      window.history.pushState({}, '', '/admin/bookings');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();

    await page.evaluate(() => {
      window.history.pushState({}, '', '/admin/events/new');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();

    await page.evaluate(() => {
      window.history.pushState({}, '', '/unknown-page-xyz');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();

    // Direct URL visit while signed out redirects to /login and returns to Access denied after regular-user sign-in
    await signOutViaUi(page);
    await page.goto('/admin/events');
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel('Email address').fill('asha@seatcue.local');
    await page.getByLabel('Password').fill('AshaSeatCue!2026');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/admin\/events$/);
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();

    expect(reactErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('completes admin CRUD, duplicate code, direct edit load, start lock, add-seats limit and delete guard (U07, U08)', async ({
    page,
    request
  }) => {
    const { reactErrors, pageErrors } = attachBrowserErrorListeners(page);

    await installRazorpayE2EMock(page, { prefillEmail: 'asha@seatcue.local' });
    await registerViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');
    await loginViaUi(page, adminEmail, adminPassword);

    const futureA = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    futureA.setSeconds(0, 0);
    const futureB = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    futureB.setSeconds(0, 0);

    await page.getByRole('link', { name: 'Admin events' }).click();
    await page.getByRole('link', { name: 'New event' }).first().click();
    await page.getByLabel('Event code').fill('ADM-1');
    await page.getByLabel('Event name').fill('Symphony Night');
    await page.getByLabel('Venue').fill('Main Hall');
    await page.getByLabel('Category').selectOption('concert');
    await page.getByLabel('Start date and time').fill(toLocalDateTimeInputValue(futureA));
    await page.getByLabel('Ticket price (INR)').fill('500');
    await page.getByLabel('Starting capacity').fill('10');
    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page).toHaveURL(/\/admin\/events$/);

    // Create second event with duplicate code -> keeps form values and highlights code error (U07)
    await page.getByRole('link', { name: 'New event' }).click();
    await page.getByLabel('Event code').fill('adm-1');
    await page.getByLabel('Event name').fill('Unused Show');
    await page.getByLabel('Venue').fill('Side Stage');
    await page.getByLabel('Category').selectOption('theatre');
    await page.getByLabel('Start date and time').fill(toLocalDateTimeInputValue(futureB));
    await page.getByLabel('Ticket price (INR)').fill('300');
    await page.getByLabel('Starting capacity').fill('20');
    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page.getByText('An event with this code already exists.').first()).toBeVisible();
    await expect(page.getByLabel('Event name')).toHaveValue('Unused Show');

    await page.getByLabel('Event code').fill('ADM-2');
    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page).toHaveURL(/\/admin\/events$/);

    // Direct SPA visit to edit page without router state reloads from GET /events
    const adm1Row = page.locator('article', { hasText: 'ADM-1' });
    const editHref = await adm1Row.getByRole('link', { name: 'Edit' }).getAttribute('href');
    expect(editHref).toBeTruthy();
    await page.evaluate((href) => {
      window.history.pushState({}, '', href);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, editHref!);
    await expect(page.getByLabel('Event name')).toHaveValue('Symphony Night');
    await expect(page.getByText('Capacity: 10')).toBeVisible();
    await saveEvidenceScreenshot(page, '14-edit-event.png');

    // Unavailable state for missing ID
    await page.evaluate(() => {
      window.history.pushState({}, '', '/admin/events/00000000-0000-0000-0000-000000000000/edit');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByText(/unavailable in the upcoming catalogue/i)).toBeVisible();

    // Return to /admin/events, test Add Seats (+25 and CAPACITY_LIMIT) & Delete unused ADM-2 (U08)
    await page.getByRole('link', { name: 'Return to Manage events' }).click();
    const adm1RowAgain = page.locator('article', { hasText: 'ADM-1' });
    await adm1RowAgain.getByRole('button', { name: 'Add seats' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Seats to add').fill('0');
    await dialog.getByRole('button', { name: 'Confirm add seats' }).click();
    await expect(dialog.getByText(/between 1 and/i)).toBeVisible();

    await dialog.getByLabel('Seats to add').fill('25');
    await expect(dialog.getByText('35 of 35 seats available')).toBeVisible();
    await saveEvidenceScreenshot(page, '15-add-seats.png');
    await dialog.getByRole('button', { name: 'Confirm add seats' }).click();
    await expect(page.getByText('35 / 35 seats')).toBeVisible();

    // Also test CAPACITY_LIMIT on AddSeatsDialog
    await adm1RowAgain.getByRole('button', { name: 'Add seats' }).click();
    await dialog.getByLabel('Seats to add').fill('2147483640');
    await dialog.getByRole('button', { name: 'Confirm add seats' }).click();
    await expect(dialog.getByText(/maximum event capacity/i)).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // Book ADM-1 via API so deletion is blocked with EVENT_HAS_BOOKINGS and start time is locked
    const ashaLogin = await request.post(`${API_URL}/auth/login`, {
      data: { email: 'asha@seatcue.local', password: 'AshaSeatCue!2026' }
    });
    const ashaJwt = ((await ashaLogin.json()) as { accessToken: string }).accessToken;
    const adm1Id = editHref!.split('/')[3]!;
    const bookRes = await request.post(`${API_URL}/events/${adm1Id}/book`, {
      headers: { Authorization: `Bearer ${ashaJwt}` },
      data: { tickets: 2 }
    });
    expect(bookRes.status()).toBe(201);

    // Attempt to move start time on booked event -> EVENT_START_LOCKED
    await adm1RowAgain.getByRole('link', { name: 'Edit' }).click();
    const shifted = new Date(futureA.getTime() + 2 * 60 * 60 * 1000);
    await page.getByLabel('Start date and time').fill(toLocalDateTimeInputValue(shifted));
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Start time cannot be changed once bookings exist.').first()).toBeVisible();
    await page.getByRole('link', { name: 'Cancel' }).click();

    // Attempt to delete booked ADM-1 -> EVENT_HAS_BOOKINGS, event stays visible
    await page.locator('article', { hasText: 'ADM-1' }).getByRole('button', { name: 'Delete' }).click();
    await expect(dialog.getByRole('heading', { name: 'Delete Symphony Night' })).toBeVisible();
    await saveEvidenceScreenshot(page, '16-delete-event.png');
    await expect(dialog.getByText('Symphony Night', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(dialog.getByText('Events with booking history cannot be deleted.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('article', { hasText: 'ADM-1' })).toBeVisible();

    // Delete unused ADM-2 -> succeeds and removes from list
    await page.locator('article', { hasText: 'ADM-2' }).getByRole('button', { name: 'Delete' }).click();
    await dialog.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(page.getByRole('status').getByText('Deleted event Unused Show.')).toBeVisible();
    await expect(page.locator('article', { hasText: 'ADM-2' })).toHaveCount(0);

    // Inspect ticket sales via View buyers on ADM-1
    await page.locator('article', { hasText: 'ADM-1' }).getByRole('link', { name: 'View buyers' }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/bookings\\?eventId=${adm1Id}$`));
    await expect(page.getByRole('heading', { name: 'Ticket sales' })).toBeVisible();
    await expect(page.getByText('asha@seatcue.local')).toBeVisible();
    const saleCard = page.locator('article', { hasText: 'asha@seatcue.local' });
    await expect(saleCard.getByText('2 tickets')).toBeVisible();
    await expect(saleCard.getByText('₹1,000.00')).toBeVisible();

    expect(reactErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('supports full keyboard navigation, dialog focus trap/restore (U10) and zero overflow on desktop & mobile (U11)', async ({
    page,
    request
  }) => {
    const { reactErrors, pageErrors } = attachBrowserErrorListeners(page);

    const adminLogin = await request.post(`${API_URL}/auth/login`, {
      data: { email: adminEmail, password: adminPassword }
    });
    const adminJwt = ((await adminLogin.json()) as { accessToken: string }).accessToken;
    await request.post(`${API_URL}/events`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
      data: {
        code: 'KEY-1',
        name: 'Keyboard Recital',
        venue: 'Conservatory Hall',
        category: 'concert',
        startsAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
        ticketPriceMinor: 80000,
        capacity: 5
      }
    });

    await installRazorpayE2EMock(page, { prefillEmail: 'asha@seatcue.local' });
    await registerViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');
    await loginViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');

    // Verify document title and semantic landmarks (U10)
    await expect(page).toHaveTitle('SeatCue | Event Ticket Booking System');
    await expect(page.locator('header')).toBeVisible();
    await expect(page.locator('nav[aria-label="Primary"]')).toBeVisible();
    await expect(page.locator('main#main-content')).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);

    // Desktop viewport (1280x800) overflow audit
    await page.setViewportSize({ width: 1280, height: 800 });
    await assertNoHorizontalOverflow(page, 'Desktop /events');

    // Open booking dialog via keyboard, verify focus moves inside dialog, Tab stays trapped, Escape restores focus
    const bookTrigger = page.getByRole('button', { name: 'Book tickets' });
    await bookTrigger.focus();
    await expect(bookTrigger).toBeFocused();
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Ticket quantity')).toBeFocused();

    // Tab through dialog controls multiple times and confirm activeElement never escapes dialog
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => {
        const d = document.querySelector('[role="dialog"]');
        return Boolean(d && d.contains(document.activeElement));
      });
      expect(inside).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(bookTrigger).toBeFocused();

    // Complete booking via keyboard
    await page.keyboard.press('Enter');
    await expect(dialog.getByLabel('Ticket quantity')).toBeFocused();
    await expect(dialog.getByRole('button', { name: /Pay .* with Razorpay/ })).toBeEnabled();
    await page.keyboard.press('Enter'); // Submits form
    await expect(dialog.getByText('Booking confirmed')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Mobile viewport (375x812) overflow & layout audit across all key screens (U11)
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'Mobile /events');
    await saveEvidenceScreenshot(page, '08-mobile-events.png');

    await page.getByRole('link', { name: 'My Bookings' }).click();
    await expect(page).toHaveURL(/\/bookings$/);
    await expect(page.getByRole('article').first()).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Mobile /bookings');
    await saveEvidenceScreenshot(page, '09-mobile-bookings.png');

    await signOutViaUi(page);
    await assertNoHorizontalOverflow(page, 'Mobile /login');

    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Register' }).click();
    await assertNoHorizontalOverflow(page, 'Mobile /register');

    await loginViaUi(page, adminEmail, adminPassword);
    await page.getByRole('link', { name: 'Admin events' }).click();
    await expect(page.getByLabel('Inventory overview')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Mobile /admin/events');
    await saveEvidenceScreenshot(page, '10-mobile-admin-events.png');

    await page.getByRole('link', { name: 'New event' }).click();
    await assertNoHorizontalOverflow(page, 'Mobile /admin/events/new');

    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Ticket sales' }).click();
    await expect(page).toHaveURL(/\/admin\/bookings$/);
    await expect(page.getByLabel('Sales summary')).toBeVisible();
    await expect(page.getByText('asha@seatcue.local')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Mobile /admin/bookings');

    await page.setViewportSize({ width: 1280, height: 800 });
    await assertNoHorizontalOverflow(page, 'Desktop /admin/bookings');

    expect(reactErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
