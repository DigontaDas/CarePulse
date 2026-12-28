# CarePulse — Database Schema & Entity Relationship Diagram (ERD)

CarePulse uses **PostgreSQL 16+** managed with **Prisma ORM** and an explicit custom SQL migration for PostgreSQL partial unique indexing.

## Entity Relationship Diagram

```mermaid
erDiagram
    Branch ||--o{ User : employs
    Branch ||--o{ PatientProfile : registers_home
    Branch ||--o{ DoctorSchedule : hosts
    Branch ||--o{ DoctorScheduleOverride : scopes
    Branch ||--o{ Appointment : schedules
    Branch ||--o{ QueueCounter : counts
    Branch ||--o{ QueueEntry : tracks
    Branch ||--o{ LabOrder : processes
    Branch ||--o{ Invoice : bills
    Branch ||--o{ PaymentTransaction : settles
    Branch ||--o{ NotificationOutbox : routes
    Branch ||--o{ AuditLog : scopes

    User ||--o{ RefreshToken : authenticates
    User ||--o| PatientProfile : claims
    User ||--o| DoctorProfile : operates
    User ||--o{ AuditLog : performs
    User ||--o{ NotificationOutbox : receives

    PatientProfile ||--o{ Appointment : attends
    PatientProfile ||--o{ QueueEntry : waits_in
    PatientProfile ||--o{ LabOrder : undergoes
    PatientProfile ||--o{ Invoice : owes

    DoctorProfile ||--o{ DoctorSchedule : defines
    DoctorProfile ||--o{ DoctorScheduleOverride : declares
    DoctorProfile ||--o{ Appointment : conducts
    DoctorProfile ||--o{ QueueCounter : sequences
    DoctorProfile ||--o{ QueueEntry : serves

    DoctorScheduleOverride ||--o{ Appointment : impacts
    Appointment ||--o| QueueEntry : checks_into
    Appointment ||--o{ LabOrder : triggers
    Appointment ||--o{ Invoice : generates

    LabTestCatalog ||--o{ LabOrder : templates
    LabOrder ||--o{ LabOrderEvent : custody_logs

    Invoice ||--o{ InvoiceItem : itemizes
    Invoice ||--o{ PaymentTransaction : ledger_entries
```

---

## Critical Constraints, Indexes & Integrity Rules

### 1. Zero Double-Booking Partial Unique Index
Defined in `apps/api/prisma/migrations/20261228000000_init/migration.sql`:
```sql
CREATE UNIQUE INDEX "uq_active_doctor_slot"
ON "appointments" ("doctor_id", "slot_start")
WHERE "status" IN ('CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION');
```
- **Why a partial index instead of a full unique constraint?**
  If an appointment is `CANCELLED`, `RESCHEDULE_REQUIRED`, or `NO_SHOW`, the slot immediately becomes bookable again without deleting historical appointment records.
- **Why combine with `SELECT ... FOR UPDATE`?**
  Locking `doctor_profiles` inside the booking transaction serializes schedule + override checks cleanly, while the partial unique index acts as the non-bypassable database-level invariant even across horizontally scaled API replicas.

### 2. Concurrency-Safe Daily Queue Token Counter
Table `queue_counters(branch_id, doctor_id, queue_date, last_token)` has `UNIQUE (branch_id, doctor_id, queue_date)` and is incremented atomically via PostgreSQL `INSERT ... ON CONFLICT DO UPDATE SET last_token = queue_counters.last_token + 1 RETURNING last_token`. Combined with `UNIQUE (branch_id, doctor_id, queue_date, token_number)` on `queue_entries`, simultaneous check-ins can never receive duplicate serial numbers.

### 3. Unified Cross-Branch Master Patient Index (MPI)
`patient_profiles` enforces global uniqueness on `uhid`, normalized `phone`, and optional `national_id` across all branches while preserving `registered_branch_id`. Walk-in patients registered at Downtown (`DTN`) are immediately discoverable at Northside (`NSD`) and Westgate (`WGT`), and self-registration automatically links portal login credentials to an existing phone-matched MPI profile.

### 4. Optimistic Concurrency Control (`version`)
Mutable collaborative records (`patient_profiles`, `doctor_profiles`, `doctor_schedules`, `appointments`, `queue_entries`, `lab_orders`, `invoices`) include `version Int @default(1)`. Updates match `WHERE id = $1 AND version = $expectedVersion` and atomically increment `version`. Zero updated rows trigger `409 OPTIMISTIC_LOCK_CONFLICT` with the current server snapshot and write a `CONFLICT_REJECTED` audit record.

### 5. Integer-Cent Financial Ledger
All monetary fields (`subtotal_cents`, `discount_cents`, `total_cents`, `paid_cents`, `refunded_cents`, `balance_due_cents`, `amount_cents`) use 32-bit integers representing minor units (cents), eliminating IEEE-754 floating-point rounding drift. `payment_transactions` is strictly append-only (`PAYMENT` | `REFUND`), and invoice mutations lock the parent row (`SELECT id FROM invoices WHERE id = $1 FOR UPDATE`).

### 6. Transactional Outbox & Immutable Compliance Audit Log
- **`notification_outbox`**: Inserted inside the same ACID transaction as appointment booking, schedule overrides, queue calling, lab publication, and billing events. A background worker dispatches `PENDING` records with retry tracking (`attempts`, `last_error`) and live Socket.IO push.
- **`audit_logs`**: Append-only table storing `actor_id`, `actor_role`, `branch_id`, `entity_type`, `entity_id`, `action`, `before_state` (JSONB), `after_state` (JSONB), `reason`, `request_id`, and `created_at`. No update or delete endpoints exist.

### 7. API Idempotency Store
`idempotency_records(key, user_id, method, path, request_hash, status_code, response_body, expires_at)` guarantees that retrying a timed-out `POST /appointments`, `POST /payments`, or `POST /refunds` call with the same `Idempotency-Key` safely replays the original response instead of double-booking or double-charging.
