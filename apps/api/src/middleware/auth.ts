import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { env } from '../config/env.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  branchId: string | null;
  patientProfileId: string | null;
  doctorProfileId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signAccessToken(payload: AuthUser): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): AuthUser {
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as AuthUser;
  } catch {
    throw new UnauthorizedError('Invalid or expired access token', 'INVALID_TOKEN');
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    next(new UnauthorizedError('Missing Bearer authorization header'));
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    next(new UnauthorizedError('Missing access token'));
    return;
  }
  try {
    req.user = verifyAccessToken(token);
    next();
  } catch (err) {
    next(err);
  }
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token) {
      try {
        req.user = verifyAccessToken(token);
      } catch {
        // Ignore invalid optional token on public endpoints
      }
    }
  }
  next();
}

export function requireRoles(...allowed: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowed.includes(req.user.role)) {
      next(
        new ForbiddenError(
          `Role ${req.user.role} is not authorized to perform this action. Required: ${allowed.join(', ')}`
        )
      );
      return;
    }
    next();
  };
}

export function assertBranchScope(user: AuthUser, targetBranchId: string): void {
  if (user.role === 'SUPER_ADMIN' || user.role === 'PATIENT') {
    return;
  }
  if (user.branchId && user.branchId !== targetBranchId) {
    throw new ForbiddenError('Access denied: resource belongs to another branch.', 'CROSS_BRANCH_DENIED');
  }
}
