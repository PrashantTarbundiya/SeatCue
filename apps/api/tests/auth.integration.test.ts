import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppLogger } from '../src/app.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveDatabaseUrl } from '../src/db/pool.js';
import { seedAdmin } from '../src/db/seedAdmin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const TEST_JWT_SECRET = 'test-jwt-secret-with-at-least-32-chars-12345';
const TEST_JWT_ISSUER = 'seatcue-api';
const TEST_JWT_AUDIENCE = 'seatcue-web';
const TEST_CORS_ORIGIN = 'http://localhost:5173';
const MISSING_UUID = '11111111-1111-1111-1111-111111111111';

describe('M1 Authentication, RBAC, Rate Limits and Security (A01-A08)', () => {
  let pool: Pool;
  let testDbUrl: string;

  beforeAll(async () => {
    testDbUrl = resolveDatabaseUrl('test');
    await runMigrations({ target: 'test' });
    pool = new Pool({ connectionString: testDbUrl });
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE TABLE bookings, events, users RESTART IDENTITY CASCADE');
  });

  afterAll(async () => {
    await pool.end();
  });

  function buildTestApp(overrides: Parameters<typeof createApp>[0] = {}) {
    return createApp({
      pool,
      jwtSecret: TEST_JWT_SECRET,
      jwtIssuer: TEST_JWT_ISSUER,
      jwtAudience: TEST_JWT_AUDIENCE,
      jwtExpiresInSeconds: 3600,
      corsOrigin: TEST_CORS_ORIGIN,
      ...overrides
    });
  }

  it('A01: registers a valid account with Argon2id hash, user role and no password leaks', async () => {
    const app = buildTestApp();
    const res = await request(app).post('/api/auth/register').send({
      email: '  Asha.Rao@SeatCue.local ',
      password: '  SecretPass123! '
    });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      user: {
        id: expect.any(String),
        email: 'asha.rao@seatcue.local',
        role: 'user'
      }
    });
    expect(res.body.user.password).toBeUndefined();
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.user.password_hash).toBeUndefined();

    const dbRes = await pool.query<{ email: string; password_hash: string; role: string }>(
      'SELECT email, password_hash, role FROM users WHERE id = $1',
      [res.body.user.id]
    );
    expect(dbRes.rows).toHaveLength(1);
    expect(dbRes.rows[0]?.email).toBe('asha.rao@seatcue.local');
    expect(dbRes.rows[0]?.role).toBe('user');
    expect(dbRes.rows[0]?.password_hash.startsWith('$argon2id$')).toBe(true);
    await expect(
      argon2.verify(dbRes.rows[0]!.password_hash, '  SecretPass123! ')
    ).resolves.toBe(true);
  });

  it('A02: rejects invalid registration inputs, malformed JSON, role escalation and duplicate normalized emails', async () => {
    const app = buildTestApp();

    const malformed = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"email": "bad@json"');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');

    const roleAttempt = await request(app).post('/api/auth/register').send({
      email: 'attacker@seatcue.local',
      password: 'ValidPassword123!',
      role: 'admin'
    });
    expect(roleAttempt.status).toBe(400);
    expect(roleAttempt.body.error.code).toBe('VALIDATION_ERROR');
    expect(roleAttempt.body.error.fieldErrors?.role).toBeDefined();

    const weakPass = await request(app).post('/api/auth/register').send({
      email: 'weak@seatcue.local',
      password: 'short'
    });
    expect(weakPass.status).toBe(400);
    expect(weakPass.body.error.code).toBe('VALIDATION_ERROR');

    const first = await request(app).post('/api/auth/register').send({
      email: 'asha@seatcue.local',
      password: 'ValidPassword123!'
    });
    expect(first.status).toBe(201);

    const dup = await request(app).post('/api/auth/register').send({
      email: '  ASHA@SeatCue.LOCAL ',
      password: 'AnotherPassword123!'
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_EXISTS');

    const countRes = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    expect(countRes.rows[0]?.count).toBe('1');
  });

  it('A03 & A04: logs in user/admin with expiring token and returns identical 401 for bad email or password', async () => {
    const app = buildTestApp();

    await request(app).post('/api/auth/register').send({
      email: 'asha@seatcue.local',
      password: 'AshaPassword!1'
    });

    const seededAdmin = await seedAdmin({
      connectionString: testDbUrl,
      email: 'admin@seatcue.local',
      password: 'AdminPassword!1'
    });

    const userLogin = await request(app).post('/api/auth/login').send({
      email: ' ASHA@SeatCue.local ',
      password: 'AshaPassword!1'
    });
    expect(userLogin.status).toBe(200);
    expect(userLogin.body.expiresIn).toBe(3600);
    expect(typeof userLogin.body.accessToken).toBe('string');
    expect(userLogin.body.user).toEqual({
      id: expect.any(String),
      email: 'asha@seatcue.local',
      role: 'user'
    });

    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@seatcue.local',
      password: 'AdminPassword!1'
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user).toEqual({
      id: seededAdmin.id,
      email: 'admin@seatcue.local',
      role: 'admin'
    });

    const wrongPassword = await request(app).post('/api/auth/login').send({
      email: 'asha@seatcue.local',
      password: 'wrong'
    });
    const unknownEmail = await request(app).post('/api/auth/login').send({
      email: 'nobody@seatcue.local',
      password: 'AshaPassword!1'
    });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownEmail.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrongPassword.body.error.message).toBe(unknownEmail.body.error.message);
  });

  it('A05: rejects unauthenticated calls across all nine protected routes with 401', async () => {
    const app = buildTestApp();

    const protectedCalls = [
      request(app).post('/api/events').send({}),
      request(app).get('/api/events'),
      request(app).get('/api/events/search'),
      request(app).put(`/api/events/${MISSING_UUID}`).send({}),
      request(app).delete(`/api/events/${MISSING_UUID}`),
      request(app).post(`/api/events/${MISSING_UUID}/book`).send({ tickets: 1 }),
      request(app).post(`/api/events/${MISSING_UUID}/add-seats`).send({ seats: 5 }),
      request(app).get('/api/bookings/me'),
      request(app).post(`/api/bookings/${MISSING_UUID}/cancel`)
    ];

    const responses = await Promise.all(protectedCalls);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    }
  });

  it('A06: rejects expired, malformed, invalid-signature, wrong-claims and deleted-user tokens, and reads role from DB', async () => {
    const app = buildTestApp();

    const regRes = await request(app).post('/api/auth/register').send({
      email: 'asha@seatcue.local',
      password: 'AshaPassword!1'
    });
    const userId = regRes.body.user.id as string;

    const expiredToken = jwt.sign({ sub: userId, role: 'user' }, TEST_JWT_SECRET, {
      algorithm: 'HS256',
      issuer: TEST_JWT_ISSUER,
      audience: TEST_JWT_AUDIENCE,
      expiresIn: -10
    });
    const wrongSigToken = jwt.sign({ sub: userId, role: 'user' }, 'wrong-secret-different-32-characters', {
      algorithm: 'HS256',
      issuer: TEST_JWT_ISSUER,
      audience: TEST_JWT_AUDIENCE,
      expiresIn: 600
    });
    const wrongIssuerToken = jwt.sign({ sub: userId, role: 'user' }, TEST_JWT_SECRET, {
      algorithm: 'HS256',
      issuer: 'other-issuer',
      audience: TEST_JWT_AUDIENCE,
      expiresIn: 600
    });
    const algNoneToken = [
      Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'),
      Buffer.from(
        JSON.stringify({
          sub: userId,
          role: 'admin',
          iss: TEST_JWT_ISSUER,
          aud: TEST_JWT_AUDIENCE,
          exp: Math.floor(Date.now() / 1000) + 600
        })
      ).toString('base64url'),
      ''
    ].join('.');

    for (const badToken of ['not-a-jwt', expiredToken, wrongSigToken, wrongIssuerToken, algNoneToken]) {
      const res = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${badToken}`);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_TOKEN');
    }

    // Even if token claims role='admin', DB role ('user') must govern authorization!
    const forgedRoleClaimToken = jwt.sign({ sub: userId, role: 'admin' }, TEST_JWT_SECRET, {
      algorithm: 'HS256',
      issuer: TEST_JWT_ISSUER,
      audience: TEST_JWT_AUDIENCE,
      expiresIn: 600
    });
    const forgedRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${forgedRoleClaimToken}`)
      .send({});
    expect(forgedRes.status).toBe(403);
    expect(forgedRes.body.error.code).toBe('ADMIN_REQUIRED');

    // Valid token for a user deleted from PostgreSQL must return 401 INVALID_TOKEN
    const validToken = jwt.sign({ sub: userId, role: 'user' }, TEST_JWT_SECRET, {
      algorithm: 'HS256',
      issuer: TEST_JWT_ISSUER,
      audience: TEST_JWT_AUDIENCE,
      expiresIn: 600
    });
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);

    const deletedUserRes = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${validToken}`);
    expect(deletedUserRes.status).toBe(401);
    expect(deletedUserRes.body.error.code).toBe('INVALID_TOKEN');
  });

  it('A07: enforces ADMIN_REQUIRED (403) on all four admin routes for regular users and permits admin', async () => {
    const app = buildTestApp();

    await request(app).post('/api/auth/register').send({
      email: 'user@seatcue.local',
      password: 'UserPassword!1'
    });
    const userLogin = await request(app).post('/api/auth/login').send({
      email: 'user@seatcue.local',
      password: 'UserPassword!1'
    });
    const userToken = userLogin.body.accessToken as string;

    await seedAdmin({
      connectionString: testDbUrl,
      email: 'admin@seatcue.local',
      password: 'AdminPassword!1'
    });
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@seatcue.local',
      password: 'AdminPassword!1'
    });
    const adminToken = adminLogin.body.accessToken as string;

    const adminRequestsForUser = [
      request(app).post('/api/events').set('Authorization', `Bearer ${userToken}`).send({}),
      request(app)
        .put(`/api/events/${MISSING_UUID}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({}),
      request(app)
        .delete(`/api/events/${MISSING_UUID}`)
        .set('Authorization', `Bearer ${userToken}`),
      request(app)
        .post(`/api/events/${MISSING_UUID}/add-seats`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ seats: 5 })
    ];

    for (const res of await Promise.all(adminRequestsForUser)) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ADMIN_REQUIRED');
    }

    const adminRequestsForAdmin = [
      request(app).post('/api/events').set('Authorization', `Bearer ${adminToken}`).send({}),
      request(app)
        .put(`/api/events/${MISSING_UUID}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({}),
      request(app)
        .delete(`/api/events/${MISSING_UUID}`)
        .set('Authorization', `Bearer ${adminToken}`),
      request(app)
        .post(`/api/events/${MISSING_UUID}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 5 })
    ];

    for (const res of await Promise.all(adminRequestsForAdmin)) {
      expect(res.status).not.toBe(401);
      expect(res.status).not.toBe(403);
    }
  });

  it('A08: enforces independent rate limits, security headers, CORS, safe 500s and keeps secrets out of logs', async () => {
    const capturedLogs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> =
      [];
    const logger: AppLogger = {
      info(message, meta) {
        capturedLogs.push({ level: 'info', message, meta });
      },
      warn(message, meta) {
        capturedLogs.push({ level: 'warn', message, meta });
      },
      error(message, meta) {
        capturedLogs.push({ level: 'error', message, meta });
      }
    };

    const app = buildTestApp({
      registerRateLimit: { windowMs: 60_000, limit: 2 },
      loginRateLimit: { windowMs: 60_000, limit: 2 },
      logger
    });

    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ ok: true });
    expect(health.headers['x-content-type-options']).toBe('nosniff');

    const allowedCors = await request(app)
      .get('/health')
      .set('Origin', TEST_CORS_ORIGIN);
    expect(allowedCors.headers['access-control-allow-origin']).toBe(TEST_CORS_ORIGIN);

    const blockedCors = await request(app)
      .get('/health')
      .set('Origin', 'https://evil.example');
    expect(blockedCors.headers['access-control-allow-origin']).toBeUndefined();

    const secretPassword = 'SuperSecretPassword!99';
    const r1 = await request(app).post('/api/auth/register').send({
      email: 'one@seatcue.local',
      password: secretPassword
    });
    expect(r1.status).toBe(201);

    const r2 = await request(app).post('/api/auth/register').send({
      email: 'two@seatcue.local',
      password: secretPassword
    });
    expect(r2.status).toBe(201);

    const r3 = await request(app).post('/api/auth/register').send({
      email: 'three@seatcue.local',
      password: secretPassword
    });
    expect(r3.status).toBe(429);
    expect(r3.body.error.code).toBe('RATE_LIMITED');

    // Login limiter must be independent from register limiter
    const l1 = await request(app).post('/api/auth/login').send({
      email: 'one@seatcue.local',
      password: secretPassword
    });
    expect(l1.status).toBe(200);
    const token = l1.body.accessToken as string;

    const l2 = await request(app).post('/api/auth/login').send({
      email: 'one@seatcue.local',
      password: 'WrongPassword1!'
    });
    expect(l2.status).toBe(401);

    const l3 = await request(app).post('/api/auth/login').send({
      email: 'one@seatcue.local',
      password: secretPassword
    });
    expect(l3.status).toBe(429);
    expect(l3.body.error.code).toBe('RATE_LIMITED');

    await request(app).get('/api/bookings/me').set('Authorization', `Bearer ${token}`);

    // Verify safe 500 error handling when DB pool fails
    const brokenPool = {
      query: async () => {
        throw new Error('SELECT password_hash FROM users WHERE secret_sql_error');
      }
    } as unknown as Pool;
    const brokenApp = buildTestApp({ pool: brokenPool, logger });
    const internalErrRes = await request(brokenApp).post('/api/auth/login').send({
      email: 'one@seatcue.local',
      password: secretPassword
    });
    expect(internalErrRes.status).toBe(500);
    expect(internalErrRes.body.error.code).toBe('INTERNAL_ERROR');
    expect(typeof internalErrRes.body.error.requestId).toBe('string');
    expect(JSON.stringify(internalErrRes.body)).not.toContain('secret_sql_error');

    const serializedLogs = JSON.stringify(capturedLogs);
    expect(serializedLogs).not.toContain(secretPassword);
    expect(serializedLogs).not.toContain('$argon2id$');
    expect(serializedLogs).not.toContain(token);
  });

  it('rejects malformed JSON with 400 VALIDATION_ERROR and oversized JSON bodies with 413 PAYLOAD_TOO_LARGE', async () => {
    const app = buildTestApp();

    const malformed = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid JSON request body.'
      }
    });

    const oversizedPayload = JSON.stringify({
      email: 'asha@seatcue.local',
      password: 'x'.repeat(80 * 1024)
    });
    const oversized = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send(oversizedPayload);
    expect(oversized.status).toBe(413);
    expect(oversized.body).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds size limit.'
      }
    });
  });

  it('probes PostgreSQL on GET /health and returns 503 { ok: false } on DB failure without leaking secrets', async () => {
    const capturedLogs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> =
      [];
    const logger: AppLogger = {
      info(message, meta) {
        capturedLogs.push({ level: 'info', message, meta });
      },
      warn(message, meta) {
        capturedLogs.push({ level: 'warn', message, meta });
      },
      error(message, meta) {
        capturedLogs.push({ level: 'error', message, meta });
      }
    };

    const healthyApp = buildTestApp({ logger });
    const okRes = await request(healthyApp).get('/health');
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({ ok: true });

    const brokenPool = {
      query: async () => {
        throw new Error('connect ECONNREFUSED postgresql://seatcue:secret@127.0.0.1:5432/seatcue_test');
      }
    } as unknown as Pool;
    const unhealthyApp = buildTestApp({ pool: brokenPool, logger });
    const failRes = await request(unhealthyApp).get('/health');
    expect(failRes.status).toBe(503);
    expect(failRes.body).toEqual({ ok: false });

    const serializedLogs = JSON.stringify(capturedLogs);
    expect(serializedLogs).not.toContain('secret');
    expect(serializedLogs).not.toContain('postgresql://');
  });

  it('allows normalized comma-separated CORS origins across localhost and 127.0.0.1', async () => {
    const app = buildTestApp({
      corsOrigin: 'http://localhost:5173/, http://127.0.0.1:5173/'
    });

    const firstAllowed = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:5173');
    expect(firstAllowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const secondAllowed = await request(app)
      .get('/health')
      .set('Origin', 'http://127.0.0.1:5173');
    expect(secondAllowed.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');

    const blocked = await request(app)
      .get('/health')
      .set('Origin', 'https://evil.example');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('maps malformed URI path params and text/plain POST bodies to 400 VALIDATION_ERROR', async () => {
    const app = buildTestApp();

    const malformedUri = await request(app)
      .post('/api/events/%E0%A4%A/book')
      .send({ tickets: 1 });
    expect(malformedUri.status).toBe(400);
    expect(malformedUri.body.error.code).toBe('VALIDATION_ERROR');

    const textPost = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'text/plain')
      .send('email=asha@seatcue.local');
    expect(textPost.status).toBe(400);
    expect(textPost.body.error.code).toBe('VALIDATION_ERROR');
  });
});
