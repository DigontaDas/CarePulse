export const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'CarePulse Healthcare & Diagnostic Platform API',
    version: '1.0.0',
    description:
      'Multi-branch healthcare & diagnostic center API featuring conflict-free transactional scheduling, real-time queue management (Socket.IO), four-eyes lab approval workflow, integer-cent billing ledger, optimistic concurrency control, transactional outbox notifications, and immutable compliance audit logging.',
  },
  servers: [
    { url: '/api/v1', description: 'Current API Server (v1)' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    parameters: {
      IdempotencyKey: {
        name: 'Idempotency-Key',
        in: 'header',
        required: false,
        description: 'Optional unique key guaranteeing safe retries without duplicate bookings, payments, or refunds.',
        schema: { type: 'string' },
      },
    },
  },
  security: [{ bearerAuth: [] }],
  tags: [
    { name: 'Auth', description: 'JWT Access + Rotating HttpOnly Refresh Token authentication' },
    { name: 'Branches', description: 'Multi-branch directory' },
    { name: 'Patients (MPI)', description: 'Unified cross-branch Master Patient Index with optimistic locking' },
    { name: 'Doctors & Overrides', description: 'Doctor schedules, dynamic slots, and atomic emergency leave cascade' },
    { name: 'Appointments', description: 'Conflict-free transactional booking, reschedule, cancellation & check-in' },
    { name: 'Live Queues', description: 'Real-time serial tracking, dynamic ETA & clinical queue state machine' },
    { name: 'Diagnostic Lab', description: 'Sample barcode tracking, structured results & Four-Eyes pathologist sign-off' },
    { name: 'Billing Ledger', description: 'Integer-cent invoices, authorized discounts, partial payments & audited refunds' },
    { name: 'Notifications & Outbox', description: 'In-app inbox & Transactional Outbox delivery inspector' },
    { name: 'Audit & Analytics', description: 'Immutable compliance audit trail & multi-branch operational KPIs' },
  ],
  paths: {
    '/auth/login': {
      post: {
        tags: ['Auth'],
        security: [],
        summary: 'Authenticate user and issue JWT + httpOnly refresh cookie',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', example: 'admin@carepulse.health' },
                  password: { type: 'string', example: 'CarePulse@2026' },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Authenticated session payload' }, 401: { description: 'Invalid credentials' } },
      },
    },
    '/auth/register': {
      post: {
        tags: ['Auth'],
        security: [],
        summary: 'Self-service patient registration (auto-links existing walk-in MPI record by phone)',
        responses: { 201: { description: 'Patient registered & signed in' }, 409: { description: 'Email or phone already in use' } },
      },
    },
    '/auth/session': {
      post: { tags: ['Auth'], security: [], summary: 'Quiet session check & refresh rotation (returns 200 authenticated:false if unauthenticated)', responses: { 200: { description: 'Session state' } } },
    },
    '/auth/refresh': {
      post: { tags: ['Auth'], security: [], summary: 'Rotate httpOnly refresh token with reuse detection', responses: { 200: { description: 'Rotated tokens' } } },
    },
    '/auth/logout': {
      post: { tags: ['Auth'], summary: 'Revoke refresh token and clear cookie', responses: { 200: { description: 'Signed out' } } },
    },
    '/auth/me': {
      get: { tags: ['Auth'], summary: 'Fetch authenticated user profile with branch/patient/doctor context', responses: { 200: { description: 'User profile' } } },
      patch: { tags: ['Auth'], summary: 'Update own profile name or contact phone', responses: { 200: { description: 'Updated profile' } } },
      delete: { tags: ['Auth'], summary: 'Two-step confirmed profile deletion (password + "DELETE MY ACCOUNT" phrase, PII anonymization, slot release, last-admin protection)', responses: { 200: { description: 'Account deleted & anonymized' }, 400: { description: 'Confirmation mismatch or sole Super Admin protected' }, 401: { description: 'Invalid password' } } },
    },
    '/branches': {
      get: { tags: ['Branches'], security: [], summary: 'List active healthcare branches', responses: { 200: { description: 'Branch list' } } },
    },
    '/patients': {
      get: { tags: ['Patients (MPI)'], summary: 'Cross-branch Master Patient Index search by UHID, name, phone, or national ID', responses: { 200: { description: 'Matched patients' } } },
      post: { tags: ['Patients (MPI)'], summary: 'Register deduplicated cross-branch MPI patient', responses: { 201: { description: 'Patient created' }, 409: { description: 'Duplicate MPI match detected' } } },
    },
    '/patients/{id}': {
      get: { tags: ['Patients (MPI)'], summary: 'Unified cross-branch patient longitudinal chart (IDOR-protected)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Patient timeline' }, 403: { description: 'IDOR blocked' } } },
      patch: { tags: ['Patients (MPI)'], summary: 'Update patient profile with optimistic lock (expectedVersion)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Updated record' }, 409: { description: 'Optimistic lock conflict with latest snapshot' } } },
    },
    '/doctors': {
      get: { tags: ['Doctors & Overrides'], security: [], summary: 'List active doctors, specialties, fees, and branch schedules', responses: { 200: { description: 'Doctors list' } } },
    },
    '/doctors/{id}/slots': {
      get: {
        tags: ['Doctors & Overrides'],
        security: [],
        summary: 'Compute live available, booked, and override-blocked slots for a doctor, branch, and date',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'branchId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'date', in: 'query', required: true, schema: { type: 'string', example: '2026-12-28' } },
        ],
        responses: { 200: { description: 'Computed slot grid' } },
      },
    },
    '/doctors/{id}/overrides': {
      post: {
        tags: ['Doctors & Overrides'],
        summary: 'Atomic emergency leave/override that flags affected appointments, enqueues patient/reception outbox alerts, and broadcasts Socket.IO updates',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 201: { description: 'Override created with cascade summary' } },
      },
    },
    '/appointments': {
      get: { tags: ['Appointments'], summary: 'Role-scoped appointments list', responses: { 200: { description: 'Appointments' } } },
      post: {
        tags: ['Appointments'],
        summary: 'Conflict-free transactional slot booking backed by row lock + partial unique index + auto consultation invoice',
        parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
        responses: { 201: { description: 'Confirmed appointment & invoice' }, 409: { description: 'Slot already booked or blocked by override' } },
      },
    },
    '/appointments/{id}/reschedule': {
      patch: { tags: ['Appointments'], summary: 'Optimistic-locked atomic reschedule (supports emergency recovery queue)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Rescheduled' }, 409: { description: 'Conflict' } } },
    },
    '/appointments/{id}/cancel': {
      patch: { tags: ['Appointments'], summary: 'Cancel appointment and release time slot', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Cancelled' } } },
    },
    '/appointments/{id}/check-in': {
      post: { tags: ['Appointments'], summary: 'Check in patient and atomically issue concurrency-safe daily serial number', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 201: { description: 'Queue entry issued' } } },
    },
    '/queues/live': {
      get: { tags: ['Live Queues'], security: [], summary: 'Live branch/doctor queue board with dynamic ETA (auto-masks PHI for public TV boards)', responses: { 200: { description: 'Live queues' } } },
    },
    '/queues/my-active': {
      get: { tags: ['Live Queues'], summary: 'Patient personal live queue tracker with patients ahead & ETA', responses: { 200: { description: 'Active queue cards' } } },
    },
    '/queues/{id}/status': {
      patch: { tags: ['Live Queues'], summary: 'Advance queue entry state machine and push real-time Socket.IO & notification alerts', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Queue status updated' } } },
    },
    '/lab/catalog': {
      get: { tags: ['Diagnostic Lab'], summary: 'List diagnostic tests and clinical reference range schemas', responses: { 200: { description: 'Lab test catalog' } } },
    },
    '/lab/orders': {
      get: { tags: ['Diagnostic Lab'], summary: 'List diagnostic lab orders (draft results stripped for patients)', responses: { 200: { description: 'Lab orders' } } },
      post: { tags: ['Diagnostic Lab'], summary: 'Place diagnostic order and generate invoice', responses: { 201: { description: 'Lab order created' } } },
    },
    '/lab/orders/{id}/collect': {
      patch: { tags: ['Diagnostic Lab'], summary: 'Collect sample and mint unique sample barcode (LAB_TECH)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Sample collected' } } },
    },
    '/lab/orders/{id}/process': {
      patch: { tags: ['Diagnostic Lab'], summary: 'Mark sample as in laboratory processing (LAB_TECH)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Processing started' } } },
    },
    '/lab/orders/{id}/results': {
      patch: { tags: ['Diagnostic Lab'], summary: 'Submit structured results with auto clinical flags to Pathologist queue (LAB_TECH, optimistic-locked)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Submitted for review' } } },
    },
    '/lab/orders/{id}/review': {
      patch: { tags: ['Diagnostic Lab'], summary: 'Four-Eyes authorized sign-off (APPROVE & digitally sign SHA-256 or REQUEST_REVISION) — PATHOLOGIST only', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Reviewed' }, 403: { description: 'Forbidden for non-pathologists' } } },
    },
    '/lab/orders/{id}/report': {
      get: { tags: ['Diagnostic Lab'], summary: 'Fetch signed diagnostic clinical report (IDOR + publication gated)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Signed report' }, 403: { description: 'Unpublished or unauthorized' } } },
    },
    '/billing/packages': {
      get: { tags: ['Billing Ledger'], security: [], summary: 'List diagnostic panels and curated preventive health packages with server-computed bundle savings', responses: { 200: { description: 'Packages and test catalog' } } },
    },
    '/billing/self-checkout': {
      post: { tags: ['Billing Ledger'], summary: 'Transactional self-service checkout creating lab orders, invoice, optional instant payment, and email receipt', parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }], responses: { 201: { description: 'Order & receipt created' } } },
    },
    '/billing/invoices/{id}/verify-payment': {
      post: { tags: ['Billing Ledger'], summary: 'Step 1 of 2: Server-side pre-payment verification gate (checks UHID match, balance ceiling, unique cash/POS voucher reference, optimistic version, and high-value cash RBAC, issuing a 5-minute HMAC verificationToken)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Signed verification token & verified payment summary' }, 400: { description: 'UHID mismatch or overpayment blocked' }, 403: { description: 'High-value cash requires Finance Admin or IDOR blocked' }, 409: { description: 'Duplicate receipt/voucher reference or optimistic lock conflict' } } },
    },
    '/billing/invoices/{id}/self-pay': {
      post: { tags: ['Billing Ledger'], summary: 'Step 2 of 2: Patient online self-payment requiring signed verificationToken (IDOR-safe, row-locked, idempotent)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { $ref: '#/components/parameters/IdempotencyKey' }], responses: { 201: { description: 'Verified payment posted' }, 400: { description: 'Verification token missing/expired/mismatched' }, 403: { description: 'IDOR blocked' } } },
    },
    '/billing/invoices': {
      get: { tags: ['Billing Ledger'], summary: 'List invoices with line items and payment/refund ledger', responses: { 200: { description: 'Invoices' } } },
      post: { tags: ['Billing Ledger'], summary: 'Create invoice with server-computed integer-cent totals', responses: { 201: { description: 'Invoice created' } } },
    },
    '/billing/invoices/{id}/discount': {
      patch: { tags: ['Billing Ledger'], summary: 'Apply authorized discount with optimistic locking & balance invariant checks (FINANCE_ADMIN)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Discount applied' } } },
    },
    '/billing/invoices/{id}/payments': {
      post: { tags: ['Billing Ledger'], summary: 'Step 2 of 2: Record verified partial or full payment requiring HMAC verificationToken from /verify-payment (row-locked, duplicate-voucher-blocked, overpayment-blocked, idempotent)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { $ref: '#/components/parameters/IdempotencyKey' }], responses: { 201: { description: 'Verified payment recorded' }, 400: { description: 'Verification required or mismatch' }, 409: { description: 'Invoice stale or duplicate voucher reference' } } },
    },
    '/billing/invoices/{id}/refunds': {
      post: { tags: ['Billing Ledger'], summary: 'Record audited partial or full refund (FINANCE_ADMIN, over-refund blocked, idempotent)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { $ref: '#/components/parameters/IdempotencyKey' }], responses: { 201: { description: 'Refund recorded' } } },
    },
    '/notifications': {
      get: { tags: ['Notifications & Outbox'], summary: 'Fetch user notification inbox (includes rendered email delivery metadata)', responses: { 200: { description: 'Notifications' } } },
    },
    '/notifications/email-status': {
      get: { tags: ['Notifications & Outbox'], summary: 'Inspect active clinical email transport mode (resend, smtp, or sandbox-preview)', responses: { 200: { description: 'Transport status' } } },
    },
    '/notifications/test-email': {
      post: {
        tags: ['Notifications & Outbox'],
        summary: 'Dispatch a live clinical email through the Transactional Outbox (Resend / SMTP / RFC-2822 Sandbox Preview)',
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  recipientEmail: { type: 'string', example: 'admin@carepulse.health' },
                  subject: { type: 'string', example: 'CarePulse Email Notification Verification' },
                  message: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Email queued, dispatched, and delivery metadata returned' }, 403: { description: 'Open-relay prevented for non-Super Admin external target' } },
      },
    },
    '/notifications/outbox': {
      get: { tags: ['Notifications & Outbox'], summary: 'Inspect Transactional Outbox delivery statuses across branches', responses: { 200: { description: 'Outbox records' } } },
    },
    '/audit-logs': {
      get: { tags: ['Audit & Analytics'], summary: 'Query immutable append-only compliance audit trail with before/after JSON diffs', responses: { 200: { description: 'Audit logs' } } },
    },
    '/analytics/overview': {
      get: { tags: ['Audit & Analytics'], summary: 'Multi-branch operational, queue wait, lab turnaround time (TAT), and financial KPIs', responses: { 200: { description: 'Analytics payload' } } },
    },
  },
};
