'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, Stethoscope } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import type { Doctor } from '@/lib/types';
import { formatCents, formatUtcDateTime } from '@/components/StatusBadge';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function DoctorsPage() {
  const { user, branches } = useAuth();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [overrideDoctorId, setOverrideDoctorId] = useState('');
  const [overrideBranchId, setOverrideBranchId] = useState('');
  const [overrideDate, setOverrideDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startHour, setStartHour] = useState('09:00');
  const [endHour, setEndHour] = useState('13:00');
  const [reason, setReason] = useState('Emergency surgical call-in');
  const [cascadeResult, setCascadeResult] = useState<{
    affectedCount: number;
    affectedAppointments: Array<{ bookingCode: string; patientName: string; uhid: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadDoctors = useCallback(async () => {
    const res = await apiRequest<{ data: Doctor[] }>('/doctors');
    setDoctors(res.data);
    if (!overrideDoctorId) {
      if (user?.role === 'DOCTOR' && user.doctorProfileId) {
        setOverrideDoctorId(user.doctorProfileId);
      } else if (res.data[0]) {
        setOverrideDoctorId(res.data[0].id);
      }
    }
  }, [overrideDoctorId, user]);

  useEffect(() => {
    loadDoctors().catch(() => {});
  }, [loadDoctors]);

  async function triggerOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!overrideDoctorId) return;
    setError(null);
    setCascadeResult(null);
    setBusy(true);
    try {
      const startAt = `${overrideDate}T${startHour}:00.000Z`;
      const endAt = `${overrideDate}T${endHour}:00.000Z`;
      const res = await apiRequest<{
        data: {
          override: { affectedCount: number };
          affectedAppointments: Array<{ bookingCode: string; patientName: string; uhid: string }>;
        };
      }>(`/doctors/${overrideDoctorId}/overrides`, {
        method: 'POST',
        body: {
          branchId: overrideBranchId || null,
          startAt,
          endAt,
          type: 'EMERGENCY_LEAVE',
          reason,
        },
      });
      setCascadeResult({
        affectedCount: res.data.override.affectedCount,
        affectedAppointments: res.data.affectedAppointments,
      });
      await loadDoctors();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create schedule override');
    } finally {
      setBusy(false);
    }
  }

  const canTriggerOverride = user && ['DOCTOR', 'RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role);

  return (
    <div className="space-y-6">
      <div>
        <div className="font-mono text-xs uppercase tracking-wider text-teal-deep">
          Multi-Branch Schedules & Atomic Emergency Cascades
        </div>
        <h1 className="mt-1 font-display text-3xl font-bold text-ink">Doctors & Schedule Overrides</h1>
        <p className="mt-1 text-sm text-ink-muted">
          When a doctor declares an emergency leave, affected bookings are flagged atomically and outbox notifications
          dispatch automatically without manual reception phone calls.
        </p>
      </div>

      {canTriggerOverride && (
        <section className="rounded-2xl border border-crimson/25 bg-surface p-6 shadow-sm">
          <div className="flex items-center gap-2 font-display text-lg font-bold text-crimson">
            <AlertOctagon className="h-5 w-5" />
            Declare Emergency Leave / Schedule Override
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Executes a single PostgreSQL transaction: locks the doctor profile, blocks new bookings in the window,
            transitions confirmed bookings to <code className="font-mono">RESCHEDULE_REQUIRED</code>, enqueues SMS/in-app
            outbox alerts, and broadcasts Socket.IO recovery alerts.
          </p>

          {error && (
            <div className="mt-3 rounded-lg border border-crimson/30 bg-crimson-soft px-3.5 py-2 text-xs font-semibold text-crimson">
              {error}
            </div>
          )}

          {cascadeResult && (
            <div className="mt-4 rounded-xl border border-emerald-ok/30 bg-emerald-soft p-4 text-xs text-emerald-ok">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-4 w-4" />
                Atomic Cascade Complete — {cascadeResult.affectedCount} booking(s) flagged & outbox alerts queued.
              </div>
              {cascadeResult.affectedAppointments.length > 0 && (
                <ul className="mt-2 list-disc pl-5 font-mono">
                  {cascadeResult.affectedAppointments.map((a) => (
                    <li key={a.bookingCode}>
                      {a.bookingCode} — {a.patientName} ({a.uhid})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <form onSubmit={triggerOverride} className="mt-4 grid gap-4 md:grid-cols-6">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-ink">Doctor</label>
              <select
                value={overrideDoctorId}
                onChange={(e) => setOverrideDoctorId(e.target.value)}
                disabled={user?.role === 'DOCTOR'}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.user.fullName} ({d.specialty})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Branch Scope</label>
              <select
                value={overrideBranchId}
                onChange={(e) => setOverrideBranchId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Date (UTC)</label>
              <input
                type="date"
                value={overrideDate}
                onChange={(e) => setOverrideDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Window Start</label>
              <input
                type="time"
                value={startHour}
                onChange={(e) => setStartHour(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Window End</label>
              <input
                type="time"
                value={endHour}
                onChange={(e) => setEndHour(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-ink">Emergency / Override Reason</label>
              <input
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
              />
            </div>

            <div className="flex items-end md:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-crimson px-4 py-2.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {busy ? 'Executing Cascade...' : 'Block Window & Notify Patients'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Doctor Directory Cards */}
      <div className="grid gap-5 lg:grid-cols-2">
        {doctors.map((d) => {
          // Deduplicate branch sessions summary
          const branchSummary = Array.from(
            new Map(
              d.schedules.map((s) => [
                `${s.branchId}-${s.startTime}-${s.endTime}`,
                {
                  branchName: s.branch?.name ?? s.branchId,
                  branchCode: s.branch?.code ?? '',
                  startTime: s.startTime,
                  endTime: s.endTime,
                  days: d.schedules
                    .filter((x) => x.branchId === s.branchId && x.startTime === s.startTime)
                    .map((x) => DAY_NAMES[x.dayOfWeek]),
                },
              ])
            ).values()
          );

          return (
            <div key={d.id} className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-soft text-teal-deep">
                    <Stethoscope className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-ink">{d.user.fullName}</h2>
                    <div className="text-xs font-semibold text-teal-deep">{d.specialty}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                      {d.qualifications} · Lic: {d.licenseNumber}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-sm font-bold text-ink">{formatCents(d.consultationFeeCents)}</div>
                  <div className="font-mono text-[11px] text-ink-muted">{d.avgConsultMinutes}m avg</div>
                </div>
              </div>

              {d.bio && <p className="mt-3 text-xs leading-relaxed text-ink-muted">{d.bio}</p>}

              <div className="mt-4 space-y-2 border-t border-border pt-3">
                <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  Multi-Branch Clinic Sessions
                </div>
                {branchSummary.map((s, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-canvas px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-ink">
                      {s.branchName} ({s.branchCode})
                    </span>
                    <span className="font-mono text-teal-deep">
                      {s.startTime}–{s.endTime} UTC ({s.days.length === 7 ? 'Daily' : s.days.join(', ')})
                    </span>
                  </div>
                ))}
              </div>

              {d.overrides && d.overrides.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-crimson">
                    Active Schedule Overrides
                  </div>
                  {d.overrides.map((ov) => (
                    <div
                      key={ov.id}
                      className="rounded-lg border border-crimson/20 bg-crimson-soft px-3 py-2 text-xs text-crimson"
                    >
                      <span className="font-semibold">{ov.reason}</span> · {formatUtcDateTime(ov.startAt)} →{' '}
                      {formatUtcDateTime(ov.endAt)} ({ov.affectedCount} affected)
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
