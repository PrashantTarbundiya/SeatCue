import { Router } from 'express';
import type { Pool } from 'pg';
import type { AppLogger } from '../middleware/errorHandler.js';

export const SEAT_CUE_SERVICE = 'seatcue-api';

export interface HealthRouterDeps {
  pool: Pool;
  logger: AppLogger;
  razorpayConfigured: boolean;
  serviceName?: string;
}

export interface LivenessPayload {
  ok: true;
  status: 'alive';
  service: string;
  uptimeSeconds: number;
  timestamp: string;
}

export interface ReadinessPayload {
  ok: boolean;
  status: 'healthy' | 'unhealthy';
  service: string;
  database: 'connected' | 'disconnected';
  latencyMs: number;
  uptimeSeconds: number;
  razorpayConfigured: boolean;
  timestamp: string;
}

function getUptimeSeconds(): number {
  return Math.floor(process.uptime());
}

function measureLatencyMs(startMs: number): number {
  return Number(Math.max(0, performance.now() - startMs).toFixed(2));
}

async function probeDatabase(
  pool: Pool,
  logger: AppLogger
): Promise<{ ok: boolean; latencyMs: number }> {
  const startedAt = performance.now();
  try {
    await pool.query('SELECT 1');
    return {
      ok: true,
      latencyMs: measureLatencyMs(startedAt)
    };
  } catch (error: unknown) {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    logger.error('Health check database query failed', { errorName });
    return {
      ok: false,
      latencyMs: measureLatencyMs(startedAt)
    };
  }
}

/**
 * Creates unauthenticated liveness and readiness healthcheck routes with
 * `Cache-Control: no-store` and zero secret or connection-string disclosure.
 */
export function createHealthRouter(deps: HealthRouterDeps): Router {
  const router = Router();
  const service = deps.serviceName ?? SEAT_CUE_SERVICE;

  const handleLegacyHealth = async (
    _req: Parameters<Parameters<typeof router.get>[1]>[0],
    res: Parameters<Parameters<typeof router.get>[1]>[1]
  ): Promise<void> => {
    res.set('Cache-Control', 'no-store');
    const probe = await probeDatabase(deps.pool, deps.logger);
    res.status(probe.ok ? 200 : 503).json({ ok: probe.ok });
  };

  const handleReadiness = async (
    _req: Parameters<Parameters<typeof router.get>[1]>[0],
    res: Parameters<Parameters<typeof router.get>[1]>[1]
  ): Promise<void> => {
    res.set('Cache-Control', 'no-store');
    const probe = await probeDatabase(deps.pool, deps.logger);
    const payload: ReadinessPayload = {
      ok: probe.ok,
      status: probe.ok ? 'healthy' : 'unhealthy',
      service,
      database: probe.ok ? 'connected' : 'disconnected',
      latencyMs: probe.latencyMs,
      uptimeSeconds: getUptimeSeconds(),
      razorpayConfigured: deps.razorpayConfigured,
      timestamp: new Date().toISOString()
    };
    res.status(probe.ok ? 200 : 503).json(payload);
  };

  const handleLiveness = (
    _req: Parameters<Parameters<typeof router.get>[1]>[0],
    res: Parameters<Parameters<typeof router.get>[1]>[1]
  ): void => {
    res.set('Cache-Control', 'no-store');
    const payload: LivenessPayload = {
      ok: true,
      status: 'alive',
      service,
      uptimeSeconds: getUptimeSeconds(),
      timestamp: new Date().toISOString()
    };
    res.status(200).json(payload);
  };

  router.get('/health', handleLegacyHealth);
  router.get('/health/live', handleLiveness);
  router.get('/health/ready', handleReadiness);

  router.get('/api/health', handleReadiness);
  router.get('/api/health/live', handleLiveness);
  router.get('/api/health/ready', handleReadiness);

  return router;
}
