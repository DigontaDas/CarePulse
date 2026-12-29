import { Prisma } from '@prisma/client';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, details?: unknown, code = 'BAD_REQUEST') {
    super(400, code, message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required', code = 'UNAUTHORIZED') {
    super(401, code, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Insufficient permissions for this operation', code = 'FORBIDDEN') {
    super(403, code, message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Requested resource not found', code = 'NOT_FOUND') {
    super(404, code, message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown, code = 'CONFLICT') {
    super(409, code, message, details);
  }
}

export class OptimisticLockError extends AppError {
  constructor(entityType: string, currentRecord: unknown) {
    super(
      409,
      'OPTIMISTIC_LOCK_CONFLICT',
      `${entityType} was modified by another user. Review the latest state and retry.`,
      { currentRecord }
    );
  }
}

export class UnprocessableError extends AppError {
  constructor(message: string, details?: unknown, code = 'UNPROCESSABLE_ENTITY') {
    super(422, code, message, details);
  }
}

export function translatePrismaError(err: unknown): AppError | null {
  if (err instanceof Prisma.PrismaClientInitializationError) {
    return new AppError(
      503,
      'DATABASE_UNAVAILABLE',
      'Database service is temporarily unreachable or reconnecting. Please retry in a moment.'
    );
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2024') {
      return new AppError(
        503,
        'DATABASE_BUSY',
        'Database connection pool is momentarily busy. Please retry your request.'
      );
    }
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : String(err.meta?.target ?? '');
      if (target.includes('uq_active_doctor_slot') || (target.includes('doctor_id') && target.includes('slot_start'))) {
        return new ConflictError(
          'This doctor time slot was just booked by another request. Please select another available slot.',
          { constraint: 'uq_active_doctor_slot' },
          'SLOT_ALREADY_BOOKED'
        );
      }
      return new ConflictError(
        `A record with the same unique value already exists${target ? ` (${target})` : ''}.`,
        { target },
        'UNIQUE_CONSTRAINT_VIOLATION'
      );
    }
    if (err.code === 'P2025') {
      return new NotFoundError('Referenced record does not exist.');
    }
    if (err.code === 'P2034') {
      return new ConflictError(
        'Concurrent write conflict detected. Please retry your request.',
        undefined,
        'SERIALIZATION_CONFLICT'
      );
    }
  }
  // Raw PostgreSQL unique violation bubbled via queryRaw or constraint name
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string') {
    const msg = (err as { message: string }).message;
    if (msg.includes('uq_active_doctor_slot')) {
      return new ConflictError(
        'This doctor time slot was just booked by another request. Please select another available slot.',
        { constraint: 'uq_active_doctor_slot' },
        'SLOT_ALREADY_BOOKED'
      );
    }
  }
  return null;
}
