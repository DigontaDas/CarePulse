'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest, createIdempotencyKey } from '@/lib/api';
import type { LabTestCatalogItem, PatientRecord } from '@/lib/types';
import { formatCents } from '@/components/StatusBadge';
import {
  AnimatedCheckmark,
  DisabledActionHint,
  FieldError,
  ProgressActionButton,
  SkeletonRows,
} from '@/components/CraftPrimitives';

interface PreventivePackage {
  code: 'EXEC-FULL' | 'CARDIO-MET' | 'THYROID-DM';
  name: string;
  tagline: string;
  recommendedFor: string;
  discountPercent: number;
  subtotalCents: number;
  discountCents: number;
  netPriceCents: number;
  tests: Array<{
    id: string;
    code: string;
    name: string;
    sampleType: string;
    turnaroundMinutes: number;
    priceCents: number;
  }>;
}

interface CheckoutReceipt {
  invoice: {
    id: string;
    invoiceNumber: string;
    subtotalCents: number;
    discountCents: number;
    totalCents: number;
    paidCents: number;
    balanceDueCents: number;
    status: string;
    branch: { code: string; name: string };
  };
  orders: Array<{
    id: string;
    orderNumber: string;
    test: { code: string; name: string; sampleType: string; turnaroundMinutes: number };
  }>;
  transaction: { id: string; method: string; referenceCode: string | null; amountCents: number } | null;
}

function StoreCheckoutContent() {
  const { user, branches, refreshNotifications } = useAuth();
  const searchParams = useSearchParams();

  const [packages, setPackages] = useState<PreventivePackage[]>([]);
  const [tests, setTests] = useState<LabTestCatalogItem[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedPackage, setSelectedPackage] = useState<PreventivePackage['code'] | null>(null);
  const [selectedTestCodes, setSelectedTestCodes] = useState<string[]>([]);
  const [branchId, setBranchId] = useState('');
  const [patientId, setPatientId] = useState('');
  const [paymentMode, setPaymentMode] = useState<'CARD' | 'MOBILE_BANKING' | 'INSURANCE' | 'PAY_AT_CLINIC'>('CARD');
  const [cardLast4, setCardLast4] = useState('4242');
  const [paymentRefInput, setPaymentRefInput] = useState('');
  const [confirmVerified, setConfirmVerified] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ msg: string; fix: string } | null>(null);
  const [receipt, setReceipt] = useState<CheckoutReceipt | null>(null);

  const loadCatalog = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: { packages: PreventivePackage[]; tests: LabTestCatalogItem[] } }>(
        '/billing/packages'
      );
      setPackages(res.data.packages);
      setTests(res.data.tests);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog().catch(() => {});
  }, [loadCatalog]);

  // Honor deep-link query params from Landing Page ("Buy Panel" or "Order Bundle")
  useEffect(() => {
    const pkgParam = searchParams.get('package')?.toUpperCase();
    const testParam = searchParams.get('test')?.toUpperCase();
    if (pkgParam && ['EXEC-FULL', 'CARDIO-MET', 'THYROID-DM'].includes(pkgParam)) {
      setSelectedPackage(pkgParam as PreventivePackage['code']);
    }
    if (testParam) {
      setSelectedTestCodes((prev) => (prev.includes(testParam) ? prev : [...prev, testParam]));
    }
  }, [searchParams]);

  useEffect(() => {
    if (!branchId && branches.length > 0) {
      setBranchId(user?.branchId ?? branches[0].id);
    }
  }, [branches, branchId, user?.branchId]);

  useEffect(() => {
    if (user && user.role !== 'PATIENT') {
      apiRequest<{ data: PatientRecord[] }>('/patients?limit=50')
        .then((res) => {
          setPatients(res.data);
          if (res.data[0]) setPatientId((prev) => prev || res.data[0].id);
        })
        .catch(() => {});
    }
  }, [user]);

  const activePkg = useMemo(
    () => (selectedPackage ? packages.find((p) => p.code === selectedPackage) ?? null : null),
    [packages, selectedPackage]
  );

  const includedCodes = useMemo(() => {
    const set = new Set<string>(selectedTestCodes);
    if (activePkg) {
      for (const t of activePkg.tests) set.add(t.code);
    }
    return Array.from(set);
  }, [activePkg, selectedTestCodes]);

  const pricing = useMemo(() => {
    const chosenTests = tests.filter((t) => includedCodes.includes(t.code));
    const subtotalCents = chosenTests.reduce((sum, t) => sum + t.priceCents, 0);
    const discountCents = activePkg ? activePkg.discountCents : 0;
    const totalCents = Math.max(0, subtotalCents - discountCents);
    return { chosenTests, subtotalCents, discountCents, totalCents };
  }, [tests, includedCodes, activePkg]);

  function toggleTestCode(code: string) {
    setSelectedTestCodes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  }

  const paymentRefReady =
    paymentMode === 'PAY_AT_CLINIC' ||
    (paymentMode === 'CARD' ? cardLast4.replace(/\D/g, '').length === 4 : paymentRefInput.trim().length >= 4);

  const canSubmit =
    includedCodes.length > 0 &&
    Boolean(branchId) &&
    (user?.role === 'PATIENT' || Boolean(patientId)) &&
    paymentRefReady &&
    confirmVerified &&
    !busy;

  async function completeCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    const computedRef =
      paymentMode === 'PAY_AT_CLINIC'
        ? undefined
        : paymentMode === 'CARD'
          ? `CARD-${cardLast4.replace(/\D/g, '').slice(-4)}-${Date.now().toString(36).toUpperCase().slice(-4)}`
          : paymentRefInput.trim().toUpperCase();
    try {
      const res = await apiRequest<{ data: CheckoutReceipt }>('/billing/self-checkout', {
        method: 'POST',
        idempotencyKey: createIdempotencyKey('store-checkout'),
        body: {
          branchId,
          ...(user?.role !== 'PATIENT' ? { patientId } : {}),
          ...(selectedPackage ? { packageCode: selectedPackage } : {}),
          ...(selectedTestCodes.length > 0 ? { testCodes: selectedTestCodes } : {}),
          paymentMode,
          referenceCode: computedRef,
          confirmVerified: true,
          notes: notes.trim() || undefined,
        },
      });
      setReceipt(res.data);
      setSelectedPackage(null);
      setSelectedTestCodes([]);
      setConfirmVerified(false);
      setPaymentRefInput('');
      await refreshNotifications();
    } catch (err) {
      setError({
        msg: err instanceof ApiError ? err.message : 'Unable to complete checkout.',
        fix: 'Verify branch selection and chosen diagnostic panels, then retry safely (protected by Idempotency-Key).',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#4F46E5]">
            Self-Service Diagnostic Store &amp; Checkout
          </div>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-ink">Health Packages &amp; Lab Checkout</h1>
          <p className="mt-1 max-w-[62ch] text-sm text-ink-muted">
            Purchase preventive bundles or à la carte diagnostic panels directly. Prices are calculated authoritatively on
            the server, immediately creating barcoded lab orders, an invoice, and an HTML email receipt.
          </p>
        </div>
        <Link
          href="/dashboard/appointments"
          className="rounded-xl border border-border bg-white px-4 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle"
        >
          Need a Doctor Consultation Instead? Book Slot →
        </Link>
      </div>

      {/* Confirmed Order Receipt Banner */}
      {receipt && (
        <section className="stagger-card rounded-2xl border border-emerald-ok/35 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
            <div className="flex items-start gap-3">
              <AnimatedCheckmark className="mt-0.5 h-6 w-6 shrink-0 text-emerald-ok" />
              <div>
                <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-ok">
                  {receipt.invoice.status === 'PAID'
                    ? 'Order Confirmed & Paid Online'
                    : 'Order Confirmed — Pay at Clinic'}
                </div>
                <h2 className="mt-0.5 font-display text-2xl font-extrabold text-ink">
                  Invoice {receipt.invoice.invoiceNumber} · {formatCents(receipt.invoice.totalCents)}
                </h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Branch: <strong>{receipt.invoice.branch.name}</strong> · An HTML confirmation receipt has been
                  dispatched to your Inbox &amp; Email Outbox.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setReceipt(null)}
              className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink-muted hover:text-ink"
            >
              Order More
            </button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {receipt.orders.map((ord) => (
              <div key={ord.id} className="rounded-xl border border-border bg-surface-subtle/50 p-3.5 text-xs">
                <div className="font-mono font-bold text-[#0e7490]">{ord.orderNumber}</div>
                <div className="mt-1 font-semibold text-ink">{ord.test.name}</div>
                <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
                  {ord.test.sampleType} · ~{ord.test.turnaroundMinutes}m TAT
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              href="/dashboard/lab"
              className="rounded-xl bg-[#0F172A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Track Orders in Diagnostic Lab →
            </Link>
            <Link
              href="/dashboard/billing"
              className="rounded-xl border border-border bg-white px-4 py-2.5 text-xs font-semibold text-ink hover:bg-surface-subtle"
            >
              View Invoice in Billing Ledger
            </Link>
          </div>
        </section>
      )}

      {loading ? (
        <SkeletonRows rows={4} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left 8 cols: Curated Preventive Bundles + Individual Tests */}
          <div className="space-y-6 lg:col-span-8">
            <section>
              <div className="mb-3 flex items-baseline justify-between">
                <h2 className="font-display text-lg font-bold text-ink">01 · Preventive Health Bundles</h2>
                <span className="font-mono text-[11px] text-[#0e7490]">Automatic server-verified bundle savings</span>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                {packages.map((pkg) => {
                  const active = selectedPackage === pkg.code;
                  return (
                    <button
                      key={pkg.code}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedPackage(active ? null : pkg.code)}
                      className={`flex h-full flex-col justify-between rounded-2xl border p-5 text-left transition-all ${
                        active
                          ? 'border-[#0F172A] bg-[#0B1320] text-white shadow-md ring-2 ring-[#E5482B]/40'
                          : 'border-border bg-white text-ink hover:border-slate-400 hover:shadow-xs'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                              active ? 'bg-[#E5482B] text-white' : 'bg-amber-soft text-[#b45309]'
                            }`}
                          >
                            SAVE {pkg.discountPercent}%
                          </span>
                          <span className={`font-mono text-[10px] ${active ? 'text-sky-300' : 'text-ink-muted'}`}>
                            {pkg.tests.length} panels
                          </span>
                        </div>
                        <h3 className="mt-3 font-display text-base font-extrabold leading-snug">{pkg.name}</h3>
                        <p className={`mt-1.5 text-xs leading-relaxed ${active ? 'text-slate-300' : 'text-ink-muted'}`}>
                          {pkg.tagline}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-1">
                          {pkg.tests.map((t) => (
                            <span
                              key={t.code}
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                                active ? 'bg-white/10 text-sky-200' : 'bg-surface-subtle text-ink-muted'
                              }`}
                            >
                              {t.code}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="mt-4 flex items-baseline justify-between border-t border-current/10 pt-3">
                        <div>
                          <span
                            className={`font-mono text-xs line-through ${
                              active ? 'text-slate-400' : 'text-ink-muted'
                            }`}
                          >
                            {formatCents(pkg.subtotalCents)}
                          </span>
                          <div className="font-mono text-xl font-extrabold tabular-nums">
                            {formatCents(pkg.netPriceCents)}
                          </div>
                        </div>
                        <span className="font-mono text-[11px] font-bold">
                          {active ? '✓ Selected' : 'Select →'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Individual Diagnostic Lab Tests */}
            <section>
              <div className="mb-3 flex items-baseline justify-between">
                <h2 className="font-display text-lg font-bold text-ink">02 · Individual Diagnostic Panels</h2>
                <span className="font-mono text-[11px] text-ink-muted">Tap any test to add or remove</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {tests.map((test) => {
                  const viaBundle = Boolean(activePkg?.tests.some((t) => t.code === test.code));
                  const inCart = selectedTestCodes.includes(test.code) || viaBundle;
                  return (
                    <button
                      key={test.id}
                      type="button"
                      disabled={viaBundle}
                      onClick={() => toggleTestCode(test.code)}
                      className={`flex items-center justify-between gap-4 rounded-xl border p-4 text-left transition ${
                        inCart
                          ? 'border-[#0e7490] bg-cyan-soft/50 ring-1 ring-[#0e7490]/30'
                          : 'border-border bg-white hover:border-slate-400'
                      } disabled:cursor-default`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#0e7490]">{test.code}</span>
                          {viaBundle && (
                            <span className="rounded bg-[#0F172A] px-1.5 py-0.5 font-mono text-[9px] font-bold text-sky-300">
                              IN BUNDLE
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate font-semibold text-ink">{test.name}</div>
                        <div className="font-mono text-[10px] text-ink-muted">
                          {test.sampleType} · ~{test.turnaroundMinutes}m report
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono text-base font-extrabold tabular-nums text-ink">
                          {formatCents(test.priceCents)}
                        </div>
                        <div className="font-mono text-[10px] font-bold text-[#0e7490]">
                          {viaBundle ? 'Included' : inCart ? '✓ Added' : '+ Add'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Right 4 cols: Sticky Live Checkout Cart */}
          <aside className="lg:col-span-4">
            <form
              onSubmit={completeCheckout}
              className="sticky top-24 space-y-4 rounded-2xl border border-border bg-white p-6 shadow-sm"
            >
              <div className="border-b border-border pb-3">
                <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#E5482B]">
                  Order Summary &amp; Checkout
                </div>
                <h2 className="mt-0.5 font-display text-lg font-extrabold text-ink">
                  {pricing.chosenTests.length} Panel(s) Selected
                </h2>
              </div>

              {error && <FieldError message={error.msg} fix={error.fix} />}

              {pricing.chosenTests.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-surface-subtle/40 p-5 text-center text-xs text-ink-muted">
                  Choose a preventive bundle or tap individual diagnostic tests on the left to build your order.
                </div>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border bg-surface-subtle/40 px-3.5 py-1 text-xs">
                  {pricing.chosenTests.map((t) => (
                    <div key={t.code} className="flex items-center justify-between py-2">
                      <span className="font-medium text-ink">
                        {t.name} <span className="font-mono text-[10px] text-ink-muted">({t.code})</span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums">{formatCents(t.priceCents)}</span>
                    </div>
                  ))}
                </div>
              )}

              {user?.role !== 'PATIENT' && (
                <div>
                  <label htmlFor="store-patient" className="block text-xs font-semibold text-ink">
                    Patient (Unified MPI)
                  </label>
                  <select
                    id="store-patient"
                    required
                    value={patientId}
                    onChange={(e) => setPatientId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.uhid})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="store-branch" className="block text-xs font-semibold text-ink">
                  Sample Collection Branch
                </label>
                <select
                  id="store-branch"
                  required
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="store-paymode" className="block text-xs font-semibold text-ink">
                  Payment Method
                </label>
                <select
                  id="store-paymode"
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as typeof paymentMode)}
                  className="mt-1 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                >
                  <option value="CARD">Card — Instant Online Payment (Simulated)</option>
                  <option value="MOBILE_BANKING">Mobile Banking — Instant Checkout</option>
                  <option value="INSURANCE">Insurance Pre-Authorization</option>
                  <option value="PAY_AT_CLINIC">Pay Later at Clinic Desk</option>
                </select>
              </div>

              {paymentMode === 'CARD' && (
                <div>
                  <label htmlFor="store-card" className="block text-xs font-semibold text-ink">
                    Verified Card Last 4 Digits (Required, Simulated)
                  </label>
                  <input
                    id="store-card"
                    maxLength={4}
                    value={cardLast4}
                    onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, ''))}
                    placeholder="4242"
                    className="mt-1 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 font-mono text-sm"
                  />
                </div>
              )}

              {(paymentMode === 'MOBILE_BANKING' || paymentMode === 'INSURANCE') && (
                <div>
                  <label htmlFor="store-payref" className="block text-xs font-semibold text-ink">
                    {paymentMode === 'INSURANCE'
                      ? 'Insurance Pre-Auth / Policy Reference (Required)'
                      : 'Mobile Banking Transaction Reference (Required)'}
                  </label>
                  <input
                    id="store-payref"
                    required
                    minLength={4}
                    value={paymentRefInput}
                    onChange={(e) => setPaymentRefInput(e.target.value)}
                    placeholder={paymentMode === 'INSURANCE' ? 'e.g., INS-AUTH-8821' : 'e.g., MFS-TXN-4490'}
                    className="mt-1 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 font-mono text-sm uppercase"
                  />
                </div>
              )}

              <div>
                <label htmlFor="store-notes" className="block text-xs font-semibold text-ink">
                  Optional Clinical Note (e.g., Fasting status)
                </label>
                <input
                  id="store-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="10-hour overnight fast"
                  className="mt-1 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>

              {/* Transparent Upfront Price Breakdown */}
              <div className="space-y-1.5 border-t border-border pt-3 font-mono text-xs">
                <div className="flex justify-between text-ink-muted">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatCents(pricing.subtotalCents)}</span>
                </div>
                {pricing.discountCents > 0 && (
                  <div className="flex justify-between text-emerald-ok">
                    <span>Bundle Savings</span>
                    <span className="tabular-nums">-{formatCents(pricing.discountCents)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-2 text-base font-extrabold text-ink">
                  <span>Total Due</span>
                  <span className="tabular-nums">{formatCents(pricing.totalCents)}</span>
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-surface-subtle/40 p-3 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={confirmVerified}
                  onChange={(e) => setConfirmVerified(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-border accent-[#04392C]"
                />
                <span>
                  I have verified the collection branch, selected diagnostic panels, and total amount (
                  <strong>{formatCents(pricing.totalCents)}</strong>) before checkout.
                </span>
              </label>

              {!canSubmit && (
                <DisabledActionHint
                  reason={
                    pricing.chosenTests.length === 0
                      ? 'Select at least one bundle or lab panel above to unlock checkout.'
                      : !paymentRefReady
                        ? 'Enter a valid 4+ character payment reference or card last 4 digits.'
                        : 'Tick the verification checkbox above to confirm order details before payment.'
                  }
                />
              )}

              <ProgressActionButton
                type="submit"
                busy={busy}
                disabled={!canSubmit}
                label={
                  paymentMode === 'PAY_AT_CLINIC'
                    ? `Confirm Order (${formatCents(pricing.totalCents)})`
                    : `Pay & Place Order (${formatCents(pricing.totalCents)})`
                }
                busyLabel="Processing Transaction..."
                className="w-full rounded-xl bg-[#E5482B] px-4 py-3 text-sm font-semibold text-white shadow-xs hover:bg-[#c83b21]"
              />
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}

export default function StoreCheckoutPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={4} />}>
      <StoreCheckoutContent />
    </Suspense>
  );
}
