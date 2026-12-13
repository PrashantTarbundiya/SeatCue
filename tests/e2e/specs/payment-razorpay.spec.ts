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
  signOutViaUi,
  toLocalDateTimeInputValue
} from '../support/harness';
import { installRazorpayE2EMock } from '../support/razorpayMock';

test.describe('Razorpay Direct BookingDialog & Standalone /payment Checkout', () => {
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

  test('triggers Razorpay directly from Book tickets in BookingDialog, keeps standalone /payment working, and has zero horizontal overflow on 375px and 1280px', async ({
    page,
    request
  }) => {
    const { reactErrors, pageErrors } = attachBrowserErrorListeners(page);
    const ashaEmail = 'asha-pay@seatcue.local';
    const ashaPass = 'AshaPay!2026';

    await registerViaUi(page, ashaEmail, ashaPass);

    await loginViaUi(page, adminEmail, adminPassword);
    await page.getByRole('link', { name: 'Admin events' }).click();
    await page.getByRole('link', { name: 'New event' }).first().click();

    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setSeconds(0, 0);

    await page.getByLabel('Event code').fill('RZP-001');
    await page.getByLabel('Category').selectOption('concert');
    await page.getByLabel('Event name').fill('Symphony Night');
    await page.getByLabel('Venue').fill('NCPA Tata Theatre');
    await page.getByLabel('Start date and time').fill(toLocalDateTimeInputValue(tomorrow));
    await page.getByLabel('Ticket price (INR)').fill('1200');
    await page.getByLabel('Starting capacity').fill('10');
    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page).toHaveURL(/\/admin\/events$/);

    await signOutViaUi(page);

    await installRazorpayE2EMock(page, { prefillEmail: ashaEmail });

    await loginViaUi(page, ashaEmail, ashaPass);
    const main = page.getByRole('main');
    const eventCard = main
      .locator('article')
      .filter({ has: page.getByRole('heading', { level: 2, name: 'Symphony Night', exact: true }) });
    await expect(
      eventCard.getByRole('heading', { level: 2, name: 'Symphony Night', exact: true })
    ).toBeVisible();

    // EventCard must NOT expose a separate Pay with Razorpay link
    await expect(eventCard.getByRole('link', { name: 'Pay with Razorpay' })).toHaveCount(0);

    // Clicking Book tickets opens BookingDialog and completes Razorpay directly
    await eventCard.getByRole('button', { name: 'Book tickets' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Pay on Razorpay page' })).toHaveCount(0);

    await dialog.getByLabel('Ticket quantity').fill('2');
    await expect(dialog.getByText('₹2,400.00', { exact: true })).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 800 });
    await assertNoHorizontalOverflow(page, 'BookingDialog desktop 1280px');

    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'BookingDialog mobile 375px');

    await dialog.getByRole('button', { name: /pay ₹2,400\.00 with razorpay/i }).click();

    await expect(dialog.getByText('Booking confirmed')).toBeVisible();
    await expect(dialog.getByText('pay_e2e_mock_777', { exact: true })).toBeVisible();
    await expect(dialog.getByText('order_e2e_mock_555', { exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page, 'BookingDialog receipt mobile 375px');

    await page.setViewportSize({ width: 1280, height: 800 });
    await assertNoHorizontalOverflow(page, 'BookingDialog receipt desktop 1280px');

    await dialog.getByRole('link', { name: 'View My Bookings' }).click();
    await expect(page).toHaveURL(/\/bookings$/);
    await expect(main.getByRole('heading', { level: 1, name: /my bookings/i })).toBeVisible();

    const bookingCard = main
      .locator('article')
      .filter({ has: page.getByRole('heading', { level: 2, name: 'Symphony Night', exact: true }) });
    await expect(
      bookingCard.getByRole('heading', { level: 2, name: 'Symphony Night', exact: true })
    ).toBeVisible();
    await expect(bookingCard.getByText('₹2,400.00', { exact: true })).toBeVisible();

    // Standalone /payment route still works when visited directly
    const eventsRes = await request.get(`${API_URL}/public/events`);
    const eventsJson = (await eventsRes.json()) as { events: Array<{ id: string; code: string }> };
    const symphonyId = eventsJson.events.find((e) => e.code === 'RZP-001')!.id;

    await page.goto(`/payment?eventId=${encodeURIComponent(symphonyId)}&tickets=1`);
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel('Email address').fill(ashaEmail);
    await page.getByLabel('Password').fill(ashaPass);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(new RegExp(`/payment\\?eventId=${symphonyId}&tickets=1$`));
    await expect(main.getByRole('heading', { level: 1, name: /checkout & payment/i })).toBeVisible();
    await expect(
      main.getByRole('complementary', { name: 'Order summary' }).getByText('₹1,200.00', { exact: true }).last()
    ).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 800 });
    await assertNoHorizontalOverflow(page, '/payment desktop 1280px');
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, '/payment mobile 375px');

    await main.getByRole('button', { name: /pay ₹1,200\.00 with razorpay/i }).click();

    const receiptRegion = main.getByRole('region', { name: 'Payment receipt' });
    await expect(
      receiptRegion.getByRole('heading', { level: 2, name: 'Symphony Night', exact: true })
    ).toBeVisible();
    await expect(receiptRegion.getByText('pay_e2e_mock_777', { exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page, '/payment receipt mobile 375px');

    await page.setViewportSize({ width: 1280, height: 800 });
    await assertNoHorizontalOverflow(page, '/payment receipt desktop 1280px');

    await receiptRegion.getByRole('link', { name: 'View My Bookings' }).click();
    await expect(page).toHaveURL(/\/bookings$/);
    await expect(main.locator('article')).toHaveCount(2);

    expect(reactErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
