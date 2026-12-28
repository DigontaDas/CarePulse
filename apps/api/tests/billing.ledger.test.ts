import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/prisma.js';
import { app, isDatabaseReachable, loginAs } from './helpers/testContext.js';

let dbReady = false;

beforeAll(async () => {
  dbReady = await isDatabaseReachable();
});

describe('Integration — Transactional Billing Ledger, Discounts, Partial Payments & Refunds', () => {
  it('enforces server-side integer-cent invariants, idempotent payments, and RBAC on refunds', async () => {
    if (!dbReady) {
      throw new Error('PostgreSQL database is not reachable.');
    }

    const finance = await loginAs('finance@carepulse.health');
    const reception = await loginAs('reception.downtown@carepulse.health');
    const patient = await prisma.patientProfile.findUniqueOrThrow({ where: { uhid: 'CP-2026-100001' } });
    const branch = await prisma.branch.findUniqueOrThrow({ where: { code: 'DTN' } });

    // 1. Create invoice ($200.00 = 20000 cents)
    const invRes = await request(app)
      .post('/api/v1/billing/invoices')
      .set('Authorization', `Bearer ${finance.token}`)
      .send({
        patientId: patient.id,
        branchId: branch.id,
        items: [
          { type: 'CONSULTATION', description: 'Specialist Consultation', quantity: 1, unitPriceCents: 12000 },
          { type: 'LAB_TEST', description: 'Comprehensive Panel', quantity: 1, unitPriceCents: 8000 },
        ],
      });
    expect(invRes.status).toBe(201);
    const invoiceId = invRes.body.data.id as string;
    expect(invRes.body.data.totalCents).toBe(20000);

    // 2. Apply $20.00 discount -> total $180.00
    const discRes = await request(app)
      .patch(`/api/v1/billing/invoices/${invoiceId}/discount`)
      .set('Authorization', `Bearer ${finance.token}`)
      .send({
        expectedVersion: invRes.body.data.version,
        discountCents: 2000,
        discountReason: 'Senior loyalty waiver',
      });
    expect(discRes.status).toBe(200);
    expect(discRes.body.data.totalCents).toBe(18000);
    expect(discRes.body.data.balanceDueCents).toBe(18000);

    // 3. Partial payment of $100.00 with Idempotency-Key
    const payKey = `pay-ledger-${Date.now()}`;
    const pay1 = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', payKey)
      .send({ amountCents: 10000, method: 'CARD', referenceCode: 'CARD-TX-1' });
    expect(pay1.status).toBe(201);
    expect(pay1.body.data.invoice.status).toBe('PARTIALLY_PAID');
    expect(pay1.body.data.invoice.balanceDueCents).toBe(8000);

    // Replaying same Idempotency-Key must NOT double-charge
    const payReplay = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', payKey)
      .send({ amountCents: 10000, method: 'CARD', referenceCode: 'CARD-TX-1' });
    expect(payReplay.status).toBe(201);
    expect(payReplay.headers['x-idempotency-replayed']).toBe('true');

    // 4. Overpayment ($90.00 > $80.00 balance) blocked
    const overpay = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/payments`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ amountCents: 9000, method: 'CASH' });
    expect(overpay.status).toBe(400);
    expect(overpay.body.error.code).toBe('OVERPAYMENT_BLOCKED');

    // 5. Receptionist cannot issue refund (403)
    const recRefund = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/refunds`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ amountCents: 3000, method: 'CARD', reason: 'Unauthorized attempt' });
    expect(recRefund.status).toBe(403);

    // 6. Finance over-refund ($120.00 > $100.00 net paid) blocked
    const overRefund = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/refunds`)
      .set('Authorization', `Bearer ${finance.token}`)
      .send({ amountCents: 12000, method: 'CARD', reason: 'Too large refund' });
    expect(overRefund.status).toBe(400);
    expect(overRefund.body.error.code).toBe('OVER_REFUND_BLOCKED');

    // 7. Valid $40.00 audited refund succeeds
    const validRefund = await request(app)
      .post(`/api/v1/billing/invoices/${invoiceId}/refunds`)
      .set('Authorization', `Bearer ${finance.token}`)
      .send({ amountCents: 4000, method: 'CARD', reason: 'Cancelled diagnostic add-on' });
    expect(validRefund.status).toBe(201);
    expect(validRefund.body.data.invoice.status).toBe('PARTIALLY_REFUNDED');
    expect(validRefund.body.data.invoice.refundedCents).toBe(4000);
  });
});
