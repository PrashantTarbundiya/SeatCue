import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Pool, PoolClient } from 'pg';
import { loadAppConfig } from './config.js';
import type { ClockFn } from './db/clock.js';
import { getPool } from './db/pool.js';
import { AppError } from './domain/errors.js';
import { createAuthMiddleware, requireAdmin } from './middleware/auth.js';
import {
  createErrorHandler,
  defaultLogger,
  type AppLogger
} from './middleware/errorHandler.js';
import { createAuthRateLimiter } from './middleware/rateLimit.js';
import { createAuthRouter } from './routes/authRoutes.js';
import {
  createBookEventHandler,
  createBookingRouter
} from './routes/bookingRoutes.js';
import { createEventRouter } from './routes/eventRoutes.js';

export type { AppLogger };

export interface RateLimitConfig {
  windowMs: number;
  limit: number;
}

export interface TestHooks {
  beforeSecondWrite?: (flow: 'book' | 'cancel', client: PoolClient) => Promise<void> | void;
}

export interface CreateAppOptions {
  pool?: Pool;
  jwtSecret?: string;
  jwtIssuer?: string;
  jwtAudience?: string;
  jwtExpiresInSeconds?: number;
  corsOrigin?: string | string[];
  registerRateLimit?: RateLimitConfig;
  loginRateLimit?: RateLimitConfig;
  clock?: ClockFn;
  logger?: AppLogger;
  testHooks?: TestHooks;
}

/**
 * Constructs the configured Express application without binding a network port.
 */
export function createApp(options: CreateAppOptions = {}): Express {
  const config = loadAppConfig({
    jwtSecret: options.jwtSecret,
    jwtIssuer: options.jwtIssuer,
    jwtAudience: options.jwtAudience,
    jwtExpiresInSeconds: options.jwtExpiresInSeconds,
    corsOrigin: options.corsOrigin,
    registerRateLimitWindowMs: options.registerRateLimit?.windowMs,
    registerRateLimitMax: options.registerRateLimit?.limit,
    loginRateLimitWindowMs: options.loginRateLimit?.windowMs,
    loginRateLimitMax: options.loginRateLimit?.limit
  });

  const pool = options.pool ?? getPool();
  const logger = options.logger ?? defaultLogger;

  const allowedOrigins = Array.isArray(config.corsOrigin)
    ? config.corsOrigin
    : [config.corsOrigin];

  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins,
      allowedHeaders: ['Content-Type', 'Authorization'],
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
    })
  );
  app.use(express.json({ limit: '64kb' }));

  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.info('HTTP request completed', {
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        durationMs: Date.now() - start
      });
    });
    next();
  });

  app.get('/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  const registerRateLimiter = createAuthRateLimiter({
    windowMs: config.registerRateLimitWindowMs,
    limit: config.registerRateLimitMax
  });
  const loginRateLimiter = createAuthRateLimiter({
    windowMs: config.loginRateLimitWindowMs,
    limit: config.loginRateLimitMax
  });

  app.use(
    '/api/auth',
    createAuthRouter({
      pool,
      jwtConfig: {
        secret: config.jwtSecret,
        issuer: config.jwtIssuer,
        audience: config.jwtAudience,
        expiresInSeconds: config.jwtExpiresInSeconds
      },
      registerRateLimiter,
      loginRateLimiter
    })
  );

  const requireAuth = createAuthMiddleware({
    pool,
    jwtSecret: config.jwtSecret,
    jwtIssuer: config.jwtIssuer,
    jwtAudience: config.jwtAudience
  });

  const notImplemented = (
    _req: express.Request,
    _res: express.Response,
    next: express.NextFunction
  ) => {
    next(new AppError(501, 'NOT_IMPLEMENTED', 'Endpoint is not implemented yet.'));
  };

  app.use(
    '/api/events',
    createEventRouter({
      pool,
      requireAuth,
      requireAdmin,
      clock: options.clock,
      bookHandler: createBookEventHandler({
        pool,
        clock: options.clock,
        testHooks: options.testHooks
      })
    })
  );

  app.use(
    '/api/bookings',
    createBookingRouter({
      pool,
      requireAuth,
      cancelHandler: notImplemented
    })
  );

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found.'
      }
    });
  });

  app.use(createErrorHandler(logger));

  return app;
}
