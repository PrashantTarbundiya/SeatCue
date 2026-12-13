import { paymentWebhook } from './routes/paymentWebhook.js';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Pool } from 'pg';
import { loadAppConfig, type TrustProxySetting } from './config.js';
import type { ClockFn } from './db/clock.js';
import { getPool } from './db/pool.js';
import type { TestHooks } from './domain/testHooks.js';
import { createAuthMiddleware, requireAdmin } from './middleware/auth.js';
import {
  createErrorHandler,
  defaultLogger,
  type AppLogger
} from './middleware/errorHandler.js';
import { createAuthRateLimiter } from './middleware/rateLimit.js';
import { createAdminRouter } from './routes/adminRoutes.js';
import { createAuthRouter } from './routes/authRoutes.js';
import {
  createBookEventHandler,
  createBookingRouter
} from './routes/bookingRoutes.js';
import { createEventRouter } from './routes/eventRoutes.js';
import { createHealthRouter } from './routes/healthRoutes.js';
import { createPaymentRouter } from './routes/paymentRoutes.js';
import { createPublicEventRouter } from './routes/publicEventRoutes.js';
import {
  createHttpRazorpayClient,
  type RazorpayClient
} from './services/razorpayClient.js';

export type { AppLogger, RazorpayClient, TestHooks };

export interface RateLimitConfig {
  windowMs: number;
  limit: number;
}

export interface CreateAppOptions {
  pool?: Pool;
  jwtSecret?: string;
  jwtIssuer?: string;
  jwtAudience?: string;
  jwtExpiresInSeconds?: number;
  corsOrigin?: string | string[];
  trustProxy?: TrustProxySetting;
  registerRateLimit?: RateLimitConfig;
  loginRateLimit?: RateLimitConfig;
  clock?: ClockFn;
  logger?: AppLogger;
  testHooks?: TestHooks;
  reservationOnly?: boolean;
  razorpayKeyId?: string | null;
  razorpayKeySecret?: string | null;
  razorpayClient?: RazorpayClient;
  razorpayWebhookSecret?: string;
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
    trustProxy: options.trustProxy,
    registerRateLimitWindowMs: options.registerRateLimit?.windowMs,
    registerRateLimitMax: options.registerRateLimit?.limit,
    loginRateLimitWindowMs: options.loginRateLimit?.windowMs,
    loginRateLimitMax: options.loginRateLimit?.limit,
    reservationOnly: options.reservationOnly,
    razorpayKeyId: options.razorpayKeyId,
    razorpayKeySecret: options.razorpayKeySecret
  });

  const pool = options.pool ?? getPool();
  const logger = options.logger ?? defaultLogger;

  const allowedOrigins = Array.isArray(config.corsOrigin)
    ? config.corsOrigin
    : [config.corsOrigin];

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' }
    })
  );
  app.use(
    cors({
      origin: allowedOrigins,
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
    })
  );
  const razorpayClient =
    options.razorpayClient ??
    (config.razorpayKeyId && config.razorpayKeySecret
      ? createHttpRazorpayClient({
          keyId: config.razorpayKeyId,
          keySecret: config.razorpayKeySecret
        })
      : undefined);

  app.post('/api/payments/razorpay/webhook',
    express.raw({ type: 'application/json', limit: '64kb' }),
    paymentWebhook(pool, options.razorpayWebhookSecret ?? process.env.RAZORPAY_WEBHOOK_SECRET,
      razorpayClient, options.clock)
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

  app.use(
    createHealthRouter({
      pool,
      logger,
      razorpayConfigured: Boolean(config.razorpayKeyId && config.razorpayKeySecret)
    })
  );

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

  app.use(
    '/api/public/events',
    createPublicEventRouter({
      pool,
      clock: options.clock
    })
  );

  app.use(
    '/api/events',
    createEventRouter({
      pool,
      requireAuth,
      requireAdmin,
      clock: options.clock,
      testHooks: options.testHooks,
      bookHandler: createBookEventHandler({
        allowReservation: config.reservationOnly && !config.razorpayKeyId && !config.razorpayKeySecret,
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
      clock: options.clock,
      testHooks: options.testHooks
    })
  );

  app.use(
    '/api/payments',
    createPaymentRouter({
      pool,
      requireAuth,
      gateway: {
        reservationOnly: config.reservationOnly,
        keyId: config.razorpayKeyId,
        keySecret: config.razorpayKeySecret
      },
      razorpayClient,
      clock: options.clock,
      testHooks: options.testHooks
    })
  );

  app.use(
    '/api/admin',
    createAdminRouter({
      pool,
      requireAuth,
      requireAdmin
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
