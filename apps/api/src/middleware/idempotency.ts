import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma.js';
import { sha256Hex } from '../utils/codes.js';
import { UnprocessableError } from '../utils/errors.js';

/**
 * Supports safe client retries on mutating POST operations via `Idempotency-Key` header.
 * If the exact same user + key + payload was already executed, replays the cached response.
 * If the same key is reused with a different payload, returns 422 to prevent accidental misuse.
 */
export function idempotencyMiddleware(req: Request, res: Response, next: NextFunction): void {
  const rawKey = req.header('idempotency-key')?.trim();
  if (!rawKey || !req.user) {
    next();
    return;
  }

  const scopedKey = `${req.user.id}:${req.method}:${req.baseUrl}${req.path}:${rawKey}`;
  const requestHash = sha256Hex(req.body ?? {});

  prisma.idempotencyRecord
    .findUnique({ where: { key: scopedKey } })
    .then((existing) => {
      if (existing) {
        if (existing.requestHash !== requestHash) {
          next(
            new UnprocessableError(
              'Idempotency-Key was previously used with a different request payload.',
              { key: rawKey },
              'IDEMPOTENCY_PAYLOAD_MISMATCH'
            )
          );
          return;
        }
        res.setHeader('X-Idempotency-Replayed', 'true');
        res.status(existing.statusCode).json(existing.responseBody);
        return;
      }

      const originalJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
          // Persist idempotency record BEFORE flushing the response so immediate retries & serverless runtimes never race
          prisma.idempotencyRecord
            .create({
              data: {
                key: scopedKey,
                userId: req.user!.id,
                method: req.method,
                path: `${req.baseUrl}${req.path}`,
                requestHash,
                statusCode: res.statusCode,
                responseBody: body as object,
                expiresAt,
              },
            })
            .catch(() => {
              // Concurrent identical key race; safe to ignore persistence conflict
            })
            .finally(() => {
              originalJson(body);
            });
          return res;
        }
        return originalJson(body);
      }) as Response['json'];

      next();
    })
    .catch(next);
}
