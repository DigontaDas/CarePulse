'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/lib/api';
import { FieldError } from '@/components/CraftPrimitives';

const DEMO_ACCOUNTS = [
  {
    role: 'PATIENT',
    name: 'Amina Rahman',
    email: 'patient@carepulse.health',
    scope: 'Unified MPI · Live Queue #3 · Signed Reports',
  },
  {
    role: 'RECEPTIONIST',
    name: 'Maya Lin (DTN)',
    email: 'reception.downtown@carepulse.health',
    scope: 'Booking · Check-In · Recovery Queue · Payments',
  },
  {
    role: 'DOCTOR',
    name: 'Dr. Aris Thorne',
    email: 'doctor@carepulse.health',
    scope: 'Consult Queue · Lab Orders · Emergency Override',
  },
  {
    role: 'LAB_TECH',
    name: 'Nadia Okafor (DTN)',
    email: 'labtech@carepulse.health',
    scope: 'Sample Barcode · Bench Results (Cannot Sign Off)',
  },
  {
    role: 'PATHOLOGIST',
    name: 'Dr. Henrik Lindholm',
    email: 'pathologist@carepulse.health',
    scope: 'Four-Eyes Review · SHA-256 Sign-Off & Publish',
  },
  {
    role: 'FINANCE_ADMIN',
    name: 'Priya Subramanian',
    email: 'finance@carepulse.health',
    scope: 'Discounts · Partial Payments · Audited Refunds',
  },
  {
    role: 'SUPER_ADMIN',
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
  const [selectedRoleEmail, setSelectedRoleEmail] = useState('admin@carepulse.health');
  const [error, setError] = useState<{ msg: string; fix: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleLogin(targetEmail: string, targetPassword: string) {
    setError(null);
    setSubmitting(true);
    try {
      await login(targetEmail, targetPassword);
      router.push('/dashboard');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError({
          msg: 'Email or password did not match any active CarePulse account.',
          fix: 'Double-check your email or use CarePulse@2026 with any of the 7 seeded demo accounts.',
        });
      } else if (err instanceof ApiError && err.code === 'DATABASE_UNAVAILABLE') {
        setError({
          msg: 'PostgreSQL database is currently offline or not migrated.',
          fix: 'Start PostgreSQL (docker compose up -d), run npm run db:deploy && npm run db:seed, then retry.',
        });
      } else if (err instanceof ApiError) {
        setError({
          msg: err.message,
          fix: 'Check server status or try again in a moment.',
        });
      } else {
        setError({
          msg: 'Unable to reach the CarePulse API server on port 4000.',
          fix: 'Start the API server with npm run dev:api and retry.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-surface-subtle/50 px-4 py-10 lg:py-14">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#04392C] font-display text-sm font-extrabold text-white">
              CP
            </span>
            <span className="font-display text-lg font-bold text-[#04392C]">CarePulse</span>
          </Link>
          <Link href="/register" className="text-xs font-semibold text-[#04392C] hover:underline">
            New Patient? Create Unified MPI Profile →
          </Link>
        </div>

        <div className="grid gap-8 lg:grid-cols-12">
          {/* Standard Sign-In Card */}
          <div className="rounded-3xl border border-border bg-white p-7 shadow-xs lg:col-span-5">
            <h1 className="font-display text-3xl font-extrabold text-[#04392C]">Sign in to CarePulse</h1>
            <p className="mt-2 max-w-[44ch] text-sm text-ink-muted">
              Sign in with your clinic credentials, or click any seeded role on the right to evaluate server-side RBAC.
            </p>

            {error && <FieldError message={error.msg} fix={error.fix} />}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleLogin(email, password);
              }}
              className="mt-6 space-y-4"
            >
              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold text-ink">
                  Email address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3.5 py-2.5 text-sm outline-none focus:border-[#04392C] focus:bg-white"
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-xs font-semibold text-ink">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3.5 py-2.5 text-sm outline-none focus:border-[#04392C] focus:bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D94826] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#b8381b] disabled:opacity-60"
              >
                <span>{submitting ? 'Signing In...' : 'Sign In to Workspace'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>

            <div className="mt-6 rounded-2xl border border-border bg-surface-subtle/60 p-4 text-xs text-ink-muted">
              <div className="flex items-center gap-1.5 font-semibold text-ink">
                <ShieldCheck className="h-4 w-4 text-[#04392C]" aria-hidden="true" />
                <span>Seeded Demo Password</span>
              </div>
              <code className="mt-1 block font-mono text-sm font-semibold text-[#04392C]">CarePulse@2026</code>
            </div>
          </div>

          {/* 1-Click 7-Role Evaluator */}
          <div className="rounded-3xl border border-border bg-white p-7 shadow-xs lg:col-span-7">
            <h2 className="font-display text-xl font-bold text-ink">One-Click 7-Role Evaluator</h2>
            <p className="mt-1 max-w-[54ch] text-xs text-ink-muted">
              Authenticates against PostgreSQL with real bcrypt + JWT tokens for Downtown, Northside, and Westgate.
            </p>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((acct) => {
                const selected = selectedRoleEmail === acct.email;
                return (
                  <button
                    key={acct.email}
                    type="button"
                    aria-pressed={selected}
                    disabled={submitting}
                    onClick={() => {
                      setSelectedRoleEmail(acct.email);
                      setEmail(acct.email);
                      setPassword('CarePulse@2026');
                      handleLogin(acct.email, 'CarePulse@2026');
                    }}
                    className={`group rounded-2xl border p-4 text-left transition disabled:opacity-60 ${
                      selected
                        ? 'border-[#04392C] bg-teal-soft/50 ring-2 ring-[#04392C]/15'
                        : 'border-border bg-surface-subtle/40 hover:border-[#04392C] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#04392C] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                        {selected && <Check className="h-3 w-3" aria-hidden="true" />}
                        {acct.role}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-ink-muted transition group-hover:translate-x-0.5 group-hover:text-[#04392C]" />
                    </div>
                    <div className="mt-2 font-display text-sm font-bold text-ink">{acct.name}</div>
                    <div className="font-mono text-[11px] text-[#04392C]">{acct.email}</div>
                    <div className="mt-1.5 text-[11px] leading-snug text-ink-muted">{acct.scope}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
