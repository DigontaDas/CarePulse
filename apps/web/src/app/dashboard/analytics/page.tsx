'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Building2, Clock, CreditCard, FlaskConical } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import type { AnalyticsOverview } from '@/lib/types';
import { formatCents } from '@/components/StatusBadge';

export default function BranchAnalyticsPage() {
  const { user, branches } = useAuth();
  const [branchId, setBranchId] = useState('');
  const [data, setData] = useState<AnalyticsOverview | null>(null);

  const loadAnalytics = useCallback(async () => {
    const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = await apiRequest<{ data: AnalyticsOverview }>(`/analytics/overview${qs}`);
    setData(res.data);
  }, [branchId]);

  useEffect(() => {
    loadAnalytics().catch(() => {});
  }, [loadAnalytics]);

  const branchChartData =
    data?.branchBreakdown.map((b) => ({
      name: b.code,
      NetRevenue: Number((b.netRevenueCents / 100).toFixed(2)),
      Receivables: Number((b.outstandingCents / 100).toFixed(2)),
    })) ?? [];

  const labChartData =
    data?.labStatusBreakdown.map((item) => ({
      stage: item.status.replace(/_/g, ' '),
      Orders: item.count,
    })) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-xs uppercase tracking-wider text-teal-deep">
            Executive Operational Telemetry
          </div>
          <h1 className="mt-1 font-display text-3xl font-bold text-ink">Branch Performance & Lab TAT</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Live cross-branch operational visibility—replacing manually compiled spreadsheets with direct PostgreSQL
            aggregations.
          </p>
        </div>

        {user?.role === 'SUPER_ADMIN' && (
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink"
          >
            <option value="">All Branches Combined</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </select>
        )}
      </div>

      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
                <span>Avg Queue Wait</span>
                <Clock className="h-4 w-4 text-teal-deep" />
              </div>
              <div className="mt-2 font-display text-3xl font-bold tabular-nums">
                {data.summary.avgQueueWaitMinutes} min
              </div>
              <div className="mt-1 font-mono text-[11px] text-ink-muted">
                {data.summary.liveQueueWaiting} waiting · {data.summary.liveQueueInProgress} active
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
                <span>Avg Diagnostic TAT</span>
                <FlaskConical className="h-4 w-4 text-teal-deep" />
              </div>
              <div className="mt-2 font-display text-3xl font-bold tabular-nums">
                {data.summary.avgLabTatMinutes} min
              </div>
              <div className="mt-1 font-mono text-[11px] text-ink-muted">
                {data.summary.labApproved} approved · {data.summary.labPendingReview} awaiting sign-off
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
                <span>Net Revenue</span>
                <CreditCard className="h-4 w-4 text-emerald-ok" />
              </div>
              <div className="mt-2 font-display text-3xl font-bold tabular-nums text-emerald-ok">
                {formatCents(data.financial.netRevenueCents)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-ink-muted">
                Discounts: {formatCents(data.financial.discountsCents)} · Refunds: {formatCents(data.financial.refundedCents)}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
                <span>Compliance & Events</span>
                <Activity className="h-4 w-4 text-amber-alert" />
              </div>
              <div className="mt-2 font-display text-3xl font-bold tabular-nums">
                {data.summary.auditEventsCount}
              </div>
              <div className="mt-1 font-mono text-[11px] text-ink-muted">
                Audit records · {data.summary.outboxPending} outbox pending
              </div>
            </div>
          </div>

          {/* Charts */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
              <h2 className="font-display text-base font-bold text-ink">
                Branch Net Revenue vs Outstanding AR (USD)
              </h2>
              <div className="mt-4 h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={branchChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#d7e1df" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="NetRevenue" fill="#0b4f4a" radius={[6, 6, 0, 0]} name="Net Revenue ($)" />
                    <Bar dataKey="Receivables" fill="#c97a10" radius={[6, 6, 0, 0]} name="Outstanding AR ($)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
              <h2 className="font-display text-base font-bold text-ink">Diagnostic Lab Pipeline Stage Distribution</h2>
              <div className="mt-4 h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={labChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#d7e1df" />
                    <XAxis dataKey="stage" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="Orders" fill="#147a72" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Branch Scorecard Table */}
          <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
            <div className="flex items-center gap-2 border-b border-border px-6 py-4">
              <Building2 className="h-4 w-4 text-teal-deep" />
              <h2 className="font-display text-base font-bold text-ink">Branch-Wise Operational Scorecard</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-canvas font-mono text-[11px] uppercase text-ink-muted">
                  <tr>
                    <th className="px-5 py-3">Branch</th>
                    <th className="px-5 py-3">Appointments</th>
                    <th className="px-5 py-3">Recovery Backlog</th>
                    <th className="px-5 py-3">Live Queue</th>
                    <th className="px-5 py-3">Lab Pending Review</th>
                    <th className="px-5 py-3">Avg Lab TAT</th>
                    <th className="px-5 py-3 text-right">Net Revenue</th>
                    <th className="px-5 py-3 text-right">Outstanding AR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono text-xs">
                  {data.branchBreakdown.map((b) => (
                    <tr key={b.branchId} className="hover:bg-canvas/60">
                      <td className="px-5 py-3.5 font-sans">
                        <div className="font-semibold text-ink">{b.name}</div>
                        <div className="font-mono text-[11px] text-teal-deep">{b.code}</div>
                      </td>
                      <td className="px-5 py-3.5 tabular-nums">{b.appointmentsTotal}</td>
                      <td className="px-5 py-3.5 tabular-nums text-crimson">{b.appointmentsRescheduleRequired}</td>
                      <td className="px-5 py-3.5 tabular-nums">{b.activeQueueWaiting}</td>
                      <td className="px-5 py-3.5 tabular-nums text-amber-alert">{b.labPendingReview}</td>
                      <td className="px-5 py-3.5 tabular-nums">{b.avgLabTatMinutes}m</td>
                      <td className="px-5 py-3.5 text-right font-bold tabular-nums text-emerald-ok">
                        {formatCents(b.netRevenueCents)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-bold tabular-nums text-crimson">
                        {formatCents(b.outstandingCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
