import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveDatabaseUrl } from '../src/db/pool.js';
import { seedAdmin } from '../src/db/seedAdmin.js';
import type { RazorpayClient } from '../src/services/razorpayClient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const TEST_JWT_SECRET = 'test-jwt-secret-with-at-least-32-chars-12345';
const TEST_RZP_KEY_ID = 'rzp_test_seatcue_key';
const TEST_RZP_KEY_SECRET = 'rzp_test_seatcue_secret_super_private';
const MISSING_UUID = '11111111-1111-1111-1111-111111111111';

function signRazorpay(orderId: string, paymentId: string, secret = TEST_RZP_KEY_SECRET): string {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

describe('Razorpay Payment Gateway Integration (/api/payments/razorpay/*)', () => {
  let pool: Pool;
  let testDbUrl: string;
  let currentTime: Date;
  let adminToken: string;
  let ashaToken: string;
  let ashaId: string;
  let devToken: string;
  let orderCounter: number;

  beforeAll(async () => {
    testDbUrl = resolveDatabaseUrl('test');
    await runMigrations({ target: 'test' });
    pool = new Pool({ connectionString: testDbUrl });
  });

  beforeEach(async () => {
    currentTime = new Date('2027-06-01T10:00:00.000Z');
    orderCounter = 0;
    await pool.query('TRUNCATE TABLE payment_orders, bookings, events, users RESTART IDENTITY CASCADE');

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

    await request(app).post('/api/auth/register').send({
      email: 'dev@seatcue.local',
      password: 'DevPassword!1'
    });
    const loginDev = await request(app).post('/api/auth/login').send({
      email: 'dev@seatcue.local',
      password: 'DevPassword!1'
    });
    devToken = loginDev.body.accessToken as string;
  });

  afterAll(async () => {
    await pool.end();
  });

  function createMockRazorpayClient(): RazorpayClient {
    return {
      fetchPayment: vi.fn(async (id: string) => {
        const row = (await pool.query('SELECT * FROM payment_orders ORDER BY created_at, razorpay_order_id LIMIT 1')).rows[0];
        return { id, status: 'captured', captured: true, order_id: row.razorpay_order_id,
          amount: Number(row.amount_minor), currency: row.currency, amount_refunded: 0 };
      }),
      createOrder: vi.fn(async (params) => {
        orderCounter += 1;
        return {
          id: `order_mock_${orderCounter}`,
          amount: params.amountMinor,
          currency: params.currency,
          receipt: params.receipt,
          status: 'created'
        };
      })
    };
  }

  function buildApp(options: {
    configured?: boolean;
    razorpayClient?: RazorpayClient;
  } = {}) {
    const configured = options.configured ?? true;
    return createApp({
      pool,
      jwtSecret: TEST_JWT_SECRET,
      jwtIssuer: 'seatcue-api',
      jwtAudience: 'seatcue-web',
      jwtExpiresInSeconds: 3600,
      corsOrigin: 'http://localhost:5173',
      clock: () => new Date(currentTime.getTime()),
      reservationOnly: false,
      razorpayWebhookSecret: 'hook-test',
      razorpayKeyId: configured ? TEST_RZP_KEY_ID : null,
      razorpayKeySecret: configured ? TEST_RZP_KEY_SECRET : null,
      razorpayClient: options.razorpayClient ?? createMockRazorpayClient()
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
        code: 'RZP-001',
        name: 'Symphony Under Stars',
        venue: 'Jio World Garden',
        category: 'concert',
        startsAt: '2027-06-02T18:00:00.000Z',
        ticketPriceMinor: 125000,
        capacity: 5,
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

  it('enforces the paid route and deduplicates concurrent free bookings and seat increments', async () => {
    const app = buildApp();
    const paid = await createUpcomingEvent(app);
    const free = await createUpcomingEvent(app, { code: 'FREE', ticketPriceMinor: 0 });
    const book = (id: string, tickets = 1) => request(app).post(`/api/events/${id}/book`)
      .set('Authorization', `Bearer ${ashaToken}`).set('Idempotency-Key', 'book-123').send({ tickets });
    expect((await book(paid.id)).body.error?.code).toBe('PAYMENT_REQUIRED');
    const [first, second] = await Promise.all([book(free.id), book(free.id)]);
    expect(first.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect((await book(free.id, 2)).status).toBe(409);
    const add = () => request(app).post(`/api/events/${free.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`).set('Idempotency-Key', 'add-123').send({ seats: 2 });
    const updates = await Promise.all([add(), add()]);
    expect(updates.map(r => r.body.event.capacity)).toEqual([7, 7]);
    expect(updates[0]!.body.event.seatsAvailable).toBe(6);
  });

  it('pages the catalogue without skipping events at the same start time', async () => {
    const app = buildApp();
    await createUpcomingEvent(app);
    await createUpcomingEvent(app, { code: 'NEXT' });
    const page = (cursor?: string) => request(app).get('/api/events')
      .set('Authorization', `Bearer ${ashaToken}`).query({ limit: 1, cursor });
    const first = await page();
    expect(first.body.events).toHaveLength(1);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await page(first.body.nextCursor);
    expect(second.body.events[0].id).not.toBe(first.body.events[0].id);
    expect(second.body.nextCursor).toBeFalsy();
    expect((await page('bad')).status).toBe(400);
    await pool.query("UPDATE events SET latitude=19, longitude=72 WHERE code='NEXT'");
    const nearby = (cursor?: string) => request(app).get('/api/public/events')
      .query({ limit: 1, lat: 19, lng: 72, cursor });
    const pinned = await nearby();
    expect(pinned.body.events[0]).toMatchObject({ code: 'NEXT', distanceKm: 0 });
    expect((await nearby(pinned.body.nextCursor)).body.events[0].code).toBe('RZP-001');
  });

  it('requires authentication and returns config without leaking secret', async () => {
    const unauth = await request(buildApp()).get('/api/payments/razorpay/config');
    expect(unauth.status).toBe(401);

    const disabledRes = await request(buildApp({ configured: false }))
      .get('/api/payments/razorpay/config')
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(disabledRes.status).toBe(200);
    expect(disabledRes.body).toEqual({ enabled: false, keyId: null });
    expect(JSON.stringify(disabledRes.body)).not.toContain(TEST_RZP_KEY_SECRET);

    const enabledRes = await request(buildApp({ configured: true }))
      .get('/api/payments/razorpay/config')
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(enabledRes.status).toBe(200);
    expect(enabledRes.body).toEqual({ enabled: true, keyId: TEST_RZP_KEY_ID });
    expect(JSON.stringify(enabledRes.body)).not.toContain(TEST_RZP_KEY_SECRET);
  });

  it('returns 503 PAYMENT_GATEWAY_NOT_CONFIGURED on order and verify when unconfigured', async () => {
    const app = buildApp({ configured: false });
    const evt = await createUpcomingEvent(app);

    const orderRes = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: evt.id, tickets: 1 });
    expect(orderRes.status).toBe(503);
    expect(orderRes.body.error.code).toBe('PAYMENT_GATEWAY_NOT_CONFIGURED');

    const verifyRes = await request(app)
      .post('/api/payments/razorpay/verify')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({
        razorpay_order_id: 'order_123',
        razorpay_payment_id: 'pay_456',
        razorpay_signature: 'a'.repeat(64)
      });
    expect(verifyRes.status).toBe(503);
    expect(verifyRes.body.error.code).toBe('PAYMENT_GATEWAY_NOT_CONFIGURED');
  });

  it('validates order creation (UUID, tickets, free event, missing, started, insufficient seats, overflow)', async () => {
    const rzpClient = createMockRazorpayClient();
    const app = buildApp({ razorpayClient: rzpClient });
    const paidEvt = await createUpcomingEvent(app, { code: 'PAID-1', ticketPriceMinor: 50000, capacity: 3 });
    const freeEvt = await createUpcomingEvent(app, { code: 'FREE-1', ticketPriceMinor: 0, capacity: 5 });
    const bigEvt = await createUpcomingEvent(app, {
      code: 'BIG-1',
      ticketPriceMinor: 1_000_000_000,
      capacity: 20_000_000
    });

    const badPayload = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: 'bad', tickets: 1 });
    expect(badPayload.status).toBe(400);
    expect(badPayload.body.error.code).toBe('VALIDATION_ERROR');

    const extraKey = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: paidEvt.id, tickets: 1, amountMinor: 1 });
    expect(extraKey.status).toBe(400);
    expect(extraKey.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: MISSING_UUID, tickets: 1 });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('EVENT_NOT_FOUND');

    const freeAttempt = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: freeEvt.id, tickets: 2 });
    expect(freeAttempt.status).toBe(400);
    expect(freeAttempt.body.error.code).toBe('VALIDATION_ERROR');

    const overflowAttempt = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: bigEvt.id, tickets: 10_000_000 });
    expect(overflowAttempt.status).toBe(400);
    expect(overflowAttempt.body.error.code).toBe('VALIDATION_ERROR');

    const tooManySeats = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: paidEvt.id, tickets: 4 });
    expect(tooManySeats.status).toBe(409);
    expect(tooManySeats.body.error.code).toBe('INSUFFICIENT_SEATS');

    // Move clock to event start time -> EVENT_STARTED
    currentTime = new Date(paidEvt.startsAt);
    const startedAttempt = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: paidEvt.id, tickets: 1 });
    expect(startedAttempt.status).toBe(409);
    expect(startedAttempt.body.error.code).toBe('EVENT_STARTED');

    expect(rzpClient.createOrder).not.toHaveBeenCalled();
  });

  it('creates Razorpay order, rejects invalid signature, verifies & creates booking idempotently, and isolates users', async () => {
    const rzpClient = createMockRazorpayClient();
    const app = buildApp({ razorpayClient: rzpClient });
    const evt = await createUpcomingEvent(app, { ticketPriceMinor: 125000, capacity: 5 });

    const orderRes = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: evt.id, tickets: 2 });

    expect(orderRes.status).toBe(201);
    expect(orderRes.body).toEqual({
      keyId: TEST_RZP_KEY_ID,
      orderId: 'order_mock_1',
      amountMinor: 250000,
      currency: 'INR',
      event: expect.objectContaining({
        id: evt.id,
        code: 'RZP-001',
        ticketPriceMinor: 125000,
        seatsAvailable: 5
      }),
      tickets: 2,
      prefill: { email: 'asha@seatcue.local' }
    });

    // Invalid signature -> 400 INVALID_PAYMENT_SIGNATURE, seats untouched
    const badSigRes = await request(app)
      .post('/api/payments/razorpay/verify')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({
        razorpay_order_id: 'order_mock_1',
        razorpay_payment_id: 'pay_mock_1',
        razorpay_signature: '0'.repeat(64)
      });
    expect(badSigRes.status).toBe(400);
    expect(badSigRes.body.error.code).toBe('INVALID_PAYMENT_SIGNATURE');

    // Foreign user with valid signature -> 404 PAYMENT_ORDER_NOT_FOUND
    const validSig = signRazorpay('order_mock_1', 'pay_mock_1');
    const foreignRes = await request(app)
      .post('/api/payments/razorpay/verify')
      .set('Authorization', `Bearer ${devToken}`)
      .send({
        razorpay_order_id: 'order_mock_1',
        razorpay_payment_id: 'pay_mock_1',
        razorpay_signature: validSig
      });
    expect(foreignRes.status).toBe(404);
    expect(foreignRes.body.error.code).toBe('PAYMENT_ORDER_NOT_FOUND');

    // Valid verify by owner -> 200 creates booking & decrements seats
    const verifyRes = await request(app)
      .post('/api/payments/razorpay/verify')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({
        razorpay_order_id: 'order_mock_1',
        razorpay_payment_id: 'pay_mock_1',
        razorpay_signature: validSig
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.seatsAvailable).toBe(3);
    expect(verifyRes.body.payment).toEqual({
      orderId: 'order_mock_1',
      paymentId: 'pay_mock_1',
      status: 'paid'
    });
    expect(verifyRes.body.booking).toEqual({
      id: expect.any(String),
      userId: ashaId,
      eventId: evt.id,
      tickets: 2,
      unitPriceMinor: 125000,
      totalPriceMinor: 250000,
      bookedAt: '2027-06-01T10:00:00.000Z',
      status: 'confirmed',
      cancelledAt: null,
      event: {
        id: evt.id,
        code: 'RZP-001',
        name: 'Symphony Under Stars',
        venue: 'Jio World Garden',
        startsAt: '2027-06-02T18:00:00.000Z'
      }
    });

    // Idempotent repeat verify returns exact same booking without double-decrementing seats
    const repeatRes = await request(app)
      .post('/api/payments/razorpay/verify')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({
        razorpay_order_id: 'order_mock_1',
        razorpay_payment_id: 'pay_mock_1',
        razorpay_signature: validSig
      });
    expect(repeatRes.status).toBe(200);
    expect(repeatRes.body).toEqual(verifyRes.body);

    const dbEvent = await pool.query<{ seats_available: number }>(
      'SELECT seats_available FROM events WHERE id = $1',
      [evt.id]
    );
    expect(dbEvent.rows[0]?.seats_available).toBe(3);

    // Existing booking & admin oversight endpoints remain 100% consistent
    const adminBookings = await request(app)
      .get('/api/admin/bookings')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminBookings.status).toBe(200);
    expect(adminBookings.body.summary).toEqual({
      totalBookings: 1,
      confirmedBookings: 1,
      cancelledBookings: 0,
      confirmedTickets: 2,
      confirmedRevenueMinor: 250000
    });
  });

  it('marks payment_orders as refund_required when post-capture oversell or start-time race occurs', async () => {
    const app = buildApp();
    const evt = await createUpcomingEvent(app, { capacity: 2, ticketPriceMinor: 50000 });

    // Asha creates a payment order for 2 tickets while 2 seats are available
    const orderRes = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: evt.id, tickets: 2 });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.orderId as string;

    // A concurrent reservation already allocated one seat.
    await pool.query('UPDATE events SET seats_available=1 WHERE id=$1', [evt.id]);
    await pool.query(
      `INSERT INTO bookings(user_id,event_id,tickets,unit_price_minor,total_price_minor)
       SELECT id,$1,1,50000,50000 FROM users WHERE email='dev@seatcue.local'`, [evt.id]
    );

    // Asha completes payment capture and calls verify -> 409 PAYMENT_REFUND_REQUIRED
    const paymentId = 'pay_oversell_99';
    const sig = signRazorpay(orderId, paymentId);
    const verifyRes = await request(app)
      .post('/api/payments/razorpay/verify')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: sig
      });

    expect(verifyRes.status).toBe(409);
    expect(verifyRes.body.error.code).toBe('PAYMENT_REFUND_REQUIRED');
    expect(verifyRes.body.error.message).toContain(paymentId);

    const poRes = await pool.query<{
      status: string;
      razorpay_payment_id: string | null;
      booking_id: string | null;
    }>('SELECT status, razorpay_payment_id, booking_id FROM payment_orders WHERE razorpay_order_id = $1', [
      orderId
    ]);
    expect(poRes.rows[0]).toEqual({
      status: 'refund_required',
      razorpay_payment_id: paymentId,
      booking_id: null
    });

    // Verify capacity = seats_available + confirmed_tickets invariant still holds
    const invRes = await pool.query<{
      capacity: number;
      seats_available: number;
      confirmed_tickets: string;
    }>(
      `SELECT
         e.capacity,
         e.seats_available,
         COALESCE(SUM(b.tickets) FILTER (WHERE b.status = 'confirmed'), 0)::text AS confirmed_tickets
       FROM events e
       LEFT JOIN bookings b ON b.event_id = e.id
       WHERE e.id = $1
       GROUP BY e.id`,
      [evt.id]
    );
    expect(invRes.rows[0]).toEqual({
      capacity: 2,
      seats_available: 1,
      confirmed_tickets: '1'
    });
  });

  it('recovers a missed browser callback, then tracks cancellation through full refund', async () => {
    const gateway = createMockRazorpayClient();
    const app = buildApp({ razorpayClient: gateway });
    const event = await createUpcomingEvent(app);
    const user = `Bearer ${ashaToken}`;
    const order = await request(app).post('/api/payments/razorpay/order').set('Authorization', user)
      .send({ eventId: event.id, tickets: 1 });
    const orderId = order.body.orderId;
    const id = 'pay_recovery';
    const payment = await gateway.fetchPayment(id);
    const verify = () => request(app).post('/api/payments/razorpay/verify').set('Authorization', user)
      .send({ razorpay_order_id: orderId, razorpay_payment_id: id, razorpay_signature: signRazorpay(orderId, id) });
    vi.mocked(gateway.fetchPayment).mockResolvedValueOnce({ ...payment, captured: false, status: 'authorized' });
    expect((await verify()).body.error.code).toBe('PAYMENT_PENDING');
    vi.mocked(gateway.fetchPayment).mockResolvedValueOnce({ ...payment, amount: 1 });
    expect((await verify()).body.error.code).toBe('PAYMENT_ORDER_CONFLICT');
    expect((await pool.query('SELECT * FROM bookings')).rowCount).toBe(0);
    const hook = (event: string, key = 'hook-test') => {
      const body = JSON.stringify({ event, payload: { payment: { entity: { id } }, refund: { entity: { payment_id: id } } } });
      return request(app).post('/api/payments/razorpay/webhook').type('json')
        .set('X-Razorpay-Signature', crypto.createHmac('sha256', key).update(body).digest('hex')).send(body);
    };
    expect((await hook('payment.captured', 'wrong')).status).toBe(400);
    const deliveries = await Promise.all([hook('payment.captured'), hook('payment.captured')]);
    expect(deliveries.map(r => r.status)).toEqual([204,204]);
    const bookings = await pool.query('SELECT id FROM bookings');
    expect(bookings.rowCount).toBe(1);
    const cancel = await request(app).post(`/api/bookings/${bookings.rows[0].id}/cancel`).set('Authorization', user);
    expect(cancel.body.booking.refundStatus).toBe('refund_required');
    expect((await verify()).body.error.code).toBe('PAYMENT_REFUND_REQUIRED');
    const queue = await request(app).get('/api/admin/refunds').set('Authorization', `Bearer ${adminToken}`);
    expect(queue.body.refunds[0].paymentId).toBe(id);
    vi.mocked(gateway.fetchPayment).mockResolvedValue({ ...payment, status: 'refunded', amount_refunded: payment.amount });
    expect((await hook('payment.captured')).status).toBe(204);
    expect((await pool.query('SELECT status FROM payment_orders')).rows[0].status).toBe('refund_required');
    expect((await hook('refund.processed')).status).toBe(204);
    expect((await hook('payment.captured')).status).toBe(204);
    expect((await request(app).get('/api/bookings/me').set('Authorization', user)).body.bookings[0].refundStatus).toBe('refunded');
    expect((await pool.query('SELECT seats_available FROM events')).rows[0].seats_available).toBe(5);
  });

  it('protects active orders but allows deletion after expiry and accounts for late captures', async () => {
    const app = buildApp();
    const evt = await createUpcomingEvent(app);
    const order = await request(app).post('/api/payments/razorpay/order').set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: evt.id, tickets: 1 });
    const remove = () => request(app).delete(`/api/events/${evt.id}`).set('Authorization', `Bearer ${adminToken}`);
    expect((await remove()).body.error.code).toBe('EVENT_CHECKOUT_ACTIVE');
    currentTime = new Date(currentTime.getTime() + 16 * 60000);
    expect((await remove()).status).toBe(204);
    const orderId = order.body.orderId;
    const verify = await request(app).post('/api/payments/razorpay/verify').set('Authorization', `Bearer ${ashaToken}`)
      .send({ razorpay_order_id: orderId, razorpay_payment_id: 'pay_late', razorpay_signature: signRazorpay(orderId, 'pay_late') });
    expect(verify.body.error.code).toBe('PAYMENT_REFUND_REQUIRED');
  });

  it('marks payment_orders as refund_required when event starts between order creation and verify', async () => {
    const app = buildApp();
    const evt = await createUpcomingEvent(app, { capacity: 3, ticketPriceMinor: 50000 });

    const orderRes = await request(app)
      .post('/api/payments/razorpay/order')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({ eventId: evt.id, tickets: 1 });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.orderId as string;

    // Advance clock to exact event start time
    currentTime = new Date(evt.startsAt);

    const paymentId = 'pay_started_race_1';
    const verifyRes = await request(app)
      .post('/api/payments/razorpay/verify')
      .set('Authorization', `Bearer ${ashaToken}`)
      .send({
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: signRazorpay(orderId, paymentId)
      });

    expect(verifyRes.status).toBe(409);
    expect(verifyRes.body.error.code).toBe('PAYMENT_REFUND_REQUIRED');
    expect(verifyRes.body.error.message).toContain(paymentId);

    const poRes = await pool.query<{
      status: string;
      razorpay_payment_id: string | null;
      booking_id: string | null;
    }>('SELECT status, razorpay_payment_id, booking_id FROM payment_orders WHERE razorpay_order_id = $1', [
      orderId
    ]);
    expect(poRes.rows[0]).toEqual({
      status: 'refund_required',
      razorpay_payment_id: paymentId,
      booking_id: null
    });
  });
});
