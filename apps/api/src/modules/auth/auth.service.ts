import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type { Gender } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { signAccessToken, type AuthUser } from '../../middleware/auth.js';
import { AppError, BadRequestError, ConflictError, UnauthorizedError } from '../../utils/errors.js';
import { generateUhid, normalizePhone, sha256Hex } from '../../utils/codes.js';
import { writeAuditLog } from '../audit/audit.service.js';

const BCRYPT_ROUNDS = env.NODE_ENV === 'production' ? 12 : 10;
// Pre-computed dummy bcrypt hash to equalize timing when email does not exist (anti-enumeration)
const DUMMY_BCRYPT_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

async function buildAuthUser(userId: string): Promise<AuthUser> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      patientProfile: { select: { id: true, uhid: true } },
      doctorProfile: { select: { id: true, specialty: true } },
    },
  });
  if (!user || !user.isActive) {
    throw new UnauthorizedError('Account not found or deactivated');
  }
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    branchId: user.branchId,
    patientProfileId: user.patientProfile?.id ?? null,
    doctorProfileId: user.doctorProfile?.id ?? null,
  };
}

async function issueTokenPair(userId: string) {
  const authUser = await buildAuthUser(userId);
  const accessToken = signAccessToken(authUser);

  const rawRefreshToken = crypto.randomBytes(48).toString('hex');
  const tokenHash = sha256Hex(rawRefreshToken);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
    },
  });

  return { authUser, accessToken, rawRefreshToken, expiresAt };
}

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 5 * 60 * 1000;
const failedLoginTracker = new Map<string, { attempts: number; lockedUntil: number }>();

function assertNotBruteForceLocked(normalizedEmail: string): void {
  if (env.NODE_ENV === 'test') return;
  const entry = failedLoginTracker.get(normalizedEmail);
  if (entry && entry.lockedUntil > Date.now()) {
    const remainingSec = Math.ceil((entry.lockedUntil - Date.now()) / 1000);
    throw new AppError(
      429,
      'ACCOUNT_TEMPORARILY_LOCKED',
      `Too many failed sign-in attempts for this account. Try again in ${remainingSec} seconds.`
    );
  }
}

function recordFailedLogin(normalizedEmail: string): boolean {
  if (env.NODE_ENV === 'test') return false;
  const current = failedLoginTracker.get(normalizedEmail);
  const attempts = (current && current.lockedUntil <= Date.now() ? 0 : current?.attempts ?? 0) + 1;
  const locked = attempts >= MAX_FAILED_LOGIN_ATTEMPTS;
  failedLoginTracker.set(normalizedEmail, {
    attempts,
    lockedUntil: locked ? Date.now() + LOGIN_LOCKOUT_MS : 0,
  });
  return locked;
}

export async function loginWithEmailPassword(
  email: string,
  password: string,
  meta?: { requestId?: string; ipAddress?: string }
) {
  const normalizedEmail = email.trim().toLowerCase();
  assertNotBruteForceLocked(normalizedEmail);

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });
  if (!user || !user.isActive) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    recordFailedLogin(normalizedEmail);
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    const locked = recordFailedLogin(normalizedEmail);
    await writeAuditLog(prisma, {
      actorId: user.id,
      actorRole: user.role,
      branchId: user.branchId,
      entityType: 'User',
      entityId: user.id,
      action: locked ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
      reason: locked
        ? 'Account temporarily locked after 5 consecutive failed sign-in attempts'
        : 'Invalid password submitted during login',
      requestId: meta?.requestId,
      ipAddress: meta?.ipAddress,
    }).catch(() => {});
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  failedLoginTracker.delete(normalizedEmail);
  return issueTokenPair(user.id);
}

export async function registerPatientSelfService(input: {
  email: string;
  password: string;
  fullName: string;
  phone: string;
  dateOfBirth: string;
  gender: Gender;
  bloodGroup?: string;
  nationalId?: string;
  address?: string;
  branchId: string;
  requestId?: string;
  ipAddress?: string;
}) {
  const email = input.email.trim().toLowerCase();
  const phone = normalizePhone(input.phone);

  const existingUser = await prisma.user.findUnique({ where: { email } });
  if (existingUser) {
    throw new ConflictError('An account with this email already exists.', { field: 'email' }, 'EMAIL_EXISTS');
  }

  // Check if an MPI patient record already exists for this phone (registered at a branch desk)
  const existingPatient = await prisma.patientProfile.findUnique({ where: { phone } });
  if (existingPatient && existingPatient.userId) {
    throw new ConflictError(
      'A patient account with this phone number is already registered.',
      { field: 'phone' },
      'PHONE_EXISTS'
    );
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  const user = await prisma.$transaction(async (tx) => {
    const createdUser = await tx.user.create({
      data: {
        email,
        passwordHash,
        fullName: input.fullName.trim(),
        phone,
        role: 'PATIENT',
        branchId: null,
      },
    });

    if (existingPatient) {
      // Link existing walk-in MPI record to the patient's new online portal account!
      await tx.patientProfile.update({
        where: { id: existingPatient.id },
        data: {
          userId: createdUser.id,
          email,
          version: { increment: 1 },
        },
      });
      await writeAuditLog(tx, {
        actorId: createdUser.id,
        actorRole: 'PATIENT',
        branchId: existingPatient.registeredBranchId,
        entityType: 'PatientProfile',
        entityId: existingPatient.id,
        action: 'LINK_PORTAL_ACCOUNT',
        afterState: { userId: createdUser.id, uhid: existingPatient.uhid },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });
    } else {
      const createdPatient = await tx.patientProfile.create({
        data: {
          userId: createdUser.id,
          uhid: generateUhid(),
          fullName: input.fullName.trim(),
          phone,
          email,
          dateOfBirth: new Date(input.dateOfBirth),
          gender: input.gender,
          bloodGroup: input.bloodGroup ?? null,
          nationalId: input.nationalId?.trim() || null,
          address: input.address?.trim() || null,
          registeredBranchId: input.branchId,
        },
      });
      await writeAuditLog(tx, {
        actorId: createdUser.id,
        actorRole: 'PATIENT',
        branchId: input.branchId,
        entityType: 'PatientProfile',
        entityId: createdPatient.id,
        action: 'CREATE',
        afterState: { uhid: createdPatient.uhid, fullName: createdPatient.fullName },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });
    }

    return createdUser;
  });

  return issueTokenPair(user.id);
}

export async function rotateRefreshToken(rawToken: string) {
  const tokenHash = sha256Hex(rawToken);
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash } });

  if (!stored) {
    throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  // Reuse detection: if an already-revoked token is replayed, revoke all tokens for this user
  if (stored.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { userId: stored.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await writeAuditLog(prisma, {
      actorId: stored.userId,
      actorRole: 'SECURITY_SYSTEM',
      entityType: 'RefreshToken',
      entityId: stored.id,
      action: 'TOKEN_REUSE_DETECTED',
      reason: 'Revoked refresh token replayed — revoked all active sessions for user',
    }).catch(() => {});
    throw new UnauthorizedError('Refresh token reuse detected. Please sign in again.', 'TOKEN_REUSE_DETECTED');
  }

  if (stored.expiresAt.getTime() < Date.now()) {
    throw new UnauthorizedError('Refresh token expired. Please sign in again.', 'REFRESH_TOKEN_EXPIRED');
  }

  const nextRaw = crypto.randomBytes(48).toString('hex');
  const nextHash = sha256Hex(nextRaw);
  const nextExpiresAt = new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.$transaction([
    prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date(), replacedByTokenHash: nextHash },
    }),
    prisma.refreshToken.create({
      data: {
        userId: stored.userId,
        tokenHash: nextHash,
        expiresAt: nextExpiresAt,
      },
    }),
  ]);

  const authUser = await buildAuthUser(stored.userId);
  const accessToken = signAccessToken(authUser);

  return { authUser, accessToken, rawRefreshToken: nextRaw, expiresAt: nextExpiresAt };
}

export async function revokeRefreshToken(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const tokenHash = sha256Hex(rawToken);
  await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getFullUserProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
      role: true,
      branchId: true,
      branch: { select: { id: true, code: true, name: true } },
      patientProfile: {
        select: {
          id: true,
          uhid: true,
          bloodGroup: true,
          dateOfBirth: true,
          gender: true,
          registeredBranchId: true,
        },
      },
      doctorProfile: {
        select: {
          id: true,
          licenseNumber: true,
          specialty: true,
          consultationFeeCents: true,
          avgConsultMinutes: true,
          roomNumber: true,
        },
      },
    },
  });
  if (!user) throw new UnauthorizedError();
  return user;
}

export async function updateMyProfile(
  userId: string,
  input: { fullName?: string; phone?: string },
  meta: { requestId?: string; ipAddress?: string }
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { patientProfile: true },
  });
  if (!user || !user.isActive) throw new UnauthorizedError();

  const nextName = input.fullName?.trim() || user.fullName;
  const nextPhone = input.phone?.trim() ? normalizePhone(input.phone) : user.phone;

  if (nextPhone && nextPhone !== user.phone) {
    const duplicate = await prisma.patientProfile.findFirst({
      where: { phone: nextPhone, id: { not: user.patientProfile?.id } },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictError('This phone number is already linked to another patient record.', { field: 'phone' });
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { fullName: nextName, phone: nextPhone },
    });
    if (user.patientProfile) {
      await tx.patientProfile.update({
        where: { id: user.patientProfile.id },
        data: {
          fullName: nextName,
          ...(nextPhone ? { phone: nextPhone } : {}),
          version: { increment: 1 },
        },
      });
    }
    await writeAuditLog(tx, {
      actorId: userId,
      actorRole: user.role,
      branchId: user.branchId,
      entityType: 'User',
      entityId: userId,
      action: 'PROFILE_UPDATE',
      beforeState: { fullName: user.fullName, phone: user.phone },
      afterState: { fullName: nextName, phone: nextPhone },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });
  });

  return getFullUserProfile(userId);
}

/**
 * Two-Step Verified Account Deletion (GDPR Right to Erasure + Medical/Financial Audit Retention):
 * - Verifies current password + exact confirmation phrase ("DELETE MY ACCOUNT")
 * - Protects against deleting the sole remaining active SUPER_ADMIN
 * - Cancels future CONFIRMED appointments (releasing doctor slots via partial unique index)
 * - Revokes all active refresh tokens immediately
 * - Anonymizes personal PII while preserving non-repudiable medical/financial ledger foreign keys
 */
export async function deleteMyAccount(
  userId: string,
  input: { password: string; confirmationPhrase: string; reason?: string },
  meta: { requestId?: string; ipAddress?: string }
) {
  if (input.confirmationPhrase !== 'DELETE MY ACCOUNT') {
    throw new BadRequestError(
      'Confirmation phrase must exactly match "DELETE MY ACCOUNT".',
      undefined,
      'CONFIRMATION_PHRASE_MISMATCH'
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { patientProfile: true },
  });
  if (!user || !user.isActive) {
    throw new UnauthorizedError('Account not found or already deleted.');
  }

  const passwordValid = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordValid) {
    throw new UnauthorizedError('Current password is incorrect. Account deletion aborted.', 'INVALID_PASSWORD');
  }

  if (user.role === 'SUPER_ADMIN') {
    const activeSuperAdmins = await prisma.user.count({
      where: { role: 'SUPER_ADMIN', isActive: true },
    });
    if (activeSuperAdmins <= 1) {
      throw new BadRequestError(
        'Cannot delete the sole active Super Admin account. Assign another Super Admin first.',
        undefined,
        'LAST_ADMIN_PROTECTED'
      );
    }
  }

  const anonymizedEmail = `deleted-${user.id}@anonymized.carepulse.invalid`;
  const anonymizedPhone = `DEL-${user.id.slice(0, 12)}`;

  const result = await prisma.$transaction(async (tx) => {
    let cancelledAppointmentsCount = 0;

    if (user.patientProfile) {
      const cancelRes = await tx.appointment.updateMany({
        where: {
          patientId: user.patientProfile.id,
          status: { in: ['CONFIRMED', 'RESCHEDULE_REQUIRED'] },
        },
        data: {
          status: 'CANCELLED',
          cancellationReason: 'Patient deleted portal account',
          version: { increment: 1 },
        },
      });
      cancelledAppointmentsCount = cancelRes.count;

      await tx.patientProfile.update({
        where: { id: user.patientProfile.id },
        data: {
          fullName: 'Deleted Patient',
          email: null,
          phone: anonymizedPhone,
          nationalId: null,
          address: null,
          emergencyContact: null,
          allergies: null,
          version: { increment: 1 },
        },
      });
    }

    await tx.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await tx.user.update({
      where: { id: user.id },
      data: {
        isActive: false,
        fullName: 'Deleted User',
        email: anonymizedEmail,
        phone: null,
        passwordHash: 'DELETED_ACCOUNT',
      },
    });

    await writeAuditLog(tx, {
      actorId: user.id,
      actorRole: user.role,
      branchId: user.branchId ?? user.patientProfile?.registeredBranchId ?? null,
      entityType: 'User',
      entityId: user.id,
      action: 'ACCOUNT_DELETED',
      beforeState: { role: user.role, isActive: true },
      afterState: { isActive: false, piiAnonymized: true, cancelledAppointmentsCount },
      reason: input.reason?.trim() || 'User-initiated two-step profile deletion',
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return { deleted: true, cancelledAppointmentsCount };
  });

  return result;
}
