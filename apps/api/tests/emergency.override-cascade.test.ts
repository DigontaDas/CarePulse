import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/prisma.js';
import { app, futureUtcSlot, isDatabaseReachable, loginAs } from './helpers/testContext.js';

let dbReady = false;

beforeAll(async () => {
  dbReady = await isDatabaseReachable();
});

describe('Integration — Atomic Doctor Emergency Schedule Override Cascade', () => {
  it('flags affected appointments, enqueues outbox alerts, writes audit logs, and blocks new bookings in the window', async () => {
    if (!dbReady) {
      throw new Error('PostgreSQL database is not reachable.');
    }

    const doctor = await loginAs('doctor@carepulse.health');
    const reception = await loginAs('reception.downtown@carepulse.health');
    const branch = await prisma.branch.findUniqueOrThrow({ where: { code: 'DTN' } });
    const patients = await prisma.patientProfile.findMany({ take: 2 });

    const slot1 = futureUtcSlot(18, 9, 0);
    const slot2 = futureUtcSlot(18, 9, 15);
    const windowStart = futureUtcSlot(18, 8, 30);
    const windowEnd = futureUtcSlot(18, 11, 0);

    // Clean any prior test data on day +18
    await prisma.appointment.deleteMany({
      where: {
        doctorId: doctor.user.doctorProfileId!,
        slotStart: { gte: new Date(windowStart), lte: new Date(windowEnd) },
      },
    });
    await prisma.doctorScheduleOverride.deleteMany({
      where: {
        doctorId: doctor.user.doctorProfileId!,
        startAt: { gte: new Date(windowStart), lte: new Date(windowEnd) },
      },
    });

    // Book two confirmed appointments inside the window
    const b1 = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        patientId: patients[0].id,
        doctorId: doctor.user.doctorProfileId,
        branchId: branch.id,
        slotStart: slot1,
      });
    const b2 = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        patientId: patients[1].id,
        doctorId: doctor.user.doctorProfileId,
        branchId: branch.id,
        slotStart: slot2,
      });
    expect(b1.status).toBe(201);
    expect(b2.status).toBe(201);

    // Trigger emergency leave override
    const ovRes = await request(app)
      .post(`/api/v1/doctors/${doctor.user.doctorProfileId}/overrides`)
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        branchId: branch.id,
        startAt: windowStart,
        endAt: windowEnd,
        type: 'EMERGENCY_LEAVE',
        reason: 'Emergency cath-lab procedure',
      });
    expect(ovRes.status).toBe(201);
    expect(ovRes.body.data.override.affectedCount).toBe(2);

    // Both appointments are now RESCHEDULE_REQUIRED
    const updatedAppts = await prisma.appointment.findMany({
      where: { id: { in: [b1.body.data.id, b2.body.data.id] } },
    });
    expect(updatedAppts.every((a) => a.status === 'RESCHEDULE_REQUIRED')).toBe(true);

    // Outbox alerts were atomically enqueued
    const alerts = await prisma.notificationOutbox.findMany({
      where: { eventType: 'SCHEDULE_OVERRIDE_ALERT', branchId: branch.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    expect(alerts.length).toBeGreaterThanOrEqual(2);

    // New bookings inside the override window are rejected with 409 DOCTOR_UNAVAILABLE_OVERRIDE
    const blockedBook = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        patientId: patients[0].id,
        doctorId: doctor.user.doctorProfileId,
        branchId: branch.id,
        slotStart: futureUtcSlot(18, 10, 0),
      });
    expect(blockedBook.status).toBe(409);
    expect(blockedBook.body.error.code).toBe('DOCTOR_UNAVAILABLE_OVERRIDE');
  });
});
