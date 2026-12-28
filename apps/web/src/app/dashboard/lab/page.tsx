'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  FileCheck2,
  FlaskConical,
  Plus,
  Printer,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { LabOrder, LabTestCatalogItem, PatientRecord } from '@/lib/types';
import { StatusBadge, formatCents, formatUtcDateTime } from '@/components/StatusBadge';

export default function LabPipelinePage() {
  const { user, branches } = useAuth();
  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [catalog, setCatalog] = useState<LabTestCatalogItem[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');

  // New Order modal
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [newOrder, setNewOrder] = useState({
    patientId: '',
    testId: '',
    branchId: '',
    priority: 'ROUTINE',
    clinicalIndication: '',
  });

  // Lab Tech Result Entry modal
  const [resultTarget, setResultTarget] = useState<LabOrder | null>(null);
  const [resultValues, setResultValues] = useState<Record<string, string>>({});
  const [techNotes, setTechNotes] = useState('');

  // Pathologist Review modal
  const [reviewTarget, setReviewTarget] = useState<LabOrder | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');

  // Signed Printable Report modal
  const [reportView, setReportView] = useState<LabOrder | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadOrders = useCallback(async () => {
    const res = await apiRequest<{ data: LabOrder[] }>('/lab/orders');
    setOrders(res.data);
  }, []);

  useEffect(() => {
    loadOrders().catch(() => {});
    apiRequest<{ data: LabTestCatalogItem[] }>('/lab/catalog')
      .then((res) => {
        setCatalog(res.data);
        if (res.data[0]) setNewOrder((prev) => ({ ...prev, testId: prev.testId || res.data[0].id }));
      })
      .catch(() => {});

    if (user && ['DOCTOR', 'RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role)) {
      apiRequest<{ data: PatientRecord[] }>('/patients?limit=50')
        .then((res) => {
          setPatients(res.data);
          if (res.data[0]) setNewOrder((prev) => ({ ...prev, patientId: prev.patientId || res.data[0].id }));
        })
        .catch(() => {});
    }
  }, [user, loadOrders]);

  useEffect(() => {
    const s = getSocket();
    const refresh = () => loadOrders().catch(() => {});
    s.on('lab:status-changed', refresh);
    s.on('lab:report-ready', refresh);
    return () => {
      s.off('lab:status-changed', refresh);
      s.off('lab:report-ready', refresh);
    };
  }, [loadOrders]);

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ data: LabOrder; meta: { invoiceNumber: string } }>('/lab/orders', {
        method: 'POST',
        body: {
          ...newOrder,
          branchId: newOrder.branchId || user?.branchId || branches[0]?.id,
        },
      });
      setFeedback({
        type: 'ok',
        text: `Diagnostic order ${res.data.orderNumber} placed & invoice ${res.meta.invoiceNumber} created.`,
      });
      setShowOrderModal(false);
      await loadOrders();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to create lab order' });
    } finally {
      setBusy(false);
    }
  }

  async function collectSample(id: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ data: LabOrder }>(`/lab/orders/${id}/collect`, { method: 'PATCH' });
      setFeedback({
        type: 'ok',
        text: `Sample collected & barcode ${res.data.sampleBarcode} minted into chain-of-custody.`,
      });
      await loadOrders();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Collect failed' });
    } finally {
      setBusy(false);
    }
  }

  async function startProcessing(id: string) {
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/lab/orders/${id}/process`, { method: 'PATCH' });
      setFeedback({ type: 'ok', text: 'Sample moved to bench/analyzer PROCESSING.' });
      await loadOrders();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Process failed' });
    } finally {
      setBusy(false);
    }
  }

  function openResultModal(order: LabOrder) {
    const initial: Record<string, string> = {};
    for (const param of order.test.referenceSchema ?? []) {
      const existing = order.resultData?.find((r) => r.key === param.key);
      initial[param.key] = existing ? String(existing.value) : String(((param.min + param.max) / 2).toFixed(1));
    }
    setResultValues(initial);
    setTechNotes(order.techNotes ?? 'Analyzer QC verified within calibration tolerance.');
    setResultTarget(order);
  }

  async function submitResults(e: React.FormEvent) {
    e.preventDefault();
    if (!resultTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      const numericValues: Record<string, number> = {};
      for (const [k, v] of Object.entries(resultValues)) {
        numericValues[k] = Number(v);
      }
      await apiRequest(`/lab/orders/${resultTarget.id}/results`, {
        method: 'PATCH',
        body: {
          expectedVersion: resultTarget.version,
          values: numericValues,
          techNotes,
        },
      });
      setFeedback({
        type: 'ok',
        text: `Results submitted for ${resultTarget.orderNumber}. Routed to Pathologist review queue (Four-Eyes enforcement).`,
      });
      setResultTarget(null);
      await loadOrders();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to submit results' });
    } finally {
      setBusy(false);
    }
  }

  async function submitReview(decision: 'APPROVE' | 'REQUEST_REVISION') {
    if (!reviewTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ data: LabOrder }>(`/lab/orders/${reviewTarget.id}/review`, {
        method: 'PATCH',
        body: {
          expectedVersion: reviewTarget.version,
          decision,
          reviewNotes: reviewNotes || (decision === 'APPROVE' ? 'Clinically verified and approved.' : ''),
        },
      });
      setFeedback({
        type: 'ok',
        text:
          decision === 'APPROVE'
            ? `Report ${res.data.orderNumber} digitally signed (SHA-256) & published! Patient alert queued in Outbox.`
            : `Order ${res.data.orderNumber} returned to Lab Tech for revision.`,
      });
      setReviewTarget(null);
      setReviewNotes('');
      await loadOrders();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Review failed' });
    } finally {
      setBusy(false);
    }
  }

  async function openSignedReport(orderId: string) {
    try {
      const res = await apiRequest<{ data: LabOrder }>(`/lab/orders/${orderId}/report`);
      setReportView(res.data);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Unable to open report' });
    }
  }

  const canOrder = user && ['DOCTOR', 'RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role);
  const isLabTech = user && ['LAB_TECH', 'SUPER_ADMIN'].includes(user.role);
  const isPathologist = user && ['PATHOLOGIST', 'SUPER_ADMIN'].includes(user.role);

  const filtered = statusFilter === 'ALL' ? orders : orders.filter((o) => o.status === statusFilter);

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-xs uppercase tracking-wider text-teal-deep">
            Pillar 03 · Sample Chain-of-Custody & Four-Eyes Sign-Off
          </div>
          <h1 className="mt-1 font-display text-3xl font-bold text-ink">Diagnostic Lab & Clinical Reports</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Ordered → Sample Barcode → Processing → Tech Results → Authorized Pathologist SHA-256 Approval → Auto Patient
            Delivery.
          </p>
        </div>

        {canOrder && (
          <button
            onClick={() => setShowOrderModal(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-deep px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-bright"
          >
            <Plus className="h-4 w-4" />
            Order Diagnostic Test
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`no-print flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
          {feedback.text}
        </div>
      )}

      {/* Stage Filter Pills */}
      <div className="no-print flex flex-wrap gap-2">
        {['ALL', 'ORDERED', 'SAMPLE_COLLECTED', 'PROCESSING', 'PENDING_REVIEW', 'REVISION_REQUIRED', 'APPROVED'].map(
          (st) => {
            const count = st === 'ALL' ? orders.length : orders.filter((o) => o.status === st).length;
            return (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-medium transition ${
                  statusFilter === st
                    ? 'border-teal-deep bg-teal-deep text-white'
                    : 'border-border bg-surface text-ink-muted hover:bg-surface-subtle'
                }`}
              >
                {st.replace(/_/g, ' ')} ({count})
              </button>
            );
          }
        )}
      </div>

      {/* Lab Orders List */}
      <div className="no-print space-y-3">
        {filtered.map((order) => (
          <div key={order.id} className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-teal-deep">{order.orderNumber}</span>
                  <StatusBadge status={order.status} />
                  <StatusBadge status={order.priority} />
                  {order.sampleBarcode && (
                    <span className="inline-flex items-center gap-1 rounded bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-ink">
                      <Barcode className="h-3 w-3 text-teal-deep" />
                      {order.sampleBarcode}
                    </span>
                  )}
                </div>

                <h2 className="mt-2 font-display text-lg font-bold text-ink">
                  {order.test.name}{' '}
                  <span className="font-mono text-xs font-normal text-ink-muted">({order.test.sampleType})</span>
                </h2>

                <div className="mt-1 flex flex-wrap gap-3 text-xs text-ink-muted">
                  <span>
                    Patient: <strong className="text-ink">{order.patient.fullName}</strong> ({order.patient.uhid})
                  </span>
                  <span>· Branch: {order.branch.name}</span>
                  <span>· Version: v{order.version}</span>
                </div>

                {order.reviewNotes && order.status === 'REVISION_REQUIRED' && (
                  <div className="mt-2 rounded-lg border border-crimson/25 bg-crimson-soft px-3 py-1.5 text-xs font-medium text-crimson">
                    Pathologist Revision Note: {order.reviewNotes}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isLabTech && order.status === 'ORDERED' && (
                  <button
                    disabled={busy}
                    onClick={() => collectSample(order.id)}
                    className="rounded-lg bg-teal-deep px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-bright"
                  >
                    Collect Sample & Print Barcode
                  </button>
                )}
                {isLabTech && (order.status === 'SAMPLE_COLLECTED' || order.status === 'REVISION_REQUIRED') && (
                  <button
                    disabled={busy}
                    onClick={() => startProcessing(order.id)}
                    className="rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    Start Processing
                  </button>
                )}
                {isLabTech && ['SAMPLE_COLLECTED', 'PROCESSING', 'REVISION_REQUIRED'].includes(order.status) && (
                  <button
                    disabled={busy}
                    onClick={() => openResultModal(order)}
                    className="rounded-lg bg-amber-alert px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    Enter Results & Submit for Review
                  </button>
                )}
                {isPathologist && order.status === 'PENDING_REVIEW' && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      setReviewNotes('');
                      setReviewTarget(order);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-ok px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    Pathologist Sign-Off
                  </button>
                )}
                {order.status === 'APPROVED' && (
                  <button
                    onClick={() => openSignedReport(order.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-deep bg-teal-soft px-3.5 py-2 text-xs font-semibold text-teal-deep hover:bg-teal-deep hover:text-white"
                  >
                    <FileCheck2 className="h-4 w-4" />
                    View / Print Signed Report
                  </button>
                )}
              </div>
            </div>

            {/* Inline Structured Results Preview for Authorized Staff / Approved Orders */}
            {order.resultData && order.resultData.length > 0 && (
              <div className="mt-4 grid gap-2 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-4">
                {order.resultData.map((row) => (
                  <div key={row.key} className="rounded-lg border border-border bg-canvas px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-ink-muted">{row.label}</span>
                      <StatusBadge status={row.flag} />
                    </div>
                    <div className="mt-1 font-mono text-base font-bold tabular-nums text-ink">
                      {row.value} <span className="text-xs font-normal text-ink-muted">{row.unit}</span>
                    </div>
                    <div className="font-mono text-[10px] text-ink-muted">
                      Ref: {row.min} – {row.max} {row.unit}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="rounded-2xl border border-border bg-surface p-12 text-center text-xs text-ink-muted">
            <FlaskConical className="mx-auto h-7 w-7 text-teal-deep" />
            <div className="mt-2 font-semibold text-ink">No lab orders match this filter.</div>
          </div>
        )}
      </div>

      {/* Place New Order Modal */}
      {showOrderModal && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Order Diagnostic Lab Test</h3>
              <button
                onClick={() => setShowOrderModal(false)}
                className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>
            <form onSubmit={placeOrder} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold">Patient (MPI)</label>
                <select
                  required
                  value={newOrder.patientId}
                  onChange={(e) => setNewOrder({ ...newOrder, patientId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.uhid})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold">Diagnostic Panel</label>
                <select
                  required
                  value={newOrder.testId}
                  onChange={(e) => setNewOrder({ ...newOrder, testId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                >
                  {catalog.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.code}) — {formatCents(t.priceCents)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold">Branch</label>
                  <select
                    value={newOrder.branchId || user?.branchId || branches[0]?.id || ''}
                    onChange={(e) => setNewOrder({ ...newOrder, branchId: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold">Priority</label>
                  <select
                    value={newOrder.priority}
                    onChange={(e) => setNewOrder({ ...newOrder, priority: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                  >
                    <option value="ROUTINE">ROUTINE</option>
                    <option value="URGENT">URGENT</option>
                    <option value="STAT">STAT</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold">Clinical Indication</label>
                <input
                  value={newOrder.clinicalIndication}
                  onChange={(e) => setNewOrder({ ...newOrder, clinicalIndication: e.target.value })}
                  placeholder="e.g., Fatigue workup / Pre-op screen"
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-teal-deep px-5 py-2.5 text-xs font-semibold text-white"
                >
                  {busy ? 'Creating...' : 'Create Order & Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lab Tech Result Entry Modal */}
      {resultTarget && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold">Enter Structured Results — {resultTarget.orderNumber}</h3>
                <div className="text-xs text-ink-muted">
                  {resultTarget.test.name} · Auto-computes NORMAL / LOW / HIGH / CRITICAL flags server-side
                </div>
              </div>
              <button
                onClick={() => setResultTarget(null)}
                className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>

            <form onSubmit={submitResults} className="mt-4 space-y-3">
              {(resultTarget.test.referenceSchema ?? []).map((param) => (
                <div key={param.key} className="grid grid-cols-12 items-center gap-3 rounded-lg bg-canvas p-3">
                  <div className="col-span-6">
                    <div className="text-xs font-semibold text-ink">{param.label}</div>
                    <div className="font-mono text-[11px] text-ink-muted">
                      Ref: {param.min} – {param.max} {param.unit}
                    </div>
                  </div>
                  <div className="col-span-6 flex items-center gap-2">
                    <input
                      type="number"
                      step="any"
                      required
                      value={resultValues[param.key] ?? ''}
                      onChange={(e) => setResultValues({ ...resultValues, [param.key]: e.target.value })}
                      className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 font-mono text-sm"
                    />
                    <span className="shrink-0 font-mono text-xs text-ink-muted">{param.unit}</span>
                  </div>
                </div>
              ))}

              <div>
                <label className="block text-xs font-semibold">Laboratory Bench / QC Notes</label>
                <input
                  value={techNotes}
                  onChange={(e) => setTechNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>

              <div className="flex items-center justify-between border-t border-border pt-3">
                <span className="text-[11px] text-ink-muted">
                  Four-Eyes Guard: routes to Pathologist for sign-off.
                </span>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-teal-deep px-5 py-2.5 text-xs font-semibold text-white"
                >
                  {busy ? 'Submitting...' : 'Submit for Pathologist Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pathologist Four-Eyes Review Modal */}
      {reviewTarget && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-mono text-[11px] font-bold uppercase text-teal-deep">
                  Authorized Pathologist Verification
                </div>
                <h3 className="font-display text-xl font-bold">
                  {reviewTarget.test.name} ({reviewTarget.orderNumber})
                </h3>
                <div className="text-xs text-ink-muted">
                  Patient: {reviewTarget.patient.fullName} ({reviewTarget.patient.uhid}) · Barcode:{' '}
                  {reviewTarget.sampleBarcode}
                </div>
              </div>
              <button
                onClick={() => setReviewTarget(null)}
                className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>

            <div className="mt-4 overflow-hidden rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas font-mono uppercase text-ink-muted">
                  <tr>
                    <th className="px-4 py-2.5">Parameter</th>
                    <th className="px-4 py-2.5">Observed</th>
                    <th className="px-4 py-2.5">Reference Range</th>
                    <th className="px-4 py-2.5">Flag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(reviewTarget.resultData ?? []).map((r) => (
                    <tr key={r.key}>
                      <td className="px-4 py-2.5 font-semibold text-ink">{r.label}</td>
                      <td className="px-4 py-2.5 font-mono font-bold tabular-nums">
                        {r.value} {r.unit}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-ink-muted">
                        {r.min} – {r.max} {r.unit}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={r.flag} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {reviewTarget.techNotes && (
              <div className="mt-3 rounded-lg bg-canvas px-3 py-2 text-xs text-ink-muted">
                <strong>Lab Tech Notes:</strong> {reviewTarget.techNotes}
              </div>
            )}

            <div className="mt-4">
              <label className="block text-xs font-semibold">Pathologist Clinical Impression / Revision Reason</label>
              <textarea
                rows={3}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Clinical comment (mandatory if requesting revision)..."
                className="mt-1 w-full rounded-xl border border-border bg-canvas p-3 text-sm"
              />
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                disabled={busy}
                onClick={() => submitReview('REQUEST_REVISION')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-crimson/40 bg-crimson-soft px-4 py-2.5 text-xs font-semibold text-crimson"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Return for Revision
              </button>
              <button
                disabled={busy}
                onClick={() => submitReview('APPROVE')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-ok px-5 py-2.5 text-xs font-semibold text-white hover:opacity-90"
              >
                <ShieldCheck className="h-4 w-4" />
                Approve, SHA-256 Sign & Publish
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Official Clinical Diagnostic Report */}
      {reportView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-4">
          <div className="w-full max-w-3xl rounded-2xl border border-border bg-white p-8 shadow-2xl">
            <div className="no-print mb-4 flex justify-end gap-2">
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-deep px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Printer className="h-4 w-4" />
                Print / Save PDF
              </button>
              <button
                onClick={() => setReportView(null)}
                className="rounded-lg border border-border px-3.5 py-2 text-xs font-semibold"
              >
                Close
              </button>
            </div>

            <div className="flex items-start justify-between border-b-2 border-teal-deep pb-4">
              <div>
                <div className="font-display text-2xl font-extrabold text-teal-deep">CarePulse Diagnostics</div>
                <div className="text-xs text-ink-muted">
                  {reportView.branch.name} ({reportView.branch.code}) · Certified Clinical Laboratory Report
                </div>
              </div>
              <div className="text-right font-mono text-xs">
                <div className="font-bold text-ink">{reportView.orderNumber}</div>
                <div className="text-ink-muted">Barcode: {reportView.sampleBarcode}</div>
                <div className="mt-1">
                  <StatusBadge status={reportView.status} />
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 rounded-xl bg-canvas p-4 text-xs">
              <div>
                <div className="text-ink-muted">Patient Name & Global UHID</div>
                <div className="font-display text-base font-bold text-ink">
                  {reportView.patient.fullName} ({reportView.patient.uhid})
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Diagnostic Panel</div>
                <div className="font-display text-base font-bold text-ink">{reportView.test.name}</div>
              </div>
              <div>
                <div className="text-ink-muted">Sample Collected</div>
                <div className="font-mono text-ink">
                  {reportView.collectedAt ? formatUtcDateTime(reportView.collectedAt) : '—'}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Verified & Published</div>
                <div className="font-mono text-ink">
                  {reportView.approvedAt ? formatUtcDateTime(reportView.approvedAt) : '—'}
                </div>
              </div>
            </div>

            <table className="mt-5 w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border font-mono uppercase text-ink-muted">
                  <th className="py-2.5">Analyte / Parameter</th>
                  <th className="py-2.5">Result</th>
                  <th className="py-2.5">Reference Interval</th>
                  <th className="py-2.5">Interpretation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(reportView.resultData ?? []).map((r) => (
                  <tr key={r.key}>
                    <td className="py-3 font-semibold text-ink">{r.label}</td>
                    <td className="py-3 font-mono text-sm font-bold tabular-nums">
                      {r.value} {r.unit}
                    </td>
                    <td className="py-3 font-mono text-ink-muted">
                      {r.min} – {r.max} {r.unit}
                    </td>
                    <td className="py-3">
                      <StatusBadge status={r.flag} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {reportView.reviewNotes && (
              <div className="mt-5 rounded-xl border border-teal-deep/20 bg-teal-soft/40 p-4 text-xs">
                <div className="font-semibold text-teal-deep">Pathologist Clinical Impression</div>
                <p className="mt-1 text-ink">{reportView.reviewNotes}</p>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4 text-xs">
              <div>
                <div className="text-ink-muted">Digitally Signed By</div>
                <div className="font-display text-sm font-bold text-ink">
                  {reportView.reviewedBy?.fullName ?? 'Authorized Pathologist'}
                </div>
              </div>
              <div className="text-right font-mono text-[10px] text-ink-muted">
                <div>Tamper-Evident SHA-256 Digest</div>
                <div className="text-teal-deep">{reportView.reportDigest}</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
