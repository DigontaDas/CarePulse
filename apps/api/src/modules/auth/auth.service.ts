import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type { Gender } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { signAccessToken, type AuthUser } from '../../middleware/auth.js';
import { ConflictError, UnauthorizedError } from '../../utils/errors.js';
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

export async function loginWithEmailPassword(email: string, password: string) {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  if (!user || !user.isActive) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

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
