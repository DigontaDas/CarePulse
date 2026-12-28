'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertOctagon, Stethoscope } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import type { Doctor } from '@/lib/types';
import { formatCents, formatUtcDateTime } from '@/components/StatusBadge';
import {
  AnimatedCheckmark,
  DisabledActionHint,
  FieldError,
  HoldToConfirmButton,
} from '@/components/CraftPrimitives';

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

  const invalidWindow = endHour <= startHour;
  const invalidReason = reason.trim().length < 3;
  const overrideDisabled = !overrideDoctorId || invalidWindow || invalidReason;

  async function triggerOverride() {
    if (overrideDisabled) return;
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
      setError(err instanceof ApiError ? err.message : 'Unable to save schedule override.');
    } finally {
      setBusy(false);
    }
  }

  const canTriggerOverride = user && ['DOCTOR', 'RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-extrabold text-[#04392C]">Doctors &amp; Schedule Overrides</h1>
        <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
          View multi-branch clinic schedules or declare an emergency leave that flags impacted bookings and notifies
          patients automatically.
        </p>
      </div>

      {canTriggerOverride && (
        <section className="rounded-2xl border border-crimson/25 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2 font-display text-lg font-bold text-crimson">
            <AlertOctagon className="h-5 w-5" aria-hidden="true" />
            <span>Declare Emergency Leave Override</span>
          </div>
          <p className="mt-1 max-w-[62ch] text-xs text-ink-muted">
            Blocks new bookings during the selected time window, moves overlapping visits to{' '}
            <code className="font-mono">RESCHEDULE_REQUIRED</code>, and queues SMS/in-app alerts in one transaction.
          </p>

          {error && (
            <FieldError message={error} fix="Check the time window and permissions, then hold to confirm again." />
          )}

          {cascadeResult && (
            <div className="mt-4 rounded-xl border border-emerald-ok/30 bg-emerald-soft p-4 text-xs text-emerald-ok">
              <div className="flex items-center gap-2 font-bold">
                <AnimatedCheckmark />
                <span>
                  Override saved — {cascadeResult.affectedCount} booking(s) flagged and patient alerts queued.
                </span>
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

          <div className="mt-4 grid gap-4 md:grid-cols-6">
            <div className="md:col-span-2">
              <label htmlFor="ov-doc" className="block text-xs font-semibold text-ink">
                Doctor
              </label>
              <select
                id="ov-doc"
                value={overrideDoctorId}
                onChange={(e) => setOverrideDoctorId(e.target.value)}
                disabled={user?.role === 'DOCTOR'}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.user.fullName} ({d.specialty})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ov-branch" className="block text-xs font-semibold text-ink">
                Branch Scope
              </label>
              <select
                id="ov-branch"
                value={overrideBranchId}
                onChange={(e) => setOverrideBranchId(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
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
              <label htmlFor="ov-date" className="block text-xs font-semibold text-ink">
                Date (UTC)
              </label>
              <input
                id="ov-date"
                type="date"
                value={overrideDate}
                onChange={(e) => setOverrideDate(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="ov-start" className="block text-xs font-semibold text-ink">
                Start Time
              </label>
              <input
                id="ov-start"
                type="time"
                value={startHour}
                onChange={(e) => setStartHour(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="ov-end" className="block text-xs font-semibold text-ink">
                End Time
              </label>
              <input
                id="ov-end"
                type="time"
                value={endHour}
                onChange={(e) => setEndHour(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
              />
            </div>

            <div className="md:col-span-6">
              <label htmlFor="ov-reason" className="block text-xs font-semibold text-ink">
                Emergency / Schedule Change Reason (sent to affected patients)
              </label>
              <input
                id="ov-reason"
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
              />
              {invalidWindow && (
                <FieldError
                  message="End time must be later than start time."
                  fix="Adjust End Time to be after Start Time before confirming."
                />
              )}
              {invalidReason && (
                <FieldError
                  message="A brief reason is required."
                  fix="Enter at least 3 characters so affected patients know why their slot moved."
                />
              )}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <div>
              {overrideDisabled && (
                <DisabledActionHint reason="Set a valid time range (End > Start) and a 3+ character reason to unlock override." />
              )}
            </div>
            <HoldToConfirmButton
              label="Hold to Block Window & Alert Patients"
              holdingLabel="Executing Cascade..."
              disabled={busy || overrideDisabled}
              onConfirm={triggerOverride}
            />
          </div>
        </section>
      )}

      {/* Doctor Directory Cards */}
      <div className="grid gap-5 lg:grid-cols-2">
        {doctors.map((d) => {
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
            <div key={d.id} className="rounded-2xl border border-border bg-white p-6 shadow-xs">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-soft text-[#04392C]">
                    <Stethoscope className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-ink">{d.user.fullName}</h2>
                    <div className="text-xs font-semibold text-[#04392C]">{d.specialty}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                      {d.qualifications} · {d.licenseNumber}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-sm font-bold text-ink">{formatCents(d.consultationFeeCents)}</div>
                  <div className="font-mono text-[11px] text-ink-muted">{d.avgConsultMinutes}m avg</div>
                </div>
              </div>

              {d.bio && <p className="mt-3 max-w-[56ch] text-xs leading-relaxed text-ink-muted">{d.bio}</p>}

              <div className="mt-4 space-y-2 border-t border-border pt-3">
                <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">Clinic Sessions</div>
                {branchSummary.map((s, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-subtle/60 px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-ink">
                      {s.branchName} ({s.branchCode})
                    </span>
                    <span className="font-mono text-[#04392C]">
                      {s.startTime}–{s.endTime} UTC ({s.days.length === 7 ? 'Daily' : s.days.join(', ')})
                    </span>
                  </div>
                ))}
              </div>

              {d.overrides && d.overrides.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-crimson">Active Overrides</div>
                  {d.overrides.map((ov) => (
                    <div
                      key={ov.id}
                      className="rounded-xl border border-crimson/20 bg-crimson-soft px-3 py-2 text-xs text-crimson"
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
