'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, Percent, RotateCcw, XCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest, createIdempotencyKey } from '@/lib/api';
import type { Invoice } from '@/lib/types';
import { StatusBadge, formatCents, formatUtcDateTime } from '@/components/StatusBadge';

export default function BillingLedgerPage() {
  const { user } = useAuth();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Action Modals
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

  const loadInvoices = useCallback(async () => {
    const res = await apiRequest<{ data: Invoice[] }>('/billing/invoices');
    setInvoices(res.data);
  }, []);

  useEffect(() => {
    loadInvoices().catch(() => {});
  }, [loadInvoices]);

  async function recordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      const amountCents = Math.round(Number(payDollars) * 100);
      await apiRequest(`/billing/invoices/${payTarget.id}/payments`, {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('pay'),
        body: { amountCents, method: payMethod, referenceCode: payRef || undefined },
      });
      setFeedback({
        type: 'ok',
        text: `Recorded payment of ${formatCents(amountCents)} on ${payTarget.invoiceNumber} (idempotent & row-locked).`,
      });
      setPayTarget(null);
      await loadInvoices();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? `[${err.code}] ${err.message}` : 'Payment failed' });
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
        text: `Applied ${formatCents(discountCents)} discount to ${discTarget.invoiceNumber} & wrote audit diff.`,
      });
      setDiscTarget(null);
      await loadInvoices();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Discount failed' });
    } finally {
      setBusy(false);
    }
  }

  async function issueRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      const amountCents = Math.round(Number(refundDollars) * 100);
      await apiRequest(`/billing/invoices/${refundTarget.id}/refunds`, {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('refund'),
        body: { amountCents, method: refundMethod, reason: refundReason },
      });
      setFeedback({
        type: 'ok',
        text: `Issued audited refund of ${formatCents(amountCents)} on ${refundTarget.invoiceNumber}.`,
      });
      setRefundTarget(null);
      await loadInvoices();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? `[${err.code}] ${err.message}` : 'Refund failed' });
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

  const filtered = statusFilter === 'ALL' ? invoices : invoices.filter((i) => i.status === statusFilter);

  return (
    <div className="space-y-6">
      <div>
        <div className="font-mono text-xs uppercase tracking-wider text-teal-deep">
          Pillar 04 · Integer-Cent Locked Financial Ledger
        </div>
        <h1 className="mt-1 font-display text-3xl font-bold text-ink">Billing, Partial Payments & Refunds</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Row-locked invoice balances prevent overpayments and over-refunds while preserving an append-only ledger of
          every transaction.
        </p>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
          {feedback.text}
        </div>
      )}

      {/* Financial KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="text-xs font-semibold text-ink-muted">Net Billed</div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">{formatCents(totals.billed)}</div>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="text-xs font-semibold text-ink-muted">Net Collected (Paid − Refunded)</div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums text-emerald-ok">
            {formatCents(totals.collected - totals.refunded)}
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="text-xs font-semibold text-ink-muted">Refunds Issued</div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums text-purple-800">
            {formatCents(totals.refunded)}
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="text-xs font-semibold text-ink-muted">Outstanding Balance (AR)</div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums text-crimson">
            {formatCents(totals.outstanding)}
          </div>
        </div>
      </div>

      {/* Status Filter */}
      <div className="flex flex-wrap gap-2">
        {['ALL', 'UNPAID', 'PARTIALLY_PAID', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].map((st) => (
          <button
            key={st}
            onClick={() => setStatusFilter(st)}
            className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-medium ${
              statusFilter === st
                ? 'border-teal-deep bg-teal-deep text-white'
                : 'border-border bg-surface text-ink-muted hover:bg-surface-subtle'
            }`}
          >
            {st.replace(/_/g, ' ')}
          </button>
        ))}
      </div>

      {/* Invoices List */}
      <div className="space-y-4">
        {filtered.map((inv) => {
          const refundableCents = inv.paidCents - inv.refundedCents;
          return (
            <div key={inv.id} className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-teal-deep">{inv.invoiceNumber}</span>
                    <StatusBadge status={inv.status} />
                    <span className="rounded bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                      {inv.branch.name} ({inv.branch.code})
                    </span>
                  </div>
                  <div className="mt-1.5 font-display text-lg font-bold text-ink">
                    {inv.patient.fullName}{' '}
                    <span className="font-mono text-xs font-normal text-ink-muted">({inv.patient.uhid})</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canCollect && inv.balanceDueCents > 0 && (
                    <button
                      onClick={() => {
                        setPayTarget(inv);
                        setPayDollars((inv.balanceDueCents / 100).toFixed(2));
                        setPayRef('');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-deep px-3 py-2 text-xs font-semibold text-white hover:bg-teal-bright"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      Collect Payment
                    </button>
                  )}
                  {isFinance && inv.status !== 'REFUNDED' && (
                    <button
                      onClick={() => {
                        setDiscTarget(inv);
                        setDiscDollars((inv.discountCents / 100).toFixed(2));
                        setDiscReason(inv.discountReason ?? 'Authorized clinical waiver');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle"
                    >
                      <Percent className="h-3.5 w-3.5" />
                      Discount
                    </button>
                  )}
                  {isFinance && refundableCents > 0 && (
                    <button
                      onClick={() => {
                        setRefundTarget(inv);
                        setRefundDollars((refundableCents / 100).toFixed(2));
                        setRefundReason('');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-crimson/35 bg-crimson-soft px-3 py-2 text-xs font-semibold text-crimson"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Refund
                    </button>
                  )}
                </div>
              </div>

              {/* Financial Breakdown Grid */}
              <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-canvas p-4 font-mono text-xs sm:grid-cols-5">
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

              {/* Line Items & Ledger Entries */}
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">Invoice Items</div>
                  <div className="mt-1.5 divide-y divide-border rounded-lg border border-border">
                    {inv.items.map((item) => (
                      <div key={item.id} className="flex items-center justify-between px-3 py-2 text-xs">
                        <span className="text-ink">{item.description}</span>
                        <span className="font-mono font-semibold tabular-nums">{formatCents(item.lineTotalCents)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                    Append-Only Ledger ({inv.transactions.length})
                  </div>
                  <div className="mt-1.5 divide-y divide-border rounded-lg border border-border">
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
        })}
      </div>

      {/* Collect Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">Record Payment — {payTarget.invoiceNumber}</h3>
            <p className="mt-1 font-mono text-xs text-ink-muted">
              Balance Due: {formatCents(payTarget.balanceDueCents)} (Partial payments supported)
            </p>
            <form onSubmit={recordPayment} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold">Amount (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={payDollars}
                  onChange={(e) => setPayDollars(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                >
                  <option value="CARD">Card / POS</option>
                  <option value="CASH">Cash</option>
                  <option value="MOBILE_BANKING">Mobile Banking</option>
                  <option value="INSURANCE">Insurance</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold">Receipt / Terminal Ref (optional)</label>
                <input
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="e.g., POS-88122"
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayTarget(null)}
                  className="rounded-lg border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-teal-deep px-5 py-2 text-xs font-semibold text-white"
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
          <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">Authorize Discount — {discTarget.invoiceNumber}</h3>
            <p className="mt-1 font-mono text-xs text-ink-muted">
              Subtotal: {formatCents(discTarget.subtotalCents)} · Optimistic lock v{discTarget.version}
            </p>
            <form onSubmit={applyDiscount} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold">Discount Amount (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={discDollars}
                  onChange={(e) => setDiscDollars(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Audit Justification</label>
                <input
                  required
                  minLength={3}
                  value={discReason}
                  onChange={(e) => setDiscReason(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDiscTarget(null)}
                  className="rounded-lg border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-teal-deep px-5 py-2 text-xs font-semibold text-white"
                >
                  Apply Discount
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Refund Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold text-crimson">
              Issue Audited Refund — {refundTarget.invoiceNumber}
            </h3>
            <p className="mt-1 font-mono text-xs text-ink-muted">
              Max Refundable Net Paid: {formatCents(refundTarget.paidCents - refundTarget.refundedCents)}
            </p>
            <form onSubmit={issueRefund} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold">Refund Amount (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={refundDollars}
                  onChange={(e) => setRefundDollars(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Refund Method</label>
                <select
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                >
                  <option value="CARD">Card Reversal</option>
                  <option value="CASH">Cash</option>
                  <option value="MOBILE_BANKING">Mobile Banking</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold">Mandatory Refund Reason</label>
                <input
                  required
                  minLength={3}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g., Cancelled diagnostic test / duplicate charge"
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRefundTarget(null)}
                  className="rounded-lg border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-crimson px-5 py-2 text-xs font-semibold text-white"
                >
                  {busy ? 'Issuing...' : 'Issue Refund'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
