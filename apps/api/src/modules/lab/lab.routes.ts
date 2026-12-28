import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { assertBranchScope, requireAuth, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { validate } from '../../middleware/validate.js';
import {
  generateInvoiceNumber,
  generateLabOrderNumber,
  generateSampleBarcode,
  sha256Hex,
} from '../../utils/codes.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  OptimisticLockError,
} from '../../utils/errors.js';
import { writeAuditLog } from '../audit/audit.service.js';
import { enqueueNotification } from '../notifications/outbox.service.js';
import { emitLabUpdated } from '../../realtime/socket.js';

export const labRouter = Router();

interface ReferenceParam {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
}

const createLabOrderSchema = z.object({
  patientId: z.string().min(1),
  branchId: z.string().optional(),
  testId: z.string().min(1),
  appointmentId: z.string().optional(),
  priority: z.enum(['ROUTINE', 'URGENT', 'STAT']).default('ROUTINE'),
  clinicalIndication: z.string().max(400).optional(),
});

const submitResultsSchema = z.object({
  expectedVersion: z.number().int().positive(),
  values: z.record(z.string(), z.union([z.number(), z.string()])),
  techNotes: z.string().max(1000).optional(),
});

const reviewSchema = z.object({
  expectedVersion: z.number().int().positive(),
  decision: z.enum(['APPROVE', 'REQUEST_REVISION']),
  reviewNotes: z.string().max(1000).optional(),
});

function evaluateResultFlag(numVal: number, min: number, max: number): 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL' {
  const span = Math.max(max - min, 1);
  if (numVal < min - span * 0.5 || numVal > max + span * 0.5) {
    return 'CRITICAL';
  }
  if (numVal < min) return 'LOW';
  if (numVal > max) return 'HIGH';
  return 'NORMAL';
}

labRouter.get(
  '/catalog',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const tests = await prisma.labTestCatalog.findMany({
      where: { isActive: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
    res.json({ data: tests });
  })
);

labRouter.get(
  '/orders',
  requireAuth,
  requireRoles('PATIENT', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const status = req.query.status as string | undefined;
    const branchId = req.query.branchId as string | undefined;
    const where: Prisma.LabOrderWhereInput = {};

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
      where.status = status as Prisma.EnumLabOrderStatusFilter['equals'];
    }

    const orders = await prisma.labOrder.findMany({
      where,
      include: {
        patient: { select: { id: true, uhid: true, fullName: true, gender: true, dateOfBirth: true } },
        branch: { select: { id: true, code: true, name: true } },
        test: true,
        orderedBy: { select: { id: true, fullName: true, role: true } },
        collectedBy: { select: { id: true, fullName: true } },
        processedBy: { select: { id: true, fullName: true } },
        reviewedBy: { select: { id: true, fullName: true } },
        events: {
          include: { actor: { select: { id: true, fullName: true, role: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });

    // Strict PHI minimization:
    // - Patients never see unapproved draft results.
    // - Receptionists see order status/barcodes for desk coordination, never raw pathology values.
    const sanitized =
      req.user!.role === 'PATIENT'
        ? orders.map((o) =>
            o.status === 'APPROVED'
              ? o
              : {
                  ...o,
                  resultData: null,
                  techNotes: null,
                  reviewNotes: null,
                }
          )
        : req.user!.role === 'RECEPTIONIST'
        ? orders.map((o) => ({
            ...o,
            resultData: null,
            techNotes: null,
            reviewNotes: null,
          }))
        : orders;

    res.json({ data: sanitized });
  })
);

// Order a diagnostic test + generate billing invoice atomically
labRouter.post(
  '/orders',
  requireAuth,
  requireRoles('DOCTOR', 'RECEPTIONIST', 'SUPER_ADMIN'),
  validate({ body: createLabOrderSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createLabOrderSchema>;
    const branchId = body.branchId ?? req.user!.branchId;
    if (!branchId) throw new BadRequestError('branchId is required');

    if (req.user!.role === 'RECEPTIONIST') {
      assertBranchScope(req.user!, branchId);
    }

    const [patient, test, branch] = await Promise.all([
      prisma.patientProfile.findUnique({ where: { id: body.patientId } }),
      prisma.labTestCatalog.findUnique({ where: { id: body.testId } }),
      prisma.branch.findUnique({ where: { id: branchId } }),
    ]);
    if (!patient) throw new NotFoundError('Patient not found');
    if (!test) throw new NotFoundError('Diagnostic test not found');
    if (!branch) throw new NotFoundError('Branch not found');

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.labOrder.create({
        data: {
          orderNumber: generateLabOrderNumber(),
          patientId: patient.id,
          branchId: branch.id,
          testId: test.id,
          appointmentId: body.appointmentId ?? null,
          orderedById: req.user!.id,
          priority: body.priority,
          status: 'ORDERED',
          clinicalIndication: body.clinicalIndication?.trim() || null,
          events: {
            create: {
              fromStatus: null,
              toStatus: 'ORDERED',
              actorId: req.user!.id,
              notes: body.clinicalIndication?.trim() || `Diagnostic order placed (${body.priority})`,
            },
          },
        },
        include: {
          patient: { select: { id: true, uhid: true, fullName: true } },
          branch: { select: { id: true, code: true, name: true } },
          test: true,
        },
      });

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber: generateInvoiceNumber(),
          patientId: patient.id,
          branchId: branch.id,
          appointmentId: body.appointmentId ?? null,
          subtotalCents: test.priceCents,
          discountCents: 0,
          totalCents: test.priceCents,
          paidCents: 0,
          refundedCents: 0,
          balanceDueCents: test.priceCents,
          status: 'UNPAID',
          createdById: req.user!.id,
          items: {
            create: {
              type: 'LAB_TEST',
              referenceId: order.id,
              description: `Diagnostic Test — ${test.name} (${test.code})`,
              quantity: 1,
              unitPriceCents: test.priceCents,
              lineTotalCents: test.priceCents,
            },
          },
        },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: branch.id,
        entityType: 'LabOrder',
        entityId: order.id,
        action: 'CREATE',
        afterState: { orderNumber: order.orderNumber, testCode: test.code, priority: order.priority },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return { order, invoice };
    });

    emitLabUpdated(branch.id, null, 'lab:status-changed', {
      labOrderId: result.order.id,
      orderNumber: result.order.orderNumber,
      status: 'ORDERED',
    });

    res.status(201).json({
      data: result.order,
      meta: { invoiceId: result.invoice.id, invoiceNumber: result.invoice.invoiceNumber },
    });
  })
);

// Step 1: Collect biological sample & mint unique barcode
labRouter.patch(
  '/orders/:id/collect',
  requireAuth,
  requireRoles('LAB_TECH', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const orderId = String(req.params.id);
    const updated = await prisma.$transaction(async (tx) => {
      const order = await tx.labOrder.findUnique({
        where: { id: orderId },
        include: { branch: true },
      });
      if (!order) throw new NotFoundError('Lab order not found');
      assertBranchScope(req.user!, order.branchId);

      if (order.status !== 'ORDERED') {
        throw new BadRequestError(
          `Sample can only be collected when order is ORDERED (current: ${order.status})`,
          undefined,
          'INVALID_STATE_TRANSITION'
        );
      }

      const barcode = generateSampleBarcode(order.branch.code);
      const fresh = await tx.labOrder.update({
        where: { id: orderId },
        data: {
          status: 'SAMPLE_COLLECTED',
          sampleBarcode: barcode,
          collectedById: req.user!.id,
          collectedAt: new Date(),
          version: { increment: 1 },
          events: {
            create: {
              fromStatus: 'ORDERED',
              toStatus: 'SAMPLE_COLLECTED',
              actorId: req.user!.id,
              notes: `Sample collected & labeled ${barcode}`,
            },
          },
        },
        include: { test: true, patient: { select: { id: true, uhid: true, fullName: true } } },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: order.branchId,
        entityType: 'LabOrder',
        entityId: order.id,
        action: 'STATUS_CHANGE',
        beforeState: { status: 'ORDERED' },
        afterState: { status: 'SAMPLE_COLLECTED', sampleBarcode: barcode },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return fresh;
    });

    emitLabUpdated(updated.branchId, null, 'lab:status-changed', {
      labOrderId: updated.id,
      status: updated.status,
      sampleBarcode: updated.sampleBarcode,
    });
    res.json({ data: updated });
  })
);

// Step 2: Start laboratory sample processing
labRouter.patch(
  '/orders/:id/process',
  requireAuth,
  requireRoles('LAB_TECH', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const orderId = String(req.params.id);
    const updated = await prisma.$transaction(async (tx) => {
      const order = await tx.labOrder.findUnique({ where: { id: orderId } });
      if (!order) throw new NotFoundError('Lab order not found');
      assertBranchScope(req.user!, order.branchId);

      if (!['SAMPLE_COLLECTED', 'REVISION_REQUIRED'].includes(order.status)) {
        throw new BadRequestError(
          `Cannot start processing from status ${order.status}`,
          undefined,
          'INVALID_STATE_TRANSITION'
        );
      }

      const fresh = await tx.labOrder.update({
        where: { id: orderId },
        data: {
          status: 'PROCESSING',
          processedById: req.user!.id,
          processingStartedAt: order.processingStartedAt ?? new Date(),
          version: { increment: 1 },
          events: {
            create: {
              fromStatus: order.status,
              toStatus: 'PROCESSING',
              actorId: req.user!.id,
              notes: 'Sample entered analyzer/bench processing',
            },
          },
        },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: order.branchId,
        entityType: 'LabOrder',
        entityId: order.id,
        action: 'STATUS_CHANGE',
        beforeState: { status: order.status },
        afterState: { status: 'PROCESSING' },
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      return fresh;
    });

    emitLabUpdated(updated.branchId, null, 'lab:status-changed', {
      labOrderId: updated.id,
      status: updated.status,
    });
    res.json({ data: updated });
  })
);

// Step 3: Lab Tech enters structured results & submits to Pathologist (Optimistic-Locked, cannot self-approve!)
labRouter.patch(
  '/orders/:id/results',
  requireAuth,
  requireRoles('LAB_TECH', 'SUPER_ADMIN'),
  validate({ body: submitResultsSchema }),
  asyncHandler(async (req, res) => {
    const orderId = String(req.params.id);
    const { expectedVersion, values, techNotes } = req.body as z.infer<typeof submitResultsSchema>;

    const updated = await prisma.$transaction(async (tx) => {
      const order = await tx.labOrder.findUnique({
        where: { id: orderId },
        include: { test: true },
      });
      if (!order) throw new NotFoundError('Lab order not found');
      assertBranchScope(req.user!, order.branchId);

      if (!['PROCESSING', 'REVISION_REQUIRED', 'SAMPLE_COLLECTED'].includes(order.status)) {
        throw new BadRequestError(
          `Results cannot be submitted while order is in status ${order.status}`,
          undefined,
          'INVALID_STATE_TRANSITION'
        );
      }

      const refSchema = (order.test.referenceSchema as unknown as ReferenceParam[]) ?? [];
      const structuredResults = refSchema.map((param) => {
        const raw = values[param.key];
        if (raw === undefined || raw === null || raw === '') {
          throw new BadRequestError(`Missing required lab parameter: ${param.label} (${param.key})`);
        }
        const num = Number(raw);
        if (Number.isNaN(num)) {
          throw new BadRequestError(`Parameter ${param.label} must be numeric`);
        }
        return {
          key: param.key,
          label: param.label,
          value: num,
          unit: param.unit,
          min: param.min,
          max: param.max,
          flag: evaluateResultFlag(num, param.min, param.max),
        };
      });

      const countRes = await tx.labOrder.updateMany({
        where: { id: orderId, version: expectedVersion },
        data: {
          status: 'PENDING_REVIEW',
          processedById: req.user!.id,
          resultData: structuredResults as unknown as Prisma.InputJsonValue,
          techNotes: techNotes?.trim() || null,
          submittedForReviewAt: new Date(),
          version: { increment: 1 },
        },
      });

      if (countRes.count === 0) {
        const latest = await tx.labOrder.findUnique({ where: { id: orderId } });
        throw new OptimisticLockError('LabOrder', latest);
      }

      await tx.labOrderEvent.create({
        data: {
          labOrderId: order.id,
          fromStatus: order.status,
          toStatus: 'PENDING_REVIEW',
          actorId: req.user!.id,
          notes: techNotes?.trim() || 'Results entered and submitted for pathologist verification',
        },
      });

      // Notify branch pathologists that a report awaits clinical sign-off
      const pathologists = await tx.user.findMany({
        where: {
          role: 'PATHOLOGIST',
          isActive: true,
          OR: [{ branchId: order.branchId }, { branchId: null }],
        },
        select: { id: true },
      });
      for (const p of pathologists) {
        await enqueueNotification(tx, {
          recipientUserId: p.id,
          branchId: order.branchId,
          channel: 'IN_APP',
          eventType: 'LAB_REVIEW_REQUESTED',
          title: `Report Awaiting Sign-Off (${order.orderNumber})`,
          message: `${order.test.name} (${order.priority}) is ready for pathologist verification.`,
          metadata: { labOrderId: order.id, orderNumber: order.orderNumber },
        });
      }

      const fresh = await tx.labOrder.findUniqueOrThrow({
        where: { id: orderId },
        include: { test: true, patient: { select: { id: true, uhid: true, fullName: true } } },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: order.branchId,
        entityType: 'LabOrder',
        entityId: order.id,
        action: 'SUBMIT_RESULTS',
        beforeState: { status: order.status, version: order.version },
        afterState: { status: 'PENDING_REVIEW', resultData: structuredResults, version: fresh.version },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return fresh;
    });

    emitLabUpdated(updated.branchId, null, 'lab:status-changed', {
      labOrderId: updated.id,
      status: updated.status,
    });
    res.json({ data: updated });
  })
);

// Step 4: Four-Eyes Authorized Sign-Off (PATHOLOGIST / SUPER_ADMIN ONLY)
labRouter.patch(
  '/orders/:id/review',
  requireAuth,
  requireRoles('PATHOLOGIST', 'SUPER_ADMIN'),
  validate({ body: reviewSchema }),
  asyncHandler(async (req, res) => {
    const orderId = String(req.params.id);
    const { expectedVersion, decision, reviewNotes } = req.body as z.infer<typeof reviewSchema>;

    if (decision === 'REQUEST_REVISION' && (!reviewNotes || reviewNotes.trim().length < 3)) {
      throw new BadRequestError('reviewNotes explaining the issue is required when requesting revision.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const order = await tx.labOrder.findUnique({
        where: { id: orderId },
        include: { patient: true, test: true, branch: true },
      });
      if (!order) throw new NotFoundError('Lab order not found');
      assertBranchScope(req.user!, order.branchId);

      if (order.status !== 'PENDING_REVIEW') {
        throw new BadRequestError(
          `Only PENDING_REVIEW orders can be reviewed (current: ${order.status})`,
          undefined,
          'INVALID_STATE_TRANSITION'
        );
      }

      const now = new Date();
      const nextStatus = decision === 'APPROVE' ? 'APPROVED' : 'REVISION_REQUIRED';

      const digest =
        decision === 'APPROVE'
          ? sha256Hex({
              orderNumber: order.orderNumber,
              patientUhid: order.patient.uhid,
              testCode: order.test.code,
              resultData: order.resultData,
              reviewedById: req.user!.id,
              approvedAt: now.toISOString(),
            })
          : null;

      const countRes = await tx.labOrder.updateMany({
        where: { id: orderId, version: expectedVersion },
        data: {
          status: nextStatus,
          reviewedById: req.user!.id,
          reviewNotes: reviewNotes?.trim() || null,
          approvedAt: decision === 'APPROVE' ? now : null,
          publishedAt: decision === 'APPROVE' ? now : null,
          reportDigest: digest,
          version: { increment: 1 },
        },
      });
      if (countRes.count === 0) {
        const latest = await tx.labOrder.findUnique({ where: { id: orderId } });
        throw new OptimisticLockError('LabOrder', latest);
      }

      await tx.labOrderEvent.create({
        data: {
          labOrderId: order.id,
          fromStatus: 'PENDING_REVIEW',
          toStatus: nextStatus,
          actorId: req.user!.id,
          notes:
            decision === 'APPROVE'
              ? `Approved & digitally signed (SHA-256: ${digest?.slice(0, 12)}...)`
              : `Revision requested: ${reviewNotes}`,
        },
      });

      if (decision === 'APPROVE' && order.patient.userId) {
        await enqueueNotification(tx, {
          recipientUserId: order.patient.userId,
          branchId: order.branchId,
          channel: 'EMAIL',
          eventType: 'LAB_REPORT_READY',
          title: `Lab Report Ready — ${order.test.name}`,
          message: `Your diagnostic report (${order.orderNumber}) from ${order.branch.name} has been verified and published. View or print it anytime in your CarePulse portal.`,
          metadata: { labOrderId: order.id, orderNumber: order.orderNumber, digest },
        });
      } else if (decision === 'REQUEST_REVISION' && order.processedById) {
        await enqueueNotification(tx, {
          recipientUserId: order.processedById,
          branchId: order.branchId,
          channel: 'IN_APP',
          eventType: 'LAB_REVISION_REQUESTED',
          title: `Revision Needed (${order.orderNumber})`,
          message: `Pathologist returned ${order.test.name} for re-verification: ${reviewNotes}`,
          metadata: { labOrderId: order.id },
        });
      }

      const fresh = await tx.labOrder.findUniqueOrThrow({
        where: { id: orderId },
        include: {
          patient: { select: { id: true, uhid: true, fullName: true } },
          test: true,
          branch: { select: { id: true, code: true, name: true } },
          reviewedBy: { select: { id: true, fullName: true } },
        },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: order.branchId,
        entityType: 'LabOrder',
        entityId: order.id,
        action: decision === 'APPROVE' ? 'APPROVE_REPORT' : 'REVISION_REQUEST',
        beforeState: { status: 'PENDING_REVIEW', version: order.version },
        afterState: { status: nextStatus, reportDigest: digest, version: fresh.version },
        reason: reviewNotes ?? (decision === 'APPROVE' ? 'Clinical sign-off approved' : 'Revision required'),
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return fresh;
    });

    emitLabUpdated(
      updated.branchId,
      updated.patient.id,
      decision === 'APPROVE' ? 'lab:report-ready' : 'lab:status-changed',
      {
        labOrderId: updated.id,
        orderNumber: updated.orderNumber,
        status: updated.status,
        testName: updated.test.name,
      }
    );

    res.json({ data: updated });
  })
);

// Signed Clinical Report View (strict RBAC, IDOR & publication gate)
labRouter.get(
  '/orders/:id/report',
  requireAuth,
  requireRoles('PATIENT', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const order = await prisma.labOrder.findUnique({
      where: { id: String(req.params.id) },
      include: {
        patient: {
          select: {
            id: true,
            uhid: true,
            fullName: true,
            dateOfBirth: true,
            gender: true,
            bloodGroup: true,
            phone: true,
          },
        },
        branch: true,
        test: true,
        orderedBy: { select: { fullName: true, role: true } },
        collectedBy: { select: { fullName: true } },
        processedBy: { select: { fullName: true } },
        reviewedBy: { select: { fullName: true, email: true } },
        events: {
          include: { actor: { select: { fullName: true, role: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!order) throw new NotFoundError('Lab order not found');

    if (req.user!.role === 'PATIENT') {
      if (order.patientId !== req.user!.patientProfileId) {
        throw new ForbiddenError('Access denied: report belongs to another patient.', 'IDOR_BLOCKED');
      }
      if (order.status !== 'APPROVED') {
        throw new ForbiddenError(
          'Report is not yet approved and published by an authorized pathologist.',
          'REPORT_NOT_PUBLISHED'
        );
      }
    } else if (['LAB_TECH', 'PATHOLOGIST', 'RECEPTIONIST'].includes(req.user!.role)) {
      assertBranchScope(req.user!, order.branchId);
    }

    res.json({ data: order });
  })
);
