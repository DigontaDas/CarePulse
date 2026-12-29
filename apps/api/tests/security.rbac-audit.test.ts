import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/prisma.js';
import { app, futureUtcSlot, isDatabaseReachable, loginAs } from './helpers/testContext.js';

let dbReady = false;

beforeAll(async () => {
  dbReady = await isDatabaseReachable();
});

describe('Security — OWASP Access Control, Cross-Branch Isolation & HTTP Headers', () => {
  it('blocks unauthenticated requests to sensitive endpoints and emits strict Helmet security headers', async () => {
    const protectedEndpoints = [
      '/api/v1/patients',
      '/api/v1/audit-logs',
      '/api/v1/analytics/overview',
      '/api/v1/billing/invoices',
    ];

    for (const path of protectedEndpoints) {
      const res = await request(app).get(path);
      expect(res.status).toBe(401);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toContain("default-src 'none'");
      expect(res.headers['cache-control']).toContain('no-store');
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-request-id']).toBeTruthy();
    }

    // Public doctor directory must NOT expose personal doctor email or phone PII
    if (dbReady) {
      const docsRes = await request(app).get('/api/v1/doctors');
      expect(docsRes.status).toBe(200);
      expect(docsRes.body.data.length).toBeGreaterThan(0);
      for (const doc of docsRes.body.data) {
        expect(doc.user.email).toBeUndefined();
        expect(doc.user.phone).toBeUndefined();
      }
    }
  });

  it('enforces cross-branch isolation, least-privilege PHI partitioning, and blocks privilege escalation', async () => {
    if (!dbReady) {
      throw new Error('PostgreSQL database is not reachable.');
    }

    const recDowntown = await loginAs('reception.downtown@carepulse.health');
    const doctorThorne = await loginAs('doctor@carepulse.health');
    const labTechDowntown = await loginAs('labtech@carepulse.health');
    const financeAdmin = await loginAs('finance@carepulse.health');
    const patient = await loginAs('patient@carepulse.health');

    const northside = await prisma.branch.findUniqueOrThrow({ where: { code: 'NSD' } });
    const downtown = await prisma.branch.findUniqueOrThrow({ where: { code: 'DTN' } });
    const northsideAppt = await prisma.appointment.findFirstOrThrow({
      where: { branchId: northside.id, status: 'CONFIRMED' },
    });
    const northsideLab = await prisma.labOrder.findFirstOrThrow({
      where: { branchId: northside.id },
    });
    const downtownLab = await prisma.labOrder.findFirstOrThrow({
      where: { branchId: downtown.id, status: 'APPROVED' },
    });
    const patelUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'dr.patel@carepulse.health' },
      include: { doctorProfile: true },
    });
    const patelAppt = await prisma.appointment.findFirstOrThrow({
      where: { doctorId: patelUser.doctorProfile!.id, status: 'CONFIRMED' },
    });

    // 1. Downtown receptionist cannot cancel Northside appointment
    const crossCancel = await request(app)
      .patch(`/api/v1/appointments/${northsideAppt.id}/cancel`)
      .set('Authorization', `Bearer ${recDowntown.token}`)
      .send({ reason: 'Unauthorized cross-branch cancel' });
    expect(crossCancel.status).toBe(403);
    expect(crossCancel.body.error.code).toBe('CROSS_BRANCH_DENIED');

    // 2. Downtown receptionist cannot create emergency override targeting Northside
    const crossOverride = await request(app)
      .post(`/api/v1/doctors/${doctorThorne.user.doctorProfileId}/overrides`)
      .set('Authorization', `Bearer ${recDowntown.token}`)
      .send({
        branchId: northside.id,
        startAt: futureUtcSlot(25, 9, 0),
        endAt: futureUtcSlot(25, 11, 0),
        type: 'EMERGENCY_LEAVE',
        reason: 'Cross-branch override attempt',
      });
    expect(crossOverride.status).toBe(403);

    // 3. Dr. Thorne cannot cancel Dr. Patel's appointment
    const otherDocCancel = await request(app)
      .patch(`/api/v1/appointments/${patelAppt.id}/cancel`)
      .set('Authorization', `Bearer ${doctorThorne.token}`)
      .send({ reason: 'Wrong doctor cancel attempt' });
    expect(otherDocCancel.status).toBe(403);

    // 4. Downtown Lab Tech cannot read Northside lab report
    const crossLabReport = await request(app)
      .get(`/api/v1/lab/orders/${northsideLab.id}/report`)
      .set('Authorization', `Bearer ${labTechDowntown.token}`);
    expect(crossLabReport.status).toBe(403);
    expect(crossLabReport.body.error.code).toBe('CROSS_BRANCH_DENIED');

    // 5. Minimum-Necessary PHI & financial separation across roles
    const docInvoices = await request(app)
      .get('/api/v1/billing/invoices')
      .set('Authorization', `Bearer ${doctorThorne.token}`);
    expect(docInvoices.status).toBe(403);

    const labInvoices = await request(app)
      .get('/api/v1/billing/invoices')
      .set('Authorization', `Bearer ${labTechDowntown.token}`);
    expect(labInvoices.status).toBe(403);

    const financeLabOrders = await request(app)
      .get('/api/v1/lab/orders')
      .set('Authorization', `Bearer ${financeAdmin.token}`);
    expect(financeLabOrders.status).toBe(403);

    const financeLabReport = await request(app)
      .get(`/api/v1/lab/orders/${downtownLab.id}/report`)
      .set('Authorization', `Bearer ${financeAdmin.token}`);
    expect(financeLabReport.status).toBe(403);

    const recLabReport = await request(app)
      .get(`/api/v1/lab/orders/${downtownLab.id}/report`)
      .set('Authorization', `Bearer ${recDowntown.token}`);
    expect(recLabReport.status).toBe(403);

    const recLabOrders = await request(app)
      .get('/api/v1/lab/orders')
      .set('Authorization', `Bearer ${recDowntown.token}`);
    expect(recLabOrders.status).toBe(200);
    for (const order of recLabOrders.body.data) {
      expect(order.resultData).toBeNull();
    }

    // 6. Patient cannot access Audit Logs or Branch Analytics
    const patAudit = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${patient.token}`);
    expect(patAudit.status).toBe(403);

    const patAnalytics = await request(app)
      .get('/api/v1/analytics/overview')
      .set('Authorization', `Bearer ${patient.token}`);
    expect(patAnalytics.status).toBe(403);
  });

  it('enforces CSRF Origin rejection, strong password policy, and prototype/null-byte sanitization', async () => {
    // 1. CSRF Origin guard rejects cross-site mutating requests
    const csrfBlocked = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'https://evil-phishing.example');
    expect(csrfBlocked.status).toBe(403);
    expect(csrfBlocked.body.error.code).toBe('CSRF_ORIGIN_REJECTED');

    // 2. Weak password rejected during patient registration (must contain upper, lower, digit, symbol)
    const weakPwRes = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'weakpw@carepulse.health',
        password: 'password123',
        fullName: 'Weak Password User',
        phone: '+15559990001',
        dateOfBirth: '1990-01-01',
        gender: 'OTHER',
        branchId: 'invalid-branch',
      });
    expect(weakPwRes.status).toBe(400);
    expect(weakPwRes.body.error.code).toBe('VALIDATION_ERROR');

    // 3. Prototype pollution keys and null bytes do not crash or poison Object.prototype
    const sanitizeRes = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'admin@carepulse.health\u0000',
        password: 'WrongPassword1!',
        __proto__: { polluted: true },
      });
    expect(sanitizeRes.status).toBe(401);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
