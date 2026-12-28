import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { validate } from '../../middleware/validate.js';
import { generateUhid, normalizePhone } from '../../utils/codes.js';
import { ConflictError, ForbiddenError, NotFoundError, OptimisticLockError } from '../../utils/errors.js';
import { writeAuditLog } from '../audit/audit.service.js';

export const patientsRouter = Router();

const searchQuerySchema = z.object({
  q: z.string().optional(),
  branchId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const createPatientSchema = z.object({
  fullName: z.string().min(2).max(120),
  phone: z.string().min(7).max(24),
  email: z.string().email().optional().or(z.literal('')),
  dateOfBirth: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date of birth'),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  bloodGroup: z.string().max(10).optional(),
  nationalId: z.string().max(40).optional(),
  address: z.string().max(250).optional(),
  allergies: z.string().max(500).optional(),
  emergencyContact: z.string().max(120).optional(),
  registeredBranchId: z.string().optional(),
});

const updatePatientSchema = z.object({
  expectedVersion: z.number().int().positive(),
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().min(7).max(24).optional(),
  email: z.string().email().nullable().optional(),
  bloodGroup: z.string().max(10).nullable().optional(),
  address: z.string().max(250).nullable().optional(),
  allergies: z.string().max(500).nullable().optional(),
  emergencyContact: z.string().max(120).nullable().optional(),
  reason: z.string().min(2).max(250).optional(),
});

// Cross-branch Master Patient Index (MPI) search for authorized clinical/front-desk staff
patientsRouter.get(
  '/',
  requireAuth,
  requireRoles('RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'),
  validate({ query: searchQuerySchema }),
  asyncHandler(async (req, res) => {
    const { q, branchId, limit } = req.query as z.infer<typeof searchQuerySchema>;
    const where: Prisma.PatientProfileWhereInput = {};

    if (branchId) {
      where.registeredBranchId = branchId;
    }

    if (q && q.trim().length > 0) {
      const term = q.trim();
      where.OR = [
        { uhid: { contains: term, mode: 'insensitive' } },
        { fullName: { contains: term, mode: 'insensitive' } },
        { phone: { contains: normalizePhone(term), mode: 'insensitive' } },
        { nationalId: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
      ];
    }

    const patients = await prisma.patientProfile.findMany({
      where,
      include: {
        registeredBranch: { select: { id: true, code: true, name: true } },
        _count: { select: { appointments: true, labOrders: true, invoices: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit ?? 50,
    });

    res.json({ data: patients });
  })
);

// Cross-branch deduplicated MPI registration by reception/admin
patientsRouter.post(
  '/',
  requireAuth,
  requireRoles('RECEPTIONIST', 'SUPER_ADMIN'),
  validate({ body: createPatientSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createPatientSchema>;
    const phone = normalizePhone(body.phone);
    const branchId = body.registeredBranchId ?? req.user!.branchId;
    if (!branchId) {
      throw new ConflictError('registeredBranchId is required when actor is not tied to a branch.');
    }

    const existing = await prisma.patientProfile.findFirst({
      where: {
        OR: [
          { phone },
          ...(body.nationalId?.trim() ? [{ nationalId: body.nationalId.trim() }] : []),
        ],
      },
      include: { registeredBranch: { select: { id: true, code: true, name: true } } },
    });

    if (existing) {
      throw new ConflictError(
        `Patient already exists in the unified cross-branch directory (UHID: ${existing.uhid}, registered at ${existing.registeredBranch.name}). Reuse this record instead of duplicating.`,
        { existingPatient: existing },
        'MPI_DUPLICATE_PATIENT'
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const patient = await tx.patientProfile.create({
        data: {
          uhid: generateUhid(),
          fullName: body.fullName.trim(),
          phone,
          email: body.email?.trim() || null,
          dateOfBirth: new Date(body.dateOfBirth),
          gender: body.gender,
          bloodGroup: body.bloodGroup?.trim() || null,
          nationalId: body.nationalId?.trim() || null,
          address: body.address?.trim() || null,
          allergies: body.allergies?.trim() || null,
          emergencyContact: body.emergencyContact?.trim() || null,
          registeredBranchId: branchId,
        },
        include: { registeredBranch: { select: { id: true, code: true, name: true } } },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId,
        entityType: 'PatientProfile',
        entityId: patient.id,
        action: 'CREATE',
        afterState: { uhid: patient.uhid, fullName: patient.fullName, phone: patient.phone },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return patient;
    });

    res.status(201).json({ data: created });
  })
);

// Single patient profile + unified cross-branch longitudinal history (IDOR-protected)
patientsRouter.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const patientId = String(req.params.id);
    if (req.user!.role === 'PATIENT' && req.user!.patientProfileId !== patientId) {
      throw new ForbiddenError('Patients may only view their own medical record.', 'IDOR_BLOCKED');
    }

    const patient = await prisma.patientProfile.findUnique({
      where: { id: patientId },
      include: {
        registeredBranch: { select: { id: true, code: true, name: true } },
        appointments: {
          include: {
            branch: { select: { id: true, code: true, name: true } },
            doctor: {
              select: {
                id: true,
                specialty: true,
                user: { select: { fullName: true } },
              },
            },
          },
          orderBy: { slotStart: 'desc' },
          take: 25,
        },
        labOrders: {
          where: req.user!.role === 'PATIENT' ? { status: 'APPROVED' } : undefined,
          include: {
            test: { select: { code: true, name: true, category: true } },
            branch: { select: { id: true, code: true, name: true } },
            reviewedBy: { select: { fullName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 25,
        },
        invoices: {
          include: {
            branch: { select: { id: true, code: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 25,
        },
      },
    });

    if (!patient) {
      throw new NotFoundError('Patient record not found');
    }

    // Apply Minimum Necessary PHI partitioning by role
    const role = req.user!.role;
    const sanitized = {
      ...patient,
      labOrders:
        role === 'FINANCE_ADMIN' || role === 'RECEPTIONIST'
          ? patient.labOrders.map((o) => ({
              ...o,
              resultData: null,
              techNotes: null,
              reviewNotes: null,
            }))
          : patient.labOrders,
      invoices: ['LAB_TECH', 'PATHOLOGIST'].includes(role) ? [] : patient.invoices,
    };

    res.json({ data: sanitized });
  })
);

// Optimistic-locked update preventing silent concurrent overwrites across staff/branches
patientsRouter.patch(
  '/:id',
  requireAuth,
  requireRoles('RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'),
  validate({ body: updatePatientSchema }),
  asyncHandler(async (req, res) => {
    const patientId = String(req.params.id);
    const { expectedVersion, reason, ...fields } = req.body as z.infer<typeof updatePatientSchema>;

    const outcome = await prisma.$transaction(async (tx) => {
      const current = await tx.patientProfile.findUnique({ where: { id: patientId } });
      if (!current) {
        throw new NotFoundError('Patient record not found');
      }

      const updateData: Prisma.PatientProfileUpdateManyMutationInput = {
        version: { increment: 1 },
      };
      if (fields.fullName !== undefined) updateData.fullName = fields.fullName.trim();
      if (fields.phone !== undefined) updateData.phone = normalizePhone(fields.phone);
      if (fields.email !== undefined) updateData.email = fields.email;
      if (fields.bloodGroup !== undefined) updateData.bloodGroup = fields.bloodGroup;
      if (fields.address !== undefined) updateData.address = fields.address;
      if (fields.allergies !== undefined) updateData.allergies = fields.allergies;
      if (fields.emergencyContact !== undefined) updateData.emergencyContact = fields.emergencyContact;

      const result = await tx.patientProfile.updateMany({
        where: { id: patientId, version: expectedVersion },
        data: updateData,
      });

      if (result.count === 0) {
        const latest = await tx.patientProfile.findUnique({
          where: { id: patientId },
          include: { registeredBranch: { select: { id: true, code: true, name: true } } },
        });
        return {
          conflict: true as const,
          latest,
          branchId: req.user!.branchId ?? current.registeredBranchId,
        };
      }

      const fresh = await tx.patientProfile.findUniqueOrThrow({
        where: { id: patientId },
        include: { registeredBranch: { select: { id: true, code: true, name: true } } },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: req.user!.branchId ?? current.registeredBranchId,
        entityType: 'PatientProfile',
        entityId: patientId,
        action: 'UPDATE',
        beforeState: {
          fullName: current.fullName,
          phone: current.phone,
          bloodGroup: current.bloodGroup,
          allergies: current.allergies,
          address: current.address,
          emergencyContact: current.emergencyContact,
          version: current.version,
        },
        afterState: {
          fullName: fresh.fullName,
          phone: fresh.phone,
          bloodGroup: fresh.bloodGroup,
          allergies: fresh.allergies,
          address: fresh.address,
          emergencyContact: fresh.emergencyContact,
          version: fresh.version,
        },
        reason: reason ?? 'Patient demographics updated',
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return { conflict: false as const, fresh };
    });

    if (outcome.conflict) {
      // Persist audit log outside the rolled-back transaction so security/compliance conflicts are never lost
      await writeAuditLog(prisma, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: outcome.branchId,
        entityType: 'PatientProfile',
        entityId: patientId,
        action: 'CONFLICT_REJECTED',
        beforeState: { attemptedVersion: expectedVersion, currentVersion: outcome.latest?.version },
        reason: reason ?? 'Optimistic lock version mismatch',
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      throw new OptimisticLockError('PatientProfile', outcome.latest);
    }

    res.json({ data: outcome.fresh });
  })
);
