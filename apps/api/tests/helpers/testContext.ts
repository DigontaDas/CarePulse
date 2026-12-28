import request from 'supertest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';

export const app = createApp();

export async function isDatabaseReachable(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

export async function loginAs(email: string, password = 'CarePulse@2026'): Promise<{
  token: string;
  user: {
    id: string;
    email: string;
    role: string;
    branchId: string | null;
    patientProfileId: string | null;
    doctorProfileId: string | null;
  };
}> {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`Failed to login as ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return {
    token: res.body.data.accessToken as string,
    user: res.body.data.user,
  };
}

export function futureUtcSlot(daysAhead: number, hh: number, mm: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  const dateStr = d.toISOString().slice(0, 10);
  return `${dateStr}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00.000Z`;
}
