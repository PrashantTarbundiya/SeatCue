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

describe('Event coordinates persistence, strict validation, PUT preserve/clear & ordering', () => {
  let pool: Pool;
  let testDbUrl: string;
  let currentTime: Date;
  let adminToken: string;
  let userToken: string;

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

    await request(app).post('/api/auth/register').send({
      email: 'asha@seatcue.local',
      password: 'AshaPassword!1'
    });
    const userLogin = await request(app).post('/api/auth/login').send({
      email: 'asha@seatcue.local',
      password: 'AshaPassword!1'
    });
    userToken = userLogin.body.accessToken as string;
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

  it('creates, preserves on omitted PUT, updates, and clears event coordinates and locationLabel while omitting null fields', async () => {
    const app = buildApp();

    // Create without coordinates -> strictly 9 keys
    const unpinnedRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'UNPIN-1',
        name: 'Unpinned Show',
        venue: 'Studio B',
        category: 'other',
        startsAt: '2027-02-01T10:00:00Z',
        ticketPriceMinor: 25000,
        capacity: 10
      });
    expect(unpinnedRes.status).toBe(201);
    expect(Object.keys(unpinnedRes.body.event).sort()).toEqual([
      'capacity',
      'category',
      'code',
      'id',
      'name',
      'seatsAvailable',
      'startsAt',
      'ticketPriceMinor',
      'venue'
    ]);

    // Create with coordinates & trimmed locationLabel
    const pinnedRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'PIN-1',
        name: 'Mumbai Jazz Night',
        venue: 'Royal Opera House',
        category: 'concert',
        startsAt: '2027-02-02T14:00:00Z',
        ticketPriceMinor: 85000,
        capacity: 40,
        latitude: 18.9571,
        longitude: 72.8169,
        locationLabel: '  Girgaon, Mumbai  '
      });
    expect(pinnedRes.status).toBe(201);
    expect(pinnedRes.body.event).toEqual({
      id: expect.any(String),
      code: 'PIN-1',
      name: 'Mumbai Jazz Night',
      venue: 'Royal Opera House',
      category: 'concert',
      startsAt: '2027-02-02T14:00:00.000Z',
      ticketPriceMinor: 85000,
      capacity: 40,
      seatsAvailable: 40,
      latitude: 18.9571,
      longitude: 72.8169,
      locationLabel: 'Girgaon, Mumbai'
    });
    const pinnedId = pinnedRes.body.event.id as string;

    // PUT omitting latitude, longitude, locationLabel -> preserves existing values
    const preservePut = await request(app)
      .put(`/api/events/${pinnedId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'PIN-1',
        name: 'Mumbai Jazz Night Revised',
        venue: 'Royal Opera House',
        category: 'concert',
        startsAt: '2027-02-02T14:00:00Z',
        ticketPriceMinor: 90000
      });
    expect(preservePut.status).toBe(200);
    expect(preservePut.body.event.latitude).toBe(18.9571);
    expect(preservePut.body.event.longitude).toBe(72.8169);
    expect(preservePut.body.event.locationLabel).toBe('Girgaon, Mumbai');

    // PUT updating coordinates while omitting locationLabel -> updates coords, keeps label
    const updateCoordsOnly = await request(app)
      .put(`/api/events/${pinnedId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'PIN-1',
        name: 'Mumbai Jazz Night Revised',
        venue: 'Colaba Hall',
        category: 'concert',
        startsAt: '2027-02-02T14:00:00Z',
        ticketPriceMinor: 90000,
        latitude: 18.922,
        longitude: 72.8347
      });
    expect(updateCoordsOnly.status).toBe(200);
    expect(updateCoordsOnly.body.event.latitude).toBe(18.922);
    expect(updateCoordsOnly.body.event.longitude).toBe(72.8347);
    expect(updateCoordsOnly.body.event.locationLabel).toBe('Girgaon, Mumbai');

    // PUT clearing coordinates with null pair while keeping locationLabel
    const clearCoords = await request(app)
      .put(`/api/events/${pinnedId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'PIN-1',
        name: 'Mumbai Jazz Night Revised',
        venue: 'Colaba Hall',
        category: 'concert',
        startsAt: '2027-02-02T14:00:00Z',
        ticketPriceMinor: 90000,
        latitude: null,
        longitude: null
      });
    expect(clearCoords.status).toBe(200);
    expect('latitude' in clearCoords.body.event).toBe(false);
    expect('longitude' in clearCoords.body.event).toBe(false);
    expect(clearCoords.body.event.locationLabel).toBe('Girgaon, Mumbai');

    // PUT clearing locationLabel with null -> back to exact 9 keys
    const clearLabel = await request(app)
      .put(`/api/events/${pinnedId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'PIN-1',
        name: 'Mumbai Jazz Night Revised',
        venue: 'Colaba Hall',
        category: 'concert',
        startsAt: '2027-02-02T14:00:00Z',
        ticketPriceMinor: 90000,
        locationLabel: null
      });
    expect(clearLabel.status).toBe(200);
    expect(Object.keys(clearLabel.body.event).sort()).toEqual([
      'capacity',
      'category',
      'code',
      'id',
      'name',
      'seatsAvailable',
      'startsAt',
      'ticketPriceMinor',
      'venue'
    ]);
  });

  it('rejects malformed or unpaired coordinates and preserves strict (startsAt, id) order on /api/events and /api/events/search', async () => {
    const app = buildApp();

    const badPayloads = [
      {
        code: 'BAD-1',
        name: 'Bad One',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2027-02-01T10:00:00Z',
        ticketPriceMinor: 1000,
        capacity: 5,
        latitude: 18.922
      },
      {
        code: 'BAD-2',
        name: 'Bad Two',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2027-02-01T10:00:00Z',
        ticketPriceMinor: 1000,
        capacity: 5,
        latitude: 18.922,
        longitude: null
      },
      {
        code: 'BAD-3',
        name: 'Bad Three',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2027-02-01T10:00:00Z',
        ticketPriceMinor: 1000,
        capacity: 5,
        latitude: 95,
        longitude: 72.8347
      },
      {
        code: 'BAD-4',
        name: 'Bad Four',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2027-02-01T10:00:00Z',
        ticketPriceMinor: 1000,
        capacity: 5,
        locationLabel: '   '
      },
      {
        code: 'BAD-5',
        name: 'Bad Five',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2027-02-01T10:00:00Z',
        ticketPriceMinor: 1000,
        capacity: 5,
        latitude: 18.922,
        longitude: 72.8347,
        extraField: 'reject-me'
      }
    ];

    for (const payload of badPayloads) {
      const res = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.fieldErrors).toBeDefined();
    }

    // Create two events: earlier unpinned, later pinned -> /api/events and /api/events/search remain startsAt, id ordered
    const earlierUnpinned = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'ORD-1',
        name: 'Earlier Unpinned',
        venue: 'Hall A',
        category: 'concert',
        startsAt: '2027-02-01T10:00:00Z',
        ticketPriceMinor: 1000,
        capacity: 5
      });
    const laterPinned = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'ORD-2',
        name: 'Later Pinned',
        venue: 'Hall B',
        category: 'concert',
        startsAt: '2027-02-05T10:00:00Z',
        ticketPriceMinor: 1000,
        capacity: 5,
        latitude: 18.922,
        longitude: 72.8347,
        locationLabel: 'Colaba, Mumbai'
      });

    const listRes = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${userToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.events.map((e: { code: string }) => e.code)).toEqual(['ORD-1', 'ORD-2']);
    expect(listRes.body.events[1]).toMatchObject({
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: 'Colaba, Mumbai'
    });
    expect('latitude' in listRes.body.events[0]).toBe(false);

    const searchRes = await request(app)
      .get('/api/events/search')
      .query({ category: 'concert' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.events.map((e: { id: string }) => e.id)).toEqual([
      earlierUnpinned.body.event.id,
      laterPinned.body.event.id
    ]);
  });
});
