import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Pool } from 'pg';
import { AppError } from '../domain/errors.js';
import { isUuid } from '../domain/validation.js';
import { findUserById, type PublicUser } from '../repositories/userRepository.js';
import { asyncHandler } from './asyncHandler.js';

export interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
}

export interface AuthMiddlewareOptions {
  pool: Pool;
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
}

/**
 * Verifies the Bearer HS256 JWT and reloads the user's current role from PostgreSQL
 * on every protected request.
 */
export function createAuthMiddleware(options: AuthMiddlewareOptions): RequestHandler {
  return asyncHandler(async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || authHeader.trim().length === 0) {
      throw new AppError(401, 'AUTH_REQUIRED', 'Authentication is required.');
    }

    const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
    if (!match) {
      throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired access token.');
    }

    const token = match[1]!;
    let subject: string | undefined;

    try {
      const payload = jwt.verify(token, options.jwtSecret, {
        algorithms: ['HS256'],
        issuer: options.jwtIssuer,
        audience: options.jwtAudience
      });

      if (typeof payload === 'object' && payload !== null && typeof payload.sub === 'string') {
        subject = payload.sub;
      }
    } catch {
      throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired access token.');
    }

    if (!subject || !isUuid(subject)) {
      throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired access token.');
    }

    const user = await findUserById(options.pool, subject);
    if (!user) {
      throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired access token.');
    }

    req.authUser = user;
    next();
  });
}

export const requireAdmin: RequestHandler = (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  if (!req.authUser) {
    next(new AppError(401, 'AUTH_REQUIRED', 'Authentication is required.'));
    return;
  }
  if (req.authUser.role !== 'admin') {
    next(new AppError(403, 'ADMIN_REQUIRED', 'Administrator access is required.'));
    return;
  }
  next();
};
