import crypto from 'node:crypto';
import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import { AppError } from '../domain/errors.js';

export interface AppLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export const defaultLogger: AppLogger = {
  info(message, meta) {
    console.info(JSON.stringify({ level: 'info', message, ...meta }));
  },
  warn(message, meta) {
    console.warn(JSON.stringify({ level: 'warn', message, ...meta }));
  },
  error(message, meta) {
    console.error(JSON.stringify({ level: 'error', message, ...meta }));
  }
};

function isJsonSyntaxError(error: unknown): boolean {
  if (!(error instanceof SyntaxError)) {
    return false;
  }
  const record = error as { status?: unknown; type?: unknown };
  return record.status === 400 || record.type === 'entity.parse.failed';
}

function isPayloadTooLargeError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const record = error as {
    status?: unknown;
    statusCode?: unknown;
    type?: unknown;
    name?: unknown;
  };
  return (
    record.type === 'entity.too.large' ||
    record.name === 'PayloadTooLargeError' ||
    record.status === 413 ||
    record.statusCode === 413
  );
}

function isBadRequestStatusError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const record = error as { status?: unknown; statusCode?: unknown };
  return record.status === 400 || record.statusCode === 400;
}

/**
 * Express error handler mapping validation, domain, and unexpected errors
 * onto the JSON error contract without leaking secrets, SQL, or stack traces.
 */
export function createErrorHandler(logger: AppLogger): ErrorRequestHandler {
  return (
    err: unknown,
    req: Request,
    res: Response,
    _next: NextFunction
  ): void => {
    if (isJsonSyntaxError(err)) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid JSON request body.'
        }
      });
      return;
    }

    if (isPayloadTooLargeError(err)) {
      res.status(413).json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request body exceeds size limit.'
        }
      });
      return;
    }

    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {})
        }
      });
      return;
    }

    if (err instanceof URIError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid URL encoding in request.'
        }
      });
      return;
    }

    if (isBadRequestStatusError(err)) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Malformed request.'
        }
      });
      return;
    }

    const requestId = crypto.randomUUID();
    const errorName = err instanceof Error ? err.name : 'UnknownError';
    logger.error('Unhandled request failure', {
      requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      errorName
    });

    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        requestId
      }
    });
  };
}
