import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { assertBranchScope, requireAuth, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import { validate } from '../../middleware/validate.js';
import { formatIsoDate, generateBookingCode, generateInvoiceNumber } from '../../utils/codes.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  OptimisticLockError,
} from '../../utils/errors.js';
import { writeAuditLog } from '../audit/audit.service.js';
import { enqueueNotification } from '../notifications/outbox.service.js';
import { emitQueueUpdated } from '../../realtime/socket.js';

export const appointmentsRouter = Router();

const listQuerySchema = z.object({
  branchId: z.string().optional(),
  doctorId: z.string().optional(),
  patientId: z.string().optional(),
  status: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const createBookingSchema = z.object({
  patientId: z.string().optional(),
  doctorId: z.string().min(1),
  branchId: z.string().min(1),
  slotStart: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid slotStart'),
  slotEnd: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid slotEnd').optional(),
  reason: z.string().max(300).optional(),
});

const rescheduleSchema = z.object({
  expectedVersion: z.number().int().positive(),
  branchId: z.string().optional(),
  doctorId: z.string().optional(),
  slotStart: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid slotStart'),
  reason: z.string().max(300).optional(),
});

const cancelSchema = z.object({
  expectedVersion: z.number().int().positive().optional(),
  reason: z.string().min(2).max(300).default('Cancelled by user'),
});

function toUtcHhMm(d: Date): string {
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

appointmentsRouter.get(
  '/',
  requireAuth,
  validate({ query: listQuerySchema }),
  asyncHandler(async (req, res) => {
    const q = req.query as z.infer<typeof listQuerySchema>;
    const where: Prisma.AppointmentWhereInput = {};

    if (req.user!.role === 'PATIENT') {
      if (!req.user!.patientProfileId) {
        res.json({ data: [] });
        return;
      }
      where.patientId = req.user!.patientProfileId;
    } else if (req.user!.role === 'DOCTOR') {
      if (!req.user!.doctorProfileId) {
        res.json({ data: [] });
        return;
      }
      where.doctorId = req.user!.doctorProfileId;
      if (q.branchId) where.branchId = q.branchId;
    } else if (req.user!.role === 'SUPER_ADMIN') {
      if (q.branchId) where.branchId = q.branchId;
      if (q.doctorId) where.doctorId = q.doctorId;
      if (q.patientId) where.patientId = q.patientId;
    } else {
      where.branchId = req.user!.branchId ?? q.branchId;
      if (q.doctorId) where.doctorId = q.doctorId;
      if (q.patientId) where.patientId = q.patientId;
    }

    if (q.status) {
      where.status = q.status as Prisma.EnumAppointmentStatusFilter['equals'];
    }

    if (q.date) {
      where.slotStart = {
        gte: new Date(`${q.date}T00:00:00.000Z`),
        lte: new Date(`${q.date}T23:59:59.999Z`),
      };
    }

    const appointments = await prisma.appointment.findMany({
      where,
      include: {
        patient: { select: { id: true, uhid: true, fullName: true, phone: true } },
        doctor: {
          select: {
            id: true,
            specialty: true,
            roomNumber: true,
            consultationFeeCents: true,
            user: { select: { fullName: true } },
          },
        },
        branch: { select: { id: true, code: true, name: true } },
        queueEntry: { select: { id: true, tokenNumber: true, status: true, roomNumber: true } },
        override: { select: { id: true, reason: true, type: true } },
      },
      orderBy: { slotStart: 'asc' },
      take: q.limit ?? 100,
    });

    res.json({ data: appointments });
  })
);

// Conflict-free transactional appointment booking + automatic consultation invoice generation
appointmentsRouter.post(
  '/',
  requireAuth,
  requireRoles('PATIENT', 'RECEPTIONIST', 'SUPER_ADMIN'),
  idempotencyMiddleware,
  validate({ body: createBookingSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createBookingSchema>;

    const targetPatientId =
      req.user!.role === 'PATIENT' ? req.user!.patientProfileId : body.patientId;

    if (!targetPatientId) {
      throw new BadRequestError('patientId is required for booking');
    }
    if (req.user!.role === 'PATIENT' && body.patientId && body.patientId !== req.user!.patientProfileId) {
      throw new ForbiddenError('Patients can only book appointments for themselves.');
    }
    if (req.user!.role === 'RECEPTIONIST') {
      assertBranchScope(req.user!, body.branchId);
    }

    const slotStart = new Date(body.slotStart);

    const booking = await prisma.$transaction(async (tx) => {
      // 1. Serialize concurrent slot reservations for this doctor using PostgreSQL row lock
      const lockedDoctors = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM doctor_profiles WHERE id = ${body.doctorId} FOR UPDATE
      `;
      if (lockedDoctors.length === 0) {
        throw new NotFoundError('Doctor not found');
      }

      const [doctor, patient, branch] = await Promise.all([
        tx.doctorProfile.findUniqueOrThrow({
          where: { id: body.doctorId },
          include: { user: { select: { fullName: true } } },
        }),
        tx.patientProfile.findUnique({ where: { id: targetPatientId } }),
        tx.branch.findUnique({ where: { id: body.branchId } }),
      ]);

      if (!patient) throw new NotFoundError('Patient not found');
      if (!branch) throw new NotFoundError('Branch not found');

      const dayOfWeek = slotStart.getUTCDay();
      const startHhMm = toUtcHhMm(slotStart);

      // 2. Verify doctor has an active branch schedule covering this slot
      const matchingSchedule = await tx.doctorSchedule.findFirst({
        where: {
          doctorId: doctor.id,
          branchId: branch.id,
          dayOfWeek,
          isActive: true,
          startTime: { lte: startHhMm },
          endTime: { gt: startHhMm },
        },
      });
      if (!matchingSchedule) {
        throw new BadRequestError(
          `${doctor.user.fullName} does not have an active consultation schedule at ${branch.name} for this time slot.`,
          undefined,
          'OUTSIDE_DOCTOR_SCHEDULE'
        );
      }

      const slotEnd = body.slotEnd
        ? new Date(body.slotEnd)
        : new Date(slotStart.getTime() + matchingSchedule.slotDurationMinutes * 60 * 1000);

      // 3. Verify no active DoctorScheduleOverride blocks this window
      const blockingOverride = await tx.doctorScheduleOverride.findFirst({
        where: {
          doctorId: doctor.id,
          type: { in: ['UNAVAILABLE', 'EMERGENCY_LEAVE'] },
          OR: [{ branchId: null }, { branchId: branch.id }],
          startAt: { lt: slotEnd },
          endAt: { gt: slotStart },
        },
      });
      if (blockingOverride) {
        throw new ConflictError(
          `Doctor is unavailable during this window (${blockingOverride.reason}). Please choose another slot.`,
          { overrideId: blockingOverride.id },
          'DOCTOR_UNAVAILABLE_OVERRIDE'
        );
      }

      // 4. Verify no existing active booking holds this exact slot (backed by DB partial unique index uq_active_doctor_slot)
      const conflicting = await tx.appointment.findFirst({
        where: {
          doctorId: doctor.id,
          slotStart,
          status: { in: ['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION'] },
        },
      });
      if (conflicting) {
        throw new ConflictError(
          'This doctor time slot is already booked. Please choose another available slot.',
          { slotStart: slotStart.toISOString() },
          'SLOT_ALREADY_BOOKED'
        );
      }

      // 5. Create Appointment + unified Consultation Invoice atomically
      const appointment = await tx.appointment.create({
        data: {
          bookingCode: generateBookingCode(slotStart),
          patientId: patient.id,
          doctorId: doctor.id,
          branchId: branch.id,
          slotStart,
          slotEnd,
          status: 'CONFIRMED',
          reason: body.reason?.trim() || null,
          bookedById: req.user!.id,
        },
        include: {
          patient: { select: { id: true, uhid: true, fullName: true, phone: true } },
          doctor: {
            select: {
              id: true,
              specialty: true,
              consultationFeeCents: true,
              user: { select: { fullName: true } },
            },
          },
          branch: { select: { id: true, code: true, name: true } },
        },
      });

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber: generateInvoiceNumber(),
          patientId: patient.id,
          branchId: branch.id,
          appointmentId: appointment.id,
          subtotalCents: doctor.consultationFeeCents,
          discountCents: 0,
          totalCents: doctor.consultationFeeCents,
          paidCents: 0,
          refundedCents: 0,
          balanceDueCents: doctor.consultationFeeCents,
          status: 'UNPAID',
          createdById: req.user!.id,
          items: {
            create: {
              type: 'CONSULTATION',
              referenceId: appointment.id,
              description: `Consultation — ${doctor.user.fullName} (${doctor.specialty})`,
              quantity: 1,
              unitPriceCents: doctor.consultationFeeCents,
              lineTotalCents: doctor.consultationFeeCents,
            },
          },
        },
      });

      if (patient.userId) {
        await enqueueNotification(tx, {
          recipientUserId: patient.userId,
          branchId: branch.id,
          channel: 'EMAIL',
          eventType: 'APPOINTMENT_CONFIRMED',
          title: `Appointment Confirmed (${appointment.bookingCode})`,
          message: `Booked with ${doctor.user.fullName} at ${branch.name} on ${slotStart.toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
          metadata: { appointmentId: appointment.id, bookingCode: appointment.bookingCode, invoiceId: invoice.id },
        });
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: branch.id,
        entityType: 'Appointment',
        entityId: appointment.id,
        action: 'CREATE',
        afterState: {
          bookingCode: appointment.bookingCode,
          doctorId: doctor.id,
          patientId: patient.id,
          slotStart: slotStart.toISOString(),
          invoiceNumber: invoice.invoiceNumber,
        },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return { appointment, invoice };
    });

    res.status(201).json({ data: booking.appointment, meta: { invoiceId: booking.invoice.id, invoiceNumber: booking.invoice.invoiceNumber } });
  })
);

// Atomic Reschedule (ideal for Emergency Recovery Queue + Patient Self-Reschedule)
appointmentsRouter.patch(
  '/:id/reschedule',
  requireAuth,
  requireRoles('PATIENT', 'RECEPTIONIST', 'SUPER_ADMIN'),
  validate({ body: rescheduleSchema }),
  asyncHandler(async (req, res) => {
    const apptId = String(req.params.id);
    const body = req.body as z.infer<typeof rescheduleSchema>;
    const nextSlotStart = new Date(body.slotStart);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.appointment.findUnique({
        where: { id: apptId },
        include: { patient: true, doctor: { include: { user: { select: { fullName: true } } } } },
      });
      if (!existing) throw new NotFoundError('Appointment not found');

      if (req.user!.role === 'PATIENT' && existing.patientId !== req.user!.patientProfileId) {
        throw new ForbiddenError('Cannot reschedule another patient appointment');
      }
      if (req.user!.role === 'RECEPTIONIST') {
        assertBranchScope(req.user!, existing.branchId);
        if (body.branchId) assertBranchScope(req.user!, body.branchId);
      }
      if (!['CONFIRMED', 'RESCHEDULE_REQUIRED'].includes(existing.status)) {
        throw new BadRequestError(`Cannot reschedule an appointment in status ${existing.status}`);
      }

      const targetDoctorId = body.doctorId ?? existing.doctorId;
      const targetBranchId = body.branchId ?? existing.branchId;

      await tx.$queryRaw`SELECT id FROM doctor_profiles WHERE id = ${targetDoctorId} FOR UPDATE`;

      const schedule = await tx.doctorSchedule.findFirst({
        where: {
          doctorId: targetDoctorId,
          branchId: targetBranchId,
          dayOfWeek: nextSlotStart.getUTCDay(),
          isActive: true,
          startTime: { lte: toUtcHhMm(nextSlotStart) },
          endTime: { gt: toUtcHhMm(nextSlotStart) },
        },
      });
      if (!schedule) {
        throw new BadRequestError('Target slot is outside the doctor branch schedule.');
      }

      const nextSlotEnd = new Date(nextSlotStart.getTime() + schedule.slotDurationMinutes * 60 * 1000);

      const override = await tx.doctorScheduleOverride.findFirst({
        where: {
          doctorId: targetDoctorId,
          type: { in: ['UNAVAILABLE', 'EMERGENCY_LEAVE'] },
          OR: [{ branchId: null }, { branchId: targetBranchId }],
          startAt: { lt: nextSlotEnd },
          endAt: { gt: nextSlotStart },
        },
      });
      if (override) {
        throw new ConflictError(`Doctor unavailable on target slot (${override.reason})`, undefined, 'DOCTOR_UNAVAILABLE_OVERRIDE');
      }

      const conflict = await tx.appointment.findFirst({
        where: {
          id: { not: apptId },
          doctorId: targetDoctorId,
          slotStart: nextSlotStart,
          status: { in: ['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION'] },
        },
      });
      if (conflict) {
        throw new ConflictError('Target slot is already booked.', undefined, 'SLOT_ALREADY_BOOKED');
      }

      const resCount = await tx.appointment.updateMany({
        where: { id: apptId, version: body.expectedVersion },
        data: {
          doctorId: targetDoctorId,
          branchId: targetBranchId,
          slotStart: nextSlotStart,
          slotEnd: nextSlotEnd,
          status: 'CONFIRMED',
          overrideId: null,
          version: { increment: 1 },
        },
      });
      if (resCount.count === 0) {
        const latest = await tx.appointment.findUnique({ where: { id: apptId } });
        throw new OptimisticLockError('Appointment', latest);
      }

      const fresh = await tx.appointment.findUniqueOrThrow({
        where: { id: apptId },
        include: {
          patient: { select: { id: true, uhid: true, fullName: true } },
          doctor: { select: { id: true, specialty: true, user: { select: { fullName: true } } } },
          branch: { select: { id: true, code: true, name: true } },
        },
      });

      if (existing.patient.userId) {
        await enqueueNotification(tx, {
          recipientUserId: existing.patient.userId,
          branchId: targetBranchId,
          channel: 'SMS',
          eventType: 'APPOINTMENT_RESCHEDULED',
          title: `Appointment Rescheduled (${fresh.bookingCode})`,
          message: `Your appointment is now confirmed for ${nextSlotStart.toISOString().slice(0, 16).replace('T', ' ')} UTC with ${fresh.doctor.user.fullName} at ${fresh.branch.name}.`,
          metadata: { appointmentId: fresh.id },
        });
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: targetBranchId,
        entityType: 'Appointment',
        entityId: fresh.id,
        action: 'RESCHEDULE',
        beforeState: { slotStart: existing.slotStart.toISOString(), status: existing.status, version: existing.version },
        afterState: { slotStart: fresh.slotStart.toISOString(), status: fresh.status, version: fresh.version },
        reason: body.reason ?? 'Rescheduled appointment',
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return fresh;
    });

    res.json({ data: updated });
  })
);

// Cancel appointment (immediately releases slot via partial unique index)
appointmentsRouter.patch(
  '/:id/cancel',
  requireAuth,
  requireRoles('PATIENT', 'RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'),
  validate({ body: cancelSchema }),
  asyncHandler(async (req, res) => {
    const apptId = String(req.params.id);
    const { expectedVersion, reason } = req.body as z.infer<typeof cancelSchema>;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.appointment.findUnique({ where: { id: apptId } });
      if (!existing) throw new NotFoundError('Appointment not found');

      if (req.user!.role === 'PATIENT' && existing.patientId !== req.user!.patientProfileId) {
        throw new ForbiddenError('Cannot cancel another patient appointment');
      }
      if (req.user!.role === 'RECEPTIONIST') {
        assertBranchScope(req.user!, existing.branchId);
      }
      if (req.user!.role === 'DOCTOR' && existing.doctorId !== req.user!.doctorProfileId) {
        throw new ForbiddenError('Doctors can only cancel their own appointments.');
      }
      if (['COMPLETED', 'CANCELLED'].includes(existing.status)) {
        throw new BadRequestError(`Appointment is already ${existing.status}`);
      }

      const whereClause: Prisma.AppointmentWhereInput = { id: apptId };
      if (expectedVersion !== undefined) {
        whereClause.version = expectedVersion;
      }

      const resCount = await tx.appointment.updateMany({
        where: whereClause,
        data: {
          status: 'CANCELLED',
          cancellationReason: reason,
          version: { increment: 1 },
        },
      });
      if (resCount.count === 0) {
        const latest = await tx.appointment.findUnique({ where: { id: apptId } });
        throw new OptimisticLockError('Appointment', latest);
      }

      const fresh = await tx.appointment.findUniqueOrThrow({ where: { id: apptId } });
      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: existing.branchId,
        entityType: 'Appointment',
        entityId: apptId,
        action: 'CANCEL',
        beforeState: { status: existing.status },
        afterState: { status: 'CANCELLED', cancellationReason: reason },
        reason,
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      return fresh;
    });

    res.json({ data: updated });
  })
);

// Check-in patient for appointment -> concurrency-safe daily serial token issuance + live socket broadcast
appointmentsRouter.post(
  '/:id/check-in',
  requireAuth,
  requireRoles('RECEPTIONIST', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const apptId = String(req.params.id);

    const result = await prisma.$transaction(async (tx) => {
      const appt = await tx.appointment.findUnique({
        where: { id: apptId },
        include: {
          patient: true,
          doctor: { include: { user: { select: { fullName: true } } } },
          branch: true,
          queueEntry: true,
        },
      });
      if (!appt) throw new NotFoundError('Appointment not found');
      assertBranchScope(req.user!, appt.branchId);

      if (appt.queueEntry) {
        throw new ConflictError('Patient is already checked into the live queue for this appointment.');
      }
      if (appt.status !== 'CONFIRMED') {
        throw new BadRequestError(`Only CONFIRMED appointments can be checked in (current: ${appt.status})`);
      }

      const queueDate = formatIsoDate(appt.slotStart);

      // Atomic counter increment via PostgreSQL UPSERT (guaranteed gapless/unique under parallel check-ins)
      const counterRows = await tx.$queryRaw<Array<{ last_token: number }>>`
        INSERT INTO queue_counters (id, branch_id, doctor_id, queue_date, last_token)
        VALUES (gen_random_uuid()::text, ${appt.branchId}, ${appt.doctorId}, ${queueDate}, 1)
        ON CONFLICT (branch_id, doctor_id, queue_date)
        DO UPDATE SET last_token = queue_counters.last_token + 1
        RETURNING last_token
      `;
      const tokenNumber = counterRows[0].last_token;

      const entry = await tx.queueEntry.create({
        data: {
          appointmentId: appt.id,
          branchId: appt.branchId,
          doctorId: appt.doctorId,
          patientId: appt.patientId,
          queueDate,
          tokenNumber,
          roomNumber: appt.doctor.roomNumber ?? 'Room 101',
          status: 'WAITING',
        },
        include: {
          patient: { select: { id: true, uhid: true, fullName: true } },
          doctor: { select: { id: true, specialty: true, user: { select: { fullName: true } } } },
          branch: { select: { id: true, code: true, name: true } },
        },
      });

      await tx.appointment.update({
        where: { id: appt.id },
        data: { status: 'CHECKED_IN', version: { increment: 1 } },
      });

      if (appt.patient.userId) {
        await enqueueNotification(tx, {
          recipientUserId: appt.patient.userId,
          branchId: appt.branchId,
          channel: 'IN_APP',
          eventType: 'QUEUE_CHECKED_IN',
          title: `Checked In — Serial #${tokenNumber}`,
          message: `You are checked in for ${appt.doctor.user.fullName} (${entry.roomNumber}). Track your live queue position anytime from your dashboard.`,
          metadata: { queueEntryId: entry.id, tokenNumber, queueDate },
        });
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: appt.branchId,
        entityType: 'QueueEntry',
        entityId: entry.id,
        action: 'CHECK_IN',
        afterState: { appointmentId: appt.id, tokenNumber, queueDate, status: 'WAITING' },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return entry;
    });

    emitQueueUpdated(result.branchId, result.doctorId, {
      branchId: result.branchId,
      doctorId: result.doctorId,
      queueDate: result.queueDate,
      tokenNumber: result.tokenNumber,
      status: result.status,
    });

    res.status(201).json({ data: result });
  })
);
