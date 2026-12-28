'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { MailCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import type { AuditLogItem, NotificationItem } from '@/lib/types';
import { StatusBadge, formatUtcDateTime } from '@/components/StatusBadge';

export default function AuditAndOutboxPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'audit' | 'outbox'>('audit');
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [outbox, setOutbox] = useState<NotificationItem[]>([]);
  const [entityFilter, setEntityFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [flushing, setFlushing] = useState(false);

  const loadAll = useCallback(async () => {
    const qs = entityFilter ? `?entityType=${encodeURIComponent(entityFilter)}` : '';
    const [aRes, oRes] = await Promise.all([
      apiRequest<{ data: AuditLogItem[] }>(`/audit-logs${qs}`).catch(() => ({ data: [] })),
      apiRequest<{ data: NotificationItem[] }>('/notifications/outbox').catch(() => ({ data: [] })),
    ]);
    setLogs(aRes.data);
    setOutbox(oRes.data);
  }, [entityFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function flushOutbox() {
    setFlushing(true);
    try {
      await apiRequest('/notifications/outbox/flush', { method: 'POST' });
      await loadAll();
    } finally {
      setFlushing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-xs uppercase tracking-wider text-teal-deep">
            Accountability, Concurrency Forensics & Reliable Event Delivery
          </div>
          <h1 className="mt-1 font-display text-3xl font-bold text-ink">Immutable Audit Trail & Outbox</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Every clinical mutation, optimistic lock conflict, report approval, and financial adjustment is recorded
            append-only with before/after JSON snapshots and request correlation IDs.
          </p>
        </div>

        <button
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex gap-2">
          <button
            onClick={() => setTab('audit')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
              tab === 'audit' ? 'bg-teal-deep text-white' : 'bg-surface text-ink-muted border border-border'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            Immutable Audit Logs ({logs.length})
          </button>
          <button
            onClick={() => setTab('outbox')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
              tab === 'outbox' ? 'bg-teal-deep text-white' : 'bg-surface text-ink-muted border border-border'
            }`}
          >
            <MailCheck className="h-4 w-4" />
            Transactional Outbox ({outbox.length})
          </button>
        </div>

        {tab === 'audit' ? (
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold"
          >
            <option value="">All Entities</option>
            <option value="PatientProfile">PatientProfile (MPI)</option>
            <option value="Appointment">Appointment</option>
            <option value="DoctorScheduleOverride">DoctorScheduleOverride</option>
            <option value="QueueEntry">QueueEntry</option>
            <option value="LabOrder">LabOrder</option>
            <option value="Invoice">Invoice</option>
          </select>
        ) : (
          user?.role === 'SUPER_ADMIN' && (
            <button
              disabled={flushing}
              onClick={flushOutbox}
              className="rounded-lg bg-teal-deep px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-bright disabled:opacity-60"
            >
              {flushing ? 'Dispatching...' : 'Dispatch Pending Outbox Now'}
            </button>
          )
        )}
      </div>

      {tab === 'audit' ? (
        <div className="space-y-3">
          {logs.map((log) => {
            const expanded = expandedId === log.id;
            return (
              <div key={log.id} className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-teal-rail px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                      {log.action}
                    </span>
                    <span className="font-mono text-xs font-semibold text-teal-deep">
                      {log.entityType} · {log.entityId.slice(0, 14)}
                    </span>
                    <span className="text-xs text-ink-muted">
                      by <strong className="text-ink">{log.actor?.fullName ?? 'System'}</strong> ({log.actorRole})
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[11px] text-ink-muted">{formatUtcDateTime(log.createdAt)}</span>
                    <button
                      onClick={() => setExpandedId(expanded ? null : log.id)}
                      className="rounded-md border border-border px-2.5 py-1 font-mono text-[11px] font-semibold text-teal-deep hover:bg-teal-soft"
                    >
                      {expanded ? 'Hide Diff' : 'Inspect JSON Diff'}
                    </button>
                  </div>
                </div>

                {log.reason && <div className="mt-1.5 text-xs text-ink-muted">Reason: {log.reason}</div>}

                {expanded && (
                  <div className="mt-3 grid gap-3 border-t border-border pt-3 md:grid-cols-2">
                    <div className="rounded-xl bg-canvas p-3">
                      <div className="font-mono text-[10px] font-bold uppercase text-crimson">Before State</div>
                      <pre className="mt-1 overflow-x-auto font-mono text-[11px] text-ink">
                        {JSON.stringify(log.beforeState ?? { note: 'New creation' }, null, 2)}
                      </pre>
                    </div>
                    <div className="rounded-xl bg-canvas p-3">
                      <div className="font-mono text-[10px] font-bold uppercase text-emerald-ok">After State</div>
                      <pre className="mt-1 overflow-x-auto font-mono text-[11px] text-ink">
                        {JSON.stringify(log.afterState ?? {}, null, 2)}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {logs.length === 0 && (
            <div className="rounded-2xl border border-border bg-surface p-10 text-center text-xs text-ink-muted">
              No audit logs matched this filter.
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-canvas font-mono uppercase text-ink-muted">
                <tr>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Channel / Event</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Message</th>
                  <th className="px-4 py-3">Attempts / Sent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {outbox.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="px-4 py-3 font-mono">
                      <div className="font-semibold text-teal-deep">{item.channel}</div>
                      <div className="text-[10px] text-ink-muted">{item.eventType}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ink">{item.recipientUser?.fullName ?? '—'}</div>
                      <div className="font-mono text-[10px] text-ink-muted">{item.recipientUser?.role}</div>
                    </td>
                    <td className="max-w-md px-4 py-3">
                      <div className="font-semibold text-ink">{item.title}</div>
                      <div className="text-ink-muted">{item.message}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-ink-muted">
                      {item.attempts} attempt(s)
                      <br />
                      {item.sentAt ? formatUtcDateTime(item.sentAt) : 'Queued'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
