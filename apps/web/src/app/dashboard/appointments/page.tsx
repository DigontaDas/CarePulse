'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarCheck2, CheckCircle2, Clock, RefreshCw, Ticket, XCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest, createIdempotencyKey } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { Appointment, Doctor, PatientRecord, SlotItem } from '@/lib/types';
import { StatusBadge, formatCents, formatUtcDateTime } from '@/components/StatusBadge';

export default function AppointmentsPage() {
  const { user, branches } = useAuth();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);

  // Booking controls
  const [branchId, setBranchId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [patientId, setPatientId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [reason, setReason] = useState('');
  const [loadingSlots, setLoadingSlots] = useState(false);

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [rescheduleSlots, setRescheduleSlots] = useState<SlotItem[]>([]);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAppointments = useCallback(async () => {
    const res = await apiRequest<{ data: Appointment[] }>('/appointments?limit=80');
    setAppointments(res.data);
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
    setSelectedSlot(null);
    try {
      const res = await apiRequest<{ data: { slots: SlotItem[] } }>(
        `/doctors/${doctorId}/slots?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`
      );
      setSlots(res.data.slots);
    } catch {
      setSlots([]);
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

  // Load slots for reschedule modal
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
        text: `Confirmed ${res.data.bookingCode} & auto-generated invoice ${res.meta.invoiceNumber}. Slot locked atomically.`,
      });
      setReason('');
      setSelectedSlot(null);
      await Promise.all([loadAppointments(), loadSlots()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? `[${err.code}] ${err.message}` : 'Booking failed',
      });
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
        text: `Checked in! Issued concurrency-safe Serial #${res.data.tokenNumber} (${res.data.roomNumber}) and broadcasted to Live Queue.`,
      });
      await loadAppointments();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Check-in failed' });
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
        text: `Appointment ${appt.bookingCode} cancelled and time slot released immediately.`,
      });
      await Promise.all([loadAppointments(), loadSlots()]);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Cancel failed' });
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
          reason: 'Recovered to next available slot',
        },
      });
      setFeedback({
        type: 'ok',
        text: `Rescheduled ${rescheduleTarget.bookingCode} to ${formatUtcDateTime(slot.slotStart)} & notified patient.`,
      });
      setRescheduleTarget(null);
      await Promise.all([loadAppointments(), loadSlots()]);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Reschedule failed' });
    } finally {
      setBusy(false);
    }
  }

  const recoveryList = appointments.filter((a) => a.status === 'RESCHEDULE_REQUIRED');
  const selectedDoctor = doctors.find((d) => d.id === doctorId);
  const canBook = user && ['PATIENT', 'RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role);
  const canCheckIn = user && ['RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-xs uppercase tracking-wider text-teal-deep">
            Pillar 01 · Row-Locked Partial Unique Slot Engine
          </div>
          <h1 className="mt-1 font-display text-3xl font-bold text-ink">Scheduling & Emergency Recovery</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Zero double-booking enforced at both PostgreSQL index and transaction layers with automatic invoice creation.
          </p>
        </div>
        <button
          onClick={() => {
            loadAppointments();
            loadSlots();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Sync Slots
        </button>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Emergency Recovery Queue */}
      {recoveryList.length > 0 && (
        <section className="rounded-2xl border border-crimson/35 bg-crimson-soft/70 p-5">
          <div className="flex items-center gap-2 font-display text-base font-bold text-crimson">
            <AlertTriangle className="h-5 w-5" />
            Emergency Reschedule Recovery Queue ({recoveryList.length} Impacted)
          </div>
          <p className="mt-1 text-xs text-crimson/90">
            These appointments were automatically flagged by a doctor schedule override. Patients have already received
            outbox alerts; click Rebook to move them to the next open slot.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {recoveryList.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-crimson/20 bg-surface p-4"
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
                    <div className="mt-1 text-[11px] font-medium text-crimson">Reason: {a.override.reason}</div>
                  )}
                </div>
                <button
                  onClick={() => setRescheduleTarget(a)}
                  className="shrink-0 rounded-lg bg-crimson px-3 py-2 text-xs font-semibold text-white hover:opacity-90"
                >
                  One-Click Rebook
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Conflict-Free Slot Booking Console */}
      {canBook && (
        <section className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-ink">Book Conflict-Free Appointment</h2>
            {selectedDoctor && (
              <span className="rounded-md bg-teal-soft px-2.5 py-1 font-mono text-xs font-semibold text-teal-deep">
                Consultation Fee: {formatCents(selectedDoctor.consultationFeeCents)} · {selectedDoctor.avgConsultMinutes}m slots
              </span>
            )}
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold text-ink">Branch</label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                disabled={user?.role === 'RECEPTIONIST' && Boolean(user.branchId)}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Doctor</label>
              <select
                value={doctorId}
                onChange={(e) => setDoctorId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep"
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.user.fullName} — {d.specialty}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Date (UTC)</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep"
              />
            </div>

            {user?.role !== 'PATIENT' ? (
              <div>
                <label className="block text-xs font-semibold text-ink">Unified MPI Patient</label>
                <select
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep"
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
                <label className="block text-xs font-semibold text-ink">Visit Reason</label>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g., Follow-up consultation"
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep"
                />
              </div>
            )}
          </div>

          {user?.role !== 'PATIENT' && (
            <div className="mt-3">
              <label className="block text-xs font-semibold text-ink">Reason / Clinical Note (optional)</label>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Cardiology review or post-lab follow-up"
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep"
              />
            </div>
          )}

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-ink">Available Time Slots</span>
              <span className="font-mono text-[11px] text-ink-muted">
                Green = Open · Gray = Booked · Red = Override Blocked
              </span>
            </div>

            {loadingSlots ? (
              <div className="py-6 text-center text-xs text-ink-muted">Calculating live slot availability...</div>
            ) : slots.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-ink-muted">
                This doctor does not have a scheduled session at the selected branch on {date}. Try another branch or
                doctor.
              </div>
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
                      onClick={() => setSelectedSlot(slot)}
                      title={slot.overrideReason ?? slot.status}
                      className={`rounded-lg border px-2.5 py-2 font-mono text-xs transition ${
                        isSelected
                          ? 'border-teal-deep bg-teal-deep text-white shadow-sm'
                          : slot.status === 'AVAILABLE'
                          ? 'border-emerald-ok/30 bg-emerald-soft/60 text-emerald-ok hover:border-teal-deep'
                          : slot.status === 'BLOCKED_BY_OVERRIDE'
                          ? 'cursor-not-allowed border-crimson/25 bg-crimson-soft text-crimson/70 line-through'
                          : 'cursor-not-allowed border-border bg-surface-subtle text-ink-muted/60 line-through'
                      }`}
                    >
                      {slot.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-border pt-4">
            <div className="text-xs text-ink-muted">
              {selectedSlot ? (
                <span className="font-semibold text-teal-deep">
                  Selected: {date} · {selectedSlot.label} UTC ({selectedSlot.roomNumber ?? 'Room assigned'})
                </span>
              ) : (
                'Select an open green time slot above to reserve atomically.'
              )}
            </div>
            <button
              disabled={!selectedSlot || busy}
              onClick={handleBook}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-deep px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-bright disabled:opacity-50"
            >
              <CalendarCheck2 className="h-4 w-4" />
              {busy ? 'Reserving...' : 'Confirm Booking'}
            </button>
          </div>
        </section>
      )}

      {/* Appointments Register */}
      <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
        <div className="border-b border-border px-6 py-4">
          <h2 className="font-display text-lg font-bold text-ink">Appointments Register ({appointments.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-canvas font-mono text-[11px] uppercase text-ink-muted">
              <tr>
                <th className="px-5 py-3">Booking</th>
                <th className="px-5 py-3">Patient (MPI)</th>
                <th className="px-5 py-3">Doctor & Branch</th>
                <th className="px-5 py-3">Slot</th>
                <th className="px-5 py-3">Status / Queue</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {appointments.map((a) => (
                <tr key={a.id} className="hover:bg-canvas/60">
                  <td className="px-5 py-3.5 font-mono text-xs font-semibold text-teal-deep">{a.bookingCode}</td>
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
                        <span className="inline-flex items-center gap-1 rounded bg-teal-rail px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                          <Ticket className="h-3 w-3" />#{a.queueEntry.tokenNumber}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-2">
                      {canCheckIn && a.status === 'CONFIRMED' && !a.queueEntry && (
                        <button
                          disabled={busy}
                          onClick={() => handleCheckIn(a.id)}
                          className="rounded-lg bg-teal-deep px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-bright"
                        >
                          Check In
                        </button>
                      )}
                      {['CONFIRMED', 'RESCHEDULE_REQUIRED'].includes(a.status) && canBook && (
                        <button
                          disabled={busy}
                          onClick={() => setRescheduleTarget(a)}
                          className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle"
                        >
                          Reschedule
                        </button>
                      )}
                      {['CONFIRMED', 'RESCHEDULE_REQUIRED'].includes(a.status) && (
                        <button
                          disabled={busy}
                          onClick={() => handleCancel(a)}
                          className="rounded-lg border border-crimson/30 px-2.5 py-1.5 text-xs font-semibold text-crimson hover:bg-crimson-soft"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {appointments.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-xs text-ink-muted">
                    No appointments found for your scope.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Reschedule {rescheduleTarget.bookingCode}</h3>
              <button
                onClick={() => setRescheduleTarget(null)}
                className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              {rescheduleTarget.patient.fullName} · {rescheduleTarget.doctor.user.fullName} ({rescheduleTarget.branch.name})
            </p>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-ink">Select New Date (UTC)</label>
              <input
                type="date"
                value={rescheduleDate}
                onChange={(e) => setRescheduleDate(e.target.value)}
                className="mt-1 rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
              />
            </div>

            <div className="mt-4 grid max-h-56 grid-cols-3 gap-2 overflow-y-auto">
              {rescheduleSlots
                .filter((s) => s.status === 'AVAILABLE')
                .map((slot) => (
                  <button
                    key={slot.slotStart}
                    disabled={busy}
                    onClick={() => handleReschedule(slot)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-ok/30 bg-emerald-soft px-2.5 py-2 font-mono text-xs font-semibold text-emerald-ok hover:bg-teal-deep hover:text-white"
                  >
                    <Clock className="h-3 w-3" />
                    {slot.label}
                  </button>
                ))}
              {rescheduleSlots.filter((s) => s.status === 'AVAILABLE').length === 0 && (
                <div className="col-span-3 py-6 text-center text-xs text-ink-muted">
                  No open slots on this date. Pick another date.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
