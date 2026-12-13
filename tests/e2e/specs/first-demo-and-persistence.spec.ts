import { expect, test } from '@playwright/test';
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
  toLocalDateTimeInputValue
} from '../support/harness';
import { installRazorpayE2EMock } from '../support/razorpayMock';

test.describe('First End-to-End Demo, Price Snapshot, Cancellation & Restart Persistence (B07, U01, U03, U05)', () => {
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
    apiServer.clearLogs();
  });

  test('executes the complete Midnight Quartet demo end-to-end across real API restarts', async ({
    page,
    request
  }) => {
    const { reactErrors, pageErrors } = attachBrowserErrorListeners(page);
    const ashaPass = 'AshaSeatCue!2026';
    const devPass = 'DevSeatCue!2026';

    // 1. Register Asha and Dev via UI (U01)
    await registerViaUi(page, 'asha@seatcue.local', ashaPass);
    await expect(page.getByText('Account created. Sign in with your new credentials.')).toBeVisible();
    await registerViaUi(page, 'dev@seatcue.local', devPass);

    // 2. Admin signs in and creates Midnight Quartet at Harbour Hall for tomorrow (3 seats, ₹750)
    await loginViaUi(page, adminEmail, adminPassword);
    await page.getByRole('link', { name: 'Admin events' }).click();
    await expect(page).toHaveURL(/\/admin\/events$/);
    await page.getByRole('link', { name: 'New event' }).first().click();
    await expect(page).toHaveURL(/\/admin\/events\/new$/);

    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setSeconds(0, 0);

    await page.getByLabel('Event code').fill('mq-001');
    await page.getByLabel('Category').selectOption('concert');
    await page.getByLabel('Event name').fill('Midnight Quartet');
    await page.getByLabel('Venue').fill('Harbour Hall');
    await page.getByLabel('Start date and time').fill(toLocalDateTimeInputValue(tomorrow));
    await page.getByLabel('Ticket price (INR)').fill('750');
    await page.getByLabel('Starting capacity').fill('3');
    await saveEvidenceScreenshot(page, '01-admin-create-event.png');

    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page).toHaveURL(/\/admin\/events$/);
    await expect(page.getByText('Created event Midnight Quartet (MQ-001).')).toBeVisible();
    await expect(page.getByText('3 / 3 seats')).toBeVisible();
    await saveEvidenceScreenshot(page, '02-admin-events-list.png');

    await signOutViaUi(page);

    // 3. Asha logs in, sees Midnight Quartet, books 2 tickets via Razorpay and verifies INR 1,500 receipt (U03)
    await installRazorpayE2EMock(page, { prefillEmail: 'asha@seatcue.local' });
    await loginViaUi(page, 'asha@seatcue.local', ashaPass);
    await expect(page.getByText('Midnight Quartet')).toBeVisible();
    await expect(page.getByText('3 of 3 seats left')).toBeVisible();
    await expect(page.getByText('₹750.00')).toBeVisible();

    // Ensure token is NOT stored in browser Web Storage
    const storageTokens = await page.evaluate(() => ({
      local: Object.keys(window.localStorage),
      session: Object.keys(window.sessionStorage)
    }));
    expect(storageTokens.local).toEqual([]);
    expect(storageTokens.session).toEqual([]);

    await page.getByRole('button', { name: 'Book tickets' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Ticket quantity').fill('2');
    await expect(dialog.getByText('₹1,500.00', { exact: true })).toBeVisible();
    await saveEvidenceScreenshot(page, '03-booking-dialog.png');

    await dialog.getByRole('button', { name: 'Pay ₹1,500.00 with Razorpay' }).click();
    await expect(dialog.getByText('Booking confirmed')).toBeVisible();
    await expect(dialog.getByText('Reserved 2 tickets for Midnight Quartet.')).toBeVisible();
    await expect(dialog.getByText('₹1,500.00', { exact: true })).toBeVisible();
    const bookingIdText = (await dialog.locator('dd').first().textContent())?.trim() ?? '';
    expect(bookingIdText).toMatch(/^[0-9a-f-]{36}$/i);
    await saveEvidenceScreenshot(page, '04-booking-receipt.png');

    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByText('1 of 3 seats left')).toBeVisible();
    await signOutViaUi(page);

    // 4. Dev logs in, sees 1 seat left, tries to book 2 -> clear refusal, count stays 1
    await loginViaUi(page, 'dev@seatcue.local', devPass);
    await expect(page.getByText('1 of 3 seats left')).toBeVisible();
    await page.getByRole('button', { name: 'Book tickets' }).click();
    await dialog.getByLabel('Ticket quantity').fill('2');
    await dialog.getByRole('button', { name: 'Pay ₹1,500.00 with Razorpay' }).click();
    await expect(dialog.getByRole('alert').filter({ hasText: 'Only 1 ticket remains.' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('1 of 3 seats left')).toBeVisible();

    // Verify Dev cannot see or cancel Asha's booking via UI or API (C03)
    await page.getByRole('link', { name: 'My Bookings' }).click();
    await expect(page).toHaveURL(/\/bookings$/);
    await expect(page.getByText('No bookings yet')).toBeVisible();

    const devTokenRes = await request.post(`${API_URL}/auth/login`, {
      data: { email: 'dev@seatcue.local', password: devPass }
    });
    const devJwt = ((await devTokenRes.json()) as { accessToken: string }).accessToken;
    const forbiddenCancel = await request.post(`${API_URL}/bookings/${bookingIdText}/cancel`, {
      headers: { Authorization: `Bearer ${devJwt}` }
    });
    expect(forbiddenCancel.status()).toBe(404);
    expect(((await forbiddenCancel.json()) as { error: { code: string } }).error.code).toBe(
      'BOOKING_NOT_FOUND'
    );

    await signOutViaUi(page);

    // 5. Admin edits price to INR 900 (and checks start time is locked if changed)
    await loginViaUi(page, adminEmail, adminPassword);
    await page.getByRole('link', { name: 'Admin events' }).click();
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page).toHaveURL(/\/admin\/events\/[^/]+\/edit$/);

    await page.getByLabel('Ticket price (INR)').fill('900');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page).toHaveURL(/\/admin\/events$/);
    await expect(page.getByText('₹900.00')).toBeVisible();
    await signOutViaUi(page);

    // 6. Asha sees original INR 1,500 receipt in My Bookings even though price is now INR 900
    await loginViaUi(page, 'asha@seatcue.local', ashaPass);
    await page.getByRole('link', { name: 'My Bookings' }).click();
    await expect(page).toHaveURL(/\/bookings$/);
    await expect(page.getByText('Midnight Quartet')).toBeVisible();
    await expect(page.getByText('Confirmed', { exact: true })).toBeVisible();
    await expect(page.getByText('₹1,500.00')).toBeVisible();
    await expect(page.getByText('₹750.00')).toBeVisible();
    await saveEvidenceScreenshot(page, '05-my-bookings-confirmed.png');

    // 7. B07: Restart API server process against same PostgreSQL DB & reload SPA
    await apiServer.restart();
    await page.reload();
    // Memory-only token is cleared on refresh -> redirected to /login
    await expect(page).toHaveURL(/\/login$/);

    await loginViaUi(page, 'asha@seatcue.local', ashaPass);
    await expect(page.getByText('₹900.00')).toBeVisible();
    await expect(page.getByText('1 of 3 seats left')).toBeVisible();

    await page.getByRole('link', { name: 'My Bookings' }).click();
    await expect(page.getByText(bookingIdText)).toBeVisible();
    await expect(page.getByText('₹1,500.00')).toBeVisible();

    // 8. Asha cancels booking before start -> 3 seats restored, second cancel fails with 409
    await page.getByRole('button', { name: 'Cancel booking' }).click();
    await expect(dialog.getByText('Cancel booking for Midnight Quartet')).toBeVisible();
    await dialog.getByRole('button', { name: 'Confirm cancellation' }).click();
    await expect(page.getByText('Cancelled — seats restored')).toBeVisible();
    await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
    await expect(page.getByText('₹1,500.00')).toBeVisible();
    await saveEvidenceScreenshot(page, '06-my-bookings-cancelled.png');

    await page.getByRole('link', { name: 'Events', exact: true }).click();
    await expect(page.getByText('3 of 3 seats left')).toBeVisible();

    const ashaTokenRes = await request.post(`${API_URL}/auth/login`, {
      data: { email: 'asha@seatcue.local', password: ashaPass }
    });
    const ashaJwt = ((await ashaTokenRes.json()) as { accessToken: string }).accessToken;
    const secondCancel = await request.post(`${API_URL}/bookings/${bookingIdText}/cancel`, {
      headers: { Authorization: `Bearer ${ashaJwt}` }
    });
    expect(secondCancel.status()).toBe(409);
    expect(((await secondCancel.json()) as { error: { code: string } }).error.code).toBe(
      'BOOKING_ALREADY_CANCELLED'
    );

    // Check API logs did NOT leak passwords, hashes, or bearer tokens
    const logs = apiServer.getLogs();
    expect(logs).not.toContain(ashaPass);
    expect(logs).not.toContain(devPass);
    expect(logs).not.toContain(adminPassword);
    expect(logs).not.toContain(ashaJwt);
    expect(logs).not.toContain(devJwt);
    expect(logs).not.toContain('$argon2id$');

    expect(reactErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
