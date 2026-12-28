import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { validate } from '../../middleware/validate.js';
import { queryAuditLogs } from './audit.service.js';

export const auditRouter = Router();

const listQuerySchema = z.object({
  branchId: z.string().optional(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  action: z.string().optional(),
  actorId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

auditRouter.get(
  '/',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'FINANCE_ADMIN', 'PATHOLOGIST'),
  validate({ query: listQuerySchema }),
  asyncHandler(async (req, res) => {
    const q = req.query as z.infer<typeof listQuerySchema>;
    const effectiveBranchId =
      req.user!.role === 'SUPER_ADMIN' ? q.branchId : req.user!.branchId ?? q.branchId;

    const logs = await queryAuditLogs({
      branchId: effectiveBranchId,
      entityType: q.entityType,
      entityId: q.entityId,
      action: q.action,
      actorId: q.actorId,
      limit: q.limit,
    });

    res.json({ data: logs });
  })
);
