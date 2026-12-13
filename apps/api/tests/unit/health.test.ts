import express from 'express';
import type { Pool } from 'pg';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { AppLogger } from '../../src/middleware/errorHandler.js';
import { createHealthRouter } from '../../src/routes/healthRoutes.js';

function createMockLogger(): AppLogger & {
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

function buildHealthApp(options: {
  queryFn?: Pool['query'];
  razorpayConfigured?: boolean;
}) {
  const logger = createMockLogger();
  const pool = {
    query: options.queryFn ?? (vi.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] }) as unknown as Pool['query'])
  } as unknown as Pool;

  const app = express();
  app.use(
    createHealthRouter({
      pool,
      logger,
      razorpayConfigured: options.razorpayConfigured ?? false
    })
  );

  return { app, pool, logger };
}

describe('Healthcheck routes unit tests', () => {
  it('returns 200 { ok: true } with Cache-Control: no-store on GET /health', async () => {
    const { app, pool } = buildHealthApp({});
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ ok: true });
    expect(pool.query).toHaveBeenCalledWith('SELECT 1');
  });

  it('returns 200 alive payload on GET /health/live and GET /api/health/live without querying DB', async () => {
    const querySpy = vi.fn().mockRejectedValue(new Error('DB should not be called'));
    const { app } = buildHealthApp({ queryFn: querySpy as unknown as Pool['query'] });

    for (const route of ['/health/live', '/api/health/live']) {
      const res = await request(app).get(route);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({
        ok: true,
        status: 'alive',
        service: 'seatcue-api',
        uptimeSeconds: expect.any(Number),
        timestamp: expect.any(String)
      });
      expect(res.body.uptimeSeconds).toBeGreaterThanOrEqual(0);
      expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
    }

    expect(querySpy).not.toHaveBeenCalled();
  });

  it('returns 200 detailed readiness payload on /api/health, /health/ready, and /api/health/ready', async () => {
    const { app } = buildHealthApp({ razorpayConfigured: true });

    for (const route of ['/api/health', '/health/ready', '/api/health/ready']) {
      const res = await request(app).get(route);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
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
      expect(res.body.latencyMs).toBeGreaterThanOrEqual(0);
      expect(res.body.uptimeSeconds).toBeGreaterThanOrEqual(0);
    }
  });

  it('returns 503 unhealthy status on DB failure without leaking connection strings or secrets', async () => {
    const failingQuery = vi
      .fn()
      .mockRejectedValue(
        new Error('connect ECONNREFUSED postgresql://seatcue:super-secret@db.internal:5432/seatcue')
      );
    const { app, logger } = buildHealthApp({
      queryFn: failingQuery as unknown as Pool['query'],
      razorpayConfigured: false
    });

    const legacyRes = await request(app).get('/health');
    expect(legacyRes.status).toBe(503);
    expect(legacyRes.headers['cache-control']).toBe('no-store');
    expect(legacyRes.body).toEqual({ ok: false });

    for (const route of ['/api/health', '/health/ready', '/api/health/ready']) {
      const res = await request(app).get(route);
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
      expect(serialized).not.toContain('super-secret');
      expect(serialized).not.toContain('postgresql://');
    }

    const serializedLogs = JSON.stringify(logger.logs);
    expect(serializedLogs).not.toContain('super-secret');
    expect(serializedLogs).not.toContain('postgresql://');
  });
});
