import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { InvoiceStatus, Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { assertBranchScope, requireAuth, requireRoles } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import { sensitiveWriteRateLimiter } from '../../middleware/rateLimiter.js';
import { validate } from '../../middleware/validate.js';
import { generateInvoiceNumber, generateLabOrderNumber } from '../../utils/codes.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  OptimisticLockError,
} from '../../utils/errors.js';
import { writeAuditLog } from '../audit/audit.service.js';
import { enqueueNotification, processPendingOutboxBatch } from '../notifications/outbox.service.js';
import { emitLabUpdated } from '../../realtime/socket.js';

export const billingRouter = Router();

const HIGH_VALUE_CASH_THRESHOLD_CENTS = 20000; // $200.00 requires Finance Admin or Super Admin
const PAYMENT_VERIFICATION_TTL_MS = 5 * 60 * 1000; // 5-minute cryptographic verification window

interface PaymentVerificationPayload {
  invoiceId: string;
  invoiceVersion: number;
  actorId: string;
  amountCents: number;
  method: 'CASH' | 'CARD' | 'MOBILE_BANKING' | 'INSURANCE';
  referenceCode: string;
  verifiedPatientUhid: string;
  exp: number;
}

function normalizeRefCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function signPaymentVerificationToken(payload: PaymentVerificationPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyPaymentVerificationToken(token: string): PaymentVerificationPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PaymentVerificationPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const CURATED_PACKAGES = [
  {
    code: 'EXEC-FULL',
    name: 'Executive Full-Body Preventive Panel',
    tagline: 'Complete blood, metabolic, thyroid, lipid, and liver screening in one blood draw.',
    testCodes: ['CBC', 'LIPID', 'HBA1C', 'LFT', 'TSH'],
    discountPercent: 15,
    recommendedFor: 'Annual preventive checkups & executive health baselines',
  },
  {
    code: 'CARDIO-MET',
    name: 'Cardiac & Metabolic Wellness Bundle',
    tagline: 'Cardiovascular lipid risk profile paired with 3-month HbA1c glycemic average and CBC.',
    testCodes: ['CBC', 'LIPID', 'HBA1C'],
    discountPercent: 10,
    recommendedFor: 'Heart health monitoring & metabolic screening',
  },
  {
    code: 'THYROID-DM',
    name: 'Thyroid & Diabetes Care Bundle',
    tagline: 'Targeted endocrine screening measuring TSH hormone balance alongside HbA1c.',
    testCodes: ['TSH', 'HBA1C'],
    discountPercent: 10,
    recommendedFor: 'Energy, weight, and endocrine follow-up visits',
  },
] as const;

const selfCheckoutSchema = z.object({
  branchId: z.string().min(1),
  patientId: z.string().optional(),
  packageCode: z.enum(['EXEC-FULL', 'CARDIO-MET', 'THYROID-DM']).optional(),
  testCodes: z.array(z.string().min(1)).max(15).optional(),
  paymentMode: z.enum(['CARD', 'MOBILE_BANKING', 'INSURANCE', 'PAY_AT_CLINIC']).default('CARD'),
  referenceCode: z.string().trim().max(80).optional(),
  confirmVerified: z.boolean().optional(),
  notes: z.string().max(300).optional(),
});

const verifyPaymentSchema = z.object({
  amountCents: z.number().int().positive(),
  method: z.enum(['CASH', 'CARD', 'MOBILE_BANKING', 'INSURANCE']),
  referenceCode: z
    .string()
    .trim()
    .min(4, 'Receipt, cash voucher, or POS reference code (minimum 4 characters) is required.')
    .max(80),
  verifiedPatientUhid: z
    .string()
    .trim()
    .min(4, 'Enter the patient UHID to verify identity before payment.')
    .max(40),
  expectedVersion: z.number().int().positive().optional(),
  verificationNote: z.string().trim().max(250).optional(),
});

const selfPaySchema = z.object({
  amountCents: z.number().int().positive(),
  method: z.enum(['CARD', 'MOBILE_BANKING', 'INSURANCE']),
  referenceCode: z.string().trim().min(4).max(80),
  verificationToken: z.string().min(20),
  verificationNote: z.string().trim().max(250).optional(),
});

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
  referenceCode: z
    .string()
    .trim()
    .min(4, 'Receipt, cash voucher, or POS reference code (minimum 4 characters) is required.')
    .max(80),
  verificationToken: z.string().min(20, 'Payment must be verified via /verify-payment before posting.'),
  verificationNote: z.string().trim().max(250).optional(),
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

// Public catalog of diagnostic panels and curated preventive health packages with server-computed pricing
billingRouter.get(
  '/packages',
  asyncHandler(async (_req, res) => {
    const tests = await prisma.labTestCatalog.findMany({
      where: { isActive: true },
      orderBy: [{ category: 'asc' }, { priceCents: 'asc' }],
    });

    const testByCode = new Map(tests.map((t) => [t.code, t]));
    const packages = CURATED_PACKAGES.map((pkg) => {
      const includedTests = pkg.testCodes
        .map((code) => testByCode.get(code))
        .filter((t): t is NonNullable<typeof t> => Boolean(t));
      const subtotalCents = includedTests.reduce((sum, t) => sum + t.priceCents, 0);
      const discountCents = Math.round((subtotalCents * pkg.discountPercent) / 100);
      const netPriceCents = subtotalCents - discountCents;
      return {
        code: pkg.code,
        name: pkg.name,
        tagline: pkg.tagline,
        recommendedFor: pkg.recommendedFor,
        discountPercent: pkg.discountPercent,
        subtotalCents,
        discountCents,
        netPriceCents,
        tests: includedTests.map((t) => ({
          id: t.id,
          code: t.code,
          name: t.name,
          sampleType: t.sampleType,
          turnaroundMinutes: t.turnaroundMinutes,
          priceCents: t.priceCents,
        })),
      };
    });

    res.json({ data: { packages, tests } });
  })
);

// End-to-end transactional self-service checkout: creates LabOrders + Invoice + optional instant Payment + HTML Email Receipt
billingRouter.post(
  '/self-checkout',
  requireAuth,
  requireRoles('PATIENT', 'RECEPTIONIST', 'SUPER_ADMIN'),
  sensitiveWriteRateLimiter,
  idempotencyMiddleware,
  validate({ body: selfCheckoutSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof selfCheckoutSchema>;
    const targetPatientId =
      req.user!.role === 'PATIENT' ? req.user!.patientProfileId : body.patientId;

    if (!targetPatientId) {
      throw new BadRequestError('A valid patient profile is required to complete checkout.');
    }
    if (req.user!.role === 'PATIENT' && body.patientId && body.patientId !== req.user!.patientProfileId) {
      throw new ForbiddenError('Patients can only purchase services for their own profile.', 'IDOR_BLOCKED');
    }
    if (req.user!.role === 'RECEPTIONIST') {
      assertBranchScope(req.user!, body.branchId);
    }

    const pkgDef = body.packageCode ? CURATED_PACKAGES.find((p) => p.code === body.packageCode) : null;
    const requestedCodes = Array.from(
      new Set([...(pkgDef ? pkgDef.testCodes : []), ...(body.testCodes ?? [])].map((c) => c.trim().toUpperCase()))
    );

    if (requestedCodes.length === 0) {
      throw new BadRequestError('Select at least one diagnostic test or preventive package to check out.');
    }

    if (!body.confirmVerified) {
      throw new BadRequestError(
        'Please verify your selected branch, diagnostic panels, and payment total before completing checkout.',
        undefined,
        'CHECKOUT_VERIFICATION_REQUIRED'
      );
    }

    const payNow = body.paymentMode !== 'PAY_AT_CLINIC';
    if (payNow && (!body.referenceCode || body.referenceCode.trim().length < 4)) {
      throw new BadRequestError(
        'A verified card/payment reference code (minimum 4 characters) is required for immediate online settlement.',
        undefined,
        'PAYMENT_REFERENCE_REQUIRED'
      );
    }

    const [patient, branch, catalogTests] = await Promise.all([
      prisma.patientProfile.findUnique({ where: { id: targetPatientId } }),
      prisma.branch.findUnique({ where: { id: body.branchId } }),
      prisma.labTestCatalog.findMany({ where: { code: { in: requestedCodes }, isActive: true } }),
    ]);

    if (!patient) throw new NotFoundError('Patient profile not found');
    if (!branch) throw new NotFoundError('Selected clinic branch not found');
    if (catalogTests.length !== requestedCodes.length) {
      throw new BadRequestError('One or more selected diagnostic test codes are unavailable or invalid.');
    }

    // Authoritative server-side integer-cent pricing (never trusts client amounts)
    const subtotalCents = catalogTests.reduce((sum, t) => sum + t.priceCents, 0);
    const pkgTestSet = new Set<string>(pkgDef ? pkgDef.testCodes : []);
    const pkgEligibleSubtotal = pkgDef
      ? catalogTests.filter((t) => pkgTestSet.has(t.code)).reduce((sum, t) => sum + t.priceCents, 0)
      : 0;
    const discountCents = pkgDef ? Math.round((pkgEligibleSubtotal * pkgDef.discountPercent) / 100) : 0;
    const totalCents = subtotalCents - discountCents;
    const paymentRef = payNow
      ? normalizeRefCode(body.referenceCode!)
      : `CP-CLINIC-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const idempKey = req.header('idempotency-key')?.trim() || null;

    const checkoutResult = await prisma.$transaction(async (tx) => {
      const createdOrders = [];
      for (const test of catalogTests) {
        const order = await tx.labOrder.create({
          data: {
            orderNumber: generateLabOrderNumber(),
            patientId: patient.id,
            branchId: branch.id,
            testId: test.id,
            orderedById: req.user!.id,
            priority: 'ROUTINE',
            status: 'ORDERED',
            clinicalIndication:
              body.notes?.trim() ||
              (pkgDef ? `Self-service purchase — ${pkgDef.name}` : 'Self-service diagnostic purchase'),
            events: {
              create: {
                fromStatus: null,
                toStatus: 'ORDERED',
                actorId: req.user!.id,
                notes: payNow
                  ? `Purchased online (${body.paymentMode}, ref ${paymentRef})`
                  : 'Ordered online (Pay at Clinic selected)',
              },
            },
          },
          include: { test: { select: { code: true, name: true, sampleType: true, turnaroundMinutes: true } } },
        });
        createdOrders.push(order);
      }

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber: generateInvoiceNumber(),
          patientId: patient.id,
          branchId: branch.id,
          subtotalCents,
          discountCents,
          discountReason: pkgDef ? `${pkgDef.name} (${pkgDef.discountPercent}% bundle savings)` : null,
          totalCents,
          paidCents: payNow ? totalCents : 0,
          refundedCents: 0,
          balanceDueCents: payNow ? 0 : totalCents,
          status: payNow ? 'PAID' : 'UNPAID',
          createdById: req.user!.id,
          items: {
            create: createdOrders.map((ord) => {
              const catalogRow = catalogTests.find((t) => t.id === ord.testId)!;
              return {
                type: 'LAB_TEST',
                referenceId: ord.id,
                description: `${catalogRow.name} (${catalogRow.code})`,
                quantity: 1,
                unitPriceCents: catalogRow.priceCents,
                lineTotalCents: catalogRow.priceCents,
              };
            }),
          },
        },
        include: { items: true, branch: { select: { id: true, code: true, name: true } } },
      });

      let transaction = null;
      if (payNow) {
        transaction = await tx.paymentTransaction.create({
          data: {
            invoiceId: invoice.id,
            branchId: branch.id,
            type: 'PAYMENT',
            method: body.paymentMode as 'CARD' | 'MOBILE_BANKING' | 'INSURANCE',
            amountCents: totalCents,
            referenceCode: paymentRef,
            idempotencyKey: idempKey ? `checkout:${invoice.id}:${idempKey}` : null,
            recordedById: req.user!.id,
          },
        });
      }

      if (patient.userId) {
        await enqueueNotification(tx, {
          recipientUserId: patient.userId,
          branchId: branch.id,
          channel: 'EMAIL',
          eventType: 'PAYMENT_RECEIVED',
          title: payNow
            ? `Order & Payment Confirmed — ${invoice.invoiceNumber}`
            : `Diagnostic Order Placed — ${invoice.invoiceNumber}`,
          message: payNow
            ? `Thank you! Paid $${(totalCents / 100).toFixed(2)} via ${body.paymentMode} (Ref: ${paymentRef}) for ${createdOrders.length} diagnostic panel(s) at ${branch.name}. Walk into the lab desk anytime for sample barcoding.`
            : `Your order for ${createdOrders.length} diagnostic panel(s) totaling $${(totalCents / 100).toFixed(2)} is confirmed at ${branch.name}. Settle at reception upon arrival.`,
          metadata: {
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            orderNumbers: createdOrders.map((o) => o.orderNumber),
            packageCode: pkgDef?.code ?? null,
          },
        });
      }

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: branch.id,
        entityType: 'Invoice',
        entityId: invoice.id,
        action: 'SELF_CHECKOUT',
        afterState: {
          invoiceNumber: invoice.invoiceNumber,
          packageCode: pkgDef?.code ?? null,
          orderCount: createdOrders.length,
          totalCents,
          discountCents,
          paymentMode: body.paymentMode,
          paid: payNow,
        },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return { invoice, orders: createdOrders, transaction };
    });

    for (const ord of checkoutResult.orders) {
      emitLabUpdated(branch.id, null, 'lab:status-changed', {
        labOrderId: ord.id,
        orderNumber: ord.orderNumber,
        status: 'ORDERED',
      });
    }

    // Deliver the clinical HTML confirmation email immediately in non-test environments
    if (process.env.NODE_ENV !== 'test') {
      processPendingOutboxBatch(10).catch(() => {});
    }

    res.status(201).json({ data: checkoutResult });
  })
);

// Step 1 of 2 — Mandatory Server-Side Pre-Payment Verification Gate
// Validates ownership/branch scope, invoice status & optimistic lock, balance ceiling,
// patient UHID match, unique receipt/cash voucher reference, and high-value cash RBAC
// before issuing a short-lived HMAC-SHA256 verificationToken required to post payment.
billingRouter.post(
  '/invoices/:id/verify-payment',
  requireAuth,
  requireRoles('PATIENT', 'RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'),
  sensitiveWriteRateLimiter,
  validate({ body: verifyPaymentSchema }),
  asyncHandler(async (req, res) => {
    const invoiceId = String(req.params.id);
    const { amountCents, method, referenceCode, verifiedPatientUhid, expectedVersion } = req.body as z.infer<
      typeof verifyPaymentSchema
    >;
    const normalizedRef = normalizeRefCode(referenceCode);
    const normalizedUhid = verifiedPatientUhid.trim().toUpperCase();

    const inv = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        patient: { select: { id: true, uhid: true, fullName: true } },
        branch: { select: { id: true, code: true, name: true } },
      },
    });
    if (!inv) throw new NotFoundError('Invoice not found');

    if (req.user!.role === 'PATIENT') {
      if (inv.patientId !== req.user!.patientProfileId) {
        throw new ForbiddenError('Access denied: invoice belongs to another patient.', 'IDOR_BLOCKED');
      }
      if (method === 'CASH') {
        throw new BadRequestError(
          'Cash payments cannot be verified online. Select Card, Mobile Banking, or Insurance, or pay at reception.',
          undefined,
          'ONLINE_CASH_NOT_ALLOWED'
        );
      }
    } else {
      assertBranchScope(req.user!, inv.branchId);
    }

    if (inv.status === 'VOID' || inv.status === 'REFUNDED' || inv.balanceDueCents <= 0) {
      throw new BadRequestError(
        `Invoice ${inv.invoiceNumber} is ${inv.status} and has no remaining payable balance.`,
        undefined,
        'INVOICE_NOT_PAYABLE'
      );
    }

    if (expectedVersion !== undefined && inv.version !== expectedVersion) {
      throw new OptimisticLockError('Invoice', inv);
    }

    if (amountCents > inv.balanceDueCents) {
      throw new BadRequestError(
        `Payment amount (${amountCents} cents) exceeds remaining balance due (${inv.balanceDueCents} cents).`,
        { balanceDueCents: inv.balanceDueCents },
        'OVERPAYMENT_BLOCKED'
      );
    }

    if (normalizedUhid !== inv.patient.uhid.toUpperCase()) {
      throw new BadRequestError(
        `Patient UHID mismatch. Enter ${inv.patient.uhid} to confirm patient identity before collecting payment.`,
        { expectedField: 'verifiedPatientUhid' },
        'PATIENT_UHID_MISMATCH'
      );
    }

    if (method === 'CASH' && amountCents >= HIGH_VALUE_CASH_THRESHOLD_CENTS && req.user!.role === 'RECEPTIONIST') {
      throw new ForbiddenError(
        'Cash payments of $200.00 or more require Finance Admin or Super Admin verification.',
        'HIGH_VALUE_CASH_REQUIRES_FINANCE'
      );
    }

    const existingRef = await prisma.paymentTransaction.findFirst({
      where: { referenceCode: { equals: normalizedRef, mode: 'insensitive' } },
      select: { id: true, invoiceId: true },
    });
    if (existingRef) {
      throw new ConflictError(
        `Receipt/voucher reference "${normalizedRef}" has already been recorded on another payment. Enter a unique verified reference code.`,
        { referenceCode: normalizedRef },
        'DUPLICATE_PAYMENT_REFERENCE'
      );
    }

    const exp = Date.now() + PAYMENT_VERIFICATION_TTL_MS;
    const verificationToken = signPaymentVerificationToken({
      invoiceId: inv.id,
      invoiceVersion: inv.version,
      actorId: req.user!.id,
      amountCents,
      method,
      referenceCode: normalizedRef,
      verifiedPatientUhid: inv.patient.uhid,
      exp,
    });

    res.json({
      data: {
        verified: true,
        verificationToken,
        expiresAt: new Date(exp).toISOString(),
        summary: {
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          invoiceVersion: inv.version,
          patientName: inv.patient.fullName,
          patientUhid: inv.patient.uhid,
          branchName: inv.branch.name,
          amountCents,
          method,
          referenceCode: normalizedRef,
          currentBalanceCents: inv.balanceDueCents,
          remainingAfterPaymentCents: Math.max(0, inv.balanceDueCents - amountCents),
        },
      },
    });
  })
);

// Patient online self-payment on their own unpaid / partially-paid invoice (IDOR-safe + verified + row-locked)
billingRouter.post(
  '/invoices/:id/self-pay',
  requireAuth,
  requireRoles('PATIENT'),
  sensitiveWriteRateLimiter,
  idempotencyMiddleware,
  asyncHandler(async (req, res) => {
    const invoiceId = String(req.params.id);

    // Check patient ownership BEFORE payload validation so cross-patient probes always return 403 IDOR_BLOCKED
    const ownershipCheck = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      select: { id: true, patientId: true },
    });
    if (!ownershipCheck) throw new NotFoundError('Invoice not found');
    if (ownershipCheck.patientId !== req.user!.patientProfileId) {
      throw new ForbiddenError('Access denied: invoice belongs to another patient.', 'IDOR_BLOCKED');
    }

    const parsedBody = selfPaySchema.safeParse(req.body);
    if (!parsedBody.success) {
      throw new BadRequestError(
        'Payment must be verified before submitting online self-pay.',
        parsedBody.error.flatten(),
        'PAYMENT_VERIFICATION_REQUIRED'
      );
    }

    const { amountCents, method, referenceCode, verificationToken, verificationNote } = parsedBody.data;
    const normalizedRef = normalizeRefCode(referenceCode);
    const verified = verifyPaymentVerificationToken(verificationToken);
    if (!verified) {
      throw new BadRequestError(
        'Invalid or expired payment verification token. Complete Step 1 verification and retry.',
        undefined,
        'PAYMENT_VERIFICATION_REQUIRED'
      );
    }
    if (
      verified.invoiceId !== invoiceId ||
      verified.actorId !== req.user!.id ||
      verified.amountCents !== amountCents ||
      verified.method !== method ||
      verified.referenceCode !== normalizedRef
    ) {
      throw new BadRequestError(
        'Payment details changed after verification. Re-verify the payment details before posting.',
        undefined,
        'PAYMENT_VERIFICATION_MISMATCH'
      );
    }

    const idempKey = req.header('idempotency-key')?.trim() || null;

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;

      const inv = await tx.invoice.findUnique({
        where: { id: invoiceId },
        include: { patient: true, branch: true },
      });
      if (!inv) throw new NotFoundError('Invoice not found');
      if (inv.patientId !== req.user!.patientProfileId) {
        throw new ForbiddenError('Access denied: invoice belongs to another patient.', 'IDOR_BLOCKED');
      }
      if (inv.version !== verified.invoiceVersion) {
        throw new ConflictError(
          'This invoice changed after payment verification. Please re-verify the updated balance.',
          { currentVersion: inv.version, balanceDueCents: inv.balanceDueCents },
          'PAYMENT_VERIFICATION_STALE'
        );
      }
      if (inv.status === 'VOID' || inv.status === 'REFUNDED' || inv.balanceDueCents <= 0) {
        throw new BadRequestError('This invoice has no remaining payable balance.');
      }
      if (amountCents > inv.balanceDueCents) {
        throw new BadRequestError(
          `Payment amount (${amountCents} cents) exceeds remaining balance due (${inv.balanceDueCents} cents).`,
          { balanceDueCents: inv.balanceDueCents },
          'OVERPAYMENT_BLOCKED'
        );
      }

      const duplicateRef = await tx.paymentTransaction.findFirst({
        where: { referenceCode: { equals: normalizedRef, mode: 'insensitive' } },
        select: { id: true },
      });
      if (duplicateRef) {
        throw new ConflictError(
          `Payment reference "${normalizedRef}" was already used on another transaction.`,
          { referenceCode: normalizedRef },
          'DUPLICATE_PAYMENT_REFERENCE'
        );
      }

      const paymentTx = await tx.paymentTransaction.create({
        data: {
          invoiceId: inv.id,
          branchId: inv.branchId,
          type: 'PAYMENT',
          method,
          amountCents,
          referenceCode: normalizedRef,
          idempotencyKey: idempKey ? `selfpay:${inv.id}:${idempKey}` : null,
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

      await enqueueNotification(tx, {
        recipientUserId: req.user!.id,
        branchId: inv.branchId,
        channel: 'EMAIL',
        eventType: 'PAYMENT_RECEIVED',
        title: `Online Payment Receipt — ${inv.invoiceNumber}`,
        message: `Paid $${(amountCents / 100).toFixed(2)} via ${method} (Verified Ref: ${normalizedRef}) at ${inv.branch.name}. Remaining balance: $${(nextBalance / 100).toFixed(2)}.`,
        metadata: { invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, transactionId: paymentTx.id },
      });

      await writeAuditLog(tx, {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        branchId: inv.branchId,
        entityType: 'Invoice',
        entityId: inv.id,
        action: 'PATIENT_SELF_PAY',
        beforeState: { paidCents: inv.paidCents, balanceDueCents: inv.balanceDueCents, status: inv.status },
        afterState: {
          paidCents: nextPaid,
          balanceDueCents: nextBalance,
          status: nextStatus,
          amountCents,
          method,
          referenceCode: normalizedRef,
          verified: true,
          verifiedPatientUhid: verified.verifiedPatientUhid,
          verificationNote: verificationNote?.trim() || null,
        },
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return { invoice: updatedInvoice, transaction: paymentTx };
    });

    if (process.env.NODE_ENV !== 'test') {
      processPendingOutboxBatch(10).catch(() => {});
    }

    res.status(201).json({ data: result });
  })
);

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

// Step 2 of 2 — Record verified partial or full payment (HMAC-verified + row-locked + idempotent + overpayment protected)
billingRouter.post(
  '/invoices/:id/payments',
  requireAuth,
  requireRoles('RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'),
  sensitiveWriteRateLimiter,
  idempotencyMiddleware,
  asyncHandler(async (req, res) => {
    const invoiceId = String(req.params.id);
    const parsedBody = paymentSchema.safeParse(req.body);
    if (!parsedBody.success) {
      throw new BadRequestError(
        'Payment must be verified first (valid reference code and verification token are required).',
        parsedBody.error.flatten(),
        'PAYMENT_VERIFICATION_REQUIRED'
      );
    }

    const { amountCents, method, referenceCode, verificationToken, verificationNote } = parsedBody.data;
    const normalizedRef = normalizeRefCode(referenceCode);
    const verified = verifyPaymentVerificationToken(verificationToken);
    if (!verified) {
      throw new BadRequestError(
        'Invalid or expired payment verification token. Complete Step 1 verification before posting payment.',
        undefined,
        'PAYMENT_VERIFICATION_REQUIRED'
      );
    }
    if (
      verified.invoiceId !== invoiceId ||
      verified.actorId !== req.user!.id ||
      verified.amountCents !== amountCents ||
      verified.method !== method ||
      verified.referenceCode !== normalizedRef
    ) {
      throw new BadRequestError(
        'Payment amount, method, or receipt reference changed after verification. Please re-verify before posting.',
        undefined,
        'PAYMENT_VERIFICATION_MISMATCH'
      );
    }

    if (method === 'CASH' && amountCents >= HIGH_VALUE_CASH_THRESHOLD_CENTS && req.user!.role === 'RECEPTIONIST') {
      throw new ForbiddenError(
        'Cash payments of $200.00 or more require Finance Admin or Super Admin verification.',
        'HIGH_VALUE_CASH_REQUIRES_FINANCE'
      );
    }

    const idempKey = req.header('idempotency-key')?.trim() || null;

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;

      const inv = await tx.invoice.findUnique({
        where: { id: invoiceId },
        include: { patient: true },
      });
      if (!inv) throw new NotFoundError('Invoice not found');
      assertBranchScope(req.user!, inv.branchId);

      if (inv.version !== verified.invoiceVersion) {
        throw new ConflictError(
          'This invoice was modified after payment verification. Refresh and re-verify the balance before posting.',
          { currentVersion: inv.version, balanceDueCents: inv.balanceDueCents },
          'PAYMENT_VERIFICATION_STALE'
        );
      }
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

      const duplicateRef = await tx.paymentTransaction.findFirst({
        where: { referenceCode: { equals: normalizedRef, mode: 'insensitive' } },
        select: { id: true },
      });
      if (duplicateRef) {
        throw new ConflictError(
          `Receipt/voucher reference "${normalizedRef}" has already been recorded on another payment.`,
          { referenceCode: normalizedRef },
          'DUPLICATE_PAYMENT_REFERENCE'
        );
      }

      const paymentTx = await tx.paymentTransaction.create({
        data: {
          invoiceId: inv.id,
          branchId: inv.branchId,
          type: 'PAYMENT',
          method,
          amountCents,
          referenceCode: normalizedRef,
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
          message: `Received $${(amountCents / 100).toFixed(2)} via ${method} (Verified Ref: ${normalizedRef}). Remaining balance: $${(nextBalance / 100).toFixed(2)}.`,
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
        afterState: {
          paidCents: nextPaid,
          balanceDueCents: nextBalance,
          status: nextStatus,
          amountCents,
          method,
          referenceCode: normalizedRef,
          verified: true,
          verifiedPatientUhid: verified.verifiedPatientUhid,
          verificationNote: verificationNote?.trim() || null,
        },
        reason: verificationNote?.trim() || `Pre-payment verified (${normalizedRef})`,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      return { invoice: updatedInvoice, transaction: paymentTx };
    });

    if (process.env.NODE_ENV !== 'test') {
      processPendingOutboxBatch(10).catch(() => {});
    }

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
