import { Router } from 'express';
import { prisma } from '../../config/prisma.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { formatIsoDate } from '../../utils/codes.js';

export const analyticsRouter = Router();

analyticsRouter.get(
  '/overview',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'FINANCE_ADMIN', 'PATHOLOGIST', 'RECEPTIONIST', 'DOCTOR'),
  asyncHandler(async (req, res) => {
    const requestedBranchId = req.query.branchId as string | undefined;
    const branchId =
      req.user!.role === 'SUPER_ADMIN'
        ? requestedBranchId || undefined
        : req.user!.branchId ?? requestedBranchId;

    const today = formatIsoDate();
    const branchWhere = branchId ? { branchId } : {};

    const [
      branches,
      totalPatients,
      appointments,
      todayQueues,
      labOrders,
      invoices,
      recentOutboxPending,
      recentAuditCount,
    ] = await Promise.all([
      prisma.branch.findMany({ where: branchId ? { id: branchId } : { isActive: true }, orderBy: { code: 'asc' } }),
      prisma.patientProfile.count(),
      prisma.appointment.findMany({
        where: branchWhere,
        select: { id: true, branchId: true, status: true, slotStart: true },
      }),
      prisma.queueEntry.findMany({
        where: { ...branchWhere, queueDate: today },
        select: { id: true, branchId: true, status: true, checkedInAt: true, startedAt: true, completedAt: true },
      }),
      prisma.labOrder.findMany({
        where: branchWhere,
        select: {
          id: true,
          branchId: true,
          status: true,
          priority: true,
          collectedAt: true,
          approvedAt: true,
          createdAt: true,
        },
      }),
      prisma.invoice.findMany({
        where: branchWhere,
        select: {
          id: true,
          branchId: true,
          subtotalCents: true,
          discountCents: true,
          totalCents: true,
          paidCents: true,
          refundedCents: true,
          balanceDueCents: true,
          status: true,
        },
      }),
      prisma.notificationOutbox.count({ where: { ...branchWhere, status: 'PENDING' } }),
      prisma.auditLog.count({ where: branchWhere }),
    ]);

    const approvedLabsWithTiming = labOrders.filter((l) => l.status === 'APPROVED' && l.approvedAt);
    const avgLabTatMinutes =
      approvedLabsWithTiming.length > 0
        ? Math.round(
            approvedLabsWithTiming.reduce((sum, l) => {
              const start = l.collectedAt ?? l.createdAt;
              return sum + Math.max(5, (l.approvedAt!.getTime() - start.getTime()) / 60000);
            }, 0) / approvedLabsWithTiming.length
          )
        : 0;

    const completedQueuesWithWait = todayQueues.filter((q) => q.startedAt);
    const avgQueueWaitMinutes =
      completedQueuesWithWait.length > 0
        ? Math.round(
            completedQueuesWithWait.reduce(
              (sum, q) => sum + Math.max(1, (q.startedAt!.getTime() - q.checkedInAt.getTime()) / 60000),
              0
            ) / completedQueuesWithWait.length
          )
        : 0;

    const financial = invoices.reduce(
      (acc, inv) => {
        acc.grossBilledCents += inv.subtotalCents;
        acc.discountsCents += inv.discountCents;
        acc.netBilledCents += inv.totalCents;
        acc.collectedCents += inv.paidCents;
        acc.refundedCents += inv.refundedCents;
        acc.outstandingCents += inv.balanceDueCents;
        return acc;
      },
      {
        grossBilledCents: 0,
        discountsCents: 0,
        netBilledCents: 0,
        collectedCents: 0,
        refundedCents: 0,
        outstandingCents: 0,
      }
    );

    const branchBreakdown = branches.map((b) => {
      const bAppts = appointments.filter((a) => a.branchId === b.id);
      const bQueues = todayQueues.filter((q) => q.branchId === b.id);
      const bLabs = labOrders.filter((l) => l.branchId === b.id);
      const bInvs = invoices.filter((i) => i.branchId === b.id);

      const bApproved = bLabs.filter((l) => l.status === 'APPROVED' && l.approvedAt);
      const bAvgTat =
        bApproved.length > 0
          ? Math.round(
              bApproved.reduce((s, l) => s + Math.max(5, (l.approvedAt!.getTime() - (l.collectedAt ?? l.createdAt).getTime()) / 60000), 0) /
                bApproved.length
            )
          : 0;

      const netRevenueCents = bInvs.reduce((s, i) => s + (i.paidCents - i.refundedCents), 0);
      const outstandingCents = bInvs.reduce((s, i) => s + i.balanceDueCents, 0);

      return {
        branchId: b.id,
        code: b.code,
        name: b.name,
        appointmentsTotal: bAppts.length,
        appointmentsRescheduleRequired: bAppts.filter((a) => a.status === 'RESCHEDULE_REQUIRED').length,
        activeQueueWaiting: bQueues.filter((q) => q.status === 'WAITING' || q.status === 'CALLED').length,
        labPendingReview: bLabs.filter((l) => l.status === 'PENDING_REVIEW').length,
        labApproved: bLabs.filter((l) => l.status === 'APPROVED').length,
        avgLabTatMinutes: bAvgTat,
        netRevenueCents,
        outstandingCents,
      };
    });

    res.json({
      data: {
        summary: {
          totalUnifiedPatients: totalPatients,
          totalAppointments: appointments.length,
          confirmedAppointments: appointments.filter((a) => a.status === 'CONFIRMED').length,
          rescheduleRequiredCount: appointments.filter((a) => a.status === 'RESCHEDULE_REQUIRED').length,
          liveQueueWaiting: todayQueues.filter((q) => q.status === 'WAITING').length,
          liveQueueInProgress: todayQueues.filter((q) => q.status === 'CALLED' || q.status === 'IN_CONSULTATION').length,
          avgQueueWaitMinutes,
          labTotalOrders: labOrders.length,
          labInProgress: labOrders.filter((l) => ['ORDERED', 'SAMPLE_COLLECTED', 'PROCESSING'].includes(l.status)).length,
          labPendingReview: labOrders.filter((l) => l.status === 'PENDING_REVIEW').length,
          labApproved: labOrders.filter((l) => l.status === 'APPROVED').length,
          avgLabTatMinutes,
          outboxPending: recentOutboxPending,
          auditEventsCount: recentAuditCount,
        },
        financial: {
          ...financial,
          netRevenueCents: financial.collectedCents - financial.refundedCents,
        },
        appointmentStatusBreakdown: [
          'CONFIRMED',
          'CHECKED_IN',
          'IN_CONSULTATION',
          'COMPLETED',
          'RESCHEDULE_REQUIRED',
          'CANCELLED',
        ].map((status) => ({
          status,
          count: appointments.filter((a) => a.status === status).length,
        })),
        labStatusBreakdown: [
          'ORDERED',
          'SAMPLE_COLLECTED',
          'PROCESSING',
          'PENDING_REVIEW',
          'REVISION_REQUIRED',
          'APPROVED',
        ].map((status) => ({
          status,
          count: labOrders.filter((l) => l.status === status).length,
        })),
        branchBreakdown,
      },
    });
  })
);
