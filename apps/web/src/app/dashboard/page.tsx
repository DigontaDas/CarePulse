'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Clock,
  CreditCard,
  FlaskConical,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { AnalyticsOverview, Appointment, LabOrder } from '@/lib/types';
import { StatusBadge, formatCents, formatUtcDateTime } from '@/components/StatusBadge';
import { OdometerNumber } from '@/components/CraftPrimitives';

interface MyQueueCard {
  id: string;
  tokenNumber: number;
  status: string;
  roomNumber: string | null;
  nowServingToken: number | null;
  patientsAhead: number;
  estimatedWaitMinutes: number;
  rollingAvgMinutes: number;
  branch: { code: string; name: string };
  doctor: { specialty: string; user: { fullName: string } };
  appointment: { bookingCode: string };
}

export default function DashboardHomePage() {
  const { user } = useAuth();
  const [myQueues, setMyQueues] = useState<MyQueueCard[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [labOrders, setLabOrders] = useState<LabOrder[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      if (user.role === 'PATIENT') {
        const [qRes, aRes, lRes] = await Promise.all([
          apiRequest<{ data: MyQueueCard[] }>('/queues/my-active'),
          apiRequest<{ data: Appointment[] }>('/appointments?limit=8'),
          apiRequest<{ data: LabOrder[] }>('/lab/orders'),
        ]);
        setMyQueues(qRes.data);
        setAppointments(aRes.data);
        setLabOrders(lRes.data);
      } else {
        const requests: Promise<unknown>[] = [];
        if (['SUPER_ADMIN', 'RECEPTIONIST', 'DOCTOR'].includes(user.role)) {
          requests.push(
            apiRequest<{ data: Appointment[] }>('/appointments?limit=12')
              .then((r) => setAppointments(r.data))
              .catch(() => {})
          );
        }
        if (['SUPER_ADMIN', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST'].includes(user.role)) {
          requests.push(
            apiRequest<{ data: LabOrder[] }>('/lab/orders')
              .then((r) => setLabOrders(r.data))
              .catch(() => {})
          );
        }
        if (['SUPER_ADMIN', 'FINANCE_ADMIN', 'PATHOLOGIST', 'RECEPTIONIST', 'DOCTOR'].includes(user.role)) {
          requests.push(
            apiRequest<{ data: AnalyticsOverview }>('/analytics/overview')
              .then((r) => setAnalytics(r.data))
              .catch(() => {})
          );
        }
        await Promise.all(requests);
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadData();
    const s = getSocket();
    const refresh = () => loadData();
    s.on('queue:updated', refresh);
    s.on('queue:called', refresh);
    s.on('schedule:override', refresh);
    s.on('lab:report-ready', refresh);
    s.on('lab:status-changed', refresh);
    return () => {
      s.off('queue:updated', refresh);
      s.off('queue:called', refresh);
      s.off('schedule:override', refresh);
      s.off('lab:report-ready', refresh);
      s.off('lab:status-changed', refresh);
    };
  }, [loadData]);

  if (!user) return null;

  if (user.role === 'PATIENT') {
    const approvedReports = labOrders.filter((l) => l.status === 'APPROVED');
    const needsReschedule = appointments.filter((a) => a.status === 'RESCHEDULE_REQUIRED');

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-[#04392C]">Welcome back, {user.fullName}</h1>
            <p className="mt-1 max-w-[58ch] text-sm text-ink-muted">
              Track your live consultation queue and download signed lab reports from any CarePulse branch.
            </p>
          </div>
          <Link
            href="/dashboard/appointments"
            className="inline-flex items-center gap-2 rounded-xl bg-[#D94826] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#b8381b]"
          >
            Book Appointment
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {needsReschedule.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-crimson/30 bg-crimson-soft p-5">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-crimson" />
              <div>
                <div className="font-display font-bold text-crimson">
                  Action Required: {needsReschedule.length} appointment(s) impacted by a doctor schedule change
                </div>
                <p className="mt-0.5 text-xs text-crimson/90">
                  Please choose an updated time slot right away—your booking history is preserved.
                </p>
              </div>
            </div>
            <Link
              href="/dashboard/appointments"
              className="rounded-lg bg-crimson px-3.5 py-2 text-xs font-semibold text-white"
            >
              Reschedule Now
            </Link>
          </div>
        )}

        {/* Live Personal Queue Card */}
        {myQueues.length > 0 ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {myQueues.map((q) => (
              <div
                key={q.id}
                className="overflow-hidden rounded-2xl border border-teal-deep/25 bg-teal-rail p-6 text-white shadow-md"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-teal-200">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 live-pulse" />
                    Live Queue Tracker · {q.branch.name}
                  </span>
                  <StatusBadge status={q.status} />
                </div>

                <div className="mt-5 grid grid-cols-3 gap-4 border-y border-white/10 py-4">
                  <div>
                    <div className="font-mono text-[10px] uppercase text-teal-200">Your Serial</div>
                    <OdometerNumber
                      value={q.tokenNumber}
                      prefix="#"
                      className="mt-1 font-display text-4xl font-extrabold text-amber-300"
                    />
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase text-teal-200">Now Serving</div>
                    <OdometerNumber
                      value={q.nowServingToken}
                      prefix="#"
                      className="mt-1 font-display text-4xl font-extrabold"
                    />
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase text-teal-200">Est. Wait</div>
                    <div className="mt-1 font-display text-3xl font-bold tabular-nums text-emerald-300">
                      {q.status === 'CALLED' ? 'NOW' : `~${q.estimatedWaitMinutes}m`}
                    </div>
                    <div className="font-mono text-[10px] text-teal-200">{q.patientsAhead} ahead</div>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between text-xs text-teal-100">
                  <span>
                    {q.doctor.user.fullName} · {q.doctor.specialty}
                  </span>
                  <span className="font-mono">{q.roomNumber ?? 'Room Assigned at Desk'}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-surface p-6 text-sm text-ink-muted">
            You have no active checked-in queue tokens today. Once you check in at reception, your real-time serial
            number and estimated wait time appear here automatically.
          </div>
        )}

        {/* Summary Cards */}
        <div className="grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Cross-Branch Appointments</h2>
              <Link href="/dashboard/appointments" className="text-xs font-semibold text-teal-deep hover:underline">
                View all →
              </Link>
            </div>
            <div className="mt-4 divide-y divide-border">
              {appointments.slice(0, 4).map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <div className="text-sm font-semibold text-ink">{a.doctor.user.fullName}</div>
                    <div className="font-mono text-[11px] text-ink-muted">
                      {a.branch.code} · {formatUtcDateTime(a.slotStart)}
                    </div>
                  </div>
                  <StatusBadge status={a.status} />
                </div>
              ))}
              {!loading && appointments.length === 0 && (
                <div className="py-6 text-center text-xs text-ink-muted">No appointments yet.</div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Diagnostic Reports ({approvedReports.length} Ready)</h2>
              <Link href="/dashboard/lab" className="text-xs font-semibold text-teal-deep hover:underline">
                Open Lab Portal →
              </Link>
            </div>
            <div className="mt-4 divide-y divide-border">
              {labOrders.slice(0, 4).map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <div className="text-sm font-semibold text-ink">{l.test.name}</div>
                    <div className="font-mono text-[11px] text-ink-muted">
                      {l.orderNumber} · {l.branch.name}
                    </div>
                  </div>
                  <StatusBadge status={l.status} />
                </div>
              ))}
              {!loading && labOrders.length === 0 && (
                <div className="py-6 text-center text-xs text-ink-muted">No diagnostic orders yet.</div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Staff / Executive Command Home
  const rescheduleCount = analytics?.summary.rescheduleRequiredCount ?? 0;
  const pendingReviewCount = labOrders.filter((l) => l.status === 'PENDING_REVIEW').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold text-[#04392C]">Clinical Command Center</h1>
          <p className="mt-1 max-w-[58ch] text-sm text-ink-muted">
            Live branch telemetry, real-time queue synchronization, and diagnostic workflow controls.
          </p>
        </div>
      </div>

      {rescheduleCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-crimson/30 bg-crimson-soft p-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-crimson" />
            <div className="text-sm font-semibold text-crimson">
              {rescheduleCount} appointment(s) flagged RESCHEDULE_REQUIRED from doctor overrides.
            </div>
          </div>
          <Link
            href="/dashboard/appointments"
            className="rounded-lg bg-crimson px-3.5 py-2 text-xs font-semibold text-white"
          >
            Open Recovery Queue
          </Link>
        </div>
      )}

      {analytics && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
              <span>Unified MPI Patients</span>
              <Users className="h-4 w-4 text-teal-deep" />
            </div>
            <div className="mt-3 font-display text-3xl font-bold tabular-nums">
              {analytics.summary.totalUnifiedPatients}
            </div>
            <div className="mt-1 font-mono text-[11px] text-ink-muted">Shared across all branches</div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
              <span>Live Queue Load</span>
              <Activity className="h-4 w-4 text-amber-alert" />
            </div>
            <div className="mt-3 font-display text-3xl font-bold tabular-nums">
              {analytics.summary.liveQueueWaiting} waiting
            </div>
            <div className="mt-1 font-mono text-[11px] text-ink-muted">
              {analytics.summary.liveQueueInProgress} in consult · Avg wait {analytics.summary.avgQueueWaitMinutes}m
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
              <span>Lab Approval Queue</span>
              <FlaskConical className="h-4 w-4 text-teal-deep" />
            </div>
            <div className="mt-3 font-display text-3xl font-bold tabular-nums">
              {analytics.summary.labPendingReview} pending
            </div>
            <div className="mt-1 font-mono text-[11px] text-ink-muted">
              {analytics.summary.labApproved} approved · Avg TAT {analytics.summary.avgLabTatMinutes}m
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
              <span>Net Revenue Collected</span>
              <CreditCard className="h-4 w-4 text-emerald-ok" />
            </div>
            <div className="mt-3 font-display text-3xl font-bold tabular-nums text-emerald-ok">
              {formatCents(analytics.financial.netRevenueCents)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-crimson">
              Outstanding AR: {formatCents(analytics.financial.outstandingCents)}
            </div>
          </div>
        </div>
      )}

      {/* Quick Role Jump Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <Link
          href="/dashboard/queue"
          className="rounded-2xl border border-border bg-surface p-5 transition hover:border-teal-deep hover:shadow-sm"
        >
          <Clock className="h-5 w-5 text-teal-deep" />
          <h2 className="mt-3 font-display text-lg font-bold">Live Queue Controller</h2>
          <p className="mt-1 text-xs text-ink-muted">
            Call next patient, start consultations, complete visits, and push live Socket.IO updates.
          </p>
        </Link>

        <Link
          href="/dashboard/lab"
          className="rounded-2xl border border-border bg-surface p-5 transition hover:border-teal-deep hover:shadow-sm"
        >
          <FlaskConical className="h-5 w-5 text-teal-deep" />
          <h2 className="mt-3 font-display text-lg font-bold">
            Diagnostic Lab ({pendingReviewCount} Awaiting Review)
          </h2>
          <p className="mt-1 text-xs text-ink-muted">
            Track sample barcodes, enter structured test results, and execute Four-Eyes pathologist sign-offs.
          </p>
        </Link>

        <Link
          href={user.role === 'SUPER_ADMIN' || user.role === 'FINANCE_ADMIN' ? '/dashboard/audit' : '/dashboard/appointments'}
          className="rounded-2xl border border-border bg-surface p-5 transition hover:border-teal-deep hover:shadow-sm"
        >
          {user.role === 'SUPER_ADMIN' || user.role === 'FINANCE_ADMIN' ? (
            <>
              <ShieldCheck className="h-5 w-5 text-teal-deep" />
              <h2 className="mt-3 font-display text-lg font-bold">Audit Trail & Outbox Inspector</h2>
              <p className="mt-1 text-xs text-ink-muted">
                Inspect immutable before/after JSON diffs, lock conflicts, and outbox notification deliveries.
              </p>
            </>
          ) : (
            <>
              <CalendarClock className="h-5 w-5 text-teal-deep" />
              <h2 className="mt-3 font-display text-lg font-bold">Scheduling & Emergency Recovery</h2>
              <p className="mt-1 text-xs text-ink-muted">
                Book conflict-free slots, check patients into queues, and recover override-impacted bookings.
              </p>
            </>
          )}
        </Link>
      </div>
    </div>
  );
}
