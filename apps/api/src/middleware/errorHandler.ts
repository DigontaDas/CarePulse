import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError, translatePrismaError } from '../utils/errors.js';
import { env } from '../config/env.js';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.flatten(),
        requestId: req.requestId,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        requestId: req.requestId,
      },
    });
    return;
  }

  const translated = translatePrismaError(err);
  if (translated) {
    res.status(translated.statusCode).json({
      error: {
        code: translated.code,
        message: translated.message,
        details: translated.details,
        requestId: req.requestId,
      },
    });
    return;
  }

  if (env.NODE_ENV !== 'test') {
    console.error(`[${req.requestId}] Unhandled error:`, err);
  }

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred while processing your request.',
      requestId: req.requestId,
    },
  });
}

export function asyncHandler<T extends Request = Request>(
  fn: (req: T, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req as T, res, next)).catch(next);
  };
}
