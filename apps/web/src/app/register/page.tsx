'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/lib/api';
import { CarePulse3DLogo } from '@/components/CarePulse3DLogo';
import { DisabledActionHint, FieldError } from '@/components/CraftPrimitives';

export default function RegisterPage() {
  const { branches, register } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    phone: '',
    dateOfBirth: '1994-05-15',
    gender: 'FEMALE',
    bloodGroup: 'O+',
    nationalId: '',
    address: '',
    branchId: '',
  });
  const [error, setError] = useState<{ msg: string; fix: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const chosenBranch = form.branchId || branches[0]?.id;
    if (!chosenBranch) {
      setError({
        msg: 'Clinic branches could not be loaded yet.',
        fix: 'Ensure PostgreSQL and the API server are running, then reload this page.',
      });
      return;
    }
    setSubmitting(true);
    try {
      await register({ ...form, branchId: chosenBranch });
      router.push('/dashboard');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_EXISTS') {
        setError({
          msg: 'That email address is already registered.',
          fix: 'Use the Sign In link above or enter a different email address.',
        });
      } else if (err instanceof ApiError && err.code === 'PHONE_EXISTS') {
        setError({
          msg: 'A portal account is already linked to this phone number.',
          fix: 'Sign in with your existing account or double-check the phone number.',
        });
      } else if (err instanceof ApiError && err.code === 'DATABASE_UNAVAILABLE') {
        setError({
          msg: 'PostgreSQL database is currently offline.',
          fix: 'Start PostgreSQL (docker compose up -d), deploy migrations, and retry.',
        });
      } else {
        setError({
          msg: err instanceof ApiError ? err.message : 'Unable to complete registration.',
          fix: 'Check your details above and try again.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-surface-subtle/50 px-4 py-10">
      <div className="mx-auto max-w-xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-white px-3.5 py-2 text-xs font-semibold text-ink shadow-2xs transition hover:border-slate-400 hover:bg-surface-subtle"
            >
              <span aria-hidden="true">←</span>
              <span>Back to Home</span>
            </Link>
            <Link href="/" className="hidden items-center gap-2.5 sm:flex">
              <CarePulse3DLogo size="sm" />
              <span className="font-display text-lg font-extrabold text-ink">CarePulse</span>
            </Link>
          </div>
          <Link href="/login" className="text-xs font-semibold text-[#0e7490] hover:underline">
            Already registered? Sign In →
          </Link>
        </div>

        <div className="rounded-3xl border border-border bg-white p-7 shadow-xs">
          <h1 className="font-display text-3xl font-extrabold text-[#04392C]">Create Your Patient Profile</h1>
          <p className="mt-2 max-w-[52ch] text-xs leading-relaxed text-ink-muted">
            Register once to receive a global UHID valid across Downtown, Northside, and Westgate. If you previously
            visited as a walk-in, entering the same phone number links your existing records automatically.
          </p>

          {error && <FieldError message={error.msg} fix={error.fix} />}

          <form onSubmit={onSubmit} className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="reg-name" className="block text-xs font-semibold text-ink">
                Full Name
              </label>
              <input
                id="reg-name"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="e.g., Nadia Karim"
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm outline-none focus:border-[#04392C] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-xs font-semibold text-ink">
                Email
              </label>
              <input
                id="reg-email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm outline-none focus:border-[#04392C] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="reg-password" className="block text-xs font-semibold text-ink">
                Strong Password (8+ chars, A-z, 0-9, symbol)
              </label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="e.g., CarePulse@2026"
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm outline-none focus:border-[#04392C] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="reg-phone" className="block text-xs font-semibold text-ink">
                Phone (Unique MPI Key)
              </label>
              <input
                id="reg-phone"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+15554009999"
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm outline-none focus:border-[#04392C] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="reg-dob" className="block text-xs font-semibold text-ink">
                Date of Birth
              </label>
              <input
                id="reg-dob"
                type="date"
                required
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm outline-none focus:border-[#04392C] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="reg-gender" className="block text-xs font-semibold text-ink">
                Gender
              </label>
              <select
                id="reg-gender"
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm outline-none focus:border-[#04392C] focus:bg-white"
              >
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </select>
            </div>

            <div>
              <label htmlFor="reg-blood" className="block text-xs font-semibold text-ink">
                Blood Group
              </label>
              <input
                id="reg-blood"
                value={form.bloodGroup}
                onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm outline-none focus:border-[#04392C] focus:bg-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="reg-branch" className="block text-xs font-semibold text-ink">
                Primary / Home Branch
              </label>
              <select
                id="reg-branch"
                value={form.branchId || branches[0]?.id || ''}
                onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm outline-none focus:border-[#04392C] focus:bg-white"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
              {branches.length === 0 && (
                <div className="mt-1.5">
                  <DisabledActionHint reason="Waiting for clinic branches from API — confirm PostgreSQL is running." />
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={submitting || branches.length === 0}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D94826] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#b8381b] disabled:opacity-50"
              >
                <span>{submitting ? 'Creating MPI Identity...' : 'Complete Registration'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
