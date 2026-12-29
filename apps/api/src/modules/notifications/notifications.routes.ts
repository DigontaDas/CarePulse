import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { sensitiveWriteRateLimiter } from '../../middleware/rateLimiter.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { validate } from '../../middleware/validate.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { enqueueNotification, processPendingOutboxBatch } from './outbox.service.js';
import { getEmailTransportStatus } from './email.service.js';

export const notificationsRouter = Router();

const testEmailSchema = z.object({
  recipientEmail: z.string().email().optional(),
  subject: z.string().min(3).max(160).optional(),
  message: z.string().min(5).max(800).optional(),
});

notificationsRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const notifications = await prisma.notificationOutbox.findMany({
      where: { recipientUserId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    const unreadCount = notifications.filter((n) => !n.readAt).length;
    res.json({ data: notifications, meta: { unreadCount } });
  })
);

notificationsRouter.get(
  '/email-status',
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json({ data: getEmailTransportStatus() });
  })
);

// Dispatch a live test email through the Transactional Outbox + Email Service
notificationsRouter.post(
  '/test-email',
  requireAuth,
  sensitiveWriteRateLimiter,
  validate({ body: testEmailSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof testEmailSchema>;

    // Prevent open-relay abuse: only SUPER_ADMIN may target an external custom email address
    if (body.recipientEmail && body.recipientEmail !== req.user!.email && req.user!.role !== 'SUPER_ADMIN') {
      throw new ForbiddenError('Only Super Admin may dispatch test emails to another email address.');
    }

    const targetEmail = body.recipientEmail ?? req.user!.email;
    const queued = await enqueueNotification(prisma, {
      recipientUserId: req.user!.id,
      branchId: req.user!.branchId,
      channel: 'EMAIL',
      eventType: 'TEST_EMAIL',
      title: body.subject ?? 'CarePulse Email Notification Verification',
      message:
        body.message ??
        `This is a live transactional outbox email test triggered by ${req.user!.fullName} (${req.user!.role}). Real-time appointments, schedule overrides, lab approvals, and receipts use this exact pipeline.`,
      metadata: {
        overrideRecipientEmail: targetEmail,
        triggeredByRole: req.user!.role,
      },
    });

    await processPendingOutboxBatch(20);

    const delivered = await prisma.notificationOutbox.findUniqueOrThrow({
      where: { id: queued.id },
      include: {
        recipientUser: { select: { id: true, fullName: true, email: true, role: true } },
        branch: { select: { id: true, code: true, name: true } },
      },
    });

    res.status(201).json({
      data: delivered,
      meta: { transport: getEmailTransportStatus() },
    });
  })
);

notificationsRouter.patch(
  '/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const existing = await prisma.notificationOutbox.findFirst({
      where: { id: String(req.params.id), recipientUserId: req.user!.id },
    });
    if (!existing) throw new NotFoundError('Notification not found');

    const updated = await prisma.notificationOutbox.update({
      where: { id: existing.id },
      data: { readAt: new Date() },
    });
    res.json({ data: updated });
  })
);

notificationsRouter.patch(
  '/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await prisma.notificationOutbox.updateMany({
      where: { recipientUserId: req.user!.id, readAt: null },
      data: { readAt: new Date() },
    });
    res.json({ data: { updatedCount: result.count } });
  })
);

// Admin Outbox Delivery Inspector & manual flush trigger
notificationsRouter.get(
  '/outbox',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'RECEPTIONIST', 'FINANCE_ADMIN'),
  asyncHandler(async (req, res) => {
    const branchFilter =
      req.user!.role === 'SUPER_ADMIN'
        ? (req.query.branchId as string | undefined)
        : req.user!.branchId ?? undefined;

    const rows = await prisma.notificationOutbox.findMany({
      where: branchFilter ? { branchId: branchFilter } : undefined,
      include: {
        recipientUser: { select: { id: true, fullName: true, email: true, role: true } },
        branch: { select: { id: true, code: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });

    res.json({ data: rows, meta: { transport: getEmailTransportStatus() } });
  })
);

notificationsRouter.post(
  '/outbox/flush',
  requireAuth,
  requireRoles('SUPER_ADMIN'),
  asyncHandler(async (_req, res) => {
    const processed = await processPendingOutboxBatch(50);
    res.json({ data: { processed } });
  })
);
