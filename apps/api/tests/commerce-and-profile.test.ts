import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/prisma.js';
import { app, isDatabaseReachable, loginAs } from './helpers/testContext.js';

let dbReady = false;

beforeAll(async () => {
  dbReady = await isDatabaseReachable();
});

describe('Integration — Clinical Store Self-Checkout, Patient Self-Pay & Two-Step Profile Deletion', () => {
  it('completes server-authoritative package self-checkout with idempotency and blocks cross-patient self-pay IDOR', async () => {
    if (!dbReady) {
      throw new Error('PostgreSQL database is not reachable.');
    }

    const patient = await loginAs('patient@carepulse.health');
    const downtown = await prisma.branch.findUniqueOrThrow({ where: { code: 'DTN' } });

    // 1. Fetch public storefront packages
    const pkgRes = await request(app).get('/api/v1/billing/packages');
    expect(pkgRes.status).toBe(200);
    expect(pkgRes.body.data.packages.length).toBeGreaterThanOrEqual(3);

    // 2a. Unverified self-checkout is blocked (400 CHECKOUT_VERIFICATION_REQUIRED)
    const unverifiedCheckout = await request(app)
      .post('/api/v1/billing/self-checkout')
      .set('Authorization', `Bearer ${patient.token}`)
      .send({
        branchId: downtown.id,
        packageCode: 'CARDIO-MET',
        paymentMode: 'CARD',
      });
    expect(unverifiedCheckout.status).toBe(400);
    expect(unverifiedCheckout.body.error.code).toBe('CHECKOUT_VERIFICATION_REQUIRED');

    // 2b. Verified self-checkout Cardiac & Metabolic Wellness Bundle (10% server-computed discount)
    const idempKey = `test-checkout-${Date.now()}`;
    const cardRef = `CARD-4242-${Date.now().toString(36).toUpperCase().slice(-4)}`;
    const checkoutRes = await request(app)
      .post('/api/v1/billing/self-checkout')
      .set('Authorization', `Bearer ${patient.token}`)
      .set('Idempotency-Key', idempKey)
      .send({
        branchId: downtown.id,
        packageCode: 'CARDIO-MET',
        paymentMode: 'CARD',
        referenceCode: cardRef,
        confirmVerified: true,
      });

    expect(checkoutRes.status).toBe(201);
    expect(checkoutRes.body.data.orders.length).toBe(3);
    expect(checkoutRes.body.data.invoice.status).toBe('PAID');
    expect(checkoutRes.body.data.invoice.discountCents).toBeGreaterThan(0);
    expect(checkoutRes.body.data.invoice.balanceDueCents).toBe(0);

    // 3. Replaying same Idempotency-Key returns cached response without duplicate lab orders
    const replayRes = await request(app)
      .post('/api/v1/billing/self-checkout')
      .set('Authorization', `Bearer ${patient.token}`)
      .set('Idempotency-Key', idempKey)
      .send({
        branchId: downtown.id,
        packageCode: 'CARDIO-MET',
        paymentMode: 'CARD',
        referenceCode: cardRef,
        confirmVerified: true,
      });
    expect(replayRes.status).toBe(201);
    expect(replayRes.headers['x-idempotency-replayed']).toBe('true');

    // 4. Patient cannot self-pay another patient's invoice (IDOR blocked)
    const otherInvoice = await prisma.invoice.findFirstOrThrow({
      where: { patientId: { not: patient.user.patientProfileId! }, balanceDueCents: { gt: 0 } },
    });
    const idorPay = await request(app)
      .post(`/api/v1/billing/invoices/${otherInvoice.id}/self-pay`)
      .set('Authorization', `Bearer ${patient.token}`)
      .send({ amountCents: 100, method: 'CARD' });
    expect(idorPay.status).toBe(403);
    expect(idorPay.body.error.code).toBe('IDOR_BLOCKED');
  });

  it('enforces two-step confirmation for profile deletion, anonymizes PII, and protects sole Super Admin', async () => {
    if (!dbReady) {
      throw new Error('PostgreSQL database is not reachable.');
    }

    const downtown = await prisma.branch.findUniqueOrThrow({ where: { code: 'DTN' } });
    const uniqueSuffix = Date.now();
    const email = `temp.delete.${uniqueSuffix}@carepulse.health`;

    // 1. Register a fresh patient account to test full 2-step deletion end-to-end
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'DeleteMe@2026',
        fullName: 'Temporary Test Patient',
        phone: `+15559${String(uniqueSuffix).slice(-6)}`,
        dateOfBirth: '1995-03-12',
        gender: 'OTHER',
        branchId: downtown.id,
      });
    expect(regRes.status).toBe(201);
    const token = regRes.body.data.accessToken as string;
    const userId = regRes.body.data.user.id as string;

    // 2. Reject mismatched confirmation phrase
    const badPhrase = await request(app)
      .delete('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ password: 'DeleteMe@2026', confirmationPhrase: 'delete' });
    expect(badPhrase.status).toBe(400);
    expect(badPhrase.body.error.code).toBe('CONFIRMATION_PHRASE_MISMATCH');

    // 3. Reject incorrect password
    const badPass = await request(app)
      .delete('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ password: 'WrongPassword!', confirmationPhrase: 'DELETE MY ACCOUNT' });
    expect(badPass.status).toBe(401);

    // 4. Succeed with BOTH valid password + exact phrase
    const delRes = await request(app)
      .delete('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({
        password: 'DeleteMe@2026',
        confirmationPhrase: 'DELETE MY ACCOUNT',
        reason: 'Automated verification of GDPR deletion flow',
      });
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);

    // 5. Verify deleted account can no longer sign in & PII is anonymized
    const loginAfter = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'DeleteMe@2026' });
    expect(loginAfter.status).toBe(401);

    const scrubbed = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(scrubbed.isActive).toBe(false);
    expect(scrubbed.fullName).toBe('Deleted User');

    // 6. Sole Super Admin cannot lock out the organization
    const admin = await loginAs('admin@carepulse.health');
    const adminDel = await request(app)
      .delete('/api/v1/auth/me')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ password: 'CarePulse@2026', confirmationPhrase: 'DELETE MY ACCOUNT' });
    expect(adminDel.status).toBe(400);
    expect(adminDel.body.error.code).toBe('LAST_ADMIN_PROTECTED');
  });
});
