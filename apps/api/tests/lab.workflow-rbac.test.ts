import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/prisma.js';
import { app, isDatabaseReachable, loginAs } from './helpers/testContext.js';

let dbReady = false;

beforeAll(async () => {
  dbReady = await isDatabaseReachable();
});

describe('Integration — Four-Eyes Diagnostic Lab Pipeline, RBAC & IDOR Protection', () => {
  it('enforces sample lifecycle, blocks lab tech self-approval, prevents patient draft/IDOR access, and publishes signed report', async () => {
    if (!dbReady) {
      throw new Error('PostgreSQL database is not reachable.');
    }

    const doctor = await loginAs('doctor@carepulse.health');
    const labTech = await loginAs('labtech@carepulse.health');
    const pathologist = await loginAs('pathologist@carepulse.health');
    const patientAmina = await loginAs('patient@carepulse.health');
    const patientDavid = await loginAs('david.kim@example.com');

    const cbc = await prisma.labTestCatalog.findUniqueOrThrow({ where: { code: 'CBC' } });
    const downtown = await prisma.branch.findUniqueOrThrow({ where: { code: 'DTN' } });

    // 1. Doctor orders CBC for Amina
    const createRes = await request(app)
      .post('/api/v1/lab/orders')
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        patientId: patientAmina.user.patientProfileId,
        branchId: downtown.id,
        testId: cbc.id,
        priority: 'URGENT',
        clinicalIndication: 'Test four-eyes approval pipeline',
      });
    expect(createRes.status).toBe(201);
    const orderId = createRes.body.data.id as string;

    // 2. Patient cannot read unpublished report
    const unpubRes = await request(app)
      .get(`/api/v1/lab/orders/${orderId}/report`)
      .set('Authorization', `Bearer ${patientAmina.token}`);
    expect(unpubRes.status).toBe(403);
    expect(unpubRes.body.error.code).toBe('REPORT_NOT_PUBLISHED');

    // 3. Another patient (David) cannot read Amina's record or report (IDOR guard)
    const idorProfile = await request(app)
      .get(`/api/v1/patients/${patientAmina.user.patientProfileId}`)
      .set('Authorization', `Bearer ${patientDavid.token}`);
    expect(idorProfile.status).toBe(403);
    expect(idorProfile.body.error.code).toBe('IDOR_BLOCKED');

    // 4. Lab Tech collects sample & mints barcode
    const collectRes = await request(app)
      .patch(`/api/v1/lab/orders/${orderId}/collect`)
      .set('Authorization', `Bearer ${labTech.token}`);
    expect(collectRes.status).toBe(200);
    expect(collectRes.body.data.sampleBarcode).toMatch(/^SMP-DTN-/);

    // 5. Lab Tech starts processing
    const processRes = await request(app)
      .patch(`/api/v1/lab/orders/${orderId}/process`)
      .set('Authorization', `Bearer ${labTech.token}`);
    expect(processRes.status).toBe(200);
    const versionAfterProcess = processRes.body.data.version as number;

    // 6. Lab Tech submits structured results -> PENDING_REVIEW
    const resultsRes = await request(app)
      .patch(`/api/v1/lab/orders/${orderId}/results`)
      .set('Authorization', `Bearer ${labTech.token}`)
      .send({
        expectedVersion: versionAfterProcess,
        values: { hemoglobin: 13.8, wbc: 13.2, platelets: 240 },
        techNotes: 'Verified analyzer output',
      });
    expect(resultsRes.status).toBe(200);
    expect(resultsRes.body.data.status).toBe('PENDING_REVIEW');
    const resultData = resultsRes.body.data.resultData as Array<{ key: string; flag: string }>;
    expect(resultData.find((r) => r.key === 'wbc')?.flag).toBe('HIGH');

    // 7. Lab Tech CANNOT self-approve (Four-Eyes RBAC enforcement)
    const selfApproveRes = await request(app)
      .patch(`/api/v1/lab/orders/${orderId}/review`)
      .set('Authorization', `Bearer ${labTech.token}`)
      .send({
        expectedVersion: resultsRes.body.data.version,
        decision: 'APPROVE',
      });
    expect(selfApproveRes.status).toBe(403);

    // 8. Pathologist approves & digitally signs -> APPROVED + outbox notification
    const approveRes = await request(app)
      .patch(`/api/v1/lab/orders/${orderId}/review`)
      .set('Authorization', `Bearer ${pathologist.token}`)
      .send({
        expectedVersion: resultsRes.body.data.version,
        decision: 'APPROVE',
        reviewNotes: 'Clinically verified and released.',
      });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('APPROVED');
    expect(approveRes.body.data.reportDigest).toHaveLength(64);

    // 9. Patient Amina can now view her approved signed report, while David is STILL blocked
    const patientReport = await request(app)
      .get(`/api/v1/lab/orders/${orderId}/report`)
      .set('Authorization', `Bearer ${patientAmina.token}`);
    expect(patientReport.status).toBe(200);
    expect(patientReport.body.data.reportDigest).toBe(approveRes.body.data.reportDigest);

    const davidIdorReport = await request(app)
      .get(`/api/v1/lab/orders/${orderId}/report`)
      .set('Authorization', `Bearer ${patientDavid.token}`);
    expect(davidIdorReport.status).toBe(403);
  });
});
