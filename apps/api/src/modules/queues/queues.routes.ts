import { Router } from 'express';
import { z } from 'zod';
import type { QueueStatus } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { assertBranchScope, optionalAuth, requireAuth, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { validate } from '../../middleware/validate.js';
import { formatIsoDate, maskPatientName } from '../../utils/codes.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { writeAuditLog } from '../audit/audit.service.js';
import { enqueueNotification } from '../notifications/outbox.service.js';
import { emitQueueCalled, emitQueueUpdated } from '../../realtime/socket.js';

export const queuesRouter = Router();

const ALLOWED_QUEUE_TRANSITIONS: Record<QueueStatus, QueueStatus[]> = {
  WAITING: ['CALLED', 'SKIPPED', 'NO_SHOW'],
  CALLED: ['IN_CONSULTATION', 'SKIPPED', 'NO_SHOW', 'WAITING'],
  IN_CONSULTATION: ['COMPLETED'],
  SKIPPED: ['WAITING', 'CALLED', 'NO_SHOW'],
  COMPLETED: [],
  NO_SHOW: ['WAITING'],
};

const liveQuerySchema = z.object({
  branchId: z.string().optional(),
  doctorId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const statusUpdateSchema = z.object({
  status: z.enum(['WAITING', 'CALLED', 'IN_CONSULTATION', 'COMPLETED', 'SKIPPED', 'NO_SHOW']),
  clinicalNotes: z.string().max(2000).optional(),
  roomNumber: z.string().max(40).optional(),
});

function computeRollingAvgMinutes(
  defaultMinutes: number,
  completedEntries: Array<{ startedAt: Date | null; completedAt: Date | null }>
): number {
  const durations = completedEntries
    .filter((e) => e.startedAt && e.completedAt)
    .map((e) => Math.max(3, Math.min(60, Math.round((e.completedAt!.getTime() - e.startedAt!.getTime()) / 60000))));

  if (durations.length === 0) return defaultMinutes;
  const empiricalAvg = durations.reduce((acc, d) => acc + d, 0) / durations.length;
  // Blend configured baseline with today's observed consultation pace
  return Math.round(defaultMinutes * 0.4 + empiricalAvg * 0.6);
}

// Public TV Waiting Room Board + Staff Live Queue Console (auto-masks PHI for non-staff callers!)
queuesRouter.get(
  '/live',
  optionalAuth,
  validate({ query: liveQuerySchema }),
  asyncHandler(async (req, res) => {
    const q = req.query as z.infer<typeof liveQuerySchema>;
    const queueDate = q.date ?? formatIsoDate();
    const isStaff = req.user && req.user.role !== 'PATIENT';

    const entries = await prisma.queueEntry.findMany({
      where: {
        queueDate,
        ...(q.branchId ? { branchId: q.branchId } : {}),
        ...(q.doctorId ? { doctorId: q.doctorId } : {}),
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        doctor: {
          select: {
            id: true,
            specialty: true,
            avgConsultMinutes: true,
            roomNumber: true,
            user: { select: { fullName: true } },
          },
        },
        patient: { select: { id: true, uhid: true, fullName: true } },
        appointment: { select: { id: true, bookingCode: true, slotStart: true, reason: true } },
      },
      orderBy: [{ doctorId: 'asc' }, { tokenNumber: 'asc' }],
    });

    // Group by branchId + doctorId to compute live "Now Serving" & per-patient dynamic ETA
    const groupMap = new Map<string, typeof entries>();
    for (const entry of entries) {
      const key = `${entry.branchId}:${entry.doctorId}`;
      const list = groupMap.get(key) ?? [];
      list.push(entry);
      groupMap.set(key, list);
    }

    const queues = Array.from(groupMap.values()).map((group) => {
      const first = group[0];
      const completed = group.filter((e) => e.status === 'COMPLETED');
      const rollingAvgMinutes = computeRollingAvgMinutes(first.doctor.avgConsultMinutes, completed);

      const activeServing =
        group.find((e) => e.status === 'IN_CONSULTATION') ??
        group.find((e) => e.status === 'CALLED') ??
        null;

      const waitingList = group.filter((e) => e.status === 'WAITING');

      const formattedEntries = group.map((entry) => {
        const aheadIndex = waitingList.findIndex((w) => w.id === entry.id);
        const patientsAhead =
          entry.status === 'WAITING'
            ? aheadIndex + (activeServing ? 1 : 0)
            : entry.status === 'CALLED'
            ? 0
            : null;
        const estimatedWaitMinutes =
          patientsAhead !== null ? patientsAhead * rollingAvgMinutes : null;

        const isOwnEntry = req.user?.patientProfileId === entry.patientId;
        const displayName = isStaff || isOwnEntry ? entry.patient.fullName : maskPatientName(entry.patient.fullName);

        return {
          id: entry.id,
          appointmentId: entry.appointmentId,
          bookingCode: entry.appointment.bookingCode,
          tokenNumber: entry.tokenNumber,
          status: entry.status,
          roomNumber: entry.roomNumber ?? first.doctor.roomNumber,
          patientId: isStaff || isOwnEntry ? entry.patientId : undefined,
          uhid: isStaff || isOwnEntry ? entry.patient.uhid : undefined,
          patientDisplayName: displayName,
          reason: isStaff || isOwnEntry ? entry.appointment.reason : undefined,
          patientsAhead,
          estimatedWaitMinutes,
          checkedInAt: entry.checkedInAt,
          calledAt: entry.calledAt,
          startedAt: entry.startedAt,
          completedAt: entry.completedAt,
        };
      });

      return {
        branch: first.branch,
        doctor: {
          id: first.doctor.id,
          fullName: first.doctor.user.fullName,
          specialty: first.doctor.specialty,
          roomNumber: first.doctor.roomNumber,
          avgConsultMinutes: rollingAvgMinutes,
        },
        queueDate,
        nowServingToken: activeServing?.tokenNumber ?? null,
        nowServingStatus: activeServing?.status ?? null,
        waitingCount: waitingList.length,
        completedCount: completed.length,
        entries: formattedEntries,
      };
    });

    res.json({ data: queues, meta: { queueDate, generatedAt: new Date().toISOString() } });
  })
);

// Authenticated Patient's live personal waiting tracker across any branch
queuesRouter.get(
  '/my-active',
  requireAuth,
  requireRoles('PATIENT'),
  asyncHandler(async (req, res) => {
    if (!req.user!.patientProfileId) {
      res.json({ data: [] });
      return;
    }

    const myEntries = await prisma.queueEntry.findMany({
      where: {
        patientId: req.user!.patientProfileId,
        status: { in: ['WAITING', 'CALLED', 'IN_CONSULTATION', 'SKIPPED'] },
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        doctor: {
          select: {
            id: true,
            specialty: true,
            avgConsultMinutes: true,
            roomNumber: true,
            user: { select: { fullName: true } },
          },
        },
        appointment: { select: { id: true, bookingCode: true, slotStart: true } },
      },
      orderBy: { checkedInAt: 'desc' },
    });

    const enriched = await Promise.all(
      myEntries.map(async (entry) => {
        const peers = await prisma.queueEntry.findMany({
          where: {
            branchId: entry.branchId,
            doctorId: entry.doctorId,
            queueDate: entry.queueDate,
          },
          orderBy: { tokenNumber: 'asc' },
        });
        const completed = peers.filter((p) => p.status === 'COMPLETED');
        const rollingAvg = computeRollingAvgMinutes(entry.doctor.avgConsultMinutes, completed);
        const nowServing =
          peers.find((p) => p.status === 'IN_CONSULTATION') ??
          peers.find((p) => p.status === 'CALLED') ??
          null;
        const waitingBeforeMe = peers.filter(
          (p) => p.status === 'WAITING' && p.tokenNumber < entry.tokenNumber
        ).length;
        const patientsAhead =
          entry.status === 'WAITING' ? waitingBeforeMe + (nowServing ? 1 : 0) : 0;

        return {
          ...entry,
          nowServingToken: nowServing?.tokenNumber ?? null,
          patientsAhead,
          estimatedWaitMinutes: entry.status === 'WAITING' ? patientsAhead * rollingAvg : 0,
          rollingAvgMinutes: rollingAvg,
        };
      })
    );

    res.json({ data: enriched });
  })
);

// Queue State Machine Transition (Receptionist / Doctor / Super Admin)
queuesRouter.patch(
  '/:id/status',
  requireAuth,
  requireRoles('RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'),
  validate({ body: statusUpdateSchema }),
  asyncHandler(async (req, res) => {
    const queueId = String(req.params.id);
    const { status: nextStatus, clinicalNotes, roomNumber } = req.body as z.infer<typeof statusUpdateSchema>;

    const result = await prisma.$transaction(async (tx) => {
      const entry = await tx.queueEntry.findUnique({
        where: { id: queueId },
        include: {
          patient: true,
          doctor: { include: { user: { select: { fullName: true } } } },
          branch: true,
        },
      });
      if (!entry) throw new NotFoundError('Queue entry not found');

      if (req.user!.role === 'DOCTOR' && req.user!.doctorProfileId !== entry.doctorId) {
        throw new ForbiddenError('Doctors can only advance their own consultation queue.');
      }
      assertBranchScope(req.user!, entry.branchId);

      const allowedNext = ALLOWED_QUEUE_TRANSITIONS[entry.status];
      if (!allowedNext.includes(nextStatus)) {
        throw new BadRequestError(
          `Invalid queue transition from ${entry.status} to ${nextStatus}. Allowed: ${allowedNext.join(', ') || 'none'}`,
          { from: entry.status, to: nextStatus },
          'INVALID_STATE_TRANSITION'
        );
      }

      const now = new Date();
      const updated = await tx.queueEntry.update({
        where: { id: queueId },
        data: {
          status: nextStatus,
          roomNumber: roomNumber ?? entry.roomNumber,
          calledAt: nextStatus === 'CALLED' ? now : entry.calledAt,
          startedAt: nextStatus === 'IN_CONSULTATION' ? now : entry.startedAt,
          completedAt: nextStatus === 'COMPLETED' ? now : entry.completedAt,
          version: { increment: 1 },
        },
      });

      // Keep parent Appointment state synchronized atomically
      if (nextStatus === 'IN_CONSULTATION') {
        await tx.appointment.update({
          where: { id: entry.appointmentId },
          data: { status: 'IN_CONSULTATION', version: { increment: 1 } },
        });
      } else if (nextStatus === 'COMPLETED') {
        await tx.appointment.update({
          where: { id: entry.appointmentId },
          data: {
            status: 'COMPLETED',
            clinicalNotes: clinicalNotes?.trim() || undefined,
            version: { increment: 1 },
          },
        });
      } else if (nextStatus === 'NO_SHOW') {
        await tx.appointment.update({
          where: { id: entry.appointmentId },
          data: { status: 'NO_SHOW', version: { increment: 1 } },
        });
      }

      if (nextStatus === 'CALLED' && entry.patient.userId) {
        await enqueueNotification(tx, {
          recipientUserId: entry.patient.userId,
          branchId: entry.branchId,
          channel: 'SMS',
          eventType: 'QUEUE_CALLED',
          title: `Now Calling Serial #${entry.tokenNumber}!`,
          message: `${entry.doctor.user.fullName} is ready to see you. Please proceed immediately to ${updated.roomNumber ?? entry.doctor.roomNumber ?? 'consultation room'}.`,
          metadata: {
            queueEntryId: entry.id,
            tokenNumber: entry.tokenNumber,
            roomNumber: updated.roomNumber,
          },
        });
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: entry.branchId,
        entityType: 'QueueEntry',
        entityId: entry.id,
        action: 'STATUS_CHANGE',
        beforeState: { status: entry.status },
        afterState: { status: nextStatus, tokenNumber: entry.tokenNumber },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return { entry, updated };
    });

    emitQueueUpdated(result.entry.branchId, result.entry.doctorId, {
      branchId: result.entry.branchId,
      doctorId: result.entry.doctorId,
      queueDate: result.entry.queueDate,
      queueEntryId: result.updated.id,
      tokenNumber: result.updated.tokenNumber,
      status: result.updated.status,
    });

    if (nextStatus === 'CALLED') {
      emitQueueCalled(result.entry.patientId, {
        queueEntryId: result.updated.id,
        tokenNumber: result.updated.tokenNumber,
        doctorName: result.entry.doctor.user.fullName,
        roomNumber: result.updated.roomNumber ?? result.entry.doctor.roomNumber,
        branchName: result.entry.branch.name,
      });
    }

    res.json({ data: result.updated });
  })
);
