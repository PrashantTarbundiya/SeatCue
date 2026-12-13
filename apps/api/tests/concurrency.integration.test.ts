import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Client, Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type TestHooks } from '../src/app.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveDatabaseUrl } from '../src/db/pool.js';
import { seedAdmin } from '../src/db/seedAdmin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const TEST_JWT_SECRET = 'test-jwt-secret-with-at-least-32-chars-12345';

function createTwoPartyBarrier(): {
  wait: () => Promise<void>;
  getArrivals: () => number;
} {
  let arrived = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    wait: async () => {
      arrived += 1;
      if (arrived >= 2) {
        release();
      }
      await gate;
    },
    getArrivals: () => arrived
  };
}

async function waitForLockWaiters(pool: Pool, expectedWaiters: number): Promise<void> {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const res = await pool.query<{ waiters: number }>(
      `SELECT COUNT(*)::int AS waiters
       FROM pg_stat_activity
       WHERE datname = current_database()
         AND state = 'active'
         AND wait_event_type = 'Lock'`
    );
    if ((res.rows[0]?.waiters ?? 0) >= expectedWaiters) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${expectedWaiters} PostgreSQL lock waiter(s).`);
}

async function waitUntilDbTimePasses(pool: Pool, targetIso: string): Promise<void> {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const res = await pool.query<{ passed: boolean }>(
      `SELECT (clock_timestamp() >= $1::timestamptz + interval '20 milliseconds') AS passed`,
      [targetIso]
    );
    if (res.rows[0]?.passed) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error('Timed out waiting for PostgreSQL clock_timestamp() to cross event cutoff.');
}

async function assertInventoryInvariant(pool: Pool, eventId: string): Promise<{
  capacity: number;
  seatsAvailable: number;
  confirmedTickets: number;
}> {
  const res = await pool.query<{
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
    [eventId]
  );
  const row = res.rows[0]!;
  const confirmedTickets = Number(row.confirmed_tickets);
  expect(row.capacity).toBe(row.seats_available + confirmedTickets);
  return {
    capacity: row.capacity,
    seatsAvailable: row.seats_available,
    confirmedTickets
  };
}

describe('M4 Concurrency Races, Rollbacks & Lock-Held-Past-Cutoff (X01-X07)', () => {
  let pool: Pool;
  let testDbUrl: string;
  let adminToken: string;
  let ashaToken: string;
  let devToken: string;

  beforeAll(async () => {
    testDbUrl = resolveDatabaseUrl('test');
    await runMigrations({ target: 'test' });
    pool = new Pool({ connectionString: testDbUrl, max: 12 });
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE TABLE bookings, events, users RESTART IDENTITY CASCADE');

    const app = createApp({
      reservationOnly: true, razorpayKeyId: null, razorpayKeySecret: null,
      pool,
      jwtSecret: TEST_JWT_SECRET,
      jwtIssuer: 'seatcue-api',
      jwtAudience: 'seatcue-web',
      jwtExpiresInSeconds: 3600,
      corsOrigin: 'http://localhost:5173'
    });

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

  async function withRunningServer<T>(
    testHooks: TestHooks | undefined,
    fn: (baseUrl: string) => Promise<T>
  ): Promise<T> {
    const app = createApp({
      reservationOnly: true, razorpayKeyId: null, razorpayKeySecret: null,
      pool,
      jwtSecret: TEST_JWT_SECRET,
      jwtIssuer: 'seatcue-api',
      jwtAudience: 'seatcue-web',
      jwtExpiresInSeconds: 3600,
      corsOrigin: 'http://localhost:5173',
      testHooks
    });

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      return await fn(baseUrl);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  }

  async function createFutureEvent(baseUrl: string, overrides: Record<string, unknown> = {}) {
    const res = await fetch(`${baseUrl}/api/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        code: 'RACE-1',
        name: 'Race Show',
        venue: 'Main Hall',
        category: 'concert',
        startsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        ticketPriceMinor: 75000,
        capacity: 1,
        ...overrides
      })
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      event: { id: string; startsAt: string; capacity: number; seatsAvailable: number };
    };
    return body.event;
  }

  it('X01: serializes two concurrent buyers for the last seat (one 201, one 409, zero remaining)', async () => {
    await withRunningServer(undefined, async (baseUrl) => {
      const evt = await createFutureEvent(baseUrl, { code: 'X01-LAST', capacity: 1 });

      const locker = new Client({ connectionString: testDbUrl });
      await locker.connect();
      try {
        await locker.query('BEGIN');
        await locker.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [evt.id]);

        const reqA = fetch(`${baseUrl}/api/events/${evt.id}/book`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ashaToken}`
          },
          body: JSON.stringify({ tickets: 1 })
        });
        const reqB = fetch(`${baseUrl}/api/events/${evt.id}/book`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${devToken}`
          },
          body: JSON.stringify({ tickets: 1 })
        });

        await waitForLockWaiters(pool, 2);
        await locker.query('COMMIT');

        const [resA, resB] = await Promise.all([reqA, reqB]);
        const statuses = [resA.status, resB.status].sort((a, b) => a - b);
        expect(statuses).toEqual([201, 409]);

        const loserBody = (await (resA.status === 409 ? resA : resB).json()) as {
          error: { code: string };
        };
        expect(loserBody.error.code).toBe('INSUFFICIENT_SEATS');

        const invariant = await assertInventoryInvariant(pool, evt.id);
        expect(invariant).toEqual({
          capacity: 1,
          seatsAvailable: 0,
          confirmedTickets: 1
        });
      } finally {
        await locker.end();
      }
    });
  });

  it('X02: serializes two concurrent cancellations for one booking (one 200, one 409, one restoration)', async () => {
    await withRunningServer(undefined, async (baseUrl) => {
      const evt = await createFutureEvent(baseUrl, { code: 'X02-CAN', capacity: 5 });

      const bookRes = await fetch(`${baseUrl}/api/events/${evt.id}/book`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ashaToken}`
        },
        body: JSON.stringify({ tickets: 3 })
      });
      const bookBody = (await bookRes.json()) as { booking: { id: string } };
      const bookingId = bookBody.booking.id;

      const locker = new Client({ connectionString: testDbUrl });
      await locker.connect();
      try {
        await locker.query('BEGIN');
        await locker.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [evt.id]);

        const c1 = fetch(`${baseUrl}/api/bookings/${bookingId}/cancel`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ashaToken}` }
        });
        const c2 = fetch(`${baseUrl}/api/bookings/${bookingId}/cancel`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ashaToken}` }
        });

        await waitForLockWaiters(pool, 2);
        await locker.query('COMMIT');

        const [res1, res2] = await Promise.all([c1, c2]);
        const statuses = [res1.status, res2.status].sort((a, b) => a - b);
        expect(statuses).toEqual([200, 409]);

        const conflictBody = (await (res1.status === 409 ? res1 : res2).json()) as {
          error: { code: string };
        };
        expect(conflictBody.error.code).toBe('BOOKING_ALREADY_CANCELLED');

        const invariant = await assertInventoryInvariant(pool, evt.id);
        expect(invariant).toEqual({
          capacity: 5,
          seatsAvailable: 5,
          confirmedTickets: 0
        });
      } finally {
        await locker.end();
      }
    });
  });

  it('X03: settles two concurrent writers racing for the same normalized event code (one succeeds, one gets 409 with no partial edit)', async () => {
    const insertBarrier = createTwoPartyBarrier();
    const updateBarrier = createTwoPartyBarrier();
    await withRunningServer(
      { beforeEventInsert: insertBarrier.wait, beforeEventUpdate: updateBarrier.wait },
      async (baseUrl) => {
        const payload1 = {
          code: '  race-code ',
          name: 'First Event',
          venue: 'Hall A',
          category: 'concert',
          startsAt: new Date(Date.now() + 3600_000).toISOString(),
          ticketPriceMinor: 50000,
          capacity: 10
        };
        const payload2 = {
          code: 'RACE-CODE',
          name: 'Second Event',
          venue: 'Hall B',
          category: 'theatre',
          startsAt: new Date(Date.now() + 7200_000).toISOString(),
          ticketPriceMinor: 60000,
          capacity: 20
        };

        const [r1, r2] = await Promise.all([
          fetch(`${baseUrl}/api/events`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminToken}`
            },
            body: JSON.stringify(payload1)
          }),
          fetch(`${baseUrl}/api/events`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminToken}`
            },
            body: JSON.stringify(payload2)
          })
        ]);

        expect(insertBarrier.getArrivals()).toBe(2);
        const statuses = [r1.status, r2.status].sort((a, b) => a - b);
        expect(statuses).toEqual([201, 409]);

        const insertLoserBody = (await (r1.status === 409 ? r1 : r2).json()) as {
          error: { code: string };
        };
        expect(insertLoserBody.error.code).toBe('EVENT_CODE_EXISTS');

        const rows = await pool.query<{ code: string }>(
          "SELECT code FROM events WHERE code = 'RACE-CODE'"
        );
        expect(rows.rows).toHaveLength(1);

        // Also race two concurrent PUT updates targeting the same normalized code
        const evtA = await createFutureEvent(baseUrl, {
          code: 'EDIT-A',
          name: 'Original A',
          venue: 'Venue A',
          ticketPriceMinor: 40000,
          capacity: 10
        });
        const evtB = await createFutureEvent(baseUrl, {
          code: 'EDIT-B',
          name: 'Original B',
          venue: 'Venue B',
          ticketPriceMinor: 50000,
          capacity: 10
        });

        const [u1, u2] = await Promise.all([
          fetch(`${baseUrl}/api/events/${evtA.id}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminToken}`
            },
            body: JSON.stringify({
              code: ' shared-edit ',
              name: 'Updated A',
              venue: 'New Venue A',
              category: 'concert',
              startsAt: evtA.startsAt,
              ticketPriceMinor: 99000
            })
          }),
          fetch(`${baseUrl}/api/events/${evtB.id}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminToken}`
            },
            body: JSON.stringify({
              code: 'SHARED-EDIT',
              name: 'Updated B',
              venue: 'New Venue B',
              category: 'concert',
              startsAt: evtB.startsAt,
              ticketPriceMinor: 88000
            })
          })
        ]);

        expect(updateBarrier.getArrivals()).toBe(2);
        const putStatuses = [u1.status, u2.status].sort((a, b) => a - b);
        expect(putStatuses).toEqual([200, 409]);

        const putLoserBody = (await (u1.status === 409 ? u1 : u2).json()) as {
          error: { code: string };
        };
        expect(putLoserBody.error.code).toBe('EVENT_CODE_EXISTS');

        const loserId = u1.status === 409 ? evtA.id : evtB.id;
        const expectedOriginal =
          u1.status === 409
            ? { code: 'EDIT-A', name: 'Original A', venue: 'Venue A', ticket_price_minor: '40000' }
            : { code: 'EDIT-B', name: 'Original B', venue: 'Venue B', ticket_price_minor: '50000' };
        const loserRow = await pool.query<{
          code: string;
          name: string;
          venue: string;
          ticket_price_minor: string;
        }>(
          'SELECT code, name, venue, ticket_price_minor::text FROM events WHERE id = $1',
          [loserId]
        );
        expect(loserRow.rows[0]).toEqual(expectedOriginal);
      }
    );
  });

  it('X04: serializes a booking against a price edit so receipt uses complete pre-edit or post-edit pricing', async () => {
    await withRunningServer(undefined, async (baseUrl) => {
      const evt = await createFutureEvent(baseUrl, {
        code: 'X04-PRICE',
        ticketPriceMinor: 75000,
        capacity: 4
      });

      const locker = new Client({ connectionString: testDbUrl });
      await locker.connect();
      try {
        await locker.query('BEGIN');
        await locker.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [evt.id]);

        const bookReq = fetch(`${baseUrl}/api/events/${evt.id}/book`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ashaToken}`
          },
          body: JSON.stringify({ tickets: 2 })
        });
        const editReq = fetch(`${baseUrl}/api/events/${evt.id}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
          },
          body: JSON.stringify({
            code: 'X04-PRICE',
            name: 'Race Show Updated',
            venue: 'Main Hall',
            category: 'concert',
            startsAt: evt.startsAt,
            ticketPriceMinor: 90000
          })
        });

        await waitForLockWaiters(pool, 2);
        await locker.query('COMMIT');

        const [bookRes, editRes] = await Promise.all([bookReq, editReq]);
        expect(bookRes.status).toBe(201);
        expect(editRes.status).toBe(200);

        const bookBody = (await bookRes.json()) as {
          booking: { unitPriceMinor: number; totalPriceMinor: number; tickets: number };
        };
        expect([75000, 90000]).toContain(bookBody.booking.unitPriceMinor);
        expect(bookBody.booking.totalPriceMinor).toBe(
          bookBody.booking.unitPriceMinor * bookBody.booking.tickets
        );

        const invariant = await assertInventoryInvariant(pool, evt.id);
        expect(invariant).toEqual({
          capacity: 4,
          seatsAvailable: 2,
          confirmedTickets: 2
        });
      } finally {
        await locker.end();
      }
    });
  });

  it('X05: reconciles capacity, availability and confirmed sum when racing add-seats against booking and cancellation', async () => {
    await withRunningServer(undefined, async (baseUrl) => {
      const evt = await createFutureEvent(baseUrl, {
        code: 'X05-INV',
        capacity: 5
      });

      const initialBook = await fetch(`${baseUrl}/api/events/${evt.id}/book`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ashaToken}`
        },
        body: JSON.stringify({ tickets: 2 })
      });
      const initialBody = (await initialBook.json()) as { booking: { id: string } };

      const locker = new Client({ connectionString: testDbUrl });
      await locker.connect();
      try {
        // Race add-seats (+5) against Dev's booking (2 tickets) and Asha's cancellation (2 tickets)
        await locker.query('BEGIN');
        await locker.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [evt.id]);

        const addSeatsReq = fetch(`${baseUrl}/api/events/${evt.id}/add-seats`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
          },
          body: JSON.stringify({ seats: 5 })
        });
        const devBookReq = fetch(`${baseUrl}/api/events/${evt.id}/book`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${devToken}`
          },
          body: JSON.stringify({ tickets: 2 })
        });
        const cancelReq = fetch(`${baseUrl}/api/bookings/${initialBody.booking.id}/cancel`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ashaToken}` }
        });

        await waitForLockWaiters(pool, 3);
        await locker.query('COMMIT');

        const [addRes, devRes, canRes] = await Promise.all([
          addSeatsReq,
          devBookReq,
          cancelReq
        ]);
        expect(addRes.status).toBe(200);
        expect(devRes.status).toBe(201);
        expect(canRes.status).toBe(200);

        const invariant = await assertInventoryInvariant(pool, evt.id);
        expect(invariant).toEqual({
          capacity: 10,
          seatsAvailable: 8,
          confirmedTickets: 2
        });
      } finally {
        await locker.end();
      }
    });
  });

  it('X06: rolls back both booking and cancellation cleanly when the second DB write fails', async () => {
    const failingHook: TestHooks = {
      beforeSecondWrite: async (_flow, client) => {
        await client.query('SELECT 1 / 0');
      }
    };

    // First create event & baseline booking without failing hook
    let evtId = '';
    let existingBookingId = '';
    await withRunningServer(undefined, async (baseUrl) => {
      const evt = await createFutureEvent(baseUrl, { code: 'X06-RB', capacity: 6 });
      evtId = evt.id;

      const bookRes = await fetch(`${baseUrl}/api/events/${evt.id}/book`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ashaToken}`
        },
        body: JSON.stringify({ tickets: 2 })
      });
      expect(bookRes.status).toBe(201);
      const bookBody = (await bookRes.json()) as { booking: { id: string } };
      existingBookingId = bookBody.booking.id;
    });

    // Now force second write to fail in both booking and cancellation
    await withRunningServer(failingHook, async (baseUrl) => {
      const failedBook = await fetch(`${baseUrl}/api/events/${evtId}/book`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`
        },
        body: JSON.stringify({ tickets: 3 })
      });
      expect(failedBook.status).toBe(500);
      const failedBookBody = (await failedBook.json()) as {
        error: { code: string; requestId?: string };
      };
      expect(failedBookBody.error.code).toBe('INTERNAL_ERROR');
      expect(typeof failedBookBody.error.requestId).toBe('string');
      expect(JSON.stringify(failedBookBody)).not.toContain('division by zero');

      const failedCancel = await fetch(`${baseUrl}/api/bookings/${existingBookingId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ashaToken}` }
      });
      expect(failedCancel.status).toBe(500);
      const failedCancelBody = (await failedCancel.json()) as {
        error: { code: string; requestId?: string };
      };
      expect(failedCancelBody.error.code).toBe('INTERNAL_ERROR');
      expect(typeof failedCancelBody.error.requestId).toBe('string');
    });

    // Fresh DB inspection confirms neither seats nor booking state changed
    const invariant = await assertInventoryInvariant(pool, evtId);
    expect(invariant).toEqual({
      capacity: 6,
      seatsAvailable: 4,
      confirmedTickets: 2
    });

    const bookingRows = await pool.query<{ id: string; status: string; cancelled_at: Date | null }>(
      'SELECT id, status, cancelled_at FROM bookings ORDER BY booked_at ASC'
    );
    expect(bookingRows.rows).toEqual([
      { id: existingBookingId, status: 'confirmed', cancelled_at: null }
    ]);
  });

  it('X07: refuses queued booking and cancellation when event lock is held past the start cutoff', async () => {
    await withRunningServer(undefined, async (baseUrl) => {
      const locker = new Client({ connectionString: testDbUrl });
      await locker.connect();

      try {
        // Case 1: Queued booking crosses cutoff while waiting on event lock
        const dbNowRes = await locker.query<{ starts_at: Date }>(
          `SELECT (clock_timestamp() + interval '400 milliseconds') AS starts_at`
        );
        const bookStartsAt = dbNowRes.rows[0]!.starts_at.toISOString();
        const bookEvt = await createFutureEvent(baseUrl, {
          code: 'X07-BOOK',
          startsAt: bookStartsAt,
          capacity: 4
        });

        await locker.query('BEGIN');
        await locker.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [bookEvt.id]);

        const queuedBook = fetch(`${baseUrl}/api/events/${bookEvt.id}/book`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ashaToken}`
          },
          body: JSON.stringify({ tickets: 1 })
        });

        await waitForLockWaiters(pool, 1);
        await waitUntilDbTimePasses(pool, bookStartsAt);
        await locker.query('COMMIT');

        const queuedBookRes = await queuedBook;
        expect(queuedBookRes.status).toBe(409);
        const queuedBookBody = (await queuedBookRes.json()) as { error: { code: string } };
        expect(queuedBookBody.error.code).toBe('EVENT_STARTED');

        expect(await assertInventoryInvariant(pool, bookEvt.id)).toEqual({
          capacity: 4,
          seatsAvailable: 4,
          confirmedTickets: 0
        });

        // Case 2: Queued cancellation crosses cutoff while waiting on event lock
        const cancelTimeRes = await locker.query<{ starts_at: Date }>(
          `SELECT (clock_timestamp() + interval '500 milliseconds') AS starts_at`
        );
        const cancelStartsAt = cancelTimeRes.rows[0]!.starts_at.toISOString();
        const cancelEvt = await createFutureEvent(baseUrl, {
          code: 'X07-CAN',
          startsAt: cancelStartsAt,
          capacity: 4
        });

        const initialBookRes = await fetch(`${baseUrl}/api/events/${cancelEvt.id}/book`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ashaToken}`
          },
          body: JSON.stringify({ tickets: 2 })
        });
        expect(initialBookRes.status).toBe(201);
        const initialBookBody = (await initialBookRes.json()) as { booking: { id: string } };

        await locker.query('BEGIN');
        await locker.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [cancelEvt.id]);

        const queuedCancel = fetch(`${baseUrl}/api/bookings/${initialBookBody.booking.id}/cancel`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ashaToken}` }
        });

        await waitForLockWaiters(pool, 1);
        await waitUntilDbTimePasses(pool, cancelStartsAt);
        await locker.query('COMMIT');

        const queuedCancelRes = await queuedCancel;
        expect(queuedCancelRes.status).toBe(409);
        const queuedCancelBody = (await queuedCancelRes.json()) as { error: { code: string } };
        expect(queuedCancelBody.error.code).toBe('EVENT_STARTED');

        expect(await assertInventoryInvariant(pool, cancelEvt.id)).toEqual({
          capacity: 4,
          seatsAvailable: 2,
          confirmedTickets: 2
        });
      } finally {
        await locker.end();
      }
    });
  });
});
