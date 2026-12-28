import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/prisma.js';
import { app, isDatabaseReachable, loginAs } from './helpers/testContext.js';

let dbReady = false;

beforeAll(async () => {
  dbReady = await isDatabaseReachable();
});

describe('Integration — Optimistic Concurrency Control & Audit Accountability', () => {
  it('rejects stale concurrent patient edits with 409 OPTIMISTIC_LOCK_CONFLICT and records audit logs', async () => {
    if (!dbReady) {
      throw new Error('PostgreSQL database is not reachable.');
    }

    const recDowntown = await loginAs('reception.downtown@carepulse.health');
    const doctor = await loginAs('doctor@carepulse.health');
    const patient = await prisma.patientProfile.findUniqueOrThrow({ where: { uhid: 'CP-2026-100001' } });
    const initialVersion = patient.version;

    // Staff A and Staff B both load version V and attempt updates simultaneously
    const [resA, resB] = await Promise.all([
      request(app)
        .patch(`/api/v1/patients/${patient.id}`)
        .set('Authorization', `Bearer ${recDowntown.token}`)
        .send({
          expectedVersion: initialVersion,
          allergies: 'Penicillin, Ibuprofen',
          reason: 'Updated at reception intake',
        }),
      request(app)
        .patch(`/api/v1/patients/${patient.id}`)
        .set('Authorization', `Bearer ${doctor.token}`)
        .send({
          expectedVersion: initialVersion,
          allergies: 'Penicillin only (confirmed)',
          reason: 'Updated by doctor during consult',
        }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 409]);

    const conflictRes = resA.status === 409 ? resA : resB;
    expect(conflictRes.body.error.code).toBe('OPTIMISTIC_LOCK_CONFLICT');
    expect(conflictRes.body.error.details.currentRecord.version).toBe(initialVersion + 1);

    const audits = await prisma.auditLog.findMany({
      where: { entityType: 'PatientProfile', entityId: patient.id },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    expect(audits.some((a) => a.action === 'UPDATE')).toBe(true);
    expect(audits.some((a) => a.action === 'CONFLICT_REJECTED')).toBe(true);
  });
});
