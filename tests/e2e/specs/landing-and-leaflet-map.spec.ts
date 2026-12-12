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

test.describe('Landing Page, Leaflet Venue Map, Nearby-First Sorting & Admin Pinning', () => {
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

  test('verifies admin coordinate pinning, guest landing map & nearby-first sorting, mobile viewport, and signed-in /events map workflow', async ({
    page,
    context,
    request
  }) => {
    const { consoleErrors, reactErrors, pageErrors } = attachBrowserErrorListeners(page);

    // 1. Seed Bengaluru (12.9716, 77.5946) and Mumbai (18.9220, 72.8347) pinned upcoming events via admin API
    const adminLoginRes = await request.post(`${API_URL}/auth/login`, {
      data: { email: adminEmail, password: adminPassword }
    });
    expect(adminLoginRes.status()).toBe(200);
    const adminJwt = ((await adminLoginRes.json()) as { accessToken: string }).accessToken;

    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setSeconds(0, 0);
    const dayTwo = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    dayTwo.setSeconds(0, 0);
    const dayThree = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    dayThree.setSeconds(0, 0);

    const createViaApi = async (body: Record<string, unknown>) => {
      const res = await request.post(`${API_URL}/events`, {
        headers: { Authorization: `Bearer ${adminJwt}` },
        data: body
      });
      expect(res.status()).toBe(201);
    };

    await createViaApi({
      code: 'BOM-MQ-01',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      category: 'concert',
      startsAt: tomorrow.toISOString(),
      ticketPriceMinor: 75000,
      capacity: 12,
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: 'Colaba Waterfront, Mumbai'
    });

    await createViaApi({
      code: 'BLR-SUM-01',
      name: 'Systems Craft Summit',
      venue: 'Civic Auditorium',
      category: 'conference',
      startsAt: dayTwo.toISOString(),
      ticketPriceMinor: 250000,
      capacity: 80,
      latitude: 12.9716,
      longitude: 77.5946,
      locationLabel: 'MG Road, Bengaluru'
    });

    // 2. Admin signs in and creates a pinned event using EventForm coordinate picker & inputs
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginViaUi(page, adminEmail, adminPassword);
    await page.getByRole('link', { name: 'Admin events' }).click();
    await expect(page).toHaveURL(/\/admin\/events$/);
    await page.getByRole('link', { name: 'New event' }).first().click();
    await expect(page).toHaveURL(/\/admin\/events\/new$/);

    await page.getByLabel('Event code').fill('GOA-THTR-01');
    await page.getByLabel('Category').selectOption('theatre');
    await page.getByLabel('Event name').fill('The Glass Lantern');
    await page.getByLabel('Venue').fill('Royal Playhouse');
    await page.getByLabel('Start date and time').fill(toLocalDateTimeInputValue(dayThree));
    await page.getByLabel('Ticket price (INR)').fill('950');
    await page.getByLabel('Starting capacity').fill('45');

    const pickerCanvas = page.getByRole('region', { name: 'Coordinate map picker' });
    await expect(pickerCanvas).toHaveClass(/leaflet-container/);
    const pickerBox = await pickerCanvas.boundingBox();
    expect(pickerBox).not.toBeNull();
    await pickerCanvas.click({
      position: {
        x: Math.round(pickerBox!.width / 2),
        y: Math.round(pickerBox!.height / 2)
      }
    });

    await expect(page.getByLabel('Latitude')).not.toHaveValue('');
    await expect(page.getByLabel('Longitude')).not.toHaveValue('');
    await expect(page.getByText('Pinned venue coordinates:')).toBeVisible();
    await expect(page.locator('.sc-leaflet-map .leaflet-marker-icon')).toHaveCount(1);

    await page.getByRole('button', { name: 'Clear pin' }).click();
    await expect(page.getByLabel('Latitude')).toHaveValue('');
    await expect(page.getByLabel('Longitude')).toHaveValue('');

    await page.getByLabel('Latitude').fill('15.4989');
    await page.getByLabel('Longitude').fill('73.8165');
    await page.getByLabel('Location label').fill('Campal, Panaji, Goa');
    await expect(page.getByText('15.4989, 73.8165')).toBeVisible();

    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page).toHaveURL(/\/admin\/events$/);
    await expect(page.getByText('Created event The Glass Lantern (GOA-THTR-01).')).toBeVisible();

    // Verify coordinates persisted on Edit page
    await page.locator('article', { hasText: 'GOA-THTR-01' }).getByRole('link', { name: 'Edit' }).click();
    await expect(page).toHaveURL(/\/admin\/events\/[^/]+\/edit$/);
    await expect(page.getByLabel('Latitude')).toHaveValue('15.4989');
    await expect(page.getByLabel('Longitude')).toHaveValue('73.8165');
    await expect(page.getByLabel('Location label')).toHaveValue('Campal, Panaji, Goa');

    await signOutViaUi(page);

    // 3. Visit / as a guest (Desktop 1280x800)
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Live seats, locked ticket prices' })).toBeVisible();

    const landingMapRegion = page.getByRole('region', { name: 'Upcoming event venue map' });
    await expect(landingMapRegion).toHaveClass(/leaflet-container/);
    await expect(page.locator('.sc-leaflet-map .leaflet-marker-icon')).toHaveCount(3);

    const catalogue = page.locator('#nearby-catalogue');
    const landingCards = catalogue.locator('article');
    await expect(landingCards).toHaveCount(3);

    // Select Bengaluru city preset -> nearby-first puts Bengaluru event first with km distance
    await page.getByRole('button', { name: 'Bengaluru', exact: true }).click();
    await expect(page.getByText('Sorted nearest to Bengaluru (12.9716, 77.5946)')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Upcoming events sorted nearby' })).toBeVisible();
    await expect(page.locator('.sc-leaflet-map .leaflet-marker-icon')).toHaveCount(4);

    await expect(landingCards.nth(0)).toContainText('Systems Craft Summit');
    await expect(landingCards.nth(0)).toContainText('0.0 km away');
    await expect(landingCards.nth(1)).toContainText('The Glass Lantern');
    await expect(landingCards.nth(1)).toContainText(/\d+\.\d+ km away/);
    await expect(landingCards.nth(2)).toContainText('Midnight Quartet');
    await expect(landingCards.nth(2)).toContainText(/\d+\.\d+ km away/);

    // Click Check on map on the Mumbai event -> verify readout & real Leaflet popup
    await landingCards.nth(2).getByRole('button', { name: 'Check on map' }).click();

    const landingMapCard = page.locator('.sc-leaflet-map');
    await expect(landingMapCard).toContainText('Midnight Quartet at Harbour Hall');
    await expect(landingMapCard).toContainText('Colaba Waterfront, Mumbai');
    await expect(landingMapCard).toContainText('18.9220, 72.8347');

    const landingPopup = page.locator('.sc-leaflet-map .leaflet-popup');
    await expect(landingPopup).toBeVisible();
    await expect(landingPopup).toContainText('Midnight Quartet');
    await expect(landingPopup).toContainText('Harbour Hall, Colaba Waterfront, Mumbai');
    await expect(landingPopup).toContainText('18.9220, 72.8347');
    await expect(landingPopup.getByRole('link', { name: 'Sign in to book' })).toHaveAttribute('href', '/login');

    // Wait briefly for map tiles to settle before capturing desktop evidence screenshot
    await page.locator('.sc-leaflet-map .leaflet-tile-loaded').first().waitFor({ timeout: 5000 }).catch(() => {});
    await assertNoHorizontalOverflow(page, 'Desktop /');
    await saveEvidenceScreenshot(page, '11-landing-nearby-map.png');

    // Mock browser geolocation near Mumbai and verify Use my location updates nearby-first order
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 18.922, longitude: 72.8347 });
    await page.getByRole('button', { name: 'Use my location' }).click();
    await expect(page.getByText('Sorted nearest to Your current location (18.9220, 72.8347)')).toBeVisible();
    await expect(landingCards.nth(0)).toContainText('Midnight Quartet');
    await expect(landingCards.nth(0)).toContainText('0.0 km away');
    await expect(landingCards.nth(2)).toContainText('Systems Craft Summit');

    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByText(/Sorted nearest to/)).toHaveCount(0);
    await expect(catalogue.getByText('0.0 km away')).toHaveCount(0);

    // 4. Mobile viewport (375x812) check on /
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Bengaluru', exact: true }).click();
    await expect(landingCards.nth(0)).toContainText('Systems Craft Summit');
    await landingCards.nth(2).getByRole('button', { name: 'Check on map' }).click();
    await expect(landingPopup).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Mobile /');
    await saveEvidenceScreenshot(page, '12-mobile-landing-map.png');

    // 5. Sign in as attendee and verify /events venue map, Sort nearby first, and Check on map
    await page.setViewportSize({ width: 1280, height: 800 });
    await registerViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');
    await loginViaUi(page, 'asha@seatcue.local', 'AshaSeatCue!2026');

    await expect(page.getByTestId('leaflet-map-canvas')).toHaveCount(0);

    await page.getByRole('button', { name: 'Show venue map' }).click();
    await expect(page.getByRole('button', { name: 'Hide venue map' })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('region', { name: 'Upcoming events venue map' })).toHaveClass(/leaflet-container/);
    await expect(page.locator('.sc-leaflet-map .leaflet-marker-icon')).toHaveCount(3);

    await page.getByRole('button', { name: 'Bengaluru', exact: true }).click();
    await expect(page.getByText('Sorted nearest to Bengaluru (12.9716, 77.5946)')).toBeVisible();

    const venues = page.getByRole('region', { name: 'Mapped events' });
    const goaPin = venues.getByRole('button', { name: /The Glass Lantern/ });
    await goaPin.click();
    await expect(goaPin).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.leaflet-popup')).toContainText('Royal Playhouse');
    await venues.getByRole('button', { name: 'Show all pins' }).click();
    await expect(goaPin).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.leaflet-popup')).toHaveCount(0);
    await saveEvidenceScreenshot(page, '13-events-map.png');

    const sortNearbyBtn = page.getByRole('button', { name: 'Sort nearby first' });
    await expect(sortNearbyBtn).toHaveAttribute('aria-pressed', 'true');

    const eventsCards = page.locator('main article');
    await expect(eventsCards.nth(0)).toContainText('Systems Craft Summit');
    await expect(eventsCards.nth(0)).toContainText('0.0 km away');

    // Toggle Sort nearby first off -> reverts to chronological startsAt order
    await sortNearbyBtn.click();
    await expect(sortNearbyBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(eventsCards.nth(0)).toContainText('Midnight Quartet');

    // Toggle Sort nearby first back on -> nearest first again
    await sortNearbyBtn.click();
    await expect(sortNearbyBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(eventsCards.nth(0)).toContainText('Systems Craft Summit');

    // Click Check on map on Mumbai card -> assert Leaflet popup & readout, and Book tickets action
    const mumbaiCard = page.locator('article', { hasText: 'Midnight Quartet' });
    await mumbaiCard.getByRole('button', { name: 'Check on map' }).click();

    const eventsMapCard = page.locator('.sc-leaflet-map');
    await expect(eventsMapCard).toContainText('Midnight Quartet at Harbour Hall');
    await expect(eventsMapCard).toContainText('18.9220, 72.8347');

    const eventsPopup = page.locator('.sc-leaflet-map .leaflet-popup');
    await expect(eventsPopup).toBeVisible();
    await expect(eventsPopup).toContainText('Midnight Quartet');
    await expect(eventsPopup).toContainText('Harbour Hall, Colaba Waterfront, Mumbai');
    await expect(eventsPopup).toContainText('18.9220, 72.8347');
    await eventsPopup.getByRole('button', { name: 'Book tickets' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Midnight Quartet');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);

    await assertNoHorizontalOverflow(page, 'Desktop /events with venue map');

    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Hide venue map' }).click();
    await mumbaiCard.getByRole('button', { name: 'Check on map' }).click();
    await expect(eventsPopup).toBeInViewport();
    await expect(venues.getByRole('button', { name: /Midnight Quartet/ })).toHaveAttribute('aria-pressed', 'true');
    await assertNoHorizontalOverflow(page, 'Mobile /events with venue map');
    await saveEvidenceScreenshot(page, '17-mobile-events-map.png');

    expect(reactErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
