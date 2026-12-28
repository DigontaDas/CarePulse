'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CalendarCheck2, Clock, Ticket, XCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest, createIdempotencyKey } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { Appointment, Doctor, PatientRecord, SlotItem } from '@/lib/types';
import { StatusBadge, formatCents, formatUtcDateTime } from '@/components/StatusBadge';
import {
  AnimatedCheckmark,
  DisabledActionHint,
  EmptyStateGuide,
  HoldToConfirmButton,
  SkeletonRows,
  StepProgress,
} from '@/components/CraftPrimitives';

export default function AppointmentsPage() {
  const { user, branches } = useAuth();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);

  // Booking controls (smart defaults auto-populated)
  const [branchId, setBranchId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [patientId, setPatientId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [reason, setReason] = useState('');
  const [loadingSlots, setLoadingSlots] = useState(false);

  // Reschedule modal + scroll preservation
  const scrollPosRef = useRef(0);
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [rescheduleSlots, setRescheduleSlots] = useState<SlotItem[]>([]);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string; fix?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const openReschedule = (appt: Appointment) => {
    scrollPosRef.current = window.scrollY;
    setRescheduleTarget(appt);
  };

  const closeReschedule = () => {
    setRescheduleTarget(null);
    requestAnimationFrame(() => window.scrollTo({ top: scrollPosRef.current, behavior: 'instant' as ScrollBehavior }));
  };

  const loadAppointments = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: Appointment[] }>('/appointments?limit=80');
      setAppointments(res.data);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadAppointments().catch(() => {});
    apiRequest<{ data: Doctor[] }>('/doctors')
      .then((res) => {
        setDoctors(res.data);
        if (res.data[0]) setDoctorId(res.data[0].id);
      })
      .catch(() => {});

    if (user && user.role !== 'PATIENT') {
      apiRequest<{ data: PatientRecord[] }>('/patients?limit=50')
        .then((res) => {
          setPatients(res.data);
          if (res.data[0]) setPatientId(res.data[0].id);
        })
        .catch(() => {});
    }
  }, [user, loadAppointments]);

  useEffect(() => {
    if (!branchId && branches.length > 0) {
      setBranchId(user?.branchId ?? branches[0].id);
    }
  }, [branches, branchId, user?.branchId]);

  const loadSlots = useCallback(async () => {
    if (!doctorId || !branchId || !date) return;
    setLoadingSlots(true);
    try {
      const res = await apiRequest<{ data: { slots: SlotItem[] } }>(
        `/doctors/${doctorId}/slots?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`
      );
      setSlots(res.data.slots);
      // Smart default: preselect the first available open slot automatically
      const firstOpen = res.data.slots.find((s) => s.status === 'AVAILABLE') ?? null;
      setSelectedSlot(firstOpen);
    } catch {
      setSlots([]);
      setSelectedSlot(null);
    } finally {
      setLoadingSlots(false);
    }
  }, [doctorId, branchId, date]);

  useEffect(() => {
    loadSlots();
  }, [loadSlots]);

  useEffect(() => {
    const s = getSocket();
    const onRefresh = () => {
      loadAppointments().catch(() => {});
      loadSlots();
    };
    s.on('schedule:override', onRefresh);
    s.on('queue:updated', onRefresh);
    return () => {
      s.off('schedule:override', onRefresh);
      s.off('queue:updated', onRefresh);
    };
  }, [loadAppointments, loadSlots]);

  useEffect(() => {
    if (!rescheduleTarget) return;
    apiRequest<{ data: { slots: SlotItem[] } }>(
      `/doctors/${rescheduleTarget.doctorId}/slots?branchId=${encodeURIComponent(rescheduleTarget.branchId)}&date=${encodeURIComponent(rescheduleDate)}`
    )
      .then((res) => setRescheduleSlots(res.data.slots))
      .catch(() => setRescheduleSlots([]));
  }, [rescheduleTarget, rescheduleDate]);

  async function handleBook() {
    if (!selectedSlot) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ data: Appointment; meta: { invoiceNumber: string } }>('/appointments', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('book'),
        body: {
          ...(user?.role !== 'PATIENT' ? { patientId } : {}),
          doctorId,
          branchId,
          slotStart: selectedSlot.slotStart,
          slotEnd: selectedSlot.slotEnd,
          reason: reason || undefined,
        },
      });
      setFeedback({
        type: 'ok',
        text: `Confirmed ${res.data.bookingCode} and created invoice ${res.meta.invoiceNumber}.`,
      });
      setReason('');
      await Promise.all([loadAppointments(), loadSlots()]);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SLOT_ALREADY_BOOKED') {
        setFeedback({
          type: 'err',
          text: 'That time slot was just reserved by another patient.',
          fix: 'Pick any remaining green open slot below and click Confirm Booking again.',
        });
      } else {
        setFeedback({
          type: 'err',
          text: err instanceof ApiError ? err.message : 'Unable to save booking.',
          fix: 'Check the selected branch, doctor, and open time slot, then retry.',
        });
      }
      loadSlots();
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckIn(id: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ data: { tokenNumber: number; roomNumber: string } }>(
        `/appointments/${id}/check-in`,
        { method: 'POST' }
      );
      setFeedback({
        type: 'ok',
        text: `Checked in — Serial #${res.data.tokenNumber} assigned (${res.data.roomNumber}) and live waiting room updated.`,
      });
      await loadAppointments();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Check-in failed.',
        fix: 'Verify the appointment status is CONFIRMED and try again.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(appt: Appointment) {
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/appointments/${appt.id}/cancel`, {
        method: 'PATCH',
        body: { expectedVersion: appt.version, reason: 'Cancelled via scheduling desk' },
      });
      setFeedback({
        type: 'ok',
        text: `Cancelled ${appt.bookingCode}. The time slot is now open for other patients.`,
      });
      await Promise.all([loadAppointments(), loadSlots()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Cancellation failed.',
        fix: 'Refresh the list to verify the latest appointment status.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleReschedule(slot: SlotItem) {
    if (!rescheduleTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/appointments/${rescheduleTarget.id}/reschedule`, {
        method: 'PATCH',
        body: {
          expectedVersion: rescheduleTarget.version,
          slotStart: slot.slotStart,
          reason: 'Recovered to next open slot',
        },
      });
      setFeedback({
        type: 'ok',
        text: `Moved ${rescheduleTarget.bookingCode} to ${formatUtcDateTime(slot.slotStart)} and sent a confirmation alert.`,
      });
      closeReschedule();
      await Promise.all([loadAppointments(), loadSlots()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Reschedule failed.',
        fix: 'Choose another open slot and try again.',
      });
    } finally {
      setBusy(false);
    }
  }

  const recoveryList = appointments.filter((a) => a.status === 'RESCHEDULE_REQUIRED');
  const selectedDoctor = doctors.find((d) => d.id === doctorId);
  const canBook = user && ['PATIENT', 'RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role);
  const canCheckIn = user && ['RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role);
  const openSlotCount = slots.filter((s) => s.status === 'AVAILABLE').length;
  const bookingStepIndex = !doctorId || !branchId ? 0 : !selectedSlot ? 1 : 2;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
            Row-Locked Conflict-Free Desk
          </div>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-[#04392C]">Scheduling &amp; Recovery</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
            Reserve open doctor slots with database-level double-booking protection and recover override-impacted visits.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            loadAppointments();
            loadSlots();
          }}
          className="rounded-xl border border-border bg-white px-4 py-2 font-mono text-xs font-semibold text-ink transition hover:bg-[#F5F7F5]"
        >
          Sync Open Slots
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3.5 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          {feedback.type === 'ok' ? (
            <AnimatedCheckmark className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <div className="max-w-[62ch]">
            <div className="font-semibold">{feedback.text}</div>
            {feedback.fix && <div className="mt-0.5 text-xs opacity-90">{feedback.fix}</div>}
          </div>
        </div>
      )}

      {/* Emergency Recovery Queue */}
      {recoveryList.length > 0 && (
        <section className="rounded-2xl border border-crimson/35 bg-crimson-soft/75 p-5">
          <div className="flex items-center gap-2 font-display text-base font-bold text-crimson">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            <span>Emergency Reschedule Recovery ({recoveryList.length} Impacted)</span>
          </div>
          <p className="mt-1 max-w-[62ch] text-xs text-crimson/90">
            These patients were notified automatically after a doctor schedule override. Click Rebook to move each visit
            to the next available slot.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {recoveryList.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-crimson/20 bg-white p-4"
              >
                <div>
                  <div className="font-mono text-xs font-bold text-crimson">{a.bookingCode}</div>
                  <div className="text-sm font-semibold text-ink">
                    {a.patient.fullName} ({a.patient.uhid})
                  </div>
                  <div className="text-xs text-ink-muted">
                    {a.doctor.user.fullName} · {a.branch.code} · {formatUtcDateTime(a.slotStart)}
                  </div>
                  {a.override && (
                    <div className="mt-1 text-[11px] font-medium text-crimson">Cause: {a.override.reason}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => openReschedule(a)}
                  className="shrink-0 rounded-xl bg-crimson px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
                >
                  Rebook Now
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3-Step Conflict-Free Slot Booking Console */}
      {canBook && (
        <section className="overflow-hidden rounded-2xl border border-border bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-6 py-4">
            <h2 className="font-display text-lg font-bold text-ink">Book an Appointment</h2>
            <StepProgress
              steps={['Branch & Doctor', 'Choose Open Slot', 'Confirm Booking']}
              currentIndex={bookingStepIndex}
            />
          </div>

          <div className="p-6">
            <div className="grid gap-4 md:grid-cols-4">
              <div>
                <label htmlFor="book-branch" className="block text-xs font-semibold text-ink">
                  Branch
                </label>
                <select
                  id="book-branch"
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  disabled={user?.role === 'RECEPTIONIST' && Boolean(user.branchId)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2.5 text-sm outline-none focus:border-[#04392C] focus:bg-white"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="book-doctor" className="block text-xs font-semibold text-ink">
                  Doctor &amp; Specialty
                </label>
                <select
                  id="book-doctor"
                  value={doctorId}
                  onChange={(e) => setDoctorId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2.5 text-sm outline-none focus:border-[#04392C] focus:bg-white"
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.user.fullName} — {d.specialty} ({formatCents(d.consultationFeeCents)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="book-date" className="block text-xs font-semibold text-ink">
                  Appointment Date (UTC)
                </label>
                <input
                  id="book-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2.5 text-sm outline-none focus:border-[#04392C] focus:bg-white"
                />
              </div>

              {user?.role !== 'PATIENT' ? (
                <div>
                  <label htmlFor="book-patient" className="block text-xs font-semibold text-ink">
                    Patient (Unified MPI)
                  </label>
                  <select
                    id="book-patient"
                    value={patientId}
                    onChange={(e) => setPatientId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2.5 text-sm outline-none focus:border-[#04392C] focus:bg-white"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.uhid})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label htmlFor="book-reason" className="block text-xs font-semibold text-ink">
                    Visit Reason (optional)
                  </label>
                  <input
                    id="book-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g., Follow-up check"
                    className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2.5 text-sm outline-none focus:border-[#04392C] focus:bg-white"
                  />
                </div>
              )}
            </div>

            {user?.role !== 'PATIENT' && (
              <div className="mt-4">
                <label htmlFor="book-staff-reason" className="block text-xs font-semibold text-ink">
                  Visit Reason / Intake Note (optional)
                </label>
                <input
                  id="book-staff-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g., Cardiology review or post-lab follow-up"
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2.5 text-sm outline-none focus:border-[#04392C] focus:bg-white"
                />
              </div>
            )}

            <div className="mt-6">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ink">
                  Available Time Slots ({openSlotCount} open on {date})
                </span>
                <span className="font-mono text-[11px] text-ink-muted">
                  Checkmark = Selected · Green = Open · Struck = Booked / Blocked
                </span>
              </div>

              {loadingSlots ? (
                <SkeletonRows rows={2} />
              ) : slots.length === 0 ? (
                <EmptyStateGuide
                  icon={Clock}
                  title="No clinic session on this branch and date"
                  reason="This doctor practices at specific branches on their weekly schedule. Switch branch or choose another doctor to see open times."
                  actionLabel="Jump to Tomorrow"
                  onAction={() => {
                    const next = new Date(date);
                    next.setUTCDate(next.getUTCDate() + 1);
                    setDate(next.toISOString().slice(0, 10));
                  }}
                />
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
                  {slots.map((slot) => {
                    const isSelected = selectedSlot?.slotStart === slot.slotStart;
                    const disabled = slot.status !== 'AVAILABLE';
                    return (
                      <button
                        key={slot.slotStart}
                        type="button"
                        disabled={disabled}
                        aria-pressed={isSelected}
                        onClick={() => setSelectedSlot(slot)}
                        title={slot.overrideReason ?? slot.status}
                        className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2.5 py-2.5 font-mono text-xs transition ${
                          isSelected
                            ? 'border-[#04392C] bg-[#04392C] font-bold text-white shadow-sm ring-2 ring-[#04392C]/25'
                            : slot.status === 'AVAILABLE'
                            ? 'border-emerald-ok/35 bg-emerald-soft/70 font-medium text-emerald-ok hover:border-[#04392C]'
                            : slot.status === 'BLOCKED_BY_OVERRIDE'
                            ? 'cursor-not-allowed border-crimson/25 bg-crimson-soft text-crimson/70 line-through'
                            : 'cursor-not-allowed border-border bg-surface-subtle text-ink-muted/60 line-through'
                        }`}
                      >
                        {isSelected && <span aria-hidden="true">✓</span>}
                        <span>{slot.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Sticky Bottom Action Bar: Upfront Total Price + Disabled Reason + Consistent Right-Aligned Primary CTA */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border bg-surface-subtle/60 px-6 py-4">
            <div className="space-y-1">
              {selectedDoctor && (
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-ink-muted">Consultation total upfront:</span>
                  <span className="font-mono font-bold tabular-nums text-[#04392C]">
                    {formatCents(selectedDoctor.consultationFeeCents)}
                  </span>
                  {selectedSlot && (
                    <span className="font-mono text-xs text-ink-muted">
                      · {date} {selectedSlot.label} UTC
                    </span>
                  )}
                </div>
              )}
              {!selectedSlot && (
                <DisabledActionHint reason="Select any green open time slot above (or switch branch/date) to enable Confirm Booking." />
              )}
            </div>

            <button
              type="button"
              disabled={!selectedSlot || busy}
              onClick={handleBook}
              className="inline-flex items-center gap-2 rounded-xl bg-[#D94826] px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#b8381b] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <CalendarCheck2 className="h-4 w-4" aria-hidden="true" />
              <span>{busy ? 'Reserving Slot...' : 'Confirm Booking'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Appointments Register */}
      <section className="overflow-hidden rounded-2xl border border-border bg-white shadow-xs">
        <div className="border-b border-border px-6 py-4">
          <h2 className="font-display text-lg font-bold text-ink">Appointments Register ({appointments.length})</h2>
        </div>

        {loadingList ? (
          <div className="p-6">
            <SkeletonRows rows={4} />
          </div>
        ) : appointments.length === 0 ? (
          <div className="p-6">
            <EmptyStateGuide
              icon={CalendarCheck2}
              title="No appointments scheduled yet"
              reason="Booked consultations across your branch scope will appear here along with live check-in serial numbers."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-surface-subtle/60 font-mono text-[11px] uppercase text-ink-muted">
                <tr>
                  <th className="px-5 py-3">Booking</th>
                  <th className="px-5 py-3">Patient</th>
                  <th className="px-5 py-3">Doctor &amp; Branch</th>
                  <th className="px-5 py-3">Slot</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {appointments.map((a) => (
                  <tr key={a.id} className="hover:bg-surface-subtle/30">
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-[#04392C]">{a.bookingCode}</td>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-ink">{a.patient.fullName}</div>
                      <div className="font-mono text-[11px] text-ink-muted">{a.patient.uhid}</div>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-ink">{a.doctor.user.fullName}</div>
                      <div className="text-xs text-ink-muted">
                        {a.branch.name} ({a.branch.code})
                      </div>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-ink-muted">{formatUtcDateTime(a.slotStart)}</td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={a.status} />
                        {a.queueEntry && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#04392C] px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                            <Ticket className="h-3 w-3" aria-hidden="true" />#{a.queueEntry.tokenNumber}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {canCheckIn && a.status === 'CONFIRMED' && !a.queueEntry && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleCheckIn(a.id)}
                            className="rounded-lg bg-[#04392C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#065f46]"
                          >
                            Check In
                          </button>
                        )}
                        {['CONFIRMED', 'RESCHEDULE_REQUIRED'].includes(a.status) && canBook && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openReschedule(a)}
                            className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle"
                          >
                            Reschedule
                          </button>
                        )}
                        {/* Destructive action separated with explicit divider + Hold-to-Confirm */}
                        {['CONFIRMED', 'RESCHEDULE_REQUIRED'].includes(a.status) && (
                          <span className="ml-2 border-l border-border pl-2">
                            <HoldToConfirmButton
                              label="Hold to Cancel"
                              holdingLabel="Cancelling..."
                              disabled={busy}
                              onConfirm={() => handleCancel(a)}
                            />
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Reschedule Modal (preserves list scroll position on close) */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Reschedule {rescheduleTarget.bookingCode}</h3>
              <button
                type="button"
                onClick={closeReschedule}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold"
              >
                Close
              </button>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              {rescheduleTarget.patient.fullName} · {rescheduleTarget.doctor.user.fullName} ({rescheduleTarget.branch.name})
            </p>

            <div className="mt-4">
              <label htmlFor="reschedule-date" className="block text-xs font-semibold text-ink">
                New Appointment Date (UTC)
              </label>
              <input
                id="reschedule-date"
                type="date"
                value={rescheduleDate}
                onChange={(e) => setRescheduleDate(e.target.value)}
                className="mt-1.5 rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
              />
            </div>

            <div className="mt-4 grid max-h-56 grid-cols-3 gap-2 overflow-y-auto">
              {rescheduleSlots
                .filter((s) => s.status === 'AVAILABLE')
                .map((slot) => (
                  <button
                    key={slot.slotStart}
                    type="button"
                    disabled={busy}
                    onClick={() => handleReschedule(slot)}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-ok/35 bg-emerald-soft px-2.5 py-2 font-mono text-xs font-semibold text-emerald-ok hover:bg-[#04392C] hover:text-white"
                  >
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    <span>{slot.label}</span>
                  </button>
                ))}
              {rescheduleSlots.filter((s) => s.status === 'AVAILABLE').length === 0 && (
                <div className="col-span-3 py-6 text-center text-xs text-ink-muted">
                  No open slots on {rescheduleDate}. Choose a different date above.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
