import { Router } from 'express';
import { prisma } from '../../config/prisma.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { NotFoundError } from '../../utils/errors.js';
import { processPendingOutboxBatch } from './outbox.service.js';

export const notificationsRouter = Router();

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

    res.json({ data: rows });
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
