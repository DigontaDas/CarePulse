'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, KeyRound, ShieldCheck, UserCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/lib/api';

const DEMO_ACCOUNTS = [
  {
    role: 'PATIENT',
    label: 'Patient Portal',
    name: 'Amina Rahman',
    email: 'patient@carepulse.health',
    scope: 'Unified MPI · Live Queue #3 · Signed Reports',
  },
  {
    role: 'RECEPTIONIST',
    label: 'Branch Receptionist',
    name: 'Maya Lin (DTN)',
    email: 'reception.downtown@carepulse.health',
    scope: 'Booking · Check-In · Recovery Queue · Payments',
  },
  {
    role: 'DOCTOR',
    label: 'Cardiologist',
    name: 'Dr. Aris Thorne',
    email: 'doctor@carepulse.health',
    scope: 'Consult Queue · Lab Orders · Emergency Override',
  },
  {
    role: 'LAB_TECH',
    label: 'Laboratory Technician',
    name: 'Nadia Okafor (DTN)',
    email: 'labtech@carepulse.health',
    scope: 'Sample Barcode · Analyzer Entry (Cannot Sign Off)',
  },
  {
    role: 'PATHOLOGIST',
    label: 'Authorized Pathologist',
    name: 'Dr. Henrik Lindholm',
    email: 'pathologist@carepulse.health',
    scope: 'Four-Eyes Review · SHA-256 Sign-Off & Publish',
  },
  {
    role: 'FINANCE_ADMIN',
    label: 'Finance Controller',
    name: 'Priya Subramanian',
    email: 'finance@carepulse.health',
    scope: 'Discounts · Partial Payments · Audited Refunds',
  },
  {
    role: 'SUPER_ADMIN',
    label: 'Executive Super Admin',
    name: 'Evelyn Vance',
    email: 'admin@carepulse.health',
    scope: 'All 3 Branches · Analytics · Audit Diffs · Outbox',
  },
];

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('admin@carepulse.health');
  const [password, setPassword] = useState('CarePulse@2026');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleLogin(targetEmail: string, targetPassword: string) {
    setError(null);
    setSubmitting(true);
    try {
      await login(targetEmail, targetPassword);
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to connect to CarePulse API.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas clinical-grid-bg px-4 py-10 lg:py-14">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-deep font-display text-lg font-extrabold text-white">
              CP
            </div>
            <span className="font-display text-lg font-bold text-ink">CarePulse</span>
          </Link>
          <Link href="/register" className="text-xs font-semibold text-teal-deep hover:underline">
            New Patient? Register MPI Profile →
          </Link>
        </div>

        <div className="grid gap-8 lg:grid-cols-12">
          {/* Standard Sign-In Card */}
          <div className="rounded-2xl border border-border bg-surface p-7 shadow-sm lg:col-span-5">
            <div className="inline-flex items-center gap-1.5 rounded-md bg-teal-soft px-2.5 py-1 font-mono text-[11px] font-medium text-teal-deep">
              <KeyRound className="h-3.5 w-3.5" />
              JWT + Rotating HttpOnly Cookie
            </div>
            <h1 className="mt-4 font-display text-2xl font-bold text-ink">Sign in to CarePulse</h1>
            <p className="mt-1.5 text-sm text-ink-muted">
              Enter your credentials or select any seeded clinical role on the right to explore RBAC in action.
            </p>

            {error && (
              <div className="mt-4 rounded-lg border border-crimson/30 bg-crimson-soft px-3.5 py-2.5 text-xs font-medium text-crimson">
                {error}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleLogin(email, password);
              }}
              className="mt-6 space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-ink">Email address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-sm outline-none focus:border-teal-deep focus:bg-surface"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-sm outline-none focus:border-teal-deep focus:bg-surface"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-deep px-4 py-3 text-sm font-semibold text-white transition hover:bg-teal-bright disabled:opacity-60"
              >
                {submitting ? 'Authenticating...' : 'Sign In'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="mt-6 rounded-xl border border-border bg-canvas p-3.5 text-xs text-ink-muted">
              <div className="flex items-center gap-1.5 font-semibold text-ink">
                <ShieldCheck className="h-4 w-4 text-teal-deep" />
                Demo Password for All 7 Roles
              </div>
              <code className="mt-1 block font-mono text-teal-deep">CarePulse@2026</code>
            </div>
          </div>

          {/* 1-Click 7-Role Evaluator Switcher */}
          <div className="rounded-2xl border border-border bg-surface p-7 shadow-sm lg:col-span-7">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-ink">One-Click Role Evaluator</h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Real server-side bcrypt + JWT sign-in for each role across Downtown, Northside, and Westgate.
                </p>
              </div>
              <UserCheck className="h-5 w-5 text-teal-deep" />
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setEmail(acct.email);
                    setPassword('CarePulse@2026');
                    handleLogin(acct.email, 'CarePulse@2026');
                  }}
                  className="group rounded-xl border border-border bg-canvas p-3.5 text-left transition hover:border-teal-deep hover:bg-teal-soft/30 disabled:opacity-60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-teal-rail px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                      {acct.role}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-ink-muted transition group-hover:translate-x-0.5 group-hover:text-teal-deep" />
                  </div>
                  <div className="mt-2 font-display text-sm font-bold text-ink">{acct.name}</div>
                  <div className="font-mono text-[11px] text-teal-deep">{acct.email}</div>
                  <div className="mt-1.5 text-[11px] leading-snug text-ink-muted">{acct.scope}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
