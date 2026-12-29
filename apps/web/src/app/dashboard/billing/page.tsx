'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CreditCard, XCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest, createIdempotencyKey } from '@/lib/api';
import type { Invoice, PatientRecord } from '@/lib/types';
import { StatusBadge, formatCents, formatUtcDateTime } from '@/components/StatusBadge';
import {
  AnimatedCheckmark,
  DisabledActionHint,
  EmptyStateGuide,
  FieldError,
  HoldToConfirmButton,
  SkeletonRows,
  SlidingTabs,
} from '@/components/CraftPrimitives';

export default function BillingLedgerPage() {
  const { user, branches } = useAuth();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const scrollPosRef = useRef(0);

  const [showCreateInvoice, setShowCreateInvoice] = useState(false);
  const [createInvForm, setCreateInvForm] = useState({
    patientId: '',
    branchId: '',
    type: 'PROCEDURE',
    description: 'ECG & Cardiac Stress Assessment',
    unitPriceDollars: '95.00',
  });

  const [payTarget, setPayTarget] = useState<Invoice | null>(null);
  const [payDollars, setPayDollars] = useState('');
  const [payMethod, setPayMethod] = useState('CARD');
  const [payRef, setPayRef] = useState('');

  const [discTarget, setDiscTarget] = useState<Invoice | null>(null);
  const [discDollars, setDiscDollars] = useState('');
  const [discReason, setDiscReason] = useState('');

  const [refundTarget, setRefundTarget] = useState<Invoice | null>(null);
  const [refundDollars, setRefundDollars] = useState('');
  const [refundMethod, setRefundMethod] = useState('CARD');
  const [refundReason, setRefundReason] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const openModal = (fn: () => void) => {
    scrollPosRef.current = window.scrollY;
    fn();
  };
  const closeModal = (fn: () => void) => {
    fn();
    requestAnimationFrame(() => window.scrollTo({ top: scrollPosRef.current, behavior: 'instant' as ScrollBehavior }));
  };

  const loadInvoices = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: Invoice[] }>('/billing/invoices');
      setInvoices(res.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInvoices().catch(() => {});
    if (user && ['RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
      apiRequest<{ data: PatientRecord[] }>('/patients?limit=50')
        .then((res) => {
          setPatients(res.data);
          if (res.data[0]) setCreateInvForm((prev) => ({ ...prev, patientId: prev.patientId || res.data[0].id }));
        })
        .catch(() => {});
    }
  }, [loadInvoices, user]);

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    const unitPriceCents = Math.round((Number(createInvForm.unitPriceDollars) || 0) * 100);
    if (!createInvForm.patientId || unitPriceCents <= 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ data: Invoice }>('/billing/invoices', {
        method: 'POST',
        body: {
          patientId: createInvForm.patientId,
          branchId: createInvForm.branchId || user?.branchId || branches[0]?.id,
          items: [
            {
              type: createInvForm.type,
              description: createInvForm.description,
              quantity: 1,
              unitPriceCents,
            },
          ],
        },
      });
      setFeedback({ type: 'ok', text: `Created invoice ${res.data.invoiceNumber} for ${formatCents(unitPriceCents)}.` });
      closeModal(() => setShowCreateInvoice(false));
      await loadInvoices();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Unable to create invoice.' });
    } finally {
      setBusy(false);
    }
  }

  // Inline payment validation
  const payCents = Math.round((Number(payDollars) || 0) * 100);
  const payOverBalance = payTarget ? payCents > payTarget.balanceDueCents : false;
  const payInvalid = payCents <= 0 || payOverBalance;

  // Inline refund validation
  const refundCents = Math.round((Number(refundDollars) || 0) * 100);
  const maxRefundCents = refundTarget ? refundTarget.paidCents - refundTarget.refundedCents : 0;
  const refundOverMax = refundTarget ? refundCents > maxRefundCents : false;
  const refundDisabled = refundCents <= 0 || refundOverMax || refundReason.trim().length < 3;

  async function recordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget || payInvalid) return;
    setBusy(true);
    setFeedback(null);
    const isPatientSelfPay = user?.role === 'PATIENT';
    try {
      const endpoint = isPatientSelfPay
        ? `/billing/invoices/${payTarget.id}/self-pay`
        : `/billing/invoices/${payTarget.id}/payments`;
      await apiRequest(endpoint, {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('pay'),
        body: {
          amountCents: payCents,
          method: isPatientSelfPay && payMethod === 'CASH' ? 'CARD' : payMethod,
          referenceCode: payRef || undefined,
        },
      });
      setFeedback({
        type: 'ok',
        text: `Posted payment of ${formatCents(payCents)} on ${payTarget.invoiceNumber}.`,
      });
      closeModal(() => setPayTarget(null));
      await loadInvoices();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Payment failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function applyDiscount(e: React.FormEvent) {
    e.preventDefault();
    if (!discTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      const discountCents = Math.round(Number(discDollars) * 100);
      await apiRequest(`/billing/invoices/${discTarget.id}/discount`, {
        method: 'PATCH',
        body: { expectedVersion: discTarget.version, discountCents, discountReason: discReason },
      });
      setFeedback({
        type: 'ok',
        text: `Applied ${formatCents(discountCents)} discount to ${discTarget.invoiceNumber}.`,
      });
      closeModal(() => setDiscTarget(null));
      await loadInvoices();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Discount failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function issueRefund() {
    if (!refundTarget || refundDisabled) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/billing/invoices/${refundTarget.id}/refunds`, {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('refund'),
        body: { amountCents: refundCents, method: refundMethod, reason: refundReason },
      });
      setFeedback({
        type: 'ok',
        text: `Issued audited refund of ${formatCents(refundCents)} on ${refundTarget.invoiceNumber}.`,
      });
      closeModal(() => setRefundTarget(null));
      await loadInvoices();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Refund failed.' });
    } finally {
      setBusy(false);
    }
  }

  const canCollect = user && ['RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'].includes(user.role);
  const isFinance = user && ['FINANCE_ADMIN', 'SUPER_ADMIN'].includes(user.role);

  const totals = invoices.reduce(
    (acc, inv) => {
      acc.billed += inv.totalCents;
      acc.collected += inv.paidCents;
      acc.refunded += inv.refundedCents;
      acc.outstanding += inv.balanceDueCents;
      return acc;
    },
    { billed: 0, collected: 0, refunded: 0, outstanding: 0 }
  );

  const tabOptions = ['ALL', 'UNPAID', 'PARTIALLY_PAID', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].map((st) => ({
    id: st,
    label: st.replace(/_/g, ' '),
    count: st === 'ALL' ? invoices.length : invoices.filter((i) => i.status === st).length,
  }));

  const filtered = statusFilter === 'ALL' ? invoices : invoices.filter((i) => i.status === statusFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
            Transactional Revenue Ledger
          </div>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-[#04392C]">Billing, Partial Payments &amp; Refunds</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
            Row-locked integer-cent balances block overpayments and over-refunds while preserving every ledger entry.
          </p>
        </div>
        {canCollect && (
          <button
            type="button"
            onClick={() => openModal(() => setShowCreateInvoice(true))}
            className="rounded-xl bg-[#D94826] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#b8381b]"
          >
            + New Invoice
          </button>
        )}
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          {feedback.type === 'ok' ? <AnimatedCheckmark /> : <XCircle className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Unified Architectural Financial Strip */}
      <div className="grid divide-y divide-border overflow-hidden rounded-2xl border border-border bg-white shadow-2xs sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="border-t-2 border-t-[#04392C] p-5">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">01 · Net Billed</div>
          <div className="mt-2 font-display text-2xl font-extrabold tabular-nums text-ink">{formatCents(totals.billed)}</div>
        </div>
        <div className="border-t-2 border-t-emerald-ok p-5">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">02 · Net Collected</div>
          <div className="mt-2 font-display text-2xl font-extrabold tabular-nums text-emerald-ok">
            {formatCents(totals.collected - totals.refunded)}
          </div>
        </div>
        <div className="border-t-2 border-t-purple-700 p-5">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">03 · Refunds Issued</div>
          <div className="mt-2 font-display text-2xl font-extrabold tabular-nums text-purple-800">
            {formatCents(totals.refunded)}
          </div>
        </div>
        <div className="border-t-2 border-t-crimson p-5">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
            04 · Outstanding Balance (AR)
          </div>
          <div className="mt-2 font-display text-2xl font-extrabold tabular-nums text-crimson">
            {formatCents(totals.outstanding)}
          </div>
        </div>
      </div>

      <SlidingTabs
        options={tabOptions}
        value={statusFilter}
        onChange={setStatusFilter}
        ariaLabel="Filter invoices by payment status"
      />

      <div className="space-y-4">
        {loading ? (
          <SkeletonRows rows={3} />
        ) : filtered.length === 0 ? (
          <EmptyStateGuide
            icon={CreditCard}
            title="No invoices match this status"
            reason="Invoices are created automatically whenever appointments or lab orders are placed."
            actionLabel={statusFilter !== 'ALL' ? 'Show All Invoices' : undefined}
            onAction={statusFilter !== 'ALL' ? () => setStatusFilter('ALL') : undefined}
          />
        ) : (
          filtered.map((inv) => {
            const refundableCents = inv.paidCents - inv.refundedCents;
            return (
              <div key={inv.id} className="rounded-2xl border border-border bg-white p-6 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#04392C]">{inv.invoiceNumber}</span>
                      <StatusBadge status={inv.status} />
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                        {inv.branch.name} ({inv.branch.code})
                      </span>
                    </div>
                    <div className="mt-1.5 font-display text-lg font-bold text-ink">
                      {inv.patient.fullName}{' '}
                      <span className="font-mono text-xs font-normal text-ink-muted">({inv.patient.uhid})</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(canCollect || user?.role === 'PATIENT') && inv.balanceDueCents > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          openModal(() => {
                            setPayTarget(inv);
                            setPayDollars((inv.balanceDueCents / 100).toFixed(2));
                            setPayMethod('CARD');
                            setPayRef('');
                          })
                        }
                        className="rounded-lg bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        {user?.role === 'PATIENT' ? 'Pay Online Now' : 'Collect Payment'}
                      </button>
                    )}
                    {isFinance && inv.status !== 'REFUNDED' && (
                      <button
                        type="button"
                        onClick={() =>
                          openModal(() => {
                            setDiscTarget(inv);
                            setDiscDollars((inv.discountCents / 100).toFixed(2));
                            setDiscReason(inv.discountReason ?? 'Authorized clinical waiver');
                          })
                        }
                        className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink hover:bg-[#F5F7F5]"
                      >
                        Apply Discount
                      </button>
                    )}
                    {isFinance && refundableCents > 0 && (
                      <span className="ml-1 border-l border-border pl-2">
                        <button
                          type="button"
                          onClick={() =>
                            openModal(() => {
                              setRefundTarget(inv);
                              setRefundDollars((refundableCents / 100).toFixed(2));
                              setRefundReason('');
                            })
                          }
                          className="rounded-lg border border-crimson/35 bg-crimson-soft px-3 py-2 text-xs font-semibold text-crimson"
                        >
                          Issue Refund
                        </button>
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-surface-subtle/60 p-4 font-mono text-xs sm:grid-cols-5">
                  <div>
                    <div className="text-[10px] uppercase text-ink-muted">Subtotal</div>
                    <div className="mt-0.5 font-bold tabular-nums">{formatCents(inv.subtotalCents)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-ink-muted">Discount</div>
                    <div className="mt-0.5 font-bold tabular-nums text-amber-alert">
                      -{formatCents(inv.discountCents)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-ink-muted">Paid</div>
                    <div className="mt-0.5 font-bold tabular-nums text-emerald-ok">{formatCents(inv.paidCents)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-ink-muted">Refunded</div>
                    <div className="mt-0.5 font-bold tabular-nums text-purple-800">{formatCents(inv.refundedCents)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-ink-muted">Balance Due</div>
                    <div className="mt-0.5 font-bold tabular-nums text-crimson">{formatCents(inv.balanceDueCents)}</div>
                  </div>
                </div>

                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">Line Items</div>
                    <div className="mt-1.5 divide-y divide-border rounded-xl border border-border">
                      {inv.items.map((item) => (
                        <div key={item.id} className="flex items-center justify-between px-3 py-2 text-xs">
                          <span className="text-ink">{item.description}</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {formatCents(item.lineTotalCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      Ledger Entries ({inv.transactions.length})
                    </div>
                    <div className="mt-1.5 divide-y divide-border rounded-xl border border-border">
                      {inv.transactions.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-ink-muted">No payments recorded yet.</div>
                      ) : (
                        inv.transactions.map((tx) => (
                          <div key={tx.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                            <div>
                              <span
                                className={`font-mono text-[10px] font-bold uppercase ${
                                  tx.type === 'REFUND' ? 'text-purple-800' : 'text-emerald-ok'
                                }`}
                              >
                                {tx.type} · {tx.method}
                              </span>
                              {tx.reason && <div className="text-[11px] text-ink-muted">{tx.reason}</div>}
                              <div className="font-mono text-[10px] text-ink-muted">
                                {formatUtcDateTime(tx.createdAt)}
                              </div>
                            </div>
                            <span
                              className={`font-mono font-bold tabular-nums ${
                                tx.type === 'REFUND' ? 'text-purple-800' : 'text-emerald-ok'
                              }`}
                            >
                              {tx.type === 'REFUND' ? '-' : '+'}
                              {formatCents(tx.amountCents)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Create Custom Invoice Modal */}
      {showCreateInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">Create New Invoice</h3>
            <form onSubmit={handleCreateInvoice} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="inv-patient" className="block text-xs font-semibold text-ink">
                  Patient (Unified MPI)
                </label>
                <select
                  id="inv-patient"
                  required
                  value={createInvForm.patientId}
                  onChange={(e) => setCreateInvForm({ ...createInvForm, patientId: e.target.value })}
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
                <label htmlFor="inv-type" className="block text-xs font-semibold text-ink">
                  Service Category
                </label>
                <select
                  id="inv-type"
                  value={createInvForm.type}
                  onChange={(e) => setCreateInvForm({ ...createInvForm, type: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                >
                  <option value="PROCEDURE">Clinical Procedure</option>
                  <option value="CONSULTATION">Consultation</option>
                  <option value="LAB_TEST">Diagnostic Test</option>
                  <option value="OTHER">Other Service</option>
                </select>
              </div>
              <div>
                <label htmlFor="inv-desc" className="block text-xs font-semibold text-ink">
                  Line Item Description
                </label>
                <input
                  id="inv-desc"
                  required
                  value={createInvForm.description}
                  onChange={(e) => setCreateInvForm({ ...createInvForm, description: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="inv-price" className="block text-xs font-semibold text-ink">
                  Amount (USD)
                </label>
                <input
                  id="inv-price"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={createInvForm.unitPriceDollars}
                  onChange={(e) => setCreateInvForm({ ...createInvForm, unitPriceDollars: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => closeModal(() => setShowCreateInvoice(false))}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#D94826] px-5 py-2.5 text-xs font-semibold text-white"
                >
                  {busy ? 'Creating...' : 'Create Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Collect Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">Record Payment — {payTarget.invoiceNumber}</h3>
            <p className="mt-1 font-mono text-xs text-ink-muted">
              Balance Due: {formatCents(payTarget.balanceDueCents)} (Partial payments supported)
            </p>
            <form onSubmit={recordPayment} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="pay-amount" className="block text-xs font-semibold text-ink">
                  Payment Amount (USD)
                </label>
                <input
                  id="pay-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={payDollars}
                  onChange={(e) => setPayDollars(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 font-mono text-sm"
                />
                {payOverBalance && (
                  <FieldError
                    message={`Amount exceeds remaining balance of ${formatCents(payTarget.balanceDueCents)}.`}
                    fix={`Enter ${formatCents(payTarget.balanceDueCents)} or less to record a valid payment.`}
                  />
                )}
              </div>
              <div>
                <label htmlFor="pay-method" className="block text-xs font-semibold text-ink">
                  Payment Method
                </label>
                <select
                  id="pay-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                >
                  <option value="CARD">Card / POS</option>
                  <option value="CASH">Cash</option>
                  <option value="MOBILE_BANKING">Mobile Banking</option>
                  <option value="INSURANCE">Insurance</option>
                </select>
              </div>
              <div>
                <label htmlFor="pay-ref" className="block text-xs font-semibold text-ink">
                  Receipt / Terminal Ref (optional)
                </label>
                <input
                  id="pay-ref"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="e.g., POS-88122"
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => closeModal(() => setPayTarget(null))}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || payInvalid}
                  className="rounded-xl bg-[#D94826] px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-45"
                >
                  {busy ? 'Posting...' : 'Post Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Discount Modal */}
      {discTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">Authorize Discount — {discTarget.invoiceNumber}</h3>
            <p className="mt-1 font-mono text-xs text-ink-muted">
              Subtotal: {formatCents(discTarget.subtotalCents)} · Optimistic lock v{discTarget.version}
            </p>
            <form onSubmit={applyDiscount} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="disc-amount" className="block text-xs font-semibold text-ink">
                  Discount Amount (USD)
                </label>
                <input
                  id="disc-amount"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={discDollars}
                  onChange={(e) => setDiscDollars(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="disc-reason" className="block text-xs font-semibold text-ink">
                  Audit Justification
                </label>
                <input
                  id="disc-reason"
                  required
                  minLength={3}
                  value={discReason}
                  onChange={(e) => setDiscReason(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => closeModal(() => setDiscTarget(null))}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#04392C] px-5 py-2.5 text-xs font-semibold text-white"
                >
                  Apply Discount
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Audited Refund Modal (Hold-to-Confirm destructive action separated from Cancel) */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold text-crimson">
              Issue Audited Refund — {refundTarget.invoiceNumber}
            </h3>
            <p className="mt-1 font-mono text-xs text-ink-muted">
              Max Refundable Net Paid: {formatCents(maxRefundCents)}
            </p>
            <div className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="ref-amount" className="block text-xs font-semibold text-ink">
                  Refund Amount (USD)
                </label>
                <input
                  id="ref-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={refundDollars}
                  onChange={(e) => setRefundDollars(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 font-mono text-sm"
                />
                {refundOverMax && (
                  <FieldError
                    message={`Refund exceeds refundable balance of ${formatCents(maxRefundCents)}.`}
                    fix={`Reduce the refund amount to ${formatCents(maxRefundCents)} or less.`}
                  />
                )}
              </div>
              <div>
                <label htmlFor="ref-method" className="block text-xs font-semibold text-ink">
                  Refund Method
                </label>
                <select
                  id="ref-method"
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                >
                  <option value="CARD">Card Reversal</option>
                  <option value="CASH">Cash</option>
                  <option value="MOBILE_BANKING">Mobile Banking</option>
                </select>
              </div>
              <div>
                <label htmlFor="ref-reason" className="block text-xs font-semibold text-ink">
                  Mandatory Refund Reason
                </label>
                <input
                  id="ref-reason"
                  required
                  minLength={3}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g., Cancelled diagnostic test / duplicate charge"
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>

              {refundDisabled && (
                <DisabledActionHint reason="Enter a valid refund amount within net paid balance and a 3+ character reason to unlock refund confirmation." />
              )}

              <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => closeModal(() => setRefundTarget(null))}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <HoldToConfirmButton
                  label="Hold to Issue Refund"
                  holdingLabel="Issuing Refund..."
                  disabled={busy || refundDisabled}
                  onConfirm={issueRefund}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
