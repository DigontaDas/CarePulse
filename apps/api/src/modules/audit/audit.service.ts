import type { Prisma } from '@prisma/client';
import { prisma, type TxClient } from '../../config/prisma.js';

export interface AuditInput {
  actorId?: string | null;
  actorRole: string;
  branchId?: string | null;
  entityType: string;
  entityId: string;
  action: string;
  beforeState?: unknown;
  afterState?: unknown;
  reason?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
}

export async function writeAuditLog(client: TxClient | typeof prisma, input: AuditInput) {
  return client.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      actorRole: input.actorRole,
      branchId: input.branchId ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      beforeState: (input.beforeState ?? undefined) as Prisma.InputJsonValue | undefined,
      afterState: (input.afterState ?? undefined) as Prisma.InputJsonValue | undefined,
      reason: input.reason ?? null,
      requestId: input.requestId ?? null,
      ipAddress: input.ipAddress ?? null,
    },
  });
}

export async function queryAuditLogs(params: {
  branchId?: string;
  entityType?: string;
  entityId?: string;
  action?: string;
  actorId?: string;
  limit?: number;
}) {
  const where: Prisma.AuditLogWhereInput = {};
  if (params.branchId) where.branchId = params.branchId;
  if (params.entityType) where.entityType = params.entityType;
  if (params.entityId) where.entityId = params.entityId;
  if (params.action) where.action = params.action;
  if (params.actorId) where.actorId = params.actorId;

  return prisma.auditLog.findMany({
    where,
    include: {
      actor: { select: { id: true, fullName: true, email: true, role: true } },
      branch: { select: { id: true, code: true, name: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: Math.min(params.limit ?? 50, 200),
  });
}
