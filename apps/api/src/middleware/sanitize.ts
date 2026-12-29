import type { Request, Response, NextFunction } from 'express';

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 12) return value;

  if (typeof value === 'string') {
    // Strip null bytes and dangerous ASCII control characters (preserve \t, \n, \r)
    return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }

  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      clean[k] = sanitizeValue(v, depth + 1);
    }
    return clean;
  }

  return value;
}

/**
 * Protects Express handlers from prototype pollution keys (`__proto__`, `constructor`, `prototype`),
 * null-byte injection (`\u0000`), and HTTP parameter pollution on array query strings.
 */
export function sanitizeInputMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    const cleanQuery: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(req.query as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      // HTTP Parameter Pollution guard: collapse duplicate scalar query params to last value
      const scalar = Array.isArray(v) ? v[v.length - 1] : v;
      cleanQuery[k] = sanitizeValue(scalar);
    }
    req.query = cleanQuery as Request['query'];
  }
  next();
}
