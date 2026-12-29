import { Router } from 'express';
import { z } from 'zod';
import type { InvoiceStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { assertBranchScope, requireAuth, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import { validate } from '../../middleware/validate.js';
import { generateInvoiceNumber } from '../../utils/codes.js';
import {
  BadRequestError,
  NotFoundError,
  OptimisticLockError,
} from '../../utils/errors.js';
import { writeAuditLog } from '../audit/audit.service.js';
import { enqueueNotification } from '../notifications/outbox.service.js';

export const billingRouter = Router();

const createInvoiceSchema = z.object({
  patientId: z.string().min(1),
  branchId: z.string().optional(),
  appointmentId: z.string().optional(),
  discountCents: z.number().int().min(0).default(0),
  discountReason: z.string().max(250).optional(),
  items: z
    .array(
      z.object({
        type: z.enum(['CONSULTATION', 'LAB_TEST', 'PROCEDURE', 'OTHER']),
        referenceId: z.string().optional(),
        description: z.string().min(2).max(250),
        quantity: z.number().int().min(1).max(50).default(1),
        unitPriceCents: z.number().int().positive(),
      })
    )
    .min(1),
});

const discountSchema = z.object({
  expectedVersion: z.number().int().positive(),
  discountCents: z.number().int().min(0),
  discountReason: z.string().min(3).max(250),
});

const paymentSchema = z.object({
  amountCents: z.number().int().positive(),
  method: z.enum(['CASH', 'CARD', 'MOBILE_BANKING', 'INSURANCE']),
  referenceCode: z.string().max(80).optional(),
});

const refundSchema = z.object({
  amountCents: z.number().int().positive(),
  method: z.enum(['CASH', 'CARD', 'MOBILE_BANKING', 'INSURANCE']),
  reason: z.string().min(3).max(300),
  referenceCode: z.string().max(80).optional(),
});

export function deriveInvoiceStatus(totalCents: number, paidCents: number, refundedCents: number): InvoiceStatus {
  const netPaid = paidCents - refundedCents;
  if (refundedCents > 0) {
    return netPaid <= 0 ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  }
  if (netPaid <= 0) return 'UNPAID';
  if (netPaid < totalCents) return 'PARTIALLY_PAID';
  return 'PAID';
}

billingRouter.get(
  '/invoices',
  requireAuth,
  requireRoles('PATIENT', 'RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const status = req.query.status as string | undefined;
    const branchId = req.query.branchId as string | undefined;
    const where: Prisma.InvoiceWhereInput = {};

    if (req.user!.role === 'PATIENT') {
      if (!req.user!.patientProfileId) {
        res.json({ data: [] });
        return;
      }
      where.patientId = req.user!.patientProfileId;
    } else if (req.user!.role === 'SUPER_ADMIN') {
      if (branchId) where.branchId = branchId;
    } else {
      where.branchId = req.user!.branchId ?? branchId;
    }

    if (status) {
      where.status = status as Prisma.EnumInvoiceStatusFilter['equals'];
    }

    const invoices = await prisma.invoice.findMany({
      where,
      include: {
        patient: { select: { id: true, uhid: true, fullName: true, phone: true } },
        branch: { select: { id: true, code: true, name: true } },
        items: true,
        transactions: {
          include: { recordedBy: { select: { fullName: true, role: true } } },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    res.json({ data: invoices });
  })
);

billingRouter.post(
  '/invoices',
  requireAuth,
  requireRoles('RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'),
  validate({ body: createInvoiceSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createInvoiceSchema>;
    const branchId = body.branchId ?? req.user!.branchId;
    if (!branchId) throw new BadRequestError('branchId is required');
    assertBranchScope(req.user!, branchId);

    const patientExists = await prisma.patientProfile.findUnique({
      where: { id: body.patientId },
      select: { id: true },
    });
    if (!patientExists) throw new NotFoundError('Patient not found');

    const subtotalCents = body.items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0);
    if (body.discountCents > subtotalCents) {
      throw new BadRequestError('Discount cannot exceed invoice subtotal.');
    }
    if (body.discountCents > 0 && req.user!.role === 'RECEPTIONIST') {
      throw new BadRequestError('Only Finance Admin or Super Admin may authorize discounts.');
    }

    const totalCents = subtotalCents - body.discountCents;

    const invoice = await prisma.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          invoiceNumber: generateInvoiceNumber(),
          patientId: body.patientId,
          branchId,
          appointmentId: body.appointmentId ?? null,
          subtotalCents,
          discountCents: body.discountCents,
          discountReason: body.discountReason?.trim() || null,
          totalCents,
          paidCents: 0,
          refundedCents: 0,
          balanceDueCents: totalCents,
          status: totalCents === 0 ? 'PAID' : 'UNPAID',
          createdById: req.user!.id,
          items: {
            create: body.items.map((item) => ({
              type: item.type,
              referenceId: item.referenceId ?? null,
              description: item.description.trim(),
              quantity: item.quantity,
              unitPriceCents: item.unitPriceCents,
              lineTotalCents: item.quantity * item.unitPriceCents,
            })),
          },
        },
        include: {
          items: true,
          patient: { select: { id: true, uhid: true, fullName: true } },
          branch: { select: { id: true, code: true, name: true } },
        },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId,
        entityType: 'Invoice',
        entityId: created.id,
        action: 'CREATE',
        afterState: { invoiceNumber: created.invoiceNumber, totalCents, discountCents: body.discountCents },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return created;
    });

    res.status(201).json({ data: invoice });
  })
);

// Apply or revise an authorized discount (optimistic-locked + invariant-enforced)
billingRouter.patch(
  '/invoices/:id/discount',
  requireAuth,
  requireRoles('FINANCE_ADMIN', 'SUPER_ADMIN'),
  validate({ body: discountSchema }),
  asyncHandler(async (req, res) => {
    const invoiceId = String(req.params.id);
    const { expectedVersion, discountCents, discountReason } = req.body as z.infer<typeof discountSchema>;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
      const inv = await tx.invoice.findUnique({ where: { id: invoiceId } });
      if (!inv) throw new NotFoundError('Invoice not found');
      assertBranchScope(req.user!, inv.branchId);

      if (discountCents > inv.subtotalCents) {
        throw new BadRequestError('Discount cannot exceed subtotal.', undefined, 'INVALID_DISCOUNT');
      }
      const nextTotal = inv.subtotalCents - discountCents;
      const netPaid = inv.paidCents - inv.refundedCents;
      if (nextTotal < netPaid) {
        throw new BadRequestError(
          `Discount reduces total (${nextTotal}) below net amount already collected (${netPaid}). Issue a refund first.`,
          undefined,
          'DISCOUNT_BELOW_COLLECTED'
        );
      }

      const nextBalance = nextTotal - netPaid;
      const nextStatus = deriveInvoiceStatus(nextTotal, inv.paidCents, inv.refundedCents);

      const resCount = await tx.invoice.updateMany({
        where: { id: invoiceId, version: expectedVersion },
        data: {
          discountCents,
          discountReason: discountReason.trim(),
          totalCents: nextTotal,
          balanceDueCents: nextBalance,
          status: nextStatus,
          version: { increment: 1 },
        },
      });
      if (resCount.count === 0) {
        const latest = await tx.invoice.findUnique({ where: { id: invoiceId } });
        throw new OptimisticLockError('Invoice', latest);
      }

      const fresh = await tx.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
        include: { items: true, transactions: true },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: inv.branchId,
        entityType: 'Invoice',
        entityId: inv.id,
        action: 'DISCOUNT_APPLY',
        beforeState: { discountCents: inv.discountCents, totalCents: inv.totalCents, balanceDueCents: inv.balanceDueCents },
        afterState: { discountCents, totalCents: nextTotal, balanceDueCents: nextBalance },
        reason: discountReason,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return fresh;
    });

    res.json({ data: updated });
  })
);

// Record partial or full payment (row-locked + idempotent + overpayment protected)
billingRouter.post(
  '/invoices/:id/payments',
  requireAuth,
  requireRoles('RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'),
  idempotencyMiddleware,
  validate({ body: paymentSchema }),
  asyncHandler(async (req, res) => {
    const invoiceId = String(req.params.id);
    const { amountCents, method, referenceCode } = req.body as z.infer<typeof paymentSchema>;
    const idempKey = req.header('idempotency-key')?.trim() || null;

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;

      const inv = await tx.invoice.findUnique({
        where: { id: invoiceId },
        include: { patient: true },
      });
      if (!inv) throw new NotFoundError('Invoice not found');
      assertBranchScope(req.user!, inv.branchId);

      if (inv.status === 'VOID' || inv.status === 'REFUNDED') {
        throw new BadRequestError(`Cannot record payment on a ${inv.status} invoice.`);
      }
      if (amountCents > inv.balanceDueCents) {
        throw new BadRequestError(
          `Payment amount (${amountCents} cents) exceeds remaining balance due (${inv.balanceDueCents} cents).`,
          { balanceDueCents: inv.balanceDueCents },
          'OVERPAYMENT_BLOCKED'
        );
      }

      const paymentTx = await tx.paymentTransaction.create({
        data: {
          invoiceId: inv.id,
          branchId: inv.branchId,
          type: 'PAYMENT',
          method,
          amountCents,
          referenceCode: referenceCode?.trim() || null,
          idempotencyKey: idempKey ? `pay:${inv.id}:${idempKey}` : null,
          recordedById: req.user!.id,
        },
      });

      const nextPaid = inv.paidCents + amountCents;
      const netPaid = nextPaid - inv.refundedCents;
      const nextBalance = Math.max(0, inv.totalCents - netPaid);
      const nextStatus = deriveInvoiceStatus(inv.totalCents, nextPaid, inv.refundedCents);

      const updatedInvoice = await tx.invoice.update({
        where: { id: inv.id },
        data: {
          paidCents: nextPaid,
          balanceDueCents: nextBalance,
          status: nextStatus,
          version: { increment: 1 },
        },
        include: { items: true, transactions: { orderBy: { createdAt: 'desc' } } },
      });

      if (inv.patient.userId) {
        await enqueueNotification(tx, {
          recipientUserId: inv.patient.userId,
          branchId: inv.branchId,
          channel: 'EMAIL',
          eventType: 'PAYMENT_RECEIVED',
          title: `Payment Receipt — ${inv.invoiceNumber}`,
          message: `Received $${(amountCents / 100).toFixed(2)} via ${method}. Remaining balance: $${(nextBalance / 100).toFixed(2)}.`,
          metadata: { invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, transactionId: paymentTx.id },
        });
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: inv.branchId,
        entityType: 'Invoice',
        entityId: inv.id,
        action: 'PAYMENT',
        beforeState: { paidCents: inv.paidCents, balanceDueCents: inv.balanceDueCents, status: inv.status },
        afterState: { paidCents: nextPaid, balanceDueCents: nextBalance, status: nextStatus, amountCents, method },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return { invoice: updatedInvoice, transaction: paymentTx };
    });

    res.status(201).json({ data: result });
  })
);

// Record audited partial or full refund (Finance/Super Admin only, row-locked + invariant-protected)
billingRouter.post(
  '/invoices/:id/refunds',
  requireAuth,
  requireRoles('FINANCE_ADMIN', 'SUPER_ADMIN'),
  idempotencyMiddleware,
  validate({ body: refundSchema }),
  asyncHandler(async (req, res) => {
    const invoiceId = String(req.params.id);
    const { amountCents, method, reason, referenceCode } = req.body as z.infer<typeof refundSchema>;
    const idempKey = req.header('idempotency-key')?.trim() || null;

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;

      const inv = await tx.invoice.findUnique({
        where: { id: invoiceId },
        include: { patient: true },
      });
      if (!inv) throw new NotFoundError('Invoice not found');
      assertBranchScope(req.user!, inv.branchId);

      const refundableCents = inv.paidCents - inv.refundedCents;
      if (amountCents > refundableCents) {
        throw new BadRequestError(
          `Refund amount (${amountCents} cents) exceeds net refundable collected amount (${refundableCents} cents).`,
          { refundableCents },
          'OVER_REFUND_BLOCKED'
        );
      }

      const refundTx = await tx.paymentTransaction.create({
        data: {
          invoiceId: inv.id,
          branchId: inv.branchId,
          type: 'REFUND',
          method,
          amountCents,
          reason: reason.trim(),
          referenceCode: referenceCode?.trim() || null,
          idempotencyKey: idempKey ? `ref:${inv.id}:${idempKey}` : null,
          recordedById: req.user!.id,
        },
      });

      const nextRefunded = inv.refundedCents + amountCents;
      const nextStatus = deriveInvoiceStatus(inv.totalCents, inv.paidCents, nextRefunded);
      // Refunded invoices do not reopen balance due automatically; mark remaining balance 0 once refunded
      const nextBalance = nextStatus === 'REFUNDED' ? 0 : inv.balanceDueCents;

      const updatedInvoice = await tx.invoice.update({
        where: { id: inv.id },
        data: {
          refundedCents: nextRefunded,
          balanceDueCents: nextBalance,
          status: nextStatus,
          version: { increment: 1 },
        },
        include: { items: true, transactions: { orderBy: { createdAt: 'desc' } } },
      });

      if (inv.patient.userId) {
        await enqueueNotification(tx, {
          recipientUserId: inv.patient.userId,
          branchId: inv.branchId,
          channel: 'EMAIL',
          eventType: 'REFUND_ISSUED',
          title: `Refund Issued — ${inv.invoiceNumber}`,
          message: `A refund of $${(amountCents / 100).toFixed(2)} via ${method} has been issued (${reason}).`,
          metadata: { invoiceId: inv.id, transactionId: refundTx.id },
        });
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: inv.branchId,
        entityType: 'Invoice',
        entityId: inv.id,
        action: 'REFUND',
        beforeState: { refundedCents: inv.refundedCents, status: inv.status },
        afterState: { refundedCents: nextRefunded, status: nextStatus, amountCents, method },
        reason,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return { invoice: updatedInvoice, transaction: refundTx };
    });

    res.status(201).json({ data: result });
  })
);
