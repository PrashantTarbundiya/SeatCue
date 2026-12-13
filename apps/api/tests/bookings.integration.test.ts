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
const MISSING_UUID = '11111111-1111-1111-1111-111111111111';

describe('M3 Ticket Booking, Private History & Event Booking Guards (B01-B08, C01, E06, E10)', () => {
  let pool: Pool;
  let testDbUrl: string;
  let currentTime: Date;
  let adminToken: string;
  let ashaToken: string;
  let ashaId: string;
  let devToken: string;
  let devId: string;

  beforeAll(async () => {
    testDbUrl = resolveDatabaseUrl('test');
    await runMigrations({ target: 'test' });
    pool = new Pool({ connectionString: testDbUrl });
  });

  beforeEach(async () => {
    currentTime = new Date('2027-03-01T10:00:00.000Z');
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

    const regAsha = await request(app).post('/api/auth/register').send({
      email: 'asha@seatcue.local',
      password: 'AshaPassword!1'
    });
    ashaId = regAsha.body.user.id as string;
    const loginAsha = await request(app).post('/api/auth/login').send({
      email: 'asha@seatcue.local',
      password: 'AshaPassword!1'
    });
    ashaToken = loginAsha.body.accessToken as string;

    const regDev = await request(app).post('/api/auth/register').send({
      email: 'dev@seatcue.local',
      password: 'DevPassword!1'
    });
    devId = regDev.body.user.id as string;
    const loginDev = await request(app).post('/api/auth/login').send({
      email: 'dev@seatcue.local',
      password: 'DevPassword!1'
    });
    devToken = loginDev.body.accessToken as string;
  });

  afterAll(async () => {
    await pool.end();
  });

  function buildApp(customPool: Pool = pool) {
    return createApp({
      reservationOnly: true, razorpayKeyId: null, razorpayKeySecret: null,
      pool: customPool,
      jwtSecret: TEST_JWT_SECRET,
      jwtIssuer: 'seatcue-api',
      jwtAudience: 'seatcue-web',
      jwtExpiresInSeconds: 3600,
      corsOrigin: 'http://localhost:5173',
      clock: () => new Date(currentTime.getTime())
    });
  }

  async function createUpcomingEvent(
    app = buildApp(),
    overrides: Partial<{
      code: string;
      name: string;
      venue: string;
      category: string;
      startsAt: string;
      ticketPriceMinor: number;
      capacity: number;
    }> = {}
  ) {
    const res = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'MQ-001',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        category: 'concert',
        startsAt: '2027-03-02T13:00:00.000Z',
        ticketPriceMinor: 75000,
        capacity: 3,
        ...overrides
      });
    expect(res.status).toBe(201);
    return res.body.event as {
      id: string;
      code: string;
      name: string;
      venue: string;
      startsAt: string;
      ticketPriceMinor: number;
      capacity: number;
      seatsAvailable: number;
    };
  }

  it('B01, B02 & B04: books tickets, exhausts inventory to zero and rejects overbooking without writes', async () => {
    const app = buildApp();
    const evt = await createUpcomingEvent(app);

    const b1 = await request(app)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 2 });

    expect(b1.status).toBe(201);
    expect(b1.body.seatsAvailable).toBe(1);
    expect(b1.body.booking).toEqual({
      id: expect.any(String),
      userId: ashaId,
      eventId: evt.id,
      tickets: 2,
      unitPriceMinor: 75000,
      totalPriceMinor: 150000,
      bookedAt: '2027-03-01T10:00:00.000Z',
      status: 'confirmed',
      cancelledAt: null,
      event: {
        id: evt.id,
        code: 'MQ-001',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        startsAt: '2027-03-02T13:00:00.000Z'
      }
    });

    // B04: Requesting 2 when 1 remains fails cleanly
    const overbook = await request(app)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${devToken}`)
      .send({ tickets: 2 });
    expect(overbook.status).toBe(409);
    expect(overbook.body.error.code).toBe('INSUFFICIENT_SEATS');

    // B02: Book final remaining ticket -> 0 left -> subsequent purchase gets 409
    const b2 = await request(app)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${devToken}`)
      .send({ tickets: 1 });
    expect(b2.status).toBe(201);
    expect(b2.body.seatsAvailable).toBe(0);

    const soldOutTry = await request(app)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 1 });
    expect(soldOutTry.status).toBe(409);
    expect(soldOutTry.body.error.code).toBe('INSUFFICIENT_SEATS');

    const dbEvent = await pool.query<{ capacity: number; seats_available: number }>(
      'SELECT capacity, seats_available FROM events WHERE id = $1',
      [evt.id]
    );
    expect(dbEvent.rows[0]).toEqual({ capacity: 3, seats_available: 0 });

    const dbCount = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM bookings WHERE event_id = $1',
      [evt.id]
    );
    expect(dbCount.rows[0]?.count).toBe('2');
  });

  it('B03 & B08: rejects invalid quantities, BigInt total overflow and missing event UUID without writes', async () => {
    const app = buildApp();
    const evt = await createUpcomingEvent(app, {
      code: 'BIG-PRICE',
      ticketPriceMinor: 1_000_000_000,
      capacity: 20_000_000
    });

    const invalidBodies = [
      {},
      { tickets: 0 },
      { tickets: -1 },
      { tickets: 1.5 },
      { tickets: '2' },
      { tickets: true },
      { tickets: 2, unitPriceMinor: 0 },
      { tickets: 10_000_000 } // 1e9 * 1e7 > Number.MAX_SAFE_INTEGER
    ];

    for (const body of invalidBodies) {
      const res = await request(app)
        .post(`/api/events/${evt.id}/book`)
        .set('Authorization', `Bearer ${ashaToken}`)
        .send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    const badUuid = await request(app)
      .post('/api/events/not-a-uuid/book')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 1 });
    expect(badUuid.status).toBe(400);
    expect(badUuid.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(app)
      .post(`/api/events/${MISSING_UUID}/book`)
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 1 });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('EVENT_NOT_FOUND');

    const dbEvent = await pool.query<{ seats_available: number }>(
      'SELECT seats_available FROM events WHERE id = $1',
      [evt.id]
    );
    expect(dbEvent.rows[0]?.seats_available).toBe(20_000_000);

    const bookingCount = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM bookings'
    );
    expect(bookingCount.rows[0]?.count).toBe('0');
  });

  it('B05: enforces strict start-time cutoff on booking (1ms before succeeds, at and after fail)', async () => {
    const app = buildApp();
    const evt = await createUpcomingEvent(app, {
      code: 'CUTOFF-1',
      startsAt: '2027-03-02T13:00:00.000Z',
      capacity: 10
    });

    currentTime = new Date('2027-03-02T12:59:59.999Z');
    const justBefore = await request(app)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 1 });
    expect(justBefore.status).toBe(201);

    currentTime = new Date('2027-03-02T13:00:00.000Z');
    const atStart = await request(app)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${devToken}`)
      .send({ tickets: 1 });
    expect(atStart.status).toBe(409);
    expect(atStart.body.error.code).toBe('EVENT_STARTED');

    currentTime = new Date('2027-03-02T13:00:00.001Z');
    const afterStart = await request(app)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${devToken}`)
      .send({ tickets: 1 });
    expect(afterStart.status).toBe(409);
    expect(afterStart.body.error.code).toBe('EVENT_STARTED');

    const dbEvent = await pool.query<{ seats_available: number }>(
      'SELECT seats_available FROM events WHERE id = $1',
      [evt.id]
    );
    expect(dbEvent.rows[0]?.seats_available).toBe(9);
  });

  it('B06, C01, E06 & E10: isolates history, preserves price snapshots, blocks deletion and locks start time', async () => {
    const app = buildApp();
    const evt = await createUpcomingEvent(app, {
      code: 'MQ-SNAP',
      startsAt: '2027-03-02T13:00:00.000Z',
      ticketPriceMinor: 75000,
      capacity: 5
    });

    const firstBook = await request(app)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 2 });
    expect(firstBook.status).toBe(201);

    // E10: Moving start time fails with EVENT_START_LOCKED once any booking exists
    const moveStart = await request(app)
      .put(`/api/events/${evt.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'MQ-SNAP',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        category: 'concert',
        startsAt: '2027-03-02T14:00:00.000Z',
        ticketPriceMinor: 90000
      });
    expect(moveStart.status).toBe(409);
    expect(moveStart.body.error.code).toBe('EVENT_START_LOCKED');

    // Equivalent instant in +05:30 offset is allowed and updates price cleanly!
    const repriceSameInstant = await request(app)
      .put(`/api/events/${evt.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'MQ-SNAP',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        category: 'concert',
        startsAt: '2027-03-02T18:30:00+05:30',
        ticketPriceMinor: 90000
      });
    expect(repriceSameInstant.status).toBe(200);
    expect(repriceSameInstant.body.event.ticketPriceMinor).toBe(90000);

    // E06: Cannot delete an event with confirmed bookings
    const delWithBookings = await request(app)
      .delete(`/api/events/${evt.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delWithBookings.status).toBe(409);
    expect(delWithBookings.body.error.code).toBe('EVENT_HAS_BOOKINGS');

    // B06: New booking uses new price; Asha's older receipt still holds original 75000 / 150000
    currentTime = new Date('2027-03-01T11:00:00.000Z');
    const devBook = await request(app)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${devToken}`)
      .send({ tickets: 1 });
    expect(devBook.status).toBe(201);
    expect(devBook.body.booking.unitPriceMinor).toBe(90000);
    expect(devBook.body.booking.totalPriceMinor).toBe(90000);

    // Second booking for Asha at same timestamp to test deterministic tiebreak & ordering
    const ashaSecond = await request(app)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 1 });
    expect(ashaSecond.status).toBe(201);

    // C01: Move clock past startsAt; history still includes past events, newest first, isolated per user
    currentTime = new Date('2027-03-03T10:00:00.000Z');

    const ashaHistory = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(ashaHistory.status).toBe(200);
    expect(ashaHistory.body.bookings).toHaveLength(2);
    expect(ashaHistory.body.bookings.every((b: { userId: string }) => b.userId === ashaId)).toBe(true);
    expect(ashaHistory.body.bookings[0].id).toBe(ashaSecond.body.booking.id);
    expect(ashaHistory.body.bookings[0].totalPriceMinor).toBe(90000);
    expect(ashaHistory.body.bookings[1].id).toBe(firstBook.body.booking.id);
    expect(ashaHistory.body.bookings[1].unitPriceMinor).toBe(75000);
    expect(ashaHistory.body.bookings[1].totalPriceMinor).toBe(150000);

    const devHistory = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${devToken}`);
    expect(devHistory.status).toBe(200);
    expect(devHistory.body.bookings).toHaveLength(1);
    expect(devHistory.body.bookings[0].userId).toBe(devId);
    expect(devHistory.body.bookings[0].id).toBe(devBook.body.booking.id);
  });

  it('B07: persists account, event, booking receipt and remaining inventory across API/pool restart', async () => {
    const pool1 = new Pool({ connectionString: testDbUrl });
    const app1 = buildApp(pool1);

    const evt = await createUpcomingEvent(app1, {
      code: 'PERSIST-1',
      ticketPriceMinor: 75000,
      capacity: 3
    });

    const bookRes = await request(app1)
      .post(`/api/events/${evt.id}/book`)
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 2 });
    expect(bookRes.status).toBe(201);
    const savedBookingId = bookRes.body.booking.id as string;

    // Simulate API process restart by disposing pool1 and creating fresh pool2 + app2
    await pool1.end();

    const pool2 = new Pool({ connectionString: testDbUrl });
    try {
      const app2 = buildApp(pool2);
      const loginAgain = await request(app2).post('/api/auth/login').send({
        email: 'asha@seatcue.local',
        password: 'AshaPassword!1'
      });
      expect(loginAgain.status).toBe(200);
      const freshToken = loginAgain.body.accessToken as string;

      const historyRes = await request(app2)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${freshToken}`);
      expect(historyRes.status).toBe(200);
      expect(historyRes.body.bookings).toHaveLength(1);
      expect(historyRes.body.bookings[0]).toMatchObject({
        id: savedBookingId,
        tickets: 2,
        unitPriceMinor: 75000,
        totalPriceMinor: 150000,
        status: 'confirmed'
      });

      const eventsRes = await request(app2)
        .get('/api/events')
        .set('Authorization', `Bearer ${freshToken}`);
      expect(eventsRes.status).toBe(200);
      expect(eventsRes.body.events[0]).toMatchObject({
        id: evt.id,
        capacity: 3,
        seatsAvailable: 1
      });
    } finally {
      await pool2.end();
    }
  });
});
