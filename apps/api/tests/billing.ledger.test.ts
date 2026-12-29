import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/prisma.js';
import { app, isDatabaseReachable, loginAs } from './helpers/testContext.js';

let dbReady = false;

beforeAll(async () => {
  dbReady = await isDatabaseReachable();
});

describe('Integration — Transactional Billing Ledger, Pre-Payment Verification, Discounts & Refunds', () => {
  it('enforces two-phase cryptographic payment verification, cash constraints, integer-cent invariants, idempotency, and RBAC refunds', async () => {
    if (!dbReady) {
      throw new Error('PostgreSQL database is not reachable.');
    }

    const finance = await loginAs('finance@carepulse.health');
    const reception = await loginAs('reception.downtown@carepulse.health');
    const patient = await prisma.patientProfile.findUniqueOrThrow({ where: { uhid: 'CP-2026-100001' } });
    const branch = await prisma.branch.findUniqueOrThrow({ where: { code: 'DTN' } });
    const uniqueRef = `CARD-TX-${Date.now()}`;

    // 1. Create invoice ($220.00 = 22000 cents)
    const invRes = await request(app)
      .post('/api/v1/billing/invoices')
      .set('Authorization', `Bearer ${finance.token}`)
      .send({
        patientId: patient.id,
        branchId: branch.id,
        items: [
          { type: 'CONSULTATION', description: 'Specialist Consultation', quantity: 1, unitPriceCents: 14000 },
          { type: 'LAB_TEST', description: 'Comprehensive Panel', quantity: 1, unitPriceCents: 8000 },
        ],
      });
    expect(invRes.status).toBe(201);
    const invoiceId = invRes.body.data.id as string;
    expect(invRes.body.data.totalCents).toBe(22000);

    // 2. Receptionist high-value cash ($200.00+) blocked during pre-payment verification
    const highCashRes = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/verify-payment`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        amountCents: 20000,
        method: 'CASH',
        referenceCode: `CASH-BIG-${Date.now()}`,
        verifiedPatientUhid: patient.uhid,
      });
    expect(highCashRes.status).toBe(403);
    expect(highCashRes.body.error.code).toBe('HIGH_VALUE_CASH_REQUIRES_FINANCE');

    // 3. Apply $40.00 discount -> total $180.00
    const discRes = await request(app)
      .patch(`/api/v1/billing/invoices/${invoiceId}/discount`)
      .set('Authorization', `Bearer ${finance.token}`)
      .send({
        expectedVersion: invRes.body.data.version,
        discountCents: 4000,
        discountReason: 'Senior loyalty waiver',
      });
    expect(discRes.status).toBe(200);
    expect(discRes.body.data.totalCents).toBe(18000);
    expect(discRes.body.data.balanceDueCents).toBe(18000);

    // 4. Direct unverified payment without verificationToken is blocked (400)
    const unverifiedPay = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ amountCents: 10000, method: 'CARD', referenceCode: uniqueRef });
    expect(unverifiedPay.status).toBe(400);
    expect(unverifiedPay.body.error.code).toBe('PAYMENT_VERIFICATION_REQUIRED');

    // 5. Wrong patient UHID is blocked during pre-payment verification (400)
    const badUhidRes = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/verify-payment`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        amountCents: 10000,
        method: 'CARD',
        referenceCode: uniqueRef,
        verifiedPatientUhid: 'CP-WRONG-000',
      });
    expect(badUhidRes.status).toBe(400);
    expect(badUhidRes.body.error.code).toBe('PATIENT_UHID_MISMATCH');

    // 6. Step 1: Valid pre-payment verification issues signed token
    const verifyRes = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/verify-payment`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        amountCents: 10000,
        method: 'CARD',
        referenceCode: uniqueRef,
        verifiedPatientUhid: patient.uhid,
        expectedVersion: discRes.body.data.version,
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.verified).toBe(true);
    const verificationToken = verifyRes.body.data.verificationToken as string;

    // 7. Tampering amount after verification is blocked (400 PAYMENT_VERIFICATION_MISMATCH)
    const tamperedPay = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        amountCents: 5000,
        method: 'CARD',
        referenceCode: uniqueRef,
        verificationToken,
      });
    expect(tamperedPay.status).toBe(400);
    expect(tamperedPay.body.error.code).toBe('PAYMENT_VERIFICATION_MISMATCH');

    // 8. Step 2: Verified partial payment of $100.00 with Idempotency-Key succeeds
    const payKey = `pay-ledger-${Date.now()}`;
    const pay1 = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', payKey)
      .send({
        amountCents: 10000,
        method: 'CARD',
        referenceCode: uniqueRef,
        verificationToken,
        verificationNote: 'POS slip verified at reception',
      });
    expect(pay1.status).toBe(201);
    expect(pay1.body.data.invoice.status).toBe('PARTIALLY_PAID');
    expect(pay1.body.data.invoice.balanceDueCents).toBe(8000);

    // Replaying same Idempotency-Key must NOT double-charge
    const payReplay = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', payKey)
      .send({
        amountCents: 10000,
        method: 'CARD',
        referenceCode: uniqueRef,
        verificationToken,
        verificationNote: 'POS slip verified at reception',
      });
    expect(payReplay.status).toBe(201);
    expect(payReplay.headers['x-idempotency-replayed']).toBe('true');

    // 9. Reusing the same receipt/voucher reference is blocked (409 DUPLICATE_PAYMENT_REFERENCE)
    const dupRef = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/verify-payment`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        amountCents: 5000,
        method: 'CARD',
        referenceCode: uniqueRef,
        verifiedPatientUhid: patient.uhid,
      });
    expect(dupRef.status).toBe(409);
    expect(dupRef.body.error.code).toBe('DUPLICATE_PAYMENT_REFERENCE');

    // 10. Overpayment ($90.00 > $80.00 balance) blocked during verification
    const overpay = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/verify-payment`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        amountCents: 9000,
        method: 'CASH',
        referenceCode: `CASH-OVR-${Date.now()}`,
        verifiedPatientUhid: patient.uhid,
      });
    expect(overpay.status).toBe(400);
    expect(overpay.body.error.code).toBe('OVERPAYMENT_BLOCKED');

    // 11. Receptionist cannot issue refund (403)
    const recRefund = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/refunds`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ amountCents: 3000, method: 'CARD', reason: 'Unauthorized attempt' });
    expect(recRefund.status).toBe(403);

    // 12. Finance over-refund ($120.00 > $100.00 net paid) blocked
    const overRefund = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/refunds`)
      .set('Authorization', `Bearer ${finance.token}`)
      .send({ amountCents: 12000, method: 'CARD', reason: 'Too large refund' });
    expect(overRefund.status).toBe(400);
    expect(overRefund.body.error.code).toBe('OVER_REFUND_BLOCKED');

    // 13. Valid $40.00 audited refund succeeds
    const validRefund = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/refunds`)
      .set('Authorization', `Bearer ${finance.token}`)
      .send({ amountCents: 4000, method: 'CARD', reason: 'Cancelled diagnostic add-on' });
    expect(validRefund.status).toBe(201);
    expect(validRefund.body.data.invoice.status).toBe('PARTIALLY_REFUNDED');
    expect(validRefund.body.data.invoice.refundedCents).toBe(4000);
  });
});
