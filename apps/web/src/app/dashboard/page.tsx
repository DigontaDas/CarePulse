'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { AnalyticsOverview, Appointment, Invoice, LabOrder, LiveQueueGroup } from '@/lib/types';
import { StatusBadge, formatCents, formatUtcDateTime } from '@/components/StatusBadge';
import {
  AnimatedCheckmark,
  AvatarFanOut,
  DepthCarousel,
  OdometerNumber,
  ProgressActionButton,
  SkeletonRows,
  SlidingTabs,
  TextDecode,
} from '@/components/CraftPrimitives';

const ON_DUTY_CLINICIANS = [
  { initials: 'AT', name: 'Dr. Aris Thorne', role: 'Cardiology · DTN/NSD', accentBg: 'bg-[#312E81]' },
  { initials: 'AP', name: 'Dr. Ananya Patel', role: 'Internal Medicine · DTN/WGT', accentBg: 'bg-[#0E7490]' },
  { initials: 'MC', name: 'Dr. Marcus Chen', role: 'Endocrinology · NSD/DTN', accentBg: 'bg-[#C2410C]' },
  { initials: 'CS', name: 'Dr. Clara Santos', role: 'Pediatrics · WGT/NSD', accentBg: 'bg-[#0F766E]' },
  { initials: 'HL', name: 'Dr. Henrik Lindholm', role: 'Lead Pathologist · DTN', accentBg: 'bg-[#1E293B]' },
];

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

type WorkbenchTab = 'queue' | 'schedule' | 'lab' | 'billing';

const LAB_STAGE_PERCENT: Record<string, number> = {
  ORDERED: 20,
  SAMPLE_COLLECTED: 40,
  PROCESSING: 65,
  REVISION_REQUIRED: 55,
  PENDING_REVIEW: 85,
  APPROVED: 100,
};

function queueProgressPercent(status: string, patientsAhead: number): number {
  if (status === 'IN_CONSULTATION' || status === 'COMPLETED') return 100;
  if (status === 'CALLED') return 88;
  return Math.max(18, Math.min(76, 76 - patientsAhead * 14));
}

export default function DashboardHomePage() {
  const { user, branches } = useAuth();
  const [branchFilter, setBranchFilter] = useState('');
  const [myQueues, setMyQueues] = useState<MyQueueCard[]>([]);
  const [liveQueues, setLiveQueues] = useState<LiveQueueGroup[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [labOrders, setLabOrders] = useState<LabOrder[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [patientTab, setPatientTab] = useState<'visits' | 'reports'>('visits');
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('queue');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  const availableTabs = useMemo<Array<{ id: WorkbenchTab; label: string; count: number }>>(() => {
    if (!user || user.role === 'PATIENT') return [];
    const tabs: Array<{ id: WorkbenchTab; label: string; count: number }> = [];
    if (['SUPER_ADMIN', 'RECEPTIONIST', 'DOCTOR'].includes(user.role)) {
      const liveWaiting = liveQueues.reduce(
        (acc, g) => acc + g.entries.filter((e) => ['WAITING', 'CALLED', 'IN_CONSULTATION'].includes(e.status)).length,
        0
      );
      tabs.push({ id: 'queue', label: 'Live Queue Pulse', count: liveWaiting });
      tabs.push({ id: 'schedule', label: 'Upcoming Schedule', count: appointments.length });
    }
    if (['SUPER_ADMIN', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST'].includes(user.role)) {
      tabs.push({ id: 'lab', label: 'Diagnostic Pipeline', count: labOrders.length });
    }
    if (['SUPER_ADMIN', 'FINANCE_ADMIN'].includes(user.role)) {
      tabs.push({ id: 'billing', label: 'Recent Ledger', count: invoices.length });
    }
    return tabs;
  }, [user, liveQueues, appointments.length, labOrders.length, invoices.length]);

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === activeTab)) {
      setActiveTab(availableTabs[0].id);
    }
  }, [availableTabs, activeTab]);

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      if (user.role === 'PATIENT') {
        const [qRes, aRes, lRes] = await Promise.all([
          apiRequest<{ data: MyQueueCard[] }>('/queues/my-active'),
          apiRequest<{ data: Appointment[] }>('/appointments?limit=12'),
          apiRequest<{ data: LabOrder[] }>('/lab/orders'),
        ]);
        setMyQueues(qRes.data);
        setAppointments(aRes.data);
        setLabOrders(lRes.data);
      } else {
        const bqs = branchFilter ? `branchId=${encodeURIComponent(branchFilter)}` : '';
        const requests: Promise<unknown>[] = [];

        if (['SUPER_ADMIN', 'RECEPTIONIST', 'DOCTOR'].includes(user.role)) {
          const qParams = new URLSearchParams();
          if (branchFilter) qParams.set('branchId', branchFilter);
          else if (user.branchId) qParams.set('branchId', user.branchId);
          if (user.role === 'DOCTOR' && user.doctorProfileId) qParams.set('doctorId', user.doctorProfileId);
          const qStr = qParams.toString() ? `?${qParams.toString()}` : '';

          requests.push(
            apiRequest<{ data: LiveQueueGroup[] }>(`/queues/live${qStr}`)
              .then((r) => setLiveQueues(r.data))
              .catch(() => {})
          );
          requests.push(
            apiRequest<{ data: Appointment[] }>(`/appointments?limit=14${bqs ? `&${bqs}` : ''}`)
              .then((r) => setAppointments(r.data))
              .catch(() => {})
          );
        }

        if (['SUPER_ADMIN', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST'].includes(user.role)) {
          requests.push(
            apiRequest<{ data: LabOrder[] }>(`/lab/orders${bqs ? `?${bqs}` : ''}`)
              .then((r) => setLabOrders(r.data))
              .catch(() => {})
          );
        }

        if (['SUPER_ADMIN', 'FINANCE_ADMIN'].includes(user.role)) {
          requests.push(
            apiRequest<{ data: Invoice[] }>(`/billing/invoices${bqs ? `?${bqs}` : ''}`)
              .then((r) => setInvoices(r.data.slice(0, 10)))
              .catch(() => {})
          );
        }

        if (['SUPER_ADMIN', 'FINANCE_ADMIN', 'PATHOLOGIST', 'RECEPTIONIST', 'DOCTOR'].includes(user.role)) {
          requests.push(
            apiRequest<{ data: AnalyticsOverview }>(`/analytics/overview${bqs ? `?${bqs}` : ''}`)
              .then((r) => setAnalytics(r.data))
              .catch(() => {})
          );
        }

        await Promise.all(requests);
      }
      setLastSyncedAt(new Date().toISOString().slice(11, 19) + ' UTC');
    } finally {
      setLoading(false);
    }
  }, [user, branchFilter]);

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

  async function quickQueueTransition(entryId: string, nextStatus: 'CALLED' | 'IN_CONSULTATION') {
    setActionBusyId(entryId);
    setActionNotice(null);
    try {
      await apiRequest(`/queues/${entryId}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setActionNotice({
        type: 'ok',
        text:
          nextStatus === 'CALLED'
            ? 'Patient called — waiting room TV and mobile tracker updated in real time.'
            : 'Consultation started — rolling ETA recalculated for waiting patients.',
      });
      await loadData();
    } catch (err) {
      setActionNotice({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to update queue status.',
      });
    } finally {
      setActionBusyId(null);
    }
  }

  async function quickCheckIn(apptId: string) {
    setActionBusyId(apptId);
    setActionNotice(null);
    try {
      const res = await apiRequest<{ data: { tokenNumber: number; roomNumber: string } }>(
        `/appointments/${apptId}/check-in`,
        { method: 'POST' }
      );
      setActionNotice({
        type: 'ok',
        text: `Checked in — Serial #${res.data.tokenNumber} issued for ${res.data.roomNumber}.`,
      });
      await loadData();
    } catch (err) {
      setActionNotice({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to check in appointment.',
      });
    } finally {
      setActionBusyId(null);
    }
  }

  if (!user) return null;

  // =========================================================================
  // PATIENT EXPERIENCE — Typography-first Care Journey & Live Queue Tracker
  // =========================================================================
  if (user.role === 'PATIENT') {
    const approvedReports = labOrders.filter((l) => l.status === 'APPROVED');
    const inFlightReports = labOrders.filter((l) => l.status !== 'APPROVED');
    const needsReschedule = appointments.filter((a) => a.status === 'RESCHEDULE_REQUIRED');
    const confirmedVisits = appointments.filter((a) => a.status === 'CONFIRMED');

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
          <div>
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
              Unified Patient Portal · All Branches
            </div>
            <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-[#04392C]">
              Welcome back, {user.fullName}
            </h1>
            <p className="mt-1 max-w-[58ch] text-sm text-ink-muted">
              Watch your consultation serial move in real time and download pathologist-signed lab reports from any
              CarePulse branch.
            </p>
          </div>
          <Link
            href="/dashboard/appointments"
            className="inline-flex items-center gap-2 rounded-xl bg-[#D94826] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#b8381b]"
          >
            <span>Book New Appointment</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        {needsReschedule.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-crimson/25 border-l-4 border-l-crimson bg-white px-5 py-4 shadow-2xs">
            <div>
              <div className="font-display text-sm font-bold text-crimson">
                Action Required · {needsReschedule.length} appointment(s) impacted by a schedule change
              </div>
              <p className="mt-0.5 text-xs text-ink-muted">
                Choose a new slot immediately — your existing booking record and branch chart are preserved.
              </p>
            </div>
            <Link
              href="/dashboard/appointments"
              className="rounded-lg bg-crimson px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
            >
              Reschedule Now
            </Link>
          </div>
        )}

        {/* Asymmetric Patient Telemetry Strip */}
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            {myQueues.length > 0 ? (
              <div className="space-y-4">
                {myQueues.map((q) => {
                  const pct = queueProgressPercent(q.status, q.patientsAhead);
                  return (
                    <div
                      key={q.id}
                      className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0B1320] p-6 text-white shadow-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-sky-300">
                          <span className={`h-2 w-2 rounded-full ${q.status === 'CALLED' ? 'bg-[#E5482B] call-beacon' : 'bg-sky-400 live-pulse'}`} />
                          Live Queue · {q.branch.name} ({q.branch.code})
                        </span>
                        <StatusBadge status={q.status} />
                      </div>

                      <div className="mt-5 grid grid-cols-3 gap-4 border-y border-white/10 py-4">
                        <div>
                          <div className="font-mono text-[10px] uppercase tracking-wider text-emerald-200/75">
                            Your Serial
                          </div>
                          <OdometerNumber
                            value={q.tokenNumber}
                            prefix="#"
                            className="mt-1 font-display text-4xl font-extrabold text-amber-300"
                          />
                        </div>
                        <div>
                          <div className="font-mono text-[10px] uppercase tracking-wider text-emerald-200/75">
                            Now Serving
                          </div>
                          <OdometerNumber
                            value={q.nowServingToken}
                            prefix="#"
                            className="mt-1 font-display text-4xl font-extrabold text-white"
                          />
                        </div>
                        <div>
                          <div className="font-mono text-[10px] uppercase tracking-wider text-emerald-200/75">
                            Estimated Wait
                          </div>
                          <div className="mt-1 font-display text-3xl font-extrabold tabular-nums text-emerald-300">
                            {q.status === 'CALLED' ? 'NOW' : `~${q.estimatedWaitMinutes}m`}
                          </div>
                          <div className="font-mono text-[10px] text-emerald-200/80">
                            {q.patientsAhead} ahead · {q.rollingAvgMinutes}m pace
                          </div>
                        </div>
                      </div>

                      {/* Dynamic Queue Progress Track */}
                      <div className="mt-4">
                        <div className="flex items-center justify-between font-mono text-[10px] uppercase text-emerald-200/75">
                          <span>Queue Progress</span>
                          <span>{pct}%</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/12">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-700"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-100/90">
                        <span>
                          {q.doctor.user.fullName} · {q.doctor.specialty}
                        </span>
                        <span className="font-mono text-cyan-200">{q.roomNumber ?? 'Room assigned at desk'}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex h-full flex-col justify-between rounded-2xl border border-border bg-white p-6">
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-muted">
                    Live Waiting Room
                  </div>
                  <h2 className="mt-1 font-display text-xl font-bold text-ink">No active queue serial today</h2>
                  <p className="mt-2 max-w-[48ch] text-sm leading-relaxed text-ink-muted">
                    Once reception checks you in for an appointment, your real-time serial number, room assignment, and
                    rolling wait estimate stream here automatically.
                  </p>
                </div>
                <div className="mt-5 border-t border-border pt-4">
                  <Link href="/queue-board" target="_blank" className="text-xs font-semibold text-[#04392C] hover:underline">
                    Preview live waiting-room TV board →
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Right Personal Summary Ledger */}
          <div className="flex flex-col justify-between divide-y divide-border rounded-2xl border border-border bg-white lg:col-span-5">
            <div className="flex items-center justify-between px-6 py-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">Confirmed Visits</div>
                <div className="mt-0.5 text-xs text-ink-muted">Across Downtown, Northside &amp; Westgate</div>
              </div>
              <OdometerNumber value={confirmedVisits.length} className="font-display text-3xl font-extrabold text-[#04392C]" />
            </div>
            <div className="flex items-center justify-between px-6 py-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">Signed Lab Reports</div>
                <div className="mt-0.5 text-xs text-ink-muted">Pathologist-approved &amp; ready to print</div>
              </div>
              <OdometerNumber value={approvedReports.length} className="font-display text-3xl font-extrabold text-emerald-ok" />
            </div>
            <div className="flex items-center justify-between px-6 py-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">Samples In Progress</div>
                <div className="mt-0.5 text-xs text-ink-muted">Tracked from barcode to clinical review</div>
              </div>
              <OdometerNumber value={inFlightReports.length} className="font-display text-3xl font-extrabold text-[#0e7490]" />
            </div>
          </div>
        </div>

        {/* Interactive Patient Records Workbench */}
        <section className="rounded-2xl border border-border bg-white p-6 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
            <SlidingTabs
              options={[
                { id: 'visits', label: 'Cross-Branch Visits', count: appointments.length },
                { id: 'reports', label: 'Diagnostic Reports', count: labOrders.length },
              ]}
              value={patientTab}
              onChange={(v) => setPatientTab(v as 'visits' | 'reports')}
              ariaLabel="Switch patient care records view"
            />
            <Link
              href={patientTab === 'visits' ? '/dashboard/appointments' : '/dashboard/lab'}
              className="text-xs font-semibold text-[#04392C] hover:underline"
            >
              {patientTab === 'visits' ? 'Manage all appointments →' : 'Open full lab portal →'}
            </Link>
          </div>

          <div className="mt-4">
            {loading ? (
              <SkeletonRows rows={3} />
            ) : patientTab === 'visits' ? (
              appointments.length === 0 ? (
                <div className="py-10 text-center text-sm text-ink-muted">No appointments booked yet.</div>
              ) : (
                <div className="divide-y divide-border">
                  {appointments.slice(0, 6).map((a) => (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#04392C]">{a.bookingCode}</span>
                          <span className="rounded bg-[#F5F7F5] px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                            {a.branch.code}
                          </span>
                        </div>
                        <div className="mt-0.5 text-sm font-semibold text-ink">
                          {a.doctor.user.fullName}{' '}
                          <span className="font-normal text-ink-muted">· {a.doctor.specialty}</span>
                        </div>
                        <div className="font-mono text-[11px] text-ink-muted">{formatUtcDateTime(a.slotStart)}</div>
                      </div>
                      <StatusBadge status={a.status} />
                    </div>
                  ))}
                </div>
              )
            ) : labOrders.length === 0 ? (
              <div className="py-10 text-center text-sm text-ink-muted">No diagnostic orders yet.</div>
            ) : (
              <div className="divide-y divide-border">
                {labOrders.slice(0, 6).map((l) => {
                  const pct = LAB_STAGE_PERCENT[l.status] ?? 20;
                  return (
                    <div key={l.id} className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#04392C]">{l.orderNumber}</span>
                          <StatusBadge status={l.status} />
                          <span className="font-mono text-[11px] text-ink-muted">{l.branch.name}</span>
                        </div>
                        <div className="mt-1 text-sm font-semibold text-ink">{l.test.name}</div>
                        <div className="mt-2 max-w-xs">
                          <div className="h-1 overflow-hidden rounded-full bg-border">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                l.status === 'APPROVED' ? 'bg-emerald-ok' : 'bg-[#0e7490]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </div>
                      <Link
                        href="/dashboard/lab"
                        className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                          l.status === 'APPROVED'
                            ? 'bg-[#04392C] text-white hover:bg-[#065f46]'
                            : 'border border-border text-ink hover:bg-[#F5F7F5]'
                        }`}
                      >
                        {l.status === 'APPROVED' ? 'View / Print Report' : 'Track Sample'}
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // STAFF & EXECUTIVE COMMAND CENTER — Zero Icon Clutter, High-Signal Dynamic UI
  // =========================================================================
  const rescheduleCount = analytics?.summary.rescheduleRequiredCount ?? 0;
  const totalBilled = analytics?.financial.netBilledCents ?? 0;
  const netRevenue = analytics?.financial.netRevenueCents ?? 0;
  const outstandingAr = analytics?.financial.outstandingCents ?? 0;
  const collectionRate = totalBilled > 0 ? Math.min(100, Math.round((netRevenue / totalBilled) * 100)) : 0;

  const isFinancialHero = ['SUPER_ADMIN', 'FINANCE_ADMIN', 'RECEPTIONIST'].includes(user.role);
  const labTotal = analytics?.summary.labTotalOrders ?? labOrders.length;
  const labApproved = analytics?.summary.labApproved ?? labOrders.filter((l) => l.status === 'APPROVED').length;
  const labPending = analytics?.summary.labPendingReview ?? labOrders.filter((l) => l.status === 'PENDING_REVIEW').length;
  const labCompletionRate = labTotal > 0 ? Math.round((labApproved / labTotal) * 100) : 0;

  const canControlQueue = ['SUPER_ADMIN', 'RECEPTIONIST', 'DOCTOR'].includes(user.role);
  const canCheckIn = ['SUPER_ADMIN', 'RECEPTIONIST'].includes(user.role);

  const branchTabOptions = [
    { id: '', label: 'All Branches' },
    ...branches.map((b) => ({ id: b.id, label: `${b.code} · ${b.name.split(' ')[0]}` })),
  ];

  const maxBranchRev = Math.max(
    1,
    ...(analytics?.branchBreakdown.map((b) => Math.max(b.netRevenueCents, b.outstandingCents)) ?? [1])
  );

  return (
    <div className="space-y-6">
      {/* Executive Header + Interactive Branch Scope Switcher + Clinical Team Avatar Fan-Out */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
              <TextDecode text={`${user.role.replace(/_/g, ' ')} · LIVE OPERATIONS`} />
            </span>
          </div>
          <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-ink">
            Clinical Command Center
          </h1>
          <div className="mt-2.5 flex flex-wrap items-center gap-4">
            <AvatarFanOut items={ON_DUTY_CLINICIANS} caption="5 specialists & lead pathologist on roster" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {user.role === 'SUPER_ADMIN' && branches.length > 0 && (
            <SlidingTabs
              options={branchTabOptions}
              value={branchFilter}
              onChange={setBranchFilter}
              ariaLabel="Filter command center by branch"
            />
          )}
          <button
            type="button"
            onClick={() => loadData()}
            className="rounded-xl border border-border bg-white px-3.5 py-2 font-mono text-[11px] font-semibold text-ink transition hover:border-slate-400 hover:bg-surface-subtle"
          >
            {lastSyncedAt ? `Sync · ${lastSyncedAt}` : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Inline Feedback Banner for Quick Actions */}
      {actionNotice && (
        <div
          role={actionNotice.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
            actionNotice.type === 'ok'
              ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionNotice.type === 'ok' && <AnimatedCheckmark />}
            <span>{actionNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="font-mono text-xs font-bold opacity-75 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Emergency Override Recovery Banner */}
      {rescheduleCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-crimson/25 border-l-4 border-l-crimson bg-white px-5 py-3.5 shadow-2xs">
          <div>
            <div className="font-display text-sm font-bold text-crimson">
              Recovery Queue Alert · {rescheduleCount} appointment(s) require rescheduling
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              A doctor schedule override impacted active bookings. Reassign open slots to clear the queue.
            </p>
          </div>
          <Link
            href="/dashboard/appointments"
            className="rounded-lg bg-crimson px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
          >
            Open Recovery Queue →
          </Link>
        </div>
      )}

      {/* Asymmetric Executive Telemetry Strip (Zero Decorative Icon Boxes) */}
      {analytics && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left Hero Telemetry Panel (Midnight Obsidian — Zero Generic Green) */}
          <div className="stagger-card flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#0B1320] p-6 text-white shadow-sm lg:col-span-5">
            {isFinancialHero ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-300">
                    Net Revenue Collected
                  </span>
                  <Link
                    href="/dashboard/billing"
                    className="font-mono text-[11px] font-semibold text-emerald-200 hover:text-white"
                  >
                    Ledger →
                  </Link>
                </div>

                <div className="mt-4">
                  <div className="font-display text-4xl font-extrabold tracking-tight tabular-nums text-white">
                    {formatCents(netRevenue)}
                  </div>
                  <div className="mt-1 flex items-center gap-3 font-mono text-xs text-emerald-200/80">
                    <span>Collection rate: {collectionRate}%</span>
                    <span>·</span>
                    <span className="text-[#ff9c82]">AR Due: {formatCents(outstandingAr)}</span>
                  </div>
                </div>

                <div className="mt-5">
                  <div className="h-2 overflow-hidden rounded-full bg-white/12">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-700"
                      style={{ width: `${collectionRate}%` }}
                    />
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 font-mono text-[11px] text-emerald-200/75">
                    <span>Discounts: {formatCents(analytics.financial.discountsCents)}</span>
                    <span>Refunds: {formatCents(analytics.financial.refundedCents)}</span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-300">
                    Diagnostic Pipeline Throughput
                  </span>
                  <Link
                    href="/dashboard/lab"
                    className="font-mono text-[11px] font-semibold text-emerald-200 hover:text-white"
                  >
                    Lab Bench →
                  </Link>
                </div>

                <div className="mt-4">
                  <div className="flex items-baseline gap-2">
                    <OdometerNumber
                      value={labCompletionRate}
                      className="font-display text-4xl font-extrabold text-white"
                    />
                    <span className="font-display text-2xl font-bold text-cyan-300">%</span>
                    <span className="ml-1 font-mono text-xs text-emerald-200/80">signed &amp; published</span>
                  </div>
                  <div className="mt-1 font-mono text-xs text-emerald-200/80">
                    {labPending} awaiting pathologist sign-off · Avg TAT {analytics.summary.avgLabTatMinutes}m
                  </div>
                </div>

                <div className="mt-5">
                  <div className="h-2 overflow-hidden rounded-full bg-white/12">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-700"
                      style={{ width: `${labCompletionRate}%` }}
                    />
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 font-mono text-[11px] text-emerald-200/75">
                    <span>Approved: {labApproved}</span>
                    <span>In Process: {analytics.summary.labInProgress}</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Right Unified Architectural 3-Column Metric Strip */}
          <div className="grid divide-y divide-border overflow-hidden rounded-2xl border border-border bg-white shadow-2xs sm:grid-cols-3 sm:divide-x sm:divide-y-0 lg:col-span-7">
            <div className="flex flex-col justify-between p-6">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                  01 · Live Queue
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <OdometerNumber
                    value={analytics.summary.liveQueueWaiting}
                    className="font-display text-3xl font-extrabold text-ink"
                  />
                  <span className="text-xs font-medium text-ink-muted">waiting</span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-[#0e7490]">
                  {analytics.summary.liveQueueInProgress} active in room
                </div>
              </div>
              <div className="mt-5 border-t border-border pt-3">
                <div className="flex justify-between font-mono text-[10px] text-ink-muted">
                  <span>Avg Wait</span>
                  <span className="font-semibold text-ink">{analytics.summary.avgQueueWaitMinutes}m</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#e8eeeb]">
                  <div
                    className="h-full rounded-full bg-[#0e7490]"
                    style={{ width: `${Math.min(100, Math.max(12, (analytics.summary.avgQueueWaitMinutes / 30) * 100))}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between p-6">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                  02 · Lab Review
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <OdometerNumber
                    value={labPending}
                    className={`font-display text-3xl font-extrabold ${
                      labPending > 0 ? 'text-amber-alert' : 'text-ink'
                    }`}
                  />
                  <span className="text-xs font-medium text-ink-muted">pending</span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-emerald-ok">{labApproved} signed &amp; published</div>
              </div>
              <div className="mt-5 border-t border-border pt-3">
                <div className="flex justify-between font-mono text-[10px] text-ink-muted">
                  <span>Avg TAT</span>
                  <span className="font-semibold text-ink">{analytics.summary.avgLabTatMinutes}m</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#e8eeeb]">
                  <div
                    className="h-full rounded-full bg-amber-alert"
                    style={{ width: `${Math.min(100, Math.max(15, labCompletionRate))}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between p-6">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                  03 · Unified MPI
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <OdometerNumber
                    value={analytics.summary.totalUnifiedPatients}
                    className="font-display text-3xl font-extrabold text-[#04392C]"
                  />
                  <span className="text-xs font-medium text-ink-muted">patients</span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-ink-muted">
                  {analytics.summary.confirmedAppointments} confirmed bookings
                </div>
              </div>
              <div className="mt-5 border-t border-border pt-3">
                <div className="flex justify-between font-mono text-[10px] text-ink-muted">
                  <span>Audit Events</span>
                  <span className="font-semibold text-ink">{analytics.summary.auditEventsCount}</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#e8eeeb]">
                  <div className="h-full w-4/5 rounded-full bg-[#04392C]" />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Multi-Branch Performance Matrix (Mobile 3D Depth Carousel + Desktop Clickable Rows) */}
      {analytics && analytics.branchBreakdown.length > 1 && (
        <section className="overflow-hidden rounded-2xl border border-border bg-white shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-display text-base font-bold text-ink">Branch Telemetry Matrix</h2>
              <p className="text-xs text-ink-muted">
                {user.role === 'SUPER_ADMIN'
                  ? 'Swipe on mobile or click any branch to focus live streams below.'
                  : 'Live branch-by-branch throughput and financial distribution.'}
              </p>
            </div>
            <Link href="/dashboard/analytics" className="text-xs font-semibold text-[#0e7490] hover:underline">
              Full Analytics &amp; Charts →
            </Link>
          </div>

          {/* Mobile 3D Depth Snap Carousel */}
          <div className="p-4 md:hidden">
            <DepthCarousel>
              {analytics.branchBreakdown.map((b) => {
                const revPct = Math.round((b.netRevenueCents / maxBranchRev) * 100);
                const isSelected = branchFilter === b.branchId;
                const accentTop =
                  b.code === 'DTN'
                    ? 'border-t-[#4F46E5]'
                    : b.code === 'NSD'
                    ? 'border-t-[#0EA5E9]'
                    : 'border-t-[#EA580C]';
                return (
                  <button
                    key={b.branchId}
                    type="button"
                    onClick={() => user.role === 'SUPER_ADMIN' && setBranchFilter(isSelected ? '' : b.branchId)}
                    className={`w-full rounded-2xl border border-t-4 border-border bg-surface p-4 text-left shadow-xs ${accentTop} ${
                      isSelected ? 'ring-2 ring-[#0F172A]/25' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="rounded bg-[#0F172A] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                        {b.code}
                      </span>
                      <span className="font-mono text-xs font-bold text-emerald-ok">
                        {formatCents(b.netRevenueCents)}
                      </span>
                    </div>
                    <div className="mt-2 font-display text-base font-bold text-ink">{b.name}</div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-subtle">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#4F46E5] to-[#0EA5E9]"
                        style={{ width: `${Math.max(10, revPct)}%` }}
                      />
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-2.5 font-mono text-[10px]">
                      <div>
                        <div className="text-ink-muted">QUEUE</div>
                        <div className="font-bold text-ink">{b.activeQueueWaiting}</div>
                      </div>
                      <div>
                        <div className="text-ink-muted">LAB REV</div>
                        <div className="font-bold text-amber-alert">{b.labPendingReview}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-ink-muted">AR DUE</div>
                        <div className="font-bold text-crimson">{formatCents(b.outstandingCents)}</div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </DepthCarousel>
          </div>

          {/* Desktop Architectural Matrix */}
          <div className="hidden divide-y divide-border md:block">
            {analytics.branchBreakdown.map((b) => {
              const revPct = Math.round((b.netRevenueCents / maxBranchRev) * 100);
              const isSelected = branchFilter === b.branchId;
              const clickable = user.role === 'SUPER_ADMIN';
              const badgeColor =
                b.code === 'DTN'
                  ? 'bg-[#312E81]'
                  : b.code === 'NSD'
                  ? 'bg-[#0E7490]'
                  : 'bg-[#C2410C]';
              return (
                <button
                  key={b.branchId}
                  type="button"
                  disabled={!clickable}
                  onClick={() => clickable && setBranchFilter(isSelected ? '' : b.branchId)}
                  className={`grid w-full grid-cols-12 items-center gap-4 px-6 py-4 text-left transition ${
                    isSelected
                      ? 'bg-surface-subtle'
                      : clickable
                      ? 'hover:bg-surface-subtle/50'
                      : 'cursor-default'
                  }`}
                >
                  <div className="col-span-3">
                    <div className="flex items-center gap-2">
                      <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold text-white ${badgeColor}`}>
                        {b.code}
                      </span>
                      <span className="truncate font-semibold text-ink">{b.name}</span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-ink-muted">
                      {b.appointmentsTotal} visits · {b.avgLabTatMinutes}m lab TAT
                    </div>
                  </div>

                  <div className="col-span-4">
                    <div className="flex items-center justify-between font-mono text-[10px] text-ink-muted">
                      <span>Revenue Share</span>
                      <span className="font-semibold text-emerald-ok">{formatCents(b.netRevenueCents)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-subtle">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#312E81] to-[#0EA5E9] transition-all duration-500"
                        style={{ width: `${Math.max(8, revPct)}%` }}
                      />
                    </div>
                  </div>

                  <div className="col-span-2 font-mono text-xs">
                    <div className="text-[10px] uppercase text-ink-muted">Queue</div>
                    <div className="font-bold text-ink">{b.activeQueueWaiting} active</div>
                  </div>

                  <div className="col-span-2 font-mono text-xs">
                    <div className="text-[10px] uppercase text-ink-muted">Lab Review</div>
                    <div className={`font-bold ${b.labPendingReview > 0 ? 'text-amber-alert' : 'text-ink'}`}>
                      {b.labPendingReview} pending
                    </div>
                  </div>

                  <div className="col-span-1 text-right font-mono text-xs">
                    <div className="text-[10px] uppercase text-ink-muted">AR</div>
                    <div className="font-bold text-crimson">{formatCents(b.outstandingCents)}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Live Interactive Operational Workbench (Real Data + Inline 1-Click Actions) */}
      <section className="overflow-hidden rounded-2xl border border-border bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-[#FAFBFB] px-6 py-4">
          {availableTabs.length > 0 && (
            <SlidingTabs
              options={availableTabs}
              value={activeTab}
              onChange={(v) => setActiveTab(v as WorkbenchTab)}
              ariaLabel="Switch live operational workstream"
            />
          )}
          <div className="flex items-center gap-4 text-xs font-semibold">
            {activeTab === 'queue' && (
              <Link href="/dashboard/queue" className="text-[#04392C] hover:underline">
                Full Queue Console →
              </Link>
            )}
            {activeTab === 'schedule' && (
              <Link href="/dashboard/appointments" className="text-[#04392C] hover:underline">
                Book &amp; Manage Slots →
              </Link>
            )}
            {activeTab === 'lab' && (
              <Link href="/dashboard/lab" className="text-[#04392C] hover:underline">
                Open Full Lab Pipeline →
              </Link>
            )}
            {activeTab === 'billing' && (
              <Link href="/dashboard/billing" className="text-[#04392C] hover:underline">
                Open Billing Ledger →
              </Link>
            )}
          </div>
        </div>

        <div className="p-6">
          {loading ? (
            <SkeletonRows rows={4} />
          ) : activeTab === 'queue' ? (
            liveQueues.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed border-border p-6">
                <div>
                  <div className="font-display text-sm font-bold text-ink">No active checked-in queues right now</div>
                  <p className="mt-1 text-xs text-ink-muted">
                    Check in a confirmed appointment from the Schedule tab to issue a real-time serial token.
                  </p>
                </div>
                <Link
                  href="/dashboard/appointments"
                  className="rounded-lg bg-[#04392C] px-4 py-2 text-xs font-semibold text-white"
                >
                  Open Check-In Desk
                </Link>
              </div>
            ) : (
              <div className="space-y-5">
                {liveQueues.map((group) => (
                  <div key={`${group.branch.id}-${group.doctor.id}`} className="overflow-hidden rounded-xl border border-border">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-[#F5F7F5] px-4 py-3">
                      <div>
                        <span className="rounded bg-[#04392C] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                          {group.branch.code}
                        </span>
                        <span className="ml-2 font-display text-sm font-bold text-ink">{group.doctor.fullName}</span>
                        <span className="ml-2 text-xs text-ink-muted">
                          {group.doctor.specialty} · {group.doctor.roomNumber ?? 'Room 101'}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 font-mono text-xs">
                        <span className="text-ink-muted">
                          Now Serving:{' '}
                          <strong className="text-[#04392C]">
                            {group.nowServingToken ? `#${group.nowServingToken}` : '—'}
                          </strong>
                        </span>
                        <span className="text-ink-muted">{group.waitingCount} waiting</span>
                      </div>
                    </div>
                    <div className="divide-y divide-border">
                      {group.entries.slice(0, 6).map((entry) => (
                        <div key={entry.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-11 items-center justify-center rounded-lg border border-border bg-[#F8FAF9] font-mono text-sm font-bold tabular-nums text-[#04392C]">
                              #{entry.tokenNumber}
                            </span>
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-ink">{entry.patientDisplayName}</span>
                                <StatusBadge status={entry.status} />
                              </div>
                              <div className="font-mono text-[11px] text-ink-muted">
                                {entry.bookingCode}
                                {entry.status === 'WAITING' && entry.estimatedWaitMinutes !== null
                                  ? ` · ${entry.patientsAhead} ahead (~${entry.estimatedWaitMinutes}m)`
                                  : ''}
                              </div>
                            </div>
                          </div>

                          {canControlQueue && (
                            <div className="flex items-center gap-2">
                              {entry.status === 'WAITING' && (
                                <ProgressActionButton
                                  busy={actionBusyId === entry.id}
                                  label="Call Next"
                                  busyLabel="Calling..."
                                  onClick={() => quickQueueTransition(entry.id, 'CALLED')}
                                  className="rounded-lg bg-[#E5482B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#c83b21]"
                                />
                              )}
                              {entry.status === 'CALLED' && (
                                <ProgressActionButton
                                  busy={actionBusyId === entry.id}
                                  label="Start Consult"
                                  busyLabel="Starting..."
                                  onClick={() => quickQueueTransition(entry.id, 'IN_CONSULTATION')}
                                  className="rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1e40af]"
                                />
                              )}
                              {entry.status === 'IN_CONSULTATION' && (
                                <Link
                                  href="/dashboard/queue"
                                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle"
                                >
                                  Complete in Console →
                                </Link>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : activeTab === 'schedule' ? (
            appointments.length === 0 ? (
              <div className="py-10 text-center text-sm text-ink-muted">No appointments in this branch scope.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                    <tr>
                      <th className="pb-3 pr-4">Booking</th>
                      <th className="pb-3 pr-4">Patient</th>
                      <th className="pb-3 pr-4">Doctor &amp; Branch</th>
                      <th className="pb-3 pr-4">Slot (UTC)</th>
                      <th className="pb-3 pr-4">Status</th>
                      <th className="pb-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-xs">
                    {appointments.slice(0, 10).map((a) => (
                      <tr key={a.id} className="hover:bg-[#F9FBFA]">
                        <td className="py-3 pr-4 font-mono font-bold text-[#04392C]">{a.bookingCode}</td>
                        <td className="py-3 pr-4">
                          <div className="font-semibold text-ink">{a.patient.fullName}</div>
                          <div className="font-mono text-[10px] text-ink-muted">{a.patient.uhid}</div>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-ink">{a.doctor.user.fullName}</div>
                          <div className="font-mono text-[10px] text-ink-muted">{a.branch.name}</div>
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-ink-muted">
                          {formatUtcDateTime(a.slotStart)}
                        </td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={a.status} />
                        </td>
                        <td className="py-3 text-right">
                          {canCheckIn && a.status === 'CONFIRMED' ? (
                            <button
                              type="button"
                              disabled={actionBusyId === a.id}
                              onClick={() => quickCheckIn(a.id)}
                              className="rounded-lg bg-[#04392C] px-3 py-1.5 font-semibold text-white transition hover:bg-[#065f46] disabled:opacity-50"
                            >
                              {actionBusyId === a.id ? 'Checking In...' : 'Check In'}
                            </button>
                          ) : a.status === 'RESCHEDULE_REQUIRED' ? (
                            <Link
                              href="/dashboard/appointments"
                              className="rounded-lg bg-crimson px-3 py-1.5 font-semibold text-white"
                            >
                              Recover Slot
                            </Link>
                          ) : (
                            <Link href="/dashboard/appointments" className="font-semibold text-ink-muted hover:text-ink">
                              Inspect →
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : activeTab === 'lab' ? (
            labOrders.length === 0 ? (
              <div className="py-10 text-center text-sm text-ink-muted">No diagnostic lab orders in this branch scope.</div>
            ) : (
              <div className="divide-y divide-border">
                {labOrders.slice(0, 8).map((order) => {
                  const pct = LAB_STAGE_PERCENT[order.status] ?? 20;
                  return (
                    <div key={order.id} className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#04392C]">{order.orderNumber}</span>
                          <StatusBadge status={order.status} />
                          <StatusBadge status={order.priority} />
                          {order.sampleBarcode && (
                            <span className="rounded bg-[#F5F7F5] px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                              {order.sampleBarcode}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-sm font-semibold text-ink">
                          {order.test.name}{' '}
                          <span className="font-normal text-ink-muted">
                            — {order.patient.fullName} ({order.branch.code})
                          </span>
                        </div>
                        <div className="mt-2 max-w-sm">
                          <div className="h-1 overflow-hidden rounded-full bg-border">
                            <div
                              className={`h-full rounded-full ${
                                order.status === 'APPROVED'
                                  ? 'bg-emerald-ok'
                                  : order.status === 'PENDING_REVIEW'
                                  ? 'bg-amber-alert'
                                  : 'bg-[#0e7490]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </div>
                      <Link
                        href="/dashboard/lab"
                        className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                          order.status === 'PENDING_REVIEW'
                            ? 'bg-emerald-ok text-white hover:opacity-90'
                            : 'border border-border text-ink hover:bg-[#F5F7F5]'
                        }`}
                      >
                        {order.status === 'PENDING_REVIEW'
                          ? 'Review & Sign Off'
                          : order.status === 'APPROVED'
                          ? 'Open Signed Report'
                          : 'Advance Stage'}
                      </Link>
                    </div>
                  );
                })}
              </div>
            )
          ) : invoices.length === 0 ? (
            <div className="py-10 text-center text-sm text-ink-muted">No invoices recorded yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="pb-3 pr-4">Invoice</th>
                    <th className="pb-3 pr-4">Patient</th>
                    <th className="pb-3 pr-4">Branch</th>
                    <th className="pb-3 pr-4">Status</th>
                    <th className="pb-3 pr-4 text-right">Net Total</th>
                    <th className="pb-3 text-right">Balance Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#F9FBFA]">
                      <td className="py-3 pr-4 font-mono font-bold text-[#04392C]">{inv.invoiceNumber}</td>
                      <td className="py-3 pr-4 font-semibold text-ink">{inv.patient.fullName}</td>
                      <td className="py-3 pr-4 font-mono text-ink-muted">{inv.branch.code}</td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={inv.status} />
                      </td>
                      <td className="py-3 pr-4 text-right font-mono font-semibold tabular-nums text-ink">
                        {formatCents(inv.totalCents)}
                      </td>
                      <td className="py-3 text-right font-mono font-bold tabular-nums text-crimson">
                        {formatCents(inv.balanceDueCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
