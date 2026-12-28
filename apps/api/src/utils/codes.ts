import crypto from 'node:crypto';

export function normalizePhone(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  return cleaned;
}

export function formatDateStamp(date = new Date()): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}${mm}${dd}`;
}

export function formatIsoDate(date = new Date()): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function randomSuffix(length = 4): string {
  return crypto.randomBytes(length).toString('hex').toUpperCase().slice(0, length);
}

export function generateUhid(): string {
  const year = new Date().getUTCFullYear();
  const num = crypto.randomInt(100000, 999999);
  return `CP-${year}-${num}`;
}

export function generateBookingCode(date = new Date()): string {
  return `APT-${formatDateStamp(date)}-${randomSuffix(5)}`;
}

export function generateLabOrderNumber(date = new Date()): string {
  return `LAB-${formatDateStamp(date)}-${randomSuffix(5)}`;
}

export function generateSampleBarcode(branchCode: string, date = new Date()): string {
  return `SMP-${branchCode.toUpperCase()}-${formatDateStamp(date)}-${randomSuffix(5)}`;
}

export function generateInvoiceNumber(date = new Date()): string {
  return `INV-${formatDateStamp(date)}-${randomSuffix(5)}`;
}

export function sha256Hex(payload: unknown): string {
  const canonical = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function maskPatientName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return 'Patient';
  if (parts.length === 1) return `${parts[0].slice(0, 2)}***`;
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}
