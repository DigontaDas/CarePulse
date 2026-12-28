import { describe, it, expect } from 'vitest';
import { deriveInvoiceStatus } from '../src/modules/billing/billing.routes.js';
import { maskPatientName, normalizePhone, sha256Hex } from '../src/utils/codes.js';
import { translatePrismaError } from '../src/utils/errors.js';

describe('Unit — Domain Rules & Financial Invariants', () => {
  it('derives invoice status accurately across unpaid, partial, paid, partial refund, and full refund states', () => {
    expect(deriveInvoiceStatus(10000, 0, 0)).toBe('UNPAID');
    expect(deriveInvoiceStatus(10000, 4000, 0)).toBe('PARTIALLY_PAID');
    expect(deriveInvoiceStatus(10000, 10000, 0)).toBe('PAID');
    expect(deriveInvoiceStatus(10000, 10000, 3000)).toBe('PARTIALLY_REFUNDED');
    expect(deriveInvoiceStatus(10000, 10000, 10000)).toBe('REFUNDED');
  });

  it('normalizes phone strings consistently for cross-branch MPI deduplication', () => {
    expect(normalizePhone(' +1 (555) 300-1001 ')).toBe('+15553001001');
    expect(normalizePhone('+1-555-300-1001')).toBe('+15553001001');
  });

  it('masks patient names on public waiting-room queue boards to protect PHI', () => {
    expect(maskPatientName('Amina Rahman')).toBe('Amina R.');
    expect(maskPatientName('Dr. Clara Maria Santos')).toBe('Dr. S.');
    expect(maskPatientName('Prince')).toBe('Pr***');
  });

  it('produces deterministic SHA-256 report digests for signed diagnostic reports', () => {
    const payload = { orderNumber: 'LAB-1', value: 14.2 };
    expect(sha256Hex(payload)).toBe(sha256Hex(payload));
    expect(sha256Hex(payload)).toHaveLength(64);
    expect(sha256Hex(payload)).not.toBe(sha256Hex({ orderNumber: 'LAB-1', value: 14.3 }));
  });

  it('translates raw PostgreSQL partial unique index errors into 409 SLOT_ALREADY_BOOKED', () => {
    const translated = translatePrismaError(
      new Error('duplicate key value violates unique constraint "uq_active_doctor_slot"')
    );
    expect(translated?.statusCode).toBe(409);
    expect(translated?.code).toBe('SLOT_ALREADY_BOOKED');
  });
});
