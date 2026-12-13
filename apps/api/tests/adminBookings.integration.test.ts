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

describe('Admin Bookings Oversight (GET /api/admin/bookings)', () => {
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
    currentTime = new Date('2027-05-01T10:00:00.000Z');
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

  function buildApp() {
    return createApp({
      reservationOnly: true, razorpayKeyId: null, razorpayKeySecret: null,
      pool,
      jwtSecret: TEST_JWT_SECRET,
      jwtIssuer: 'seatcue-api',
      jwtAudience: 'seatcue-web',
      jwtExpiresInSeconds: 3600,
      corsOrigin: 'http://localhost:5173',
      clock: () => new Date(currentTime.getTime())
    });
  }

  async function createEvent(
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
        startsAt: '2027-05-10T18:30:00.000Z',
        ticketPriceMinor: 75000,
        capacity: 20,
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
    };
  }

  it('rejects unauthenticated requests with 401 and regular users with 403 ADMIN_REQUIRED', async () => {
    const app = buildApp();

    const unauth = await request(app).get('/api/admin/bookings');
    expect(unauth.status).toBe(401);
    expect(unauth.body.error.code).toBe('AUTH_REQUIRED');

    const regularUser = await request(app)
      .get('/api/admin/bookings')
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(regularUser.status).toBe(403);
    expect(regularUser.body.error.code).toBe('ADMIN_REQUIRED');
  });

  it('rejects invalid eventId or status query params with 400 VALIDATION_ERROR and fieldErrors', async () => {
    const app = buildApp();

    const badEventId = await request(app)
      .get('/api/admin/bookings?eventId=not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badEventId.status).toBe(400);
    expect(badEventId.body.error.code).toBe('VALIDATION_ERROR');
    expect(badEventId.body.error.fieldErrors?.eventId).toBeDefined();

    const badStatus = await request(app)
      .get('/api/admin/bookings?status=pending')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badStatus.status).toBe(400);
    expect(badStatus.body.error.code).toBe('VALIDATION_ERROR');
    expect(badStatus.body.error.fieldErrors?.status).toBeDefined();
  });

  it('lists purchases with customerEmail, INR totals, accurate summary, deterministic ordering, filters, and zero passwordHash leakage', async () => {
    const app = buildApp();
    const concert = await createEvent(app, {
      code: 'MQ-001',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      ticketPriceMinor: 75000
    });
    const summit = await createEvent(app, {
      code: 'CONF-02',
      name: 'Systems Summit',
      venue: 'Civic Arena',
      category: 'conference',
      startsAt: '2027-05-12T09:00:00.000Z',
      ticketPriceMinor: 125000
    });

    // Booking 1 (t=10:00): Asha books 2 tickets for concert (confirmed, 150000 minor)
    const b1 = await request(app)
      .post(`/api/events/${concert.id}/book`)
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 2 });
    expect(b1.status).toBe(201);
    const b1Id = b1.body.booking.id as string;

    // Booking 2 (t=10:05): Dev books 3 tickets for concert, then cancels at t=10:06
    currentTime = new Date('2027-05-01T10:05:00.000Z');
    const b2 = await request(app)
      .post(`/api/events/${concert.id}/book`)
      .set('Authorization', `Bearer ${devToken}`)
      .send({ tickets: 3 });
    expect(b2.status).toBe(201);
    const b2Id = b2.body.booking.id as string;

    currentTime = new Date('2027-05-01T10:06:00.000Z');
    const c2 = await request(app)
      .post(`/api/bookings/${b2Id}/cancel`)
      .set('Authorization', `Bearer ${devToken}`);
    expect(c2.status).toBe(200);

    // Booking 3 & 4 (both at t=10:10): test bookedAt DESC, id DESC tie-breaker
    currentTime = new Date('2027-05-01T10:10:00.000Z');
    const b3 = await request(app)
      .post(`/api/events/${summit.id}/book`)
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 1 });
    expect(b3.status).toBe(201);
    const b3Id = b3.body.booking.id as string;

    const b4 = await request(app)
      .post(`/api/events/${concert.id}/book`)
      .set('Authorization', `Bearer ${devToken}`)
      .send({ tickets: 4 });
    expect(b4.status).toBe(201);
    const b4Id = b4.body.booking.id as string;

    // Admin still gets 404 when attempting to cancel another user's booking (C03 guard)
    const adminCancelOther = await request(app)
      .post(`/api/bookings/${b1Id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminCancelOther.status).toBe(404);
    expect(adminCancelOther.body.error.code).toBe('BOOKING_NOT_FOUND');

    // Full unfiltered list
    const allRes = await request(app)
      .get('/api/admin/bookings')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allRes.status).toBe(200);
    expect(allRes.body.summary).toEqual({
      totalBookings: 4,
      confirmedBookings: 3,
      cancelledBookings: 1,
      confirmedTickets: 7,
      confirmedRevenueMinor: 575000
    });

    const bookings = allRes.body.bookings as Array<{
      id: string;
      userId: string;
      customerEmail: string;
      eventId: string;
      tickets: number;
      unitPriceMinor: number;
      totalPriceMinor: number;
      bookedAt: string;
      status: string;
      cancelledAt: string | null;
      event: {
        id: string;
        code: string;
        name: string;
        venue: string;
        startsAt: string;
      };
    }>;
    expect(bookings).toHaveLength(4);

    // Check bookedAt DESC, id DESC tie-break for bookings at 10:10
    const expectedSameTimeOrder = [b3Id, b4Id].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
    expect(bookings.map((item) => item.id)).toEqual([
      ...expectedSameTimeOrder,
      b2Id,
      b1Id
    ]);

    const ashaConcertBooking = bookings.find((item) => item.id === b1Id);
    expect(ashaConcertBooking).toEqual({
      id: b1Id,
      userId: ashaId,
      customerEmail: 'asha@seatcue.local',
      eventId: concert.id,
      tickets: 2,
      unitPriceMinor: 75000,
      totalPriceMinor: 150000,
      bookedAt: '2027-05-01T10:00:00.000Z',
      status: 'confirmed',
      cancelledAt: null,
      event: {
        id: concert.id,
        code: 'MQ-001',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        startsAt: '2027-05-10T18:30:00.000Z'
      }
    });

    const devCancelledBooking = bookings.find((item) => item.id === b2Id);
    expect(devCancelledBooking).toMatchObject({
      id: b2Id,
      userId: devId,
      customerEmail: 'dev@seatcue.local',
      status: 'cancelled',
      cancelledAt: '2027-05-01T10:06:00.000Z',
      tickets: 3,
      totalPriceMinor: 225000
    });

    // Zero passwordHash / password_hash leakage
    const serialized = JSON.stringify(allRes.body);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('password_hash');
    expect(serialized).not.toContain('$argon2id$');

    // Filter by eventId
    const concertOnlyRes = await request(app)
      .get(`/api/admin/bookings?eventId=${concert.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(concertOnlyRes.status).toBe(200);
    expect(concertOnlyRes.body.bookings).toHaveLength(3);
    expect(concertOnlyRes.body.summary).toEqual({
      totalBookings: 3,
      confirmedBookings: 2,
      cancelledBookings: 1,
      confirmedTickets: 6,
      confirmedRevenueMinor: 450000
    });

    // Filter by status=cancelled
    const cancelledOnlyRes = await request(app)
      .get('/api/admin/bookings?status=cancelled')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(cancelledOnlyRes.status).toBe(200);
    expect(cancelledOnlyRes.body.bookings).toHaveLength(1);
    expect(cancelledOnlyRes.body.bookings[0].id).toBe(b2Id);
    expect(cancelledOnlyRes.body.summary).toEqual({
      totalBookings: 1,
      confirmedBookings: 0,
      cancelledBookings: 1,
      confirmedTickets: 0,
      confirmedRevenueMinor: 0
    });

    // Combined eventId + status=confirmed filter
    const summitConfirmedRes = await request(app)
      .get(`/api/admin/bookings?eventId=${summit.id}&status=confirmed`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(summitConfirmedRes.status).toBe(200);
    expect(summitConfirmedRes.body.bookings).toHaveLength(1);
    expect(summitConfirmedRes.body.bookings[0].id).toBe(b3Id);
    expect(summitConfirmedRes.body.summary).toEqual({
      totalBookings: 1,
      confirmedBookings: 1,
      cancelledBookings: 0,
      confirmedTickets: 1,
      confirmedRevenueMinor: 125000
    });
  });
});
