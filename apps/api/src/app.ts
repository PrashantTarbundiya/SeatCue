import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Pool, PoolClient } from 'pg';
import { loadAppConfig } from './config.js';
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
  clock?: () => Date | Promise<Date>;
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

  const notImplemented = (_req: express.Request, _res: express.Response, next: express.NextFunction) => {
    next(new AppError(501, 'NOT_IMPLEMENTED', 'Endpoint is not implemented yet.'));
  };

  // Protected route guards (handlers implemented in M2-M4)
  app.post('/api/events', requireAuth, requireAdmin, notImplemented);
  app.get('/api/events', requireAuth, notImplemented);
  app.get('/api/events/search', requireAuth, notImplemented);
  app.put('/api/events/:id', requireAuth, requireAdmin, notImplemented);
  app.delete('/api/events/:id', requireAuth, requireAdmin, notImplemented);
  app.post('/api/events/:id/book', requireAuth, notImplemented);
  app.post('/api/events/:id/add-seats', requireAuth, requireAdmin, notImplemented);
  app.get('/api/bookings/me', requireAuth, notImplemented);
  app.post('/api/bookings/:id/cancel', requireAuth, notImplemented);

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
