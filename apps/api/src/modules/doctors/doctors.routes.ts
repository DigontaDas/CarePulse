import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { validate } from '../../middleware/validate.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { writeAuditLog } from '../audit/audit.service.js';
import { enqueueNotification } from '../notifications/outbox.service.js';
import { emitScheduleOverride } from '../../realtime/socket.js';

export const doctorsRouter = Router();

const listDoctorsQuery = z.object({
  branchId: z.string().optional(),
  specialty: z.string().optional(),
});

const slotsQuery = z.object({
  branchId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
});

const overrideBodySchema = z.object({
  branchId: z.string().optional().nullable(),
  startAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid startAt timestamp'),
  endAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid endAt timestamp'),
  type: z.enum(['UNAVAILABLE', 'EMERGENCY_LEAVE', 'EXTENDED_HOURS']).default('EMERGENCY_LEAVE'),
  reason: z.string().min(3).max(300),
});

function parseHhMmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

// Public/staff doctor directory with weekly branch schedules & upcoming overrides
doctorsRouter.get(
  '/',
  validate({ query: listDoctorsQuery }),
  asyncHandler(async (req, res) => {
    const { branchId, specialty } = req.query as z.infer<typeof listDoctorsQuery>;
    const doctors = await prisma.doctorProfile.findMany({
      where: {
        isActive: true,
        ...(specialty ? { specialty: { contains: specialty, mode: 'insensitive' } } : {}),
        ...(branchId
          ? { schedules: { some: { branchId, isActive: true } } }
          : {}),
      },
      include: {
        // Never leak personal doctor email/phone on the public directory
        user: { select: { id: true, fullName: true } },
        schedules: {
          where: { isActive: true, ...(branchId ? { branchId } : {}) },
          include: { branch: { select: { id: true, code: true, name: true } } },
          orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
        },
        overrides: {
          where: { endAt: { gte: new Date() } },
          orderBy: { startAt: 'asc' },
          take: 5,
        },
      },
      orderBy: { specialty: 'asc' },
    });

    res.json({ data: doctors });
  })
);

// Dynamic conflict-aware slot availability calculator for a doctor + branch + date
doctorsRouter.get(
  '/:id/slots',
  validate({ query: slotsQuery }),
  asyncHandler(async (req, res) => {
    const doctorId = String(req.params.id);
    const { branchId, date } = req.query as z.infer<typeof slotsQuery>;

    const doctor = await prisma.doctorProfile.findUnique({
      where: { id: doctorId },
      include: { user: { select: { fullName: true } } },
    });
    if (!doctor) throw new NotFoundError('Doctor not found');

    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const dayEnd = new Date(`${date}T23:59:59.999Z`);
    const dayOfWeek = dayStart.getUTCDay();

    const [schedules, overrides, bookedAppointments] = await Promise.all([
      prisma.doctorSchedule.findMany({
        where: { doctorId, branchId, dayOfWeek, isActive: true },
        orderBy: { startTime: 'asc' },
      }),
      prisma.doctorScheduleOverride.findMany({
        where: {
          doctorId,
          type: { in: ['UNAVAILABLE', 'EMERGENCY_LEAVE'] },
          OR: [{ branchId: null }, { branchId }],
          startAt: { lte: dayEnd },
          endAt: { gte: dayStart },
        },
      }),
      prisma.appointment.findMany({
        where: {
          doctorId,
          slotStart: { gte: dayStart, lte: dayEnd },
          status: { in: ['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION'] },
        },
        select: { id: true, slotStart: true, slotEnd: true, status: true },
      }),
    ]);

    const bookedStarts = new Set(bookedAppointments.map((a) => a.slotStart.toISOString()));

    const slots: Array<{
      slotStart: string;
      slotEnd: string;
      label: string;
      status: 'AVAILABLE' | 'BOOKED' | 'BLOCKED_BY_OVERRIDE';
      overrideReason?: string;
      roomNumber: string | null;
    }> = [];

    for (const sched of schedules) {
      const startMin = parseHhMmToMinutes(sched.startTime);
      const endMin = parseHhMmToMinutes(sched.endTime);
      const step = sched.slotDurationMinutes;

      for (let m = startMin; m + step <= endMin; m += step) {
        const hh = String(Math.floor(m / 60)).padStart(2, '0');
        const mm = String(m % 60).padStart(2, '0');
        const eh = String(Math.floor((m + step) / 60)).padStart(2, '0');
        const em = String((m + step) % 60).padStart(2, '0');

        const slotStart = new Date(`${date}T${hh}:${mm}:00.000Z`);
        const slotEnd = new Date(`${date}T${eh}:${em}:00.000Z`);

        const blockingOverride = overrides.find(
          (ov) => slotStart < ov.endAt && slotEnd > ov.startAt
        );

        let status: 'AVAILABLE' | 'BOOKED' | 'BLOCKED_BY_OVERRIDE' = 'AVAILABLE';
        let overrideReason: string | undefined;

        if (blockingOverride) {
          status = 'BLOCKED_BY_OVERRIDE';
          overrideReason = blockingOverride.reason;
        } else if (bookedStarts.has(slotStart.toISOString())) {
          status = 'BOOKED';
        }

        slots.push({
          slotStart: slotStart.toISOString(),
          slotEnd: slotEnd.toISOString(),
          label: `${hh}:${mm} - ${eh}:${em}`,
          status,
          overrideReason,
          roomNumber: sched.roomNumber ?? doctor.roomNumber,
        });
      }
    }

    res.json({
      data: {
        doctorId: doctor.id,
        doctorName: doctor.user.fullName,
        specialty: doctor.specialty,
        consultationFeeCents: doctor.consultationFeeCents,
        date,
        branchId,
        overrides,
        slots,
      },
    });
  })
);

// Atomic Emergency Leave / Schedule Override Cascade
doctorsRouter.post(
  '/:id/overrides',
  requireAuth,
  requireRoles('DOCTOR', 'SUPER_ADMIN', 'RECEPTIONIST'),
  validate({ body: overrideBodySchema }),
  asyncHandler(async (req, res) => {
    const doctorId = String(req.params.id);
    const body = req.body as z.infer<typeof overrideBodySchema>;

    if (req.user!.role === 'DOCTOR' && req.user!.doctorProfileId !== doctorId) {
      throw new ForbiddenError('Doctors may only create schedule overrides for their own profile.');
    }
    if (req.user!.role === 'RECEPTIONIST') {
      if (!req.user!.branchId) {
        throw new ForbiddenError('Branch assignment required for reception schedule overrides.');
      }
      if (body.branchId && body.branchId !== req.user!.branchId) {
        throw new ForbiddenError('Receptionists may only create schedule overrides for their assigned branch.');
      }
      body.branchId = req.user!.branchId;
    }

    const startAt = new Date(body.startAt);
    const endAt = new Date(body.endAt);
    if (endAt <= startAt) {
      throw new BadRequestError('endAt must be after startAt');
    }

    const doctor = await prisma.doctorProfile.findUnique({
      where: { id: doctorId },
      include: { user: { select: { fullName: true } } },
    });
    if (!doctor) throw new NotFoundError('Doctor not found');

    const result = await prisma.$transaction(async (tx) => {
      // Lock doctor profile row so concurrent bookings for this window serialize cleanly
      await tx.$queryRaw`SELECT id FROM doctor_profiles WHERE id = ${doctorId} FOR UPDATE`;

      const override = await tx.doctorScheduleOverride.create({
        data: {
          doctorId,
          branchId: body.branchId ?? null,
          startAt,
          endAt,
          type: body.type,
          reason: body.reason.trim(),
          createdById: req.user!.id,
        },
      });

      const affectedAppointments = await tx.appointment.findMany({
        where: {
          doctorId,
          ...(body.branchId ? { branchId: body.branchId } : {}),
          status: 'CONFIRMED',
          slotStart: { lt: endAt },
          slotEnd: { gt: startAt },
        },
        include: {
          patient: { select: { id: true, userId: true, fullName: true, uhid: true } },
          branch: { select: { id: true, code: true, name: true } },
        },
      });

      const affectedIds = affectedAppointments.map((a) => a.id);
      if (affectedIds.length > 0) {
        await tx.appointment.updateMany({
          where: { id: { in: affectedIds } },
          data: {
            status: 'RESCHEDULE_REQUIRED',
            overrideId: override.id,
            version: { increment: 1 },
          },
        });
      }

      const updatedOverride = await tx.doctorScheduleOverride.update({
        where: { id: override.id },
        data: { affectedCount: affectedAppointments.length },
      });

      // Enqueue transactional outbox alerts for every affected patient + affected branch receptionists
      const affectedBranchIds = new Set<string>();
      for (const appt of affectedAppointments) {
        affectedBranchIds.add(appt.branchId);
        if (appt.patient.userId) {
          await enqueueNotification(tx, {
            recipientUserId: appt.patient.userId,
            branchId: appt.branchId,
            channel: 'EMAIL',
            eventType: 'SCHEDULE_OVERRIDE_ALERT',
            title: `Schedule Update: ${doctor.user.fullName}`,
            message: `Your appointment (${appt.bookingCode}) on ${appt.slotStart.toISOString().slice(0, 16).replace('T', ' ')} UTC requires rescheduling due to: ${body.reason}. Please pick a new slot or wait for reception assistance.`,
            metadata: {
              appointmentId: appt.id,
              bookingCode: appt.bookingCode,
              overrideId: override.id,
              doctorName: doctor.user.fullName,
            },
          });
        }
      }

      if (affectedBranchIds.size > 0) {
        const receptionists = await tx.user.findMany({
          where: {
            role: 'RECEPTIONIST',
            branchId: { in: Array.from(affectedBranchIds) },
            isActive: true,
          },
          select: { id: true, branchId: true },
        });
        for (const rec of receptionists) {
          const countForBranch = affectedAppointments.filter((a) => a.branchId === rec.branchId).length;
          await enqueueNotification(tx, {
            recipientUserId: rec.id,
            branchId: rec.branchId,
            channel: 'IN_APP',
            eventType: 'SCHEDULE_OVERRIDE_ALERT',
            title: `Emergency Cascade: ${countForBranch} booking(s) need rebooking`,
            message: `${doctor.user.fullName} marked unavailable (${body.reason}). Open the Recovery Queue to rebook affected patients.`,
            metadata: { overrideId: override.id, doctorId, affectedCount: countForBranch },
          });
        }
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: body.branchId ?? req.user!.branchId,
        entityType: 'DoctorScheduleOverride',
        entityId: override.id,
        action: 'OVERRIDE_CASCADE',
        afterState: {
          doctorId,
          startAt: startAt.toISOString(),
          endAt: endAt.toISOString(),
          type: body.type,
          affectedCount: affectedAppointments.length,
          affectedBookingCodes: affectedAppointments.map((a) => a.bookingCode),
        },
        reason: body.reason,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return { override: updatedOverride, affectedAppointments };
    });

    // Real-time broadcast to branch receptionists and affected patient portals
    emitScheduleOverride(
      body.branchId ?? null,
      result.affectedAppointments.map((a) => a.patient.id),
      {
        overrideId: result.override.id,
        doctorId,
        doctorName: doctor.user.fullName,
        reason: body.reason,
        affectedCount: result.affectedAppointments.length,
      }
    );

    res.status(201).json({
      data: {
        override: result.override,
        affectedAppointments: result.affectedAppointments.map((a) => ({
          id: a.id,
          bookingCode: a.bookingCode,
          patientName: a.patient.fullName,
          uhid: a.patient.uhid,
          slotStart: a.slotStart,
          branchName: a.branch.name,
        })),
      },
    });
  })
);
