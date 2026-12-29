'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import type { AuditLogItem, NotificationItem } from '@/lib/types';
import { StatusBadge, formatUtcDateTime } from '@/components/StatusBadge';
import {
  AnimatedCheckmark,
  EmptyStateGuide,
  ProgressActionButton,
  SlidingTabs,
} from '@/components/CraftPrimitives';

export default function AuditAndOutboxPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'audit' | 'outbox'>('audit');
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [outbox, setOutbox] = useState<NotificationItem[]>([]);
  const [transportInfo, setTransportInfo] = useState<{ mode: string; fromAddress: string } | null>(null);
  const [entityFilter, setEntityFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [emailPreview, setEmailPreview] = useState<NotificationItem | null>(null);
  const [testRecipient, setTestRecipient] = useState('');
  const [testSubject, setTestSubject] = useState('CarePulse Clinical Email Outbox Verification');
  const [sendingTest, setSendingTest] = useState(false);
  const [flushing, setFlushing] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (user?.email && !testRecipient) {
      setTestRecipient(user.email);
    }
  }, [user?.email, testRecipient]);

  const loadAll = useCallback(async () => {
    const qs = entityFilter ? `?entityType=${encodeURIComponent(entityFilter)}` : '';
    const [aRes, oRes, eRes] = await Promise.all([
      apiRequest<{ data: AuditLogItem[] }>(`/audit-logs${qs}`).catch(() => ({ data: [] })),
      apiRequest<{ data: NotificationItem[]; meta?: { transport?: { mode: string; fromAddress: string } } }>(
        '/notifications/outbox'
      ).catch(() => ({ data: [], meta: undefined })),
      apiRequest<{ data: { mode: string; fromAddress: string } }>('/notifications/email-status').catch(() => ({
        data: null,
      })),
    ]);
    setLogs(aRes.data);
    setOutbox(oRes.data);
    if (oRes.meta?.transport) setTransportInfo(oRes.meta.transport);
    else if (eRes.data) setTransportInfo(eRes.data);
  }, [entityFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function flushOutbox() {
    setFlushing(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ data: { processed: number } }>('/notifications/outbox/flush', { method: 'POST' });
      setNotice({ type: 'ok', text: `Outbox worker flushed ${res.data.processed} pending notification(s).` });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof ApiError ? err.message : 'Unable to flush outbox.' });
    } finally {
      setFlushing(false);
    }
  }

  async function handleSendTestEmail(e: React.FormEvent) {
    e.preventDefault();
    setSendingTest(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ data: NotificationItem; meta: { transport: { mode: string } } }>(
        '/notifications/test-email',
        {
          method: 'POST',
          body: {
            recipientEmail: testRecipient.trim() || undefined,
            subject: testSubject.trim() || undefined,
          },
        }
      );
      setNotice({
        type: 'ok',
        text: `Dispatched clinical email via ${res.meta.transport.mode} to ${res.data.metadata?.emailDelivery?.recipientEmail ?? testRecipient}.`,
      });
      setEmailPreview(res.data);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof ApiError ? err.message : 'Email dispatch failed.' });
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
            Governance &amp; Clinical Email Delivery
          </div>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-ink">Audit Trail &amp; Email Outbox</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
            Inspect append-only before/after JSON diffs, verify SMTP/Resend clinical email delivery, and preview
            rendered HTML notifications.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAll}
          className="rounded-xl border border-border bg-white px-4 py-2 font-mono text-xs font-semibold text-ink transition hover:bg-surface-subtle"
        >
          Refresh Ledger
        </button>
      </div>

      {notice && (
        <div
          role={notice.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium ${
            notice.type === 'ok'
              ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          {notice.type === 'ok' && <AnimatedCheckmark />}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingTabs
          options={[
            { id: 'audit', label: 'Immutable Audit Logs', count: logs.length },
            { id: 'outbox', label: 'Email & Notification Outbox', count: outbox.length },
          ]}
          value={tab}
          onChange={(id) => setTab(id as 'audit' | 'outbox')}
          ariaLabel="Switch between audit logs and notification outbox"
        />

        {tab === 'audit' ? (
          <div>
            <label htmlFor="audit-entity-filter" className="sr-only">
              Filter by entity type
            </label>
            <select
              id="audit-entity-filter"
              value={entityFilter}
              onChange={(e) => setEntityFilter(e.target.value)}
              className="rounded-xl border border-border bg-white px-3.5 py-2 text-xs font-semibold text-ink"
            >
              <option value="">All Entities</option>
              <option value="PatientProfile">PatientProfile (MPI)</option>
              <option value="Appointment">Appointment</option>
              <option value="DoctorScheduleOverride">DoctorScheduleOverride</option>
              <option value="QueueEntry">QueueEntry</option>
              <option value="LabOrder">LabOrder</option>
              <option value="Invoice">Invoice</option>
            </select>
          </div>
        ) : (
          user?.role === 'SUPER_ADMIN' && (
            <ProgressActionButton
              busy={flushing}
              label="Flush Pending Outbox"
              busyLabel="Dispatching..."
              onClick={flushOutbox}
              className="rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            />
          )
        )}
      </div>

      {tab === 'audit' ? (
        <div className="space-y-3">
          {logs.map((log, idx) => {
            const expanded = expandedId === log.id;
            return (
              <div
                key={log.id}
                style={{ animationDelay: `${Math.min(idx * 30, 240)}ms` }}
                className="stagger-card rounded-2xl border border-border bg-white p-4 shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#0F172A] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                      {log.action}
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#0e7490]">
                      {log.entityType} · {log.entityId.slice(0, 14)}
                    </span>
                    <span className="text-xs text-ink-muted">
                      by <strong className="text-ink">{log.actor?.fullName ?? 'System'}</strong> ({log.actorRole})
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[11px] text-ink-muted">{formatUtcDateTime(log.createdAt)}</span>
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : log.id)}
                      className="rounded-lg border border-border px-2.5 py-1 font-mono text-[11px] font-semibold text-ink hover:bg-surface-subtle"
                    >
                      {expanded ? 'Hide Diff' : 'Inspect JSON Diff'}
                    </button>
                  </div>
                </div>

                {log.reason && <div className="mt-1.5 text-xs text-ink-muted">Reason: {log.reason}</div>}

                {expanded && (
                  <div className="mt-3 grid gap-3 border-t border-border pt-3 md:grid-cols-2">
                    <div className="rounded-xl bg-surface-subtle/60 p-3">
                      <div className="font-mono text-[10px] font-bold uppercase text-crimson">Before State</div>
                      <pre className="mt-1 overflow-x-auto font-mono text-[11px] text-ink">
                        {JSON.stringify(log.beforeState ?? { note: 'New creation' }, null, 2)}
                      </pre>
                    </div>
                    <div className="rounded-xl bg-surface-subtle/60 p-3">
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
            <EmptyStateGuide
              icon={ShieldCheck}
              title="No audit events matched this filter"
              reason="Select 'All Entities' or perform a clinical or financial action to generate new compliance entries."
              actionLabel={entityFilter ? 'Show All Entities' : undefined}
              onAction={entityFilter ? () => setEntityFilter('') : undefined}
            />
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Live Clinical Email Dispatch Console */}
          <section className="rounded-2xl border border-border bg-white p-5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
                  Transactional Email Transport
                </div>
                <h2 className="mt-0.5 font-display text-base font-bold text-ink">
                  Send &amp; Preview Clinical Notification Email
                </h2>
              </div>
              {transportInfo && (
                <div className="rounded-lg border border-border bg-surface-subtle px-3 py-1.5 font-mono text-[11px]">
                  Mode:{' '}
                  <strong className="uppercase text-[#0e7490]">{transportInfo.mode}</strong>
                  <span className="ml-2 hidden text-ink-muted sm:inline">· {transportInfo.fromAddress}</span>
                </div>
              )}
            </div>

            <form onSubmit={handleSendTestEmail} className="mt-4 grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <label htmlFor="email-to" className="block text-xs font-semibold text-ink">
                  Recipient Email
                </label>
                <input
                  id="email-to"
                  type="email"
                  required
                  disabled={user?.role !== 'SUPER_ADMIN'}
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm text-ink outline-none focus:border-[#0e7490] focus:bg-white disabled:opacity-70"
                />
              </div>
              <div className="sm:col-span-5">
                <label htmlFor="email-subj" className="block text-xs font-semibold text-ink">
                  Subject Line
                </label>
                <input
                  id="email-subj"
                  required
                  value={testSubject}
                  onChange={(e) => setTestSubject(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm text-ink outline-none focus:border-[#0e7490] focus:bg-white"
                />
              </div>
              <div className="flex items-end sm:col-span-3">
                <ProgressActionButton
                  type="submit"
                  busy={sendingTest}
                  label="Dispatch Test Email"
                  busyLabel="Sending..."
                  className="w-full rounded-xl bg-[#E5482B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#c83b21]"
                />
              </div>
            </form>
          </section>

          {/* Outbox Delivery Table */}
          <div className="overflow-hidden rounded-2xl border border-border bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface-subtle/60 font-mono uppercase text-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Channel / Event</th>
                    <th className="px-4 py-3">Recipient</th>
                    <th className="px-4 py-3">Message</th>
                    <th className="px-4 py-3">Delivery / Preview</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {outbox.map((item) => {
                    const delivery = item.metadata?.emailDelivery;
                    return (
                      <tr key={item.id} className="hover:bg-surface-subtle/30">
                        <td className="px-4 py-3">
                          <StatusBadge status={item.status} />
                        </td>
                        <td className="px-4 py-3 font-mono">
                          <div className="font-semibold text-[#0e7490]">{item.channel}</div>
                          <div className="text-[10px] text-ink-muted">{item.eventType}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-ink">{item.recipientUser?.fullName ?? '—'}</div>
                          <div className="font-mono text-[10px] text-ink-muted">
                            {delivery?.recipientEmail ?? item.recipientUser?.email}
                          </div>
                        </td>
                        <td className="max-w-md px-4 py-3">
                          <div className="font-semibold text-ink">{item.title}</div>
                          <div className="text-ink-muted">{item.message}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-ink-muted">
                          <div>
                            {item.attempts} attempt(s)
                            {delivery?.mode ? ` · ${delivery.mode}` : ''}
                          </div>
                          <div>{item.sentAt ? formatUtcDateTime(item.sentAt) : 'Queued'}</div>
                          {delivery?.htmlPreview && (
                            <button
                              type="button"
                              onClick={() => setEmailPreview(item)}
                              className="mt-1.5 rounded-lg border border-border bg-white px-2.5 py-1 text-[10px] font-semibold text-[#0e7490] hover:bg-surface-subtle"
                            >
                              Preview HTML Email
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Sandboxed Email Preview Modal */}
      {emailPreview && emailPreview.metadata?.emailDelivery && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setEmailPreview(null)}
        >
          <div
            role="dialog"
            aria-label="Rendered Clinical Email Preview"
            className="sheet-slide-up flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-border bg-white shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-border bg-surface-subtle/60 px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-[#0F172A] px-2 py-0.5 font-mono text-[10px] font-bold text-white uppercase">
                    {emailPreview.metadata.emailDelivery.mode}
                  </span>
                  <span className="font-mono text-[11px] text-ink-muted">
                    To: {emailPreview.metadata.emailDelivery.recipientEmail}
                  </span>
                </div>
                <h3 className="mt-1 truncate font-display text-base font-bold text-ink">
                  {emailPreview.metadata.emailDelivery.subject}
                </h3>
                <div className="mt-0.5 truncate font-mono text-[10px] text-ink-muted">
                  Message-ID: {emailPreview.metadata.emailDelivery.messageId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEmailPreview(null)}
                className="shrink-0 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-ink"
              >
                Close
              </button>
            </div>
            <iframe
              title="Clinical Email Preview"
              sandbox=""
              srcDoc={emailPreview.metadata.emailDelivery.htmlPreview}
              className="h-[460px] w-full flex-1 bg-[#f4f5f7]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
