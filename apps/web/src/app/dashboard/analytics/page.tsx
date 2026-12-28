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
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import type { AnalyticsOverview } from '@/lib/types';
import { formatCents } from '@/components/StatusBadge';
import { OdometerNumber, SkeletonRows, SlidingTabs } from '@/components/CraftPrimitives';

export default function BranchAnalyticsPage() {
  const { user, branches } = useAuth();
  const [branchId, setBranchId] = useState('');
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
      const res = await apiRequest<{ data: AnalyticsOverview }>(`/analytics/overview${qs}`);
      setData(res.data);
    } finally {
      setLoading(false);
    }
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

  const branchOptions = [
    { id: '', label: 'All Branches' },
    ...branches.map((b) => ({ id: b.id, label: `${b.code} · ${b.name.split(' ')[0]}` })),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
            Executive Telemetry
          </div>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-[#04392C]">Branch Performance &amp; Lab TAT</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
            Live cross-branch operational metrics calculated directly from PostgreSQL — replacing manual spreadsheets.
          </p>
        </div>

        {user?.role === 'SUPER_ADMIN' && branches.length > 0 && (
          <SlidingTabs
            options={branchOptions}
            value={branchId}
            onChange={setBranchId}
            ariaLabel="Filter analytics by branch"
          />
        )}
      </div>

      {loading && !data ? (
        <SkeletonRows rows={4} />
      ) : data ? (
        <>
          {/* Unified Architectural 4-Column Metric Strip (Zero Decorative Icon Boxes) */}
          <div className="grid divide-y divide-border overflow-hidden rounded-2xl border border-border bg-white shadow-2xs sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            <div className="border-t-2 border-t-[#0e7490] p-5">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                01 · Avg Queue Wait
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <OdometerNumber
                  value={data.summary.avgQueueWaitMinutes}
                  className="font-display text-3xl font-extrabold text-ink"
                />
                <span className="text-xs font-medium text-ink-muted">min</span>
              </div>
              <div className="mt-1.5 font-mono text-[11px] text-ink-muted">
                {data.summary.liveQueueWaiting} waiting · {data.summary.liveQueueInProgress} active
              </div>
            </div>

            <div className="border-t-2 border-t-[#04392C] p-5">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                02 · Avg Diagnostic TAT
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <OdometerNumber
                  value={data.summary.avgLabTatMinutes}
                  className="font-display text-3xl font-extrabold text-ink"
                />
                <span className="text-xs font-medium text-ink-muted">min</span>
              </div>
              <div className="mt-1.5 font-mono text-[11px] text-ink-muted">
                {data.summary.labApproved} approved · {data.summary.labPendingReview} pending sign-off
              </div>
            </div>

            <div className="border-t-2 border-t-emerald-ok p-5">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                03 · Net Revenue
              </div>
              <div className="mt-2 font-display text-3xl font-extrabold tabular-nums text-emerald-ok">
                {formatCents(data.financial.netRevenueCents)}
              </div>
              <div className="mt-1.5 font-mono text-[11px] text-ink-muted">
                Discounts: {formatCents(data.financial.discountsCents)} · Refunds:{' '}
                {formatCents(data.financial.refundedCents)}
              </div>
            </div>

            <div className="border-t-2 border-t-[#D94826] p-5">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                04 · Audit &amp; Outbox
              </div>
              <div className="mt-2">
                <OdometerNumber
                  value={data.summary.auditEventsCount}
                  className="font-display text-3xl font-extrabold text-ink"
                />
              </div>
              <div className="mt-1.5 font-mono text-[11px] text-ink-muted">
                Audit records · {data.summary.outboxPending} outbox queued
              </div>
            </div>
          </div>

          {/* Charts */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-border bg-white p-6 shadow-2xs">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-ink">
                  Branch Net Revenue vs Outstanding AR (USD)
                </h2>
                <span className="font-mono text-[10px] uppercase text-ink-muted">Ledger Live</span>
              </div>
              <div className="mt-4 h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={branchChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e3e9e6" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="NetRevenue" fill="#04392C" radius={[6, 6, 0, 0]} name="Net Revenue ($)" />
                    <Bar dataKey="Receivables" fill="#D94826" radius={[6, 6, 0, 0]} name="Outstanding AR ($)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-white p-6 shadow-2xs">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-ink">Diagnostic Lab Pipeline Stage Distribution</h2>
                <span className="font-mono text-[10px] uppercase text-ink-muted">Four-Eyes</span>
              </div>
              <div className="mt-4 h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={labChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e3e9e6" />
                    <XAxis dataKey="stage" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="Orders" fill="#0e7490" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Branch Scorecard Table */}
          <div className="overflow-hidden rounded-2xl border border-border bg-white shadow-2xs">
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <h2 className="font-display text-base font-bold text-ink">Branch-Wise Operational Scorecard</h2>
              <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                {data.branchBreakdown.length} Active Center(s)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-[#F8FAF9] font-mono text-[11px] uppercase text-ink-muted">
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
                    <tr key={b.branchId} className="hover:bg-[#F9FBFA]">
                      <td className="px-5 py-3.5 font-sans">
                        <div className="font-semibold text-ink">{b.name}</div>
                        <div className="font-mono text-[11px] text-[#04392C]">{b.code}</div>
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
      ) : null}
    </div>
  );
}
