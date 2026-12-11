import type { RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';

export interface AuthRateLimitOptions {
  windowMs: number;
  limit: number;
}

/**
 * Builds an independent rate-limiter middleware returning SeatCue's 429 error envelope.
 */
export function createAuthRateLimiter(options: AuthRateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many authentication attempts. Please try again later.'
        }
      });
    }
  });
}
