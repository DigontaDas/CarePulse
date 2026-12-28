'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/lib/api';
import { FieldError } from '@/components/CraftPrimitives';
import { CarePulse3DLogo } from '@/components/CarePulse3DLogo';
import { MagneticWrap } from '@/components/MotionPrimitives';

const DEMO_ACCOUNTS = [
  {
    role: 'PATIENT',
    name: 'Amina Rahman',
    email: 'patient@carepulse.health',
    scope: 'Unified MPI · Live Queue #3 · Signed Reports',
    accentClass: 'border-l-[#04392C]',
    tagClass: 'text-[#04392C] bg-[#e6f4ef]',
  },
  {
    role: 'RECEPTIONIST',
    name: 'Maya Lin (DTN)',
    email: 'reception.downtown@carepulse.health',
    scope: 'Booking · Check-In · Recovery Queue · Payments',
    accentClass: 'border-l-[#0e7490]',
    tagClass: 'text-[#0e7490] bg-[#e6f6fa]',
  },
  {
    role: 'DOCTOR',
    name: 'Dr. Aris Thorne',
    email: 'doctor@carepulse.health',
    scope: 'Consult Queue · Lab Orders · Emergency Override',
    accentClass: 'border-l-[#0f5b4f]',
    tagClass: 'text-[#0f5b4f] bg-[#e7f5f2]',
  },
  {
    role: 'LAB_TECH',
    name: 'Nadia Okafor (DTN)',
    email: 'labtech@carepulse.health',
    scope: 'Sample Barcode · Bench Results (Cannot Sign Off)',
    accentClass: 'border-l-[#0369a1]',
    tagClass: 'text-[#0369a1] bg-[#e7f3fc]',
  },
  {
    role: 'PATHOLOGIST',
    name: 'Dr. Henrik Lindholm',
    email: 'pathologist@carepulse.health',
    scope: 'Four-Eyes Review · SHA-256 Sign-Off & Publish',
    accentClass: 'border-l-[#4338ca]',
    tagClass: 'text-[#4338ca] bg-[#eef0ff]',
  },
  {
    role: 'FINANCE_ADMIN',
    name: 'Priya Subramanian',
    email: 'finance@carepulse.health',
    scope: 'Discounts · Partial Payments · Audited Refunds',
    accentClass: 'border-l-[#b45309]',
    tagClass: 'text-[#b45309] bg-[#fef4e5]',
  },
  {
    role: 'SUPER_ADMIN',
    name: 'Evelyn Vance',
    email: 'admin@carepulse.health',
    scope: 'All 3 Branches · Analytics · Audit Diffs · Outbox',
    accentClass: 'border-l-[#D94826]',
    tagClass: 'text-[#D94826] bg-[#fcece7]',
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
  const [activeSubmittingEmail, setActiveSubmittingEmail] = useState<string | null>(null);

  async function handleLogin(targetEmail: string, targetPassword: string) {
    setError(null);
    setSubmitting(true);
    setActiveSubmittingEmail(targetEmail);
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
          fix: 'Connect your Supabase or local PostgreSQL DATABASE_URL in apps/api/.env, run migrations & seed, then retry.',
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
      setActiveSubmittingEmail(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F7F5] px-4 py-10 lg:py-14">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex items-center justify-between border-b border-border pb-5">
          <Link href="/" className="flex items-center gap-3">
            <CarePulse3DLogo size="sm" />
            <span className="font-display text-lg font-extrabold text-[#04392C]">CarePulse</span>
          </Link>
          <Link href="/register" className="text-xs font-semibold text-[#04392C] hover:underline">
            New Patient? Create Unified MPI Profile →
          </Link>
        </div>

        <div className="grid gap-8 lg:grid-cols-12">
          {/* Standard Sign-In Card */}
          <div className="rounded-2xl border border-border bg-white p-7 shadow-2xs lg:col-span-5">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
              Identity &amp; Access
            </div>
            <h1 className="mt-1 font-display text-3xl font-extrabold text-[#04392C]">Sign in to CarePulse</h1>
            <p className="mt-2 max-w-[44ch] text-sm text-ink-muted">
              Sign in with clinic credentials, or launch any seeded role on the right to evaluate server-side RBAC.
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
                  className="mt-1.5 w-full rounded-xl border border-border bg-[#F8FAF9] px-3.5 py-2.5 text-sm outline-none focus:border-[#04392C] focus:bg-white focus:ring-2 focus:ring-[#04392C]/12"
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
                  className="mt-1.5 w-full rounded-xl border border-border bg-[#F8FAF9] px-3.5 py-2.5 text-sm outline-none focus:border-[#04392C] focus:bg-white focus:ring-2 focus:ring-[#04392C]/12"
                />
              </div>
              <MagneticWrap className="w-full">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D94826] px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#b8381b] disabled:opacity-60"
                >
                  <span>{submitting ? 'Signing In...' : 'Sign In to Workspace'}</span>
                  <span aria-hidden="true">→</span>
                </button>
              </MagneticWrap>
            </form>

            <div className="mt-6 rounded-xl border border-border bg-[#F8FAF9] p-4 text-xs text-ink-muted">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Seeded Demo Password (All 7 Roles)
              </div>
              <code className="mt-1 block font-mono text-sm font-bold text-[#04392C]">CarePulse@2026</code>
            </div>
          </div>

          {/* Architectural 1-Click 7-Role Evaluator */}
          <div className="rounded-2xl border border-border bg-white p-7 shadow-2xs lg:col-span-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
              <div>
                <h2 className="font-display text-xl font-bold text-ink">One-Click 7-Role Evaluator</h2>
                <p className="mt-1 max-w-[54ch] text-xs text-ink-muted">
                  Authenticates live against Supabase PostgreSQL with bcrypt + HS256 JWT tokens across all 3 branches.
                </p>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">7 RBAC Scopes</span>
            </div>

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
                    className={`group rounded-xl border border-border border-l-4 bg-white p-4 text-left transition-all duration-150 hover:border-[#04392C]/40 hover:bg-[#FAFBFB] hover:shadow-xs disabled:opacity-60 ${acct.accentClass} ${
                      selected ? 'ring-1 ring-[#04392C]/35 bg-[#FAFBFB]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${acct.tagClass}`}>
                        {acct.role}
                      </span>
                      <span className="font-mono text-[10px] font-semibold text-ink-muted transition group-hover:text-[#04392C]">
                        {activeSubmittingEmail === acct.email ? 'Signing in...' : 'Launch →'}
                      </span>
                    </div>
                    <div className="mt-2 font-display text-sm font-bold text-ink">{acct.name}</div>
                    <div className="font-mono text-[11px] text-[#0e7490]">{acct.email}</div>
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
