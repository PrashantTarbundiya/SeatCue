import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveDatabaseUrl } from '../src/db/pool.js';
import { seedAdmin } from '../src/db/seedAdmin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const TEST_JWT_SECRET = 'test-jwt-secret-with-at-least-32-chars-12345';

describe('Public landing & nearby-first event discovery (GET /api/public/events)', () => {
  let pool: Pool;
  let testDbUrl: string;
  let currentTime: Date;
  let adminToken: string;

  beforeAll(async () => {
    testDbUrl = resolveDatabaseUrl('test');
    await runMigrations({ target: 'test' });
    pool = new Pool({ connectionString: testDbUrl });
  });

  beforeEach(async () => {
    currentTime = new Date('2027-01-01T10:00:00.000Z');
    await pool.query('TRUNCATE TABLE bookings, events, users RESTART IDENTITY CASCADE');

    const app = buildApp();
    await seedAdmin({
      connectionString: testDbUrl,
      email: 'admin@seatcue.local',
      password: 'AdminPassword!1'
    });
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@seatcue.local',
      password: 'AdminPassword!1'
    });
    adminToken = adminLogin.body.accessToken as string;
  });

  afterAll(async () => {
    await pool.end();
  });

  function buildApp() {
    return createApp({
      pool,
      jwtSecret: TEST_JWT_SECRET,
      jwtIssuer: 'seatcue-api',
      jwtAudience: 'seatcue-web',
      jwtExpiresInSeconds: 3600,
      corsOrigin: 'http://localhost:5173',
      clock: () => new Date(currentTime.getTime())
    });
  }

  async function createEvent(payload: Record<string, unknown>) {
    const app = buildApp();
    const res = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload);
    expect(res.status).toBe(201);
    return res.body.event as { id: string; code: string; startsAt: string };
  }

  it('serves upcoming events publicly without auth, omits past/exact-boundary events, and includes sold-out upcoming events', async () => {
    await createEvent({
      code: 'PAST-1',
      name: 'Past Show',
      venue: 'Old Hall',
      category: 'concert',
      startsAt: '2027-01-01T12:00:00Z',
      ticketPriceMinor: 50000,
      capacity: 10,
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: 'Colaba, Mumbai'
    });
    await createEvent({
      code: 'BOUNDARY-1',
      name: 'Boundary Show',
      venue: 'Edge Hall',
      category: 'theatre',
      startsAt: '2027-01-02T10:00:00Z',
      ticketPriceMinor: 40000,
      capacity: 10,
      latitude: 12.9716,
      longitude: 77.5946,
      locationLabel: 'MG Road, Bengaluru'
    });
    const soldOutUpcoming = await createEvent({
      code: 'SOLDOUT-1',
      name: 'Sold Out Upcoming',
      venue: 'Glasshouse',
      category: 'concert',
      startsAt: '2027-01-05T10:00:00Z',
      ticketPriceMinor: 0,
      capacity: 0,
      latitude: 22.5448,
      longitude: 88.3426,
      locationLabel: 'Maidan, Kolkata'
    });
    const unpinnedEarlier = await createEvent({
      code: 'UNPIN-1',
      name: 'Unpinned Early',
      venue: 'Online Hall',
      category: 'other',
      startsAt: '2027-01-03T10:00:00Z',
      ticketPriceMinor: 10000,
      capacity: 20
    });

    currentTime = new Date('2027-01-02T10:00:00.000Z');
    const app = buildApp();

    const res = await request(app).get('/api/public/events');
    expect(res.status).toBe(200);
    expect(res.body.userLocation).toBeNull();
    expect(res.body.events.map((e: { id: string }) => e.id)).toEqual([
      unpinnedEarlier.id,
      soldOutUpcoming.id
    ]);
    expect('distanceKm' in res.body.events[0]).toBe(false);
    expect('distanceKm' in res.body.events[1]).toBe(false);
    expect('latitude' in res.body.events[0]).toBe(false);
    expect(res.body.events[1]).toMatchObject({
      latitude: 22.5448,
      longitude: 88.3426,
      locationLabel: 'Maidan, Kolkata',
      capacity: 0,
      seatsAvailable: 0
    });
  });

  it('sorts pinned nearby events first by (distanceKm ASC, startsAt ASC, id ASC) followed by unpinned events by (startsAt ASC, id ASC)', async () => {
    const delhiFarther = await createEvent({
      code: 'DELHI-1',
      name: 'Delhi Event',
      venue: 'India Gate',
      category: 'sports',
      startsAt: '2027-02-01T10:00:00Z',
      ticketPriceMinor: 50000,
      capacity: 50,
      latitude: 28.6129,
      longitude: 77.2295,
      locationLabel: 'India Gate Precinct, New Delhi'
    });
    const unpinnedSooner = await createEvent({
      code: 'UNPIN-SOON',
      name: 'Unpinned Soon',
      venue: 'Town Hall',
      category: 'other',
      startsAt: '2027-01-15T10:00:00Z',
      ticketPriceMinor: 10000,
      capacity: 20
    });
    const unpinnedLater = await createEvent({
      code: 'UNPIN-LATE',
      name: 'Unpinned Late',
      venue: 'Studio',
      category: 'other',
      startsAt: '2027-01-20T10:00:00Z',
      ticketPriceMinor: 10000,
      capacity: 20
    });
    const mumbaiLaterTie = await createEvent({
      code: 'MUM-LATE',
      name: 'Mumbai Late',
      venue: 'Colaba Pier',
      category: 'concert',
      startsAt: '2027-03-05T10:00:00Z',
      ticketPriceMinor: 75000,
      capacity: 30,
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: 'Colaba Waterfront, Mumbai'
    });
    const mumbaiEarlyTieA = await createEvent({
      code: 'MUM-TIE-A',
      name: 'Mumbai Tie A',
      venue: 'Colaba Pier',
      category: 'concert',
      startsAt: '2027-03-01T10:00:00Z',
      ticketPriceMinor: 75000,
      capacity: 30,
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: 'Colaba Waterfront, Mumbai'
    });
    const mumbaiEarlyTieB = await createEvent({
      code: 'MUM-TIE-B',
      name: 'Mumbai Tie B',
      venue: 'Colaba Pier',
      category: 'theatre',
      startsAt: '2027-03-01T10:00:00Z',
      ticketPriceMinor: 75000,
      capacity: 30,
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: 'Colaba Waterfront, Mumbai'
    });
    const goaMid = await createEvent({
      code: 'GOA-1',
      name: 'Goa Event',
      venue: 'Campal',
      category: 'theatre',
      startsAt: '2027-01-25T10:00:00Z',
      ticketPriceMinor: 60000,
      capacity: 25,
      latitude: 15.4989,
      longitude: 73.8165,
      locationLabel: 'Campal, Panaji, Goa'
    });

    const tieSortedIds = [mumbaiEarlyTieA.id, mumbaiEarlyTieB.id].sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0
    );

    const app = buildApp();
    // User near Mumbai Colaba
    const res = await request(app)
      .get('/api/public/events')
      .query({ lat: '18.9220', lng: '72.8347' });

    expect(res.status).toBe(200);
    expect(res.body.userLocation).toEqual({ lat: 18.922, lng: 72.8347 });
    expect(res.body.events.map((e: { id: string }) => e.id)).toEqual([
      ...tieSortedIds,
      mumbaiLaterTie.id,
      goaMid.id,
      delhiFarther.id,
      unpinnedSooner.id,
      unpinnedLater.id
    ]);

    expect(res.body.events[0].distanceKm).toBe(0);
    expect(res.body.events[1].distanceKm).toBe(0);
    expect(res.body.events[2].distanceKm).toBe(0);
    expect(res.body.events[3].distanceKm).toBeGreaterThan(380);
    expect(res.body.events[3].distanceKm).toBeLessThan(410);
    expect(res.body.events[4].distanceKm).toBeGreaterThan(1100);
    expect(res.body.events[4].distanceKm).toBeLessThan(1200);
    expect('distanceKm' in res.body.events[5]).toBe(false);
    expect('distanceKm' in res.body.events[6]).toBe(false);
  });

  it('rejects unpaired or invalid lat/lng query parameters with 400 VALIDATION_ERROR and fieldErrors', async () => {
    const app = buildApp();

    const invalidQueries = [
      { lat: '18.9220' },
      { lng: '72.8347' },
      { lat: '18.9220', lng: '' },
      { lat: '91', lng: '72.8347' },
      { lat: '-90.1', lng: '72.8347' },
      { lat: '18.9220', lng: '181' },
      { lat: '18.9220', lng: '-180.5' },
      { lat: 'not-a-num', lng: '72.8347' },
      { lat: 'NaN', lng: '72.8347' }
    ];

    for (const q of invalidQueries) {
      const res = await request(app).get('/api/public/events').query(q);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.fieldErrors).toBeDefined();
    }
  });
});
