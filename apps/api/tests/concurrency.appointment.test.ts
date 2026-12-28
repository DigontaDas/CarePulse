import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/prisma.js';
import { app, futureUtcSlot, isDatabaseReachable, loginAs } from './helpers/testContext.js';

let dbReady = false;

beforeAll(async () => {
  dbReady = await isDatabaseReachable();
});

describe('Integration — Concurrency-Safe Appointment Booking & Idempotency', () => {
  it('prevents double-booking when 5 concurrent requests race for the exact same doctor slot', async () => {
    if (!dbReady) {
      throw new Error('PostgreSQL database is not reachable. Start PostgreSQL and run migrations + seed before running integration tests.');
    }

    const reception = await loginAs('reception.downtown@carepulse.health');
    const branch = await prisma.branch.findUniqueOrThrow({ where: { code: 'DTN' } });
    const doctorUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'doctor@carepulse.health' },
      include: { doctorProfile: true },
    });
    const patients = await prisma.patientProfile.findMany({ take: 5 });

    const slotStart = futureUtcSlot(12, 10, 0);

    // Clean any prior test artifacts for this exact slot
    await prisma.appointment.deleteMany({
      where: { doctorId: doctorUser.doctorProfile!.id, slotStart: new Date(slotStart) },
    });

    // Fire 5 simultaneous booking requests for the SAME doctor & slot
    const responses = await Promise.all(
      patients.map((p) =>
        request(app)
          .post('/api/v1/appointments')
          .set('Authorization', `Bearer ${reception.token}`)
          .send({
            patientId: p.id,
            doctorId: doctorUser.doctorProfile!.id,
            branchId: branch.id,
            slotStart,
            reason: 'Concurrent race test',
          })
      )
    );

    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(4);
    for (const c of conflicts) {
      expect(c.body.error.code).toBe('SLOT_ALREADY_BOOKED');
    }

    const activeRows = await prisma.appointment.count({
      where: {
        doctorId: doctorUser.doctorProfile!.id,
        slotStart: new Date(slotStart),
        status: { in: ['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION'] },
      },
    });
    expect(activeRows).toBe(1);

    // Cancelling releases the partial unique index so a subsequent booking succeeds
    const apptId = created[0].body.data.id as string;
    const cancelRes = await request(app)
      .patch(`/api/v1/appointments/${apptId}/cancel`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ reason: 'Release slot test' });
    expect(cancelRes.status).toBe(200);

    const rebookKey = `idemp-rebook-${Date.now()}`;
    const rebook1 = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', rebookKey)
      .send({
        patientId: patients[1].id,
        doctorId: doctorUser.doctorProfile!.id,
        branchId: branch.id,
        slotStart,
        reason: 'Rebooked after cancel',
      });
    expect(rebook1.status).toBe(201);

    // Replaying exact same Idempotency-Key returns cached 201 without creating a duplicate or 409
    const rebookReplay = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', rebookKey)
      .send({
        patientId: patients[1].id,
        doctorId: doctorUser.doctorProfile!.id,
        branchId: branch.id,
        slotStart,
        reason: 'Rebooked after cancel',
      });
    expect(rebookReplay.status).toBe(201);
    expect(rebookReplay.headers['x-idempotency-replayed']).toBe('true');
    expect(rebookReplay.body.data.id).toBe(rebook1.body.data.id);
  });
});
