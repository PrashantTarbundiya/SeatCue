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

describe('M4 Booking Cancellation & Cancelled-History Guards (C02-C07, E06, E10)', () => {
  let pool: Pool;
  let testDbUrl: string;
  let currentTime: Date;
  let adminToken: string;
  let ashaToken: string;
  let devToken: string;

  beforeAll(async () => {
    testDbUrl = resolveDatabaseUrl('test');
    await runMigrations({ target: 'test' });
    pool = new Pool({ connectionString: testDbUrl });
  });

  beforeEach(async () => {
    currentTime = new Date('2027-04-01T10:00:00.000Z');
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
    const ashaLogin = await request(app).post('/api/auth/login').send({
      email: 'asha@seatcue.local',
      password: 'AshaPassword!1'
    });
    ashaToken = ashaLogin.body.accessToken as string;

    await request(app).post('/api/auth/register').send({
      email: 'dev@seatcue.local',
      password: 'DevPassword!1'
    });
    const devLogin = await request(app).post('/api/auth/login').send({
      email: 'dev@seatcue.local',
      password: 'DevPassword!1'
    });
    devToken = devLogin.body.accessToken as string;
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

  async function seedEventAndBooking(app = buildApp()) {
    const evtRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'CAN-1',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        category: 'concert',
        startsAt: '2027-04-02T13:00:00.000Z',
        ticketPriceMinor: 75000,
        capacity: 8
      });
    expect(evtRes.status).toBe(201);
    const eventId = evtRes.body.event.id as string;

    const bookRes = await request(app)
      .post(`/api/events/${eventId}/book`)
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ tickets: 2 });
    expect(bookRes.status).toBe(201);

    return {
      eventId,
      bookingId: bookRes.body.booking.id as string
    };
  }

  it('C02, C05, C07, E06 & E10: cancels owned booking once, blocks repeat cancel, retains receipt and preserves event guards', async () => {
    const app = buildApp();
    const { eventId, bookingId } = await seedEventAndBooking(app);

    // Reprice event to confirm cancelled receipt keeps original INR 750/1,500
    await request(app)
      .put(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'CAN-1',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        category: 'concert',
        startsAt: '2027-04-02T13:00:00.000Z',
        ticketPriceMinor: 90000
      });

    // C02: Cancel before start
    currentTime = new Date('2027-04-01T15:00:00.000Z');
    const cancelRes = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.seatsAvailable).toBe(8);
    expect(cancelRes.body.booking).toMatchObject({
      id: bookingId,
      eventId,
      tickets: 2,
      unitPriceMinor: 75000,
      totalPriceMinor: 150000,
      status: 'cancelled',
      cancelledAt: '2027-04-01T15:00:00.000Z'
    });

    // C05: Second cancellation returns 409 BOOKING_ALREADY_CANCELLED and restores nothing
    currentTime = new Date('2027-04-01T16:00:00.000Z');
    const repeatRes = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(repeatRes.status).toBe(409);
    expect(repeatRes.body.error.code).toBe('BOOKING_ALREADY_CANCELLED');

    const dbEvent = await pool.query<{ capacity: number; seats_available: number }>(
      'SELECT capacity, seats_available FROM events WHERE id = $1',
      [eventId]
    );
    expect(dbEvent.rows[0]).toEqual({ capacity: 8, seats_available: 8 });

    // C07: Cancelled receipt remains in history with original totals and cancellation time
    const historyRes = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.bookings).toHaveLength(1);
    expect(historyRes.body.bookings[0]).toMatchObject({
      id: bookingId,
      tickets: 2,
      unitPriceMinor: 75000,
      totalPriceMinor: 150000,
      status: 'cancelled',
      cancelledAt: '2027-04-01T15:00:00.000Z'
    });

    // E06 & E10: Even with only cancelled bookings, deletion and start-time moves remain blocked
    const deleteRes = await request(app)
      .delete(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteRes.status).toBe(409);
    expect(deleteRes.body.error.code).toBe('EVENT_HAS_BOOKINGS');

    const moveStartRes = await request(app)
      .put(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'CAN-1',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        category: 'concert',
        startsAt: '2027-04-03T13:00:00.000Z',
        ticketPriceMinor: 90000
      });
    expect(moveStartRes.status).toBe(409);
    expect(moveStartRes.body.error.code).toBe('EVENT_START_LOCKED');
  });

  it('C03 & C06: returns 404 BOOKING_NOT_FOUND for foreign, admin and missing bookings and 400 for bad UUID', async () => {
    const app = buildApp();
    const { eventId, bookingId } = await seedEventAndBooking(app);

    const otherUserCancel = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${devToken}`);
    expect(otherUserCancel.status).toBe(404);
    expect(otherUserCancel.body.error.code).toBe('BOOKING_NOT_FOUND');

    const adminCancel = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminCancel.status).toBe(404);
    expect(adminCancel.body.error.code).toBe('BOOKING_NOT_FOUND');

    const missingCancel = await request(app)
      .post(`/api/bookings/${MISSING_UUID}/cancel`)
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(missingCancel.status).toBe(404);
    expect(missingCancel.body.error.code).toBe('BOOKING_NOT_FOUND');

    const invalidUuidCancel = await request(app)
      .post('/api/bookings/not-a-uuid/cancel')
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(invalidUuidCancel.status).toBe(400);
    expect(invalidUuidCancel.body.error.code).toBe('VALIDATION_ERROR');

    const dbState = await pool.query<{ seats_available: number }>(
      'SELECT seats_available FROM events WHERE id = $1',
      [eventId]
    );
    expect(dbState.rows[0]?.seats_available).toBe(6);

    const bookingRow = await pool.query<{ status: string; cancelled_at: Date | null }>(
      'SELECT status, cancelled_at FROM bookings WHERE id = $1',
      [bookingId]
    );
    expect(bookingRow.rows[0]).toEqual({ status: 'confirmed', cancelled_at: null });
  });

  it('C04: refuses cancellation at exact start instant and after start while permitting 1ms before', async () => {
    const app = buildApp();
    const { eventId, bookingId } = await seedEventAndBooking(app);

    currentTime = new Date('2027-04-02T13:00:00.000Z');
    const atStart = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(atStart.status).toBe(409);
    expect(atStart.body.error.code).toBe('EVENT_STARTED');

    currentTime = new Date('2027-04-02T13:00:00.001Z');
    const afterStart = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(afterStart.status).toBe(409);
    expect(afterStart.body.error.code).toBe('EVENT_STARTED');

    const bookingRow = await pool.query<{ status: string; cancelled_at: Date | null }>(
      'SELECT status, cancelled_at FROM bookings WHERE id = $1',
      [bookingId]
    );
    expect(bookingRow.rows[0]).toEqual({ status: 'confirmed', cancelled_at: null });

    // Confirm 1ms before start succeeds
    currentTime = new Date('2027-04-02T12:59:59.999Z');
    const justBefore = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(justBefore.status).toBe(200);
    expect(justBefore.body.seatsAvailable).toBe(8);

    const dbEvent = await pool.query<{ seats_available: number }>(
      'SELECT seats_available FROM events WHERE id = $1',
      [eventId]
    );
    expect(dbEvent.rows[0]?.seats_available).toBe(8);
  });
});
