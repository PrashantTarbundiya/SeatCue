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

describe('M2 Event Catalogue Management & Discovery (E01-E05, E07-E09, S01-S08)', () => {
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

  it('E01 & E02: creates event with normalized fields and rejects duplicate normalized codes', async () => {
    const app = buildApp();

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: '  mq-001  ',
        name: '  Midnight Quartet  ',
        venue: '  Harbour Hall  ',
        category: 'concert',
        startsAt: '2027-02-01T18:30:00+05:30',
        ticketPriceMinor: 75000,
        capacity: 3
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.event).toEqual({
      id: expect.any(String),
      code: 'MQ-001',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      category: 'concert',
      startsAt: '2027-02-01T13:00:00.000Z',
      ticketPriceMinor: 75000,
      capacity: 3,
      seatsAvailable: 3
    });

    const dupRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'mq-001',
        name: 'Another Show',
        venue: 'Other Hall',
        category: 'theatre',
        startsAt: '2027-02-02T13:00:00Z',
        ticketPriceMinor: 50000,
        capacity: 10
      });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('EVENT_CODE_EXISTS');

    const countRes = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM events');
    expect(countRes.rows[0]?.count).toBe('1');
  });

  it('E03, E04 & E10 (started edit): updates event keeping own code/inventory, blocks duplicate code and started edits', async () => {
    const app = buildApp();

    const first = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SHOW-A',
        name: 'Show Alpha',
        venue: 'Hall A',
        category: 'concert',
        startsAt: '2027-01-10T10:00:00Z',
        ticketPriceMinor: 50000,
        capacity: 20
      });
    const firstId = first.body.event.id as string;

    await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SHOW-B',
        name: 'Show Beta',
        venue: 'Hall B',
        category: 'conference',
        startsAt: '2027-01-12T10:00:00Z',
        ticketPriceMinor: 90000,
        capacity: 15
      });

    // Update keeping own code (different casing/whitespace)
    const updateSelf = await request(app)
      .put(`/api/events/${firstId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: '  show-a ',
        name: 'Show Alpha Revised',
        venue: 'Grand Hall A',
        category: 'theatre',
        startsAt: '2027-01-11T12:00:00Z',
        ticketPriceMinor: 65000
      });

    expect(updateSelf.status).toBe(200);
    expect(updateSelf.body.event).toEqual({
      id: firstId,
      code: 'SHOW-A',
      name: 'Show Alpha Revised',
      venue: 'Grand Hall A',
      category: 'theatre',
      startsAt: '2027-01-11T12:00:00.000Z',
      ticketPriceMinor: 65000,
      capacity: 20,
      seatsAvailable: 20
    });

    // Collision with another event's code leaves original untouched
    const collision = await request(app)
      .put(`/api/events/${firstId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: ' show-b ',
        name: 'Should Not Save',
        venue: 'Nowhere',
        category: 'other',
        startsAt: '2027-01-11T12:00:00Z',
        ticketPriceMinor: 1000
      });
    expect(collision.status).toBe(409);
    expect(collision.body.error.code).toBe('EVENT_CODE_EXISTS');

    const rowAfterCollision = await pool.query<{ code: string; name: string }>(
      'SELECT code, name FROM events WHERE id = $1',
      [firstId]
    );
    expect(rowAfterCollision.rows[0]).toEqual({ code: 'SHOW-A', name: 'Show Alpha Revised' });

    // Missing event UUID and bad UUID
    const missingPut = await request(app)
      .put(`/api/events/${MISSING_UUID}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'MISS-1',
        name: 'Missing',
        venue: 'Hall',
        category: 'other',
        startsAt: '2027-01-20T10:00:00Z',
        ticketPriceMinor: 100
      });
    expect(missingPut.status).toBe(404);
    expect(missingPut.body.error.code).toBe('EVENT_NOT_FOUND');

    const badUuidPut = await request(app)
      .put('/api/events/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(badUuidPut.status).toBe(400);
    expect(badUuidPut.body.error.code).toBe('VALIDATION_ERROR');

    // Advance clock to exact start instant -> 409 EVENT_STARTED
    currentTime = new Date('2027-01-11T12:00:00.000Z');
    const startedPut = await request(app)
      .put(`/api/events/${firstId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SHOW-A',
        name: 'Too Late Edit',
        venue: 'Grand Hall A',
        category: 'theatre',
        startsAt: '2027-01-15T12:00:00Z',
        ticketPriceMinor: 99000
      });
    expect(startedPut.status).toBe(409);
    expect(startedPut.body.error.code).toBe('EVENT_STARTED');
  });

  it('E05: deletes an unused event with 204 and returns 404 on subsequent access', async () => {
    const app = buildApp();

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'DEL-1',
        name: 'Disposable Event',
        venue: 'Room 1',
        category: 'other',
        startsAt: '2027-02-01T10:00:00Z',
        ticketPriceMinor: 1000,
        capacity: 5
      });
    const eventId = created.body.event.id as string;

    const delRes = await request(app)
      .delete(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(204);
    expect(delRes.text).toBe('');

    const delAgain = await request(app)
      .delete(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delAgain.status).toBe(404);
    expect(delAgain.body.error.code).toBe('EVENT_NOT_FOUND');

    const badDelete = await request(app)
      .delete('/api/events/bad-id')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badDelete.status).toBe(400);
    expect(badDelete.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('E07 & E08: adds seats accurately and rejects invalid quantities, capacity overflow and started events', async () => {
    const app = buildApp();

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SEATS-1',
        name: 'Expandable Event',
        venue: 'Arena',
        category: 'sports',
        startsAt: '2027-02-01T10:00:00Z',
        ticketPriceMinor: 50000,
        capacity: 10
      });
    const eventId = created.body.event.id as string;

    const addRes = await request(app)
      .post(`/api/events/${eventId}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 50 });
    expect(addRes.status).toBe(200);
    expect(addRes.body.event.capacity).toBe(60);
    expect(addRes.body.event.seatsAvailable).toBe(60);

    for (const badBody of [{ seats: 0 }, { seats: -5 }, { seats: 1.5 }, { seats: '10' }, { seats: 5, capacity: 100 }]) {
      const badRes = await request(app)
        .post(`/api/events/${eventId}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(badBody);
      expect(badRes.status).toBe(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Near PG INT_MAX capacity limit
    const nearMax = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'MAX-CAP',
        name: 'Huge Stadium',
        venue: 'Mega Bowl',
        category: 'sports',
        startsAt: '2027-02-01T10:00:00Z',
        ticketPriceMinor: 1000,
        capacity: 2_147_483_640
      });
    const nearMaxId = nearMax.body.event.id as string;

    const overflowRes = await request(app)
      .post(`/api/events/${nearMaxId}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 10 });
    expect(overflowRes.status).toBe(409);
    expect(overflowRes.body.error.code).toBe('CAPACITY_LIMIT');

    // Started event rejects add-seats
    currentTime = new Date('2027-02-01T10:00:00.000Z');
    const startedAdd = await request(app)
      .post(`/api/events/${eventId}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 5 });
    expect(startedAdd.status).toBe(409);
    expect(startedAdd.body.error.code).toBe('EVENT_STARTED');

    const row = await pool.query<{ capacity: number; seats_available: number }>(
      'SELECT capacity, seats_available FROM events WHERE id = $1',
      [eventId]
    );
    expect(row.rows[0]).toEqual({ capacity: 60, seats_available: 60 });
  });

  it('E09: validates event payloads strictly and permits zero-price zero-capacity future events', async () => {
    const app = buildApp();

    const freeZeroCap = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'FREE-0',
        name: 'Free Showcase',
        venue: 'Open Stage',
        category: 'other',
        startsAt: '2027-03-01T10:00:00Z',
        ticketPriceMinor: 0,
        capacity: 0
      });
    expect(freeZeroCap.status).toBe(201);
    expect(freeZeroCap.body.event.ticketPriceMinor).toBe(0);
    expect(freeZeroCap.body.event.capacity).toBe(0);
    expect(freeZeroCap.body.event.seatsAvailable).toBe(0);

    const invalidPayloads = [
      // Past or equal startsAt
      {
        code: 'PAST-1',
        name: 'Past',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2027-01-01T10:00:00Z',
        ticketPriceMinor: 100,
        capacity: 5
      },
      // Naive datetime
      {
        code: 'NAIVE-1',
        name: 'Naive',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2027-05-01T10:00:00',
        ticketPriceMinor: 100,
        capacity: 5
      },
      // Calendar-invalid Feb 30
      {
        code: 'FEB30',
        name: 'Feb30',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2027-02-30T10:00:00Z',
        ticketPriceMinor: 100,
        capacity: 5
      },
      // Unknown write field seatsAvailable
      {
        code: 'UNK-1',
        name: 'Unknown Field',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2027-05-01T10:00:00Z',
        ticketPriceMinor: 100,
        capacity: 5,
        seatsAvailable: 5
      }
    ];

    for (const payload of invalidPayloads) {
      const res = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Attempt to overwrite capacity on PUT
    const putCapacity = await request(app)
      .put(`/api/events/${freeZeroCap.body.event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'FREE-0',
        name: 'Free Showcase',
        venue: 'Open Stage',
        category: 'other',
        startsAt: '2027-03-01T10:00:00Z',
        ticketPriceMinor: 0,
        capacity: 50
      });
    expect(putCapacity.status).toBe(400);
    expect(putCapacity.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('S01-S08: lists upcoming events at cutoff boundary and filters with AND, literal text, half-open dates and inclusive prices', async () => {
    const app = buildApp();

    async function createEvt(payload: {
      code: string;
      name: string;
      venue: string;
      category: string;
      startsAt: string;
      ticketPriceMinor: number;
      capacity: number;
    }) {
      const res = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload);
      expect(res.status).toBe(201);
      return res.body.event as { id: string; startsAt: string; code: string };
    }

    // Created at 2027-01-01T10:00:00Z; then we'll advance clock to 2027-01-02T10:00:00Z
    const pastEvt = await createEvt({
      code: 'PAST',
      name: 'Past Quartet',
      venue: 'Harbour Hall',
      category: 'concert',
      startsAt: '2027-01-01T12:00:00Z',
      ticketPriceMinor: 50000,
      capacity: 10
    });
    const exactBoundaryEvt = await createEvt({
      code: 'EXACT',
      name: 'Exact Boundary Show',
      venue: 'Harbour Hall',
      category: 'concert',
      startsAt: '2027-01-02T10:00:00Z',
      ticketPriceMinor: 50000,
      capacity: 10
    });
    const freeSoldOutEvt = await createEvt({
      code: 'SOLDOUT',
      name: '100% Free_SoldOut',
      venue: '100%_Arena',
      category: 'other',
      startsAt: '2027-01-03T10:00:00Z',
      ticketPriceMinor: 0,
      capacity: 0
    });
    const sameStartA = await createEvt({
      code: 'SAME-1',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      category: 'concert',
      startsAt: '2027-01-04T18:30:00+05:30', // 13:00Z
      ticketPriceMinor: 75000,
      capacity: 30
    });
    const sameStartB = await createEvt({
      code: 'SAME-2',
      name: 'Chamber Ensemble',
      venue: 'City Theatre',
      category: 'theatre',
      startsAt: '2027-01-04T13:00:00Z',
      ticketPriceMinor: 120000,
      capacity: 20
    });

    // Advance clock to exactBoundaryEvt's startsAt
    currentTime = new Date('2027-01-02T10:00:00.000Z');

    // S01: Upcoming only (> now), includes sold-out, deterministic sort (startsAt ASC, id ASC)
    const listRes = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${userToken}`);
    expect(listRes.status).toBe(200);
    const expectedTieSorted = [sameStartA, sameStartB].sort((a, b) => a.id.localeCompare(b.id));
    expect(listRes.body.events.map((e: { id: string }) => e.id)).toEqual([
      freeSoldOutEvt.id,
      ...expectedTieSorted.map((e) => e.id)
    ]);
    expect(listRes.body.events.some((e: { id: string }) => e.id === pastEvt.id)).toBe(false);
    expect(listRes.body.events.some((e: { id: string }) => e.id === exactBoundaryEvt.id)).toBe(false);

    // S02: Case-insensitive literal substring on name (wildcards % and _ remain literal)
    const literalPercent = await request(app)
      .get('/api/events/search')
      .query({ name: '100% Free_' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(literalPercent.status).toBe(200);
    expect(literalPercent.body.events.map((e: { id: string }) => e.id)).toEqual([freeSoldOutEvt.id]);

    const nameSubstr = await request(app)
      .get('/api/events/search')
      .query({ name: 'QUARTET' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(nameSubstr.body.events.map((e: { id: string }) => e.id)).toEqual([sameStartA.id]);

    // S03: Case-insensitive literal substring on venue
    const venueLiteral = await request(app)
      .get('/api/events/search')
      .query({ venue: '%_arena' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(venueLiteral.body.events.map((e: { id: string }) => e.id)).toEqual([freeSoldOutEvt.id]);

    // S04: Case-insensitive exact category match
    const catMatch = await request(app)
      .get('/api/events/search')
      .query({ category: 'CONCERT' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(catMatch.body.events.map((e: { id: string }) => e.id)).toEqual([sameStartA.id]);

    const catPartial = await request(app)
      .get('/api/events/search')
      .query({ category: 'conc' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(catPartial.status).toBe(200);
    expect(catPartial.body.events).toEqual([]);

    // S05: Half-open [startsFrom, startsBefore) with offset-aware values + single bound
    const halfOpen = await request(app)
      .get('/api/events/search')
      .query({
        startsFrom: '2027-01-03T15:30:00+05:30', // 2027-01-03T10:00:00Z (includes freeSoldOutEvt)
        startsBefore: '2027-01-04T13:00:00Z' // excludes sameStartA & sameStartB
      })
      .set('Authorization', `Bearer ${userToken}`);
    expect(halfOpen.status).toBe(200);
    expect(halfOpen.body.events.map((e: { id: string }) => e.id)).toEqual([freeSoldOutEvt.id]);

    const onlyFrom = await request(app)
      .get('/api/events/search')
      .query({ startsFrom: '2027-01-04T13:00:00Z' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(onlyFrom.body.events.map((e: { id: string }) => e.id)).toEqual(
      expectedTieSorted.map((e) => e.id)
    );

    // S06: Inclusive price bounds + single bound + zero
    const zeroPrice = await request(app)
      .get('/api/events/search')
      .query({ minPriceMinor: '0', maxPriceMinor: '0' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(zeroPrice.body.events.map((e: { id: string }) => e.id)).toEqual([freeSoldOutEvt.id]);

    const inclusivePrice = await request(app)
      .get('/api/events/search')
      .query({ minPriceMinor: '75000', maxPriceMinor: '120000' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(inclusivePrice.body.events.map((e: { id: string }) => e.id)).toEqual(
      expectedTieSorted.map((e) => e.id)
    );

    // S07: Combined AND filters, empty filters mirror list, no matches -> []
    const combined = await request(app)
      .get('/api/events/search')
      .query({
        name: 'quartet',
        venue: 'harbour',
        category: 'concert',
        minPriceMinor: '75000'
      })
      .set('Authorization', `Bearer ${userToken}`);
    expect(combined.body.events.map((e: { id: string }) => e.id)).toEqual([sameStartA.id]);

    const cleared = await request(app)
      .get('/api/events/search')
      .query({ name: '', venue: '', category: '' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(cleared.body.events).toEqual(listRes.body.events);

    const noMatches = await request(app)
      .get('/api/events/search')
      .query({ name: 'quartet', category: 'theatre' })
      .set('Authorization', `Bearer ${userToken}`);
    expect(noMatches.status).toBe(200);
    expect(noMatches.body.events).toEqual([]);

    // S08: Invalid dates, invalid prices, reversed or equal bounds -> 400 + fieldErrors
    const badQueries = [
      { startsFrom: '2027-01-03T10:00:00' },
      { startsFrom: '0000-01-01T00:00:00Z' },
      { startsBefore: '0000-01-01T00:00:00Z' },
      { startsBefore: '2027-02-30T10:00:00Z' },
      { startsFrom: '2027-01-04T05:30:00+05:30', startsBefore: '2027-01-04T00:00:00Z' },
      { startsFrom: '2027-01-05T00:00:00Z', startsBefore: '2027-01-04T00:00:00Z' },
      { minPriceMinor: '-1' },
      { maxPriceMinor: '12.5' },
      { minPriceMinor: '50000', maxPriceMinor: '10000' }
    ];
    for (const q of badQueries) {
      const badRes = await request(app)
        .get('/api/events/search')
        .query(q)
        .set('Authorization', `Bearer ${userToken}`);
      expect(badRes.status).toBe(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
      expect(badRes.body.error.fieldErrors).toBeDefined();
    }
  });
});
