import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp, type AppLogger } from '../src/app.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveDatabaseUrl } from '../src/db/pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const TEST_JWT_SECRET = 'test-jwt-secret-with-at-least-32-chars-12345';
const TEST_CORS_ORIGIN = 'https://seatcue-web.vercel.app';

describe('Healthcheck API, Helmet CORP, and AWS Trust Proxy integration tests', () => {
  let pool: Pool;

  beforeAll(async () => {
    const testDbUrl = resolveDatabaseUrl('test');
    await runMigrations({ target: 'test' });
    pool = new Pool({ connectionString: testDbUrl });
  });

  afterAll(async () => {
    await pool.end();
  });

  function createCapturedLogger(): AppLogger & {
    logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }>;
  } {
    const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
    return {
      logs,
      info(message, meta) {
        logs.push({ level: 'info', message, meta });
      },
      warn(message, meta) {
        logs.push({ level: 'warn', message, meta });
      },
      error(message, meta) {
        logs.push({ level: 'error', message, meta });
      }
    };
  }

  it('serves all liveness and readiness endpoints unauthenticated with Cache-Control: no-store and CORP cross-origin', async () => {
    const logger = createCapturedLogger();
    const app = createApp({
      pool,
      jwtSecret: TEST_JWT_SECRET,
      corsOrigin: TEST_CORS_ORIGIN,
      razorpayKeyId: 'rzp_test_health_key_id',
      razorpayKeySecret: 'rzp_test_health_key_secret_hidden',
      logger
    });

    const legacy = await request(app)
      .get('/health')
      .set('Origin', TEST_CORS_ORIGIN);
    expect(legacy.status).toBe(200);
    expect(legacy.body).toEqual({ ok: true });
    expect(legacy.headers['cache-control']).toBe('no-store');
    expect(legacy.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(legacy.headers['x-content-type-options']).toBe('nosniff');
    expect(legacy.headers['access-control-allow-origin']).toBe(TEST_CORS_ORIGIN);

    for (const liveRoute of ['/health/live', '/api/health/live']) {
      const res = await request(app).get(liveRoute);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
      expect(res.body).toEqual({
        ok: true,
        status: 'alive',
        service: 'seatcue-api',
        uptimeSeconds: expect.any(Number),
        timestamp: expect.any(String)
      });
    }

    for (const readyRoute of ['/api/health', '/health/ready', '/api/health/ready']) {
      const res = await request(app).get(readyRoute);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
      expect(res.body).toEqual({
        ok: true,
        status: 'healthy',
        service: 'seatcue-api',
        database: 'connected',
        latencyMs: expect.any(Number),
        uptimeSeconds: expect.any(Number),
        razorpayConfigured: true,
        timestamp: expect.any(String)
      });
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('rzp_test_health_key_id');
      expect(serialized).not.toContain('rzp_test_health_key_secret_hidden');
      expect(serialized).not.toContain(TEST_JWT_SECRET);
    }
  });

  it('returns 503 on readiness endpoints when PostgreSQL is unavailable without leaking DB URLs or secrets', async () => {
    const logger = createCapturedLogger();
    const brokenPool = {
      query: async () => {
        throw new Error(
          'connect ECONNREFUSED postgresql://postgres:super-secret-db-pass@db.supabase.co:5432/postgres'
        );
      }
    } as unknown as Pool;

    const app = createApp({
      pool: brokenPool,
      jwtSecret: TEST_JWT_SECRET,
      corsOrigin: TEST_CORS_ORIGIN,
      razorpayKeyId: null,
      razorpayKeySecret: null,
      logger
    });

    const legacy = await request(app).get('/health');
    expect(legacy.status).toBe(503);
    expect(legacy.headers['cache-control']).toBe('no-store');
    expect(legacy.body).toEqual({ ok: false });

    const live = await request(app).get('/health/live');
    expect(live.status).toBe(200);
    expect(live.body.status).toBe('alive');

    for (const readyRoute of ['/api/health', '/health/ready', '/api/health/ready']) {
      const res = await request(app).get(readyRoute);
      expect(res.status).toBe(503);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({
        ok: false,
        status: 'unhealthy',
        service: 'seatcue-api',
        database: 'disconnected',
        latencyMs: expect.any(Number),
        uptimeSeconds: expect.any(Number),
        razorpayConfigured: false,
        timestamp: expect.any(String)
      });
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('super-secret-db-pass');
      expect(serialized).not.toContain('postgresql://');
      expect(serialized).not.toContain('db.supabase.co');
    }

    const serializedLogs = JSON.stringify(logger.logs);
    expect(serializedLogs).not.toContain('super-secret-db-pass');
    expect(serializedLogs).not.toContain('postgresql://');
  });

  it('isolates auth rate-limit buckets by X-Forwarded-For IP when trustProxy=1 and never rate-limits healthchecks', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const app = createApp({
        pool,
        jwtSecret: TEST_JWT_SECRET,
        corsOrigin: TEST_CORS_ORIGIN,
        trustProxy: 1,
        loginRateLimit: { windowMs: 60_000, limit: 2 },
        registerRateLimit: { windowMs: 60_000, limit: 2 },
        logger: createCapturedLogger()
      });

      for (let i = 0; i < 6; i += 1) {
        const healthRes = await request(app)
          .get('/api/health')
          .set('X-Forwarded-For', '203.0.113.10');
        expect(healthRes.status).toBe(200);
      }

      const clientA1 = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.10')
        .send({ email: 'missing@seatcue.local', password: 'WrongPassword123!' });
      expect(clientA1.status).toBe(401);

      const clientA2 = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.10')
        .send({ email: 'missing@seatcue.local', password: 'WrongPassword123!' });
      expect(clientA2.status).toBe(401);

      const clientA3 = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.10')
        .send({ email: 'missing@seatcue.local', password: 'WrongPassword123!' });
      expect(clientA3.status).toBe(429);
      expect(clientA3.body.error.code).toBe('RATE_LIMITED');

      const clientB1 = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '198.51.100.42')
        .send({ email: 'missing@seatcue.local', password: 'WrongPassword123!' });
      expect(clientB1.status).toBe(401);

      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
