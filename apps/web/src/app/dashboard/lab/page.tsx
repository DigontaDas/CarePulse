'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Barcode, FileCheck2, FlaskConical, Plus, Printer, ShieldCheck, XCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { LabOrder, LabTestCatalogItem, PatientRecord } from '@/lib/types';
import { StatusBadge, formatCents, formatUtcDateTime } from '@/components/StatusBadge';
import {
  AnimatedCheckmark,
  DisabledActionHint,
  EmptyStateGuide,
  FieldError,
  HoldToConfirmButton,
  SkeletonRows,
  SlidingTabs,
  StepProgress,
} from '@/components/CraftPrimitives';

const LAB_STAGES = ['Ordered', 'Collected', 'Processing', 'Review', 'Published'];

function stageIndexForStatus(status: string): number {
  switch (status) {
    case 'ORDERED':
      return 0;
    case 'SAMPLE_COLLECTED':
      return 1;
    case 'PROCESSING':
    case 'REVISION_REQUIRED':
      return 2;
    case 'PENDING_REVIEW':
      return 3;
    case 'APPROVED':
      return 5;
    default:
      return 0;
  }
}

export default function LabPipelinePage() {
  const { user, branches } = useAuth();
  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [catalog, setCatalog] = useState<LabTestCatalogItem[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');

  const scrollPosRef = useRef(0);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [newOrder, setNewOrder] = useState({
    patientId: '',
    testId: '',
    branchId: '',
    priority: 'ROUTINE',
    clinicalIndication: '',
  });

  const [resultTarget, setResultTarget] = useState<LabOrder | null>(null);
  const [resultValues, setResultValues] = useState<Record<string, string>>({});
  const [techNotes, setTechNotes] = useState('');

  const [reviewTarget, setReviewTarget] = useState<LabOrder | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewNoteError, setReviewNoteError] = useState<string | null>(null);

  const [reportView, setReportView] = useState<LabOrder | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const preserveAndOpen = (fn: () => void) => {
    scrollPosRef.current = window.scrollY;
    fn();
  };
  const closeAndRestore = (fn: () => void) => {
    fn();
    requestAnimationFrame(() => window.scrollTo({ top: scrollPosRef.current, behavior: 'instant' as ScrollBehavior }));
  };

  const loadOrders = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: LabOrder[] }>('/lab/orders');
      setOrders(res.data);
    } finally {
      setLoading(false);
    }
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
        text: `Diagnostic order ${res.data.orderNumber} placed and invoice ${res.meta.invoiceNumber} created.`,
      });
      closeAndRestore(() => setShowOrderModal(false));
      await loadOrders();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to place lab order.' });
    } finally {
      setBusy(false);
    }
  }

  async function collectSample(id: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ data: LabOrder }>(`/lab/orders/${id}/collect`, { method: 'PATCH' });
      setFeedback({ type: 'ok', text: `Sample collected and labeled ${res.data.sampleBarcode}.` });
      await loadOrders();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Sample collection failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function startProcessing(id: string) {
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/lab/orders/${id}/process`, { method: 'PATCH' });
      setFeedback({ type: 'ok', text: 'Sample moved to bench processing.' });
      await loadOrders();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Unable to start processing.' });
    } finally {
      setBusy(false);
    }
  }

  function openResultModal(order: LabOrder) {
    preserveAndOpen(() => {
      const initial: Record<string, string> = {};
      for (const param of order.test.referenceSchema ?? []) {
        const existing = order.resultData?.find((r) => r.key === param.key);
        initial[param.key] = existing ? String(existing.value) : String(((param.min + param.max) / 2).toFixed(1));
      }
      setResultValues(initial);
      setTechNotes(order.techNotes ?? 'Analyzer QC verified within calibration tolerance.');
      setResultTarget(order);
    });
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
        text: `Results submitted for ${resultTarget.orderNumber} and routed to Pathologist review.`,
      });
      closeAndRestore(() => setResultTarget(null));
      await loadOrders();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Unable to submit results.' });
    } finally {
      setBusy(false);
    }
  }

  async function submitReview(decision: 'APPROVE' | 'REQUEST_REVISION') {
    if (!reviewTarget) return;
    if (decision === 'REQUEST_REVISION' && reviewNotes.trim().length < 3) {
      setReviewNoteError('Revision notes are required.');
      return;
    }
    setReviewNoteError(null);
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ data: LabOrder }>(`/lab/orders/${reviewTarget.id}/review`, {
        method: 'PATCH',
        body: {
          expectedVersion: reviewTarget.version,
          decision,
          reviewNotes: reviewNotes.trim() || (decision === 'APPROVE' ? 'Clinically verified and approved.' : ''),
        },
      });
      setFeedback({
        type: 'ok',
        text:
          decision === 'APPROVE'
            ? `Report ${res.data.orderNumber} digitally signed (SHA-256) and published to the patient portal.`
            : `Order ${res.data.orderNumber} returned to Lab Tech for re-verification.`,
      });
      closeAndRestore(() => {
        setReviewTarget(null);
        setReviewNotes('');
      });
      await loadOrders();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Review submission failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function openSignedReport(orderId: string) {
    try {
      const res = await apiRequest<{ data: LabOrder }>(`/lab/orders/${orderId}/report`);
      preserveAndOpen(() => setReportView(res.data));
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Unable to open report.' });
    }
  }

  const canOrder = user && ['DOCTOR', 'RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role);
  const isLabTech = user && ['LAB_TECH', 'SUPER_ADMIN'].includes(user.role);
  const isPathologist = user && ['PATHOLOGIST', 'SUPER_ADMIN'].includes(user.role);

  const tabOptions = [
    'ALL',
    'ORDERED',
    'SAMPLE_COLLECTED',
    'PROCESSING',
    'PENDING_REVIEW',
    'REVISION_REQUIRED',
    'APPROVED',
  ].map((st) => ({
    id: st,
    label: st.replace(/_/g, ' '),
    count: st === 'ALL' ? orders.length : orders.filter((o) => o.status === st).length,
  }));

  const filtered = statusFilter === 'ALL' ? orders : orders.filter((o) => o.status === statusFilter);
  const canReturnRevision = reviewNotes.trim().length >= 3;

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold text-[#04392C]">Diagnostic Lab &amp; Reports</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
            Track sample barcodes through processing and Four-Eyes pathologist sign-off, then print signed results.
          </p>
        </div>

        {canOrder && (
          <button
            type="button"
            onClick={() => preserveAndOpen(() => setShowOrderModal(true))}
            className="inline-flex items-center gap-2 rounded-xl bg-[#D94826] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#b8381b]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Order Diagnostic Test</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`no-print flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          {feedback.type === 'ok' ? <AnimatedCheckmark /> : <XCircle className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Sliding Pill Glide Filter Tabs (Non-color selected state with checkmark) */}
      <div className="no-print">
        <SlidingTabs
          options={tabOptions}
          value={statusFilter}
          onChange={setStatusFilter}
          ariaLabel="Filter lab orders by workflow stage"
        />
      </div>

      {/* Lab Orders List */}
      <div className="no-print space-y-4">
        {loading ? (
          <SkeletonRows rows={4} />
        ) : filtered.length === 0 ? (
          <EmptyStateGuide
            icon={FlaskConical}
            title={`No ${statusFilter === 'ALL' ? '' : statusFilter.replace(/_/g, ' ').toLowerCase() + ' '}lab orders`}
            reason="There are currently no diagnostic samples in this stage for your branch scope."
            actionLabel={statusFilter !== 'ALL' ? 'Show All Stages' : canOrder ? 'Place New Diagnostic Order' : undefined}
            onAction={
              statusFilter !== 'ALL'
                ? () => setStatusFilter('ALL')
                : canOrder
                ? () => preserveAndOpen(() => setShowOrderModal(true))
                : undefined
            }
          />
        ) : (
          filtered.map((order) => (
            <div key={order.id} className="rounded-2xl border border-border bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#04392C]">{order.orderNumber}</span>
                    <StatusBadge status={order.status} />
                    <StatusBadge status={order.priority} />
                    {order.sampleBarcode && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-ink">
                        <Barcode className="h-3 w-3 text-[#04392C]" aria-hidden="true" />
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
                    <span>· {order.branch.name}</span>
                    <span className="font-mono">· v{order.version}</span>
                  </div>
                </div>

                {/* Consistent Right-Side Primary Workflow Action */}
                <div className="flex flex-wrap items-center gap-2">
                  {isLabTech && order.status === 'ORDERED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => collectSample(order.id)}
                      className="rounded-xl bg-[#04392C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#065f46]"
                    >
                      Collect Sample &amp; Print Barcode
                    </button>
                  )}
                  {isLabTech && (order.status === 'SAMPLE_COLLECTED' || order.status === 'REVISION_REQUIRED') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => startProcessing(order.id)}
                      className="rounded-xl border border-border bg-white px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle"
                    >
                      Start Processing
                    </button>
                  )}
                  {isLabTech && ['SAMPLE_COLLECTED', 'PROCESSING', 'REVISION_REQUIRED'].includes(order.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openResultModal(order)}
                      className="rounded-xl bg-[#D94826] px-4 py-2 text-xs font-semibold text-white hover:bg-[#b8381b]"
                    >
                      Enter Results &amp; Submit
                    </button>
                  )}
                  {isPathologist && order.status === 'PENDING_REVIEW' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        preserveAndOpen(() => {
                          setReviewNotes('');
                          setReviewNoteError(null);
                          setReviewTarget(order);
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-ok px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>Review &amp; Sign Off</span>
                    </button>
                  )}
                  {order.status === 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() => openSignedReport(order.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#04392C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#065f46]"
                    >
                      <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                      <span>View / Print Signed Report</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Multi-Step Sample Chain-of-Custody Progress */}
              <div className="mt-4 border-t border-border pt-3.5">
                <StepProgress steps={LAB_STAGES} currentIndex={stageIndexForStatus(order.status)} />
              </div>

              {order.reviewNotes && order.status === 'REVISION_REQUIRED' && (
                <div className="mt-3 rounded-xl border border-crimson/25 bg-crimson-soft px-3.5 py-2 text-xs font-medium text-crimson">
                  Pathologist Revision Request: {order.reviewNotes}
                </div>
              )}

              {order.resultData && order.resultData.length > 0 && (
                <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {order.resultData.map((row) => (
                    <div key={row.key} className="rounded-xl border border-border bg-surface-subtle/40 px-3 py-2.5">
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
          ))
        )}
      </div>

      {/* Place New Order Modal */}
      {showOrderModal && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">Order Diagnostic Lab Test</h3>
            <form onSubmit={placeOrder} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="lab-patient" className="block text-xs font-semibold text-ink">
                  Patient (Unified MPI)
                </label>
                <select
                  id="lab-patient"
                  required
                  value={newOrder.patientId}
                  onChange={(e) => setNewOrder({ ...newOrder, patientId: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.uhid})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="lab-panel" className="block text-xs font-semibold text-ink">
                  Diagnostic Panel (Price Shown Upfront)
                </label>
                <select
                  id="lab-panel"
                  required
                  value={newOrder.testId}
                  onChange={(e) => setNewOrder({ ...newOrder, testId: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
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
                  <label htmlFor="lab-branch" className="block text-xs font-semibold text-ink">
                    Branch
                  </label>
                  <select
                    id="lab-branch"
                    value={newOrder.branchId || user?.branchId || branches[0]?.id || ''}
                    onChange={(e) => setNewOrder({ ...newOrder, branchId: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="lab-priority" className="block text-xs font-semibold text-ink">
                    Priority
                  </label>
                  <select
                    id="lab-priority"
                    value={newOrder.priority}
                    onChange={(e) => setNewOrder({ ...newOrder, priority: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                  >
                    <option value="ROUTINE">ROUTINE</option>
                    <option value="URGENT">URGENT</option>
                    <option value="STAT">STAT</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="lab-indication" className="block text-xs font-semibold text-ink">
                  Clinical Indication
                </label>
                <input
                  id="lab-indication"
                  value={newOrder.clinicalIndication}
                  onChange={(e) => setNewOrder({ ...newOrder, clinicalIndication: e.target.value })}
                  placeholder="e.g., Fatigue workup / Pre-op screen"
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => closeAndRestore(() => setShowOrderModal(false))}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#D94826] px-5 py-2.5 text-xs font-semibold text-white"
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
          <div className="w-full max-w-xl rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">Enter Structured Results — {resultTarget.orderNumber}</h3>
            <p className="mt-1 text-xs text-ink-muted">
              {resultTarget.test.name}. Server automatically flags values against clinical reference intervals.
            </p>

            <form onSubmit={submitResults} className="mt-4 space-y-3">
              {(resultTarget.test.referenceSchema ?? []).map((param) => (
                <div key={param.key} className="rounded-xl bg-surface-subtle/60 p-3">
                  <label htmlFor={`param-${param.key}`} className="block text-xs font-semibold text-ink">
                    {param.label}{' '}
                    <span className="font-mono font-normal text-ink-muted">
                      (Ref: {param.min} – {param.max} {param.unit})
                    </span>
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      id={`param-${param.key}`}
                      type="number"
                      step="any"
                      required
                      value={resultValues[param.key] ?? ''}
                      onChange={(e) => setResultValues({ ...resultValues, [param.key]: e.target.value })}
                      className="w-full rounded-xl border border-border bg-white px-3 py-2 font-mono text-sm"
                    />
                    <span className="shrink-0 font-mono text-xs text-ink-muted">{param.unit}</span>
                  </div>
                </div>
              ))}

              <div>
                <label htmlFor="tech-notes" className="block text-xs font-semibold text-ink">
                  Laboratory Bench / QC Notes
                </label>
                <input
                  id="tech-notes"
                  value={techNotes}
                  onChange={(e) => setTechNotes(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => closeAndRestore(() => setResultTarget(null))}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#D94826] px-5 py-2.5 text-xs font-semibold text-white"
                >
                  {busy ? 'Submitting...' : 'Submit for Pathologist Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pathologist Four-Eyes Review Modal (Destructive return separated on left; Approve consistent on right) */}
      {reviewTarget && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <h3 className="font-display text-xl font-bold">
              Pathologist Sign-Off — {reviewTarget.test.name} ({reviewTarget.orderNumber})
            </h3>
            <p className="mt-1 text-xs text-ink-muted">
              Patient: {reviewTarget.patient.fullName} ({reviewTarget.patient.uhid}) · Barcode:{' '}
              {reviewTarget.sampleBarcode}
            </p>

            <div className="mt-4 overflow-hidden rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-subtle font-mono uppercase text-ink-muted">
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
              <div className="mt-3 rounded-xl bg-surface-subtle/70 px-3.5 py-2.5 text-xs text-ink-muted">
                <strong>Lab Tech Notes:</strong> {reviewTarget.techNotes}
              </div>
            )}

            <div className="mt-4">
              <label htmlFor="review-notes" className="block text-xs font-semibold text-ink">
                Clinical Impression / Revision Instructions
              </label>
              <textarea
                id="review-notes"
                rows={3}
                value={reviewNotes}
                onChange={(e) => {
                  setReviewNotes(e.target.value);
                  if (e.target.value.trim().length >= 3) setReviewNoteError(null);
                }}
                placeholder="Add clinical impression for the patient report, or specify what the lab technician must re-check..."
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 p-3 text-sm focus:border-[#04392C] focus:bg-white"
              />
              {reviewNoteError && (
                <FieldError
                  message={reviewNoteError}
                  fix="Enter at least 3 characters explaining what the lab technician should re-verify."
                />
              )}
              {!canReturnRevision && (
                <div className="mt-1.5">
                  <DisabledActionHint reason="Type a clinical revision note above (3+ chars) to enable Return for Revision." />
                </div>
              )}
            </div>

            {/* Spatially separated destructive action on left vs primary action on right */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <HoldToConfirmButton
                label="Hold to Return for Revision"
                holdingLabel="Returning to Lab..."
                disabled={busy || !canReturnRevision}
                onConfirm={() => submitReview('REQUEST_REVISION')}
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => closeAndRestore(() => setReviewTarget(null))}
                  className="rounded-xl border border-border px-4 py-2.5 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submitReview('APPROVE')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-ok px-5 py-2.5 text-xs font-semibold text-white hover:opacity-90"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Approve, Sign &amp; Publish</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Printable Official Signed Report */}
      {reportView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-4 print:static print:block print:bg-white print:p-0">
          <div className="w-full max-w-3xl rounded-2xl border border-border bg-white p-8 shadow-2xl print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
            <div className="no-print mb-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => closeAndRestore(() => setReportView(null))}
                className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#04392C] px-4 py-2 text-xs font-semibold text-white"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>Print / Save PDF</span>
              </button>
            </div>

            <div className="flex items-start justify-between border-b-2 border-[#04392C] pb-4">
              <div>
                <div className="font-display text-2xl font-extrabold text-[#04392C]">CarePulse Diagnostics</div>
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

            <div className="mt-4 grid grid-cols-2 gap-4 rounded-xl bg-surface-subtle/60 p-4 text-xs">
              <div>
                <div className="text-ink-muted">Patient Name &amp; UHID</div>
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
                <div className="text-ink-muted">Verified &amp; Published</div>
                <div className="font-mono text-ink">
                  {reportView.approvedAt ? formatUtcDateTime(reportView.approvedAt) : '—'}
                </div>
              </div>
            </div>

            <table className="mt-5 w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border font-mono uppercase text-ink-muted">
                  <th className="py-2.5">Analyte</th>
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
              <div className="mt-5 rounded-xl border border-[#04392C]/20 bg-teal-soft/50 p-4 text-xs">
                <div className="font-semibold text-[#04392C]">Pathologist Clinical Impression</div>
                <p className="mt-1 max-w-[62ch] text-ink">{reportView.reviewNotes}</p>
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
                <div className="text-[#04392C]">{reportView.reportDigest}</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
