export type Role =
  | 'PATIENT'
  | 'RECEPTIONIST'
  | 'DOCTOR'
  | 'LAB_TECH'
  | 'PATHOLOGIST'
  | 'FINANCE_ADMIN'
  | 'SUPER_ADMIN';

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  timezone: string;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  branchId: string | null;
  patientProfileId: string | null;
  doctorProfileId: string | null;
}

export interface DoctorSchedule {
  id: string;
  branchId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDurationMinutes: number;
  roomNumber: string | null;
  branch?: { id: string; code: string; name: string };
}

export interface Doctor {
  id: string;
  licenseNumber: string;
  specialty: string;
  qualifications: string;
  consultationFeeCents: number;
  avgConsultMinutes: number;
  roomNumber: string | null;
  bio: string | null;
  user: { id: string; fullName: string; email: string; phone: string | null };
  schedules: DoctorSchedule[];
  overrides?: Array<{
    id: string;
    startAt: string;
    endAt: string;
    type: string;
    reason: string;
    affectedCount: number;
  }>;
}

export interface SlotItem {
  slotStart: string;
  slotEnd: string;
  label: string;
  status: 'AVAILABLE' | 'BOOKED' | 'BLOCKED_BY_OVERRIDE';
  overrideReason?: string;
  roomNumber: string | null;
}

export interface PatientRecord {
  id: string;
  uhid: string;
  fullName: string;
  phone: string;
  email: string | null;
  dateOfBirth: string;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  bloodGroup: string | null;
  nationalId: string | null;
  address: string | null;
  allergies: string | null;
  emergencyContact: string | null;
  registeredBranchId: string;
  registeredBranch?: { id: string; code: string; name: string };
  version: number;
  createdAt: string;
  _count?: { appointments: number; labOrders: number; invoices: number };
}

export interface Appointment {
  id: string;
  bookingCode: string;
  patientId: string;
  doctorId: string;
  branchId: string;
  slotStart: string;
  slotEnd: string;
  status: string;
  reason: string | null;
  clinicalNotes: string | null;
  cancellationReason: string | null;
  version: number;
  patient: { id: string; uhid: string; fullName: string; phone?: string };
  doctor: {
    id: string;
    specialty: string;
    roomNumber?: string | null;
    consultationFeeCents?: number;
    user: { fullName: string };
  };
  branch: { id: string; code: string; name: string };
  queueEntry?: { id: string; tokenNumber: number; status: string; roomNumber: string | null } | null;
  override?: { id: string; reason: string; type: string } | null;
}

export interface LiveQueueEntry {
  id: string;
  appointmentId: string;
  bookingCode: string;
  tokenNumber: number;
  status: string;
  roomNumber: string | null;
  patientId?: string;
  uhid?: string;
  patientDisplayName: string;
  reason?: string | null;
  patientsAhead: number | null;
  estimatedWaitMinutes: number | null;
  checkedInAt: string;
  calledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface LiveQueueGroup {
  branch: { id: string; code: string; name: string };
  doctor: {
    id: string;
    fullName: string;
    specialty: string;
    roomNumber: string | null;
    avgConsultMinutes: number;
  };
  queueDate: string;
  nowServingToken: number | null;
  nowServingStatus: string | null;
  waitingCount: number;
  completedCount: number;
  entries: LiveQueueEntry[];
}

export interface LabReferenceParam {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
}

export interface LabResultRow extends LabReferenceParam {
  value: number;
  flag: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
}

export interface LabTestCatalogItem {
  id: string;
  code: string;
  name: string;
  category: string;
  sampleType: string;
  priceCents: number;
  turnaroundMinutes: number;
  referenceSchema: LabReferenceParam[];
}

export interface LabOrder {
  id: string;
  orderNumber: string;
  sampleBarcode: string | null;
  priority: 'ROUTINE' | 'URGENT' | 'STAT';
  status: string;
  clinicalIndication: string | null;
  resultData: LabResultRow[] | null;
  techNotes: string | null;
  reviewNotes: string | null;
  collectedAt: string | null;
  submittedForReviewAt: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  reportDigest: string | null;
  version: number;
  createdAt: string;
  patient: { id: string; uhid: string; fullName: string; gender?: string; dateOfBirth?: string };
  branch: { id: string; code: string; name: string };
  test: LabTestCatalogItem;
  orderedBy?: { fullName: string; role: string };
  collectedBy?: { fullName: string } | null;
  processedBy?: { fullName: string } | null;
  reviewedBy?: { fullName: string } | null;
  events?: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    notes: string | null;
    createdAt: string;
    actor: { fullName: string; role: string };
  }>;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  subtotalCents: number;
  discountCents: number;
  discountReason: string | null;
  totalCents: number;
  paidCents: number;
  refundedCents: number;
  balanceDueCents: number;
  status: string;
  version: number;
  createdAt: string;
  patient: { id: string; uhid: string; fullName: string; phone?: string };
  branch: { id: string; code: string; name: string };
  items: Array<{
    id: string;
    type: string;
    description: string;
    quantity: number;
    unitPriceCents: number;
    lineTotalCents: number;
  }>;
  transactions: Array<{
    id: string;
    type: 'PAYMENT' | 'REFUND';
    method: string;
    amountCents: number;
    referenceCode: string | null;
    reason: string | null;
    createdAt: string;
    recordedBy?: { fullName: string; role: string };
  }>;
}

export interface EmailDeliveryMetadata {
  mode: 'resend' | 'smtp' | 'sandbox-preview';
  recipientEmail: string;
  subject: string;
  messageId: string;
  sentAt: string;
  htmlPreview: string;
}

export interface NotificationItem {
  id: string;
  channel: string;
  eventType: string;
  title: string;
  message: string;
  status: string;
  attempts: number;
  readAt: string | null;
  sentAt: string | null;
  createdAt: string;
  metadata?: {
    emailDelivery?: EmailDeliveryMetadata;
    [key: string]: unknown;
  } | null;
  recipientUser?: { fullName: string; email: string; role: string };
  branch?: { code: string; name: string } | null;
}

export interface AuditLogItem {
  id: string;
  actorRole: string;
  entityType: string;
  entityId: string;
  action: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  reason: string | null;
  requestId: string | null;
  createdAt: string;
  actor?: { fullName: string; email: string; role: string } | null;
  branch?: { code: string; name: string } | null;
}

export interface AnalyticsOverview {
  summary: {
    totalUnifiedPatients: number;
    totalAppointments: number;
    confirmedAppointments: number;
    rescheduleRequiredCount: number;
    liveQueueWaiting: number;
    liveQueueInProgress: number;
    avgQueueWaitMinutes: number;
    labTotalOrders: number;
    labInProgress: number;
    labPendingReview: number;
    labApproved: number;
    avgLabTatMinutes: number;
    outboxPending: number;
    auditEventsCount: number;
  };
  financial: {
    grossBilledCents: number;
    discountsCents: number;
    netBilledCents: number;
    collectedCents: number;
    refundedCents: number;
    outstandingCents: number;
    netRevenueCents: number;
  };
  appointmentStatusBreakdown: Array<{ status: string; count: number }>;
  labStatusBreakdown: Array<{ status: string; count: number }>;
  branchBreakdown: Array<{
    branchId: string;
    code: string;
    name: string;
    appointmentsTotal: number;
    appointmentsRescheduleRequired: number;
    activeQueueWaiting: number;
    labPendingReview: number;
    labApproved: number;
    avgLabTatMinutes: number;
    netRevenueCents: number;
    outstandingCents: number;
  }>;
}
