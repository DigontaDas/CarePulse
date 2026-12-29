import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';
import { ForbiddenError } from '../utils/errors.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Defense-in-depth CSRF Origin verification for state-changing requests.
 * If a browser sends an `Origin` header on a mutating request, it must exactly
 * match the configured CORS allowlist. Non-browser clients (curl/Postman/tests)
 * without an `Origin` header continue using Bearer JWT authorization.
 */
export function csrfOriginGuard(req: Request, _res: Response, next: NextFunction): void {
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.header('origin');
  if (!origin) {
    next();
    return;
  }

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter((o) => o.length > 0 && o !== '*');

  if (!allowedOrigins.includes(origin)) {
    next(
      new ForbiddenError(
        'Cross-origin state-changing request blocked by CSRF origin policy.',
        'CSRF_ORIGIN_REJECTED'
      )
    );
    return;
  }

  next();
}
