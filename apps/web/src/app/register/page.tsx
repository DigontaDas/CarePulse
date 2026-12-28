'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, UserPlus } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/lib/api';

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
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const chosenBranch = form.branchId || branches[0]?.id;
    if (!chosenBranch) {
      setError('Please wait for branches to load or verify the API server is running.');
      return;
    }
    setSubmitting(true);
    try {
      await register({ ...form, branchId: chosenBranch });
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas clinical-grid-bg px-4 py-10">
      <div className="mx-auto max-w-xl">
        <div className="mb-6 flex items-center justify-between">
          <Link href="/" className="font-display text-lg font-bold text-ink">
            CarePulse
          </Link>
          <Link href="/login" className="text-xs font-semibold text-teal-deep hover:underline">
            Already registered? Sign In →
          </Link>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-7 shadow-sm">
          <div className="inline-flex items-center gap-1.5 rounded-md bg-teal-soft px-2.5 py-1 font-mono text-[11px] font-medium text-teal-deep">
            <UserPlus className="h-3.5 w-3.5" />
            Unified Cross-Branch MPI Identity
          </div>
          <h1 className="mt-3 font-display text-2xl font-bold text-ink">Create Your Patient Profile</h1>
          <p className="mt-1 text-xs text-ink-muted">
            Register once to receive a global UHID valid across Downtown, Northside, and Westgate. If you previously
            visited as a walk-in, matching your phone number automatically links your existing records.
          </p>

          {error && (
            <div className="mt-4 rounded-lg border border-crimson/30 bg-crimson-soft px-3.5 py-2.5 text-xs font-medium text-crimson">
              {error}
            </div>
          )}

          <form onSubmit={onSubmit} className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-ink">Full Name</label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="e.g., Nadia Karim"
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep focus:bg-surface"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Email</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep focus:bg-surface"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep focus:bg-surface"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Phone (Unique MPI Key)</label>
              <input
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+15554009999"
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep focus:bg-surface"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Date of Birth</label>
              <input
                type="date"
                required
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep focus:bg-surface"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Gender</label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep focus:bg-surface"
              >
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">Blood Group</label>
              <input
                value={form.bloodGroup}
                onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep focus:bg-surface"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-ink">Primary / Home Branch</label>
              <select
                value={form.branchId || branches[0]?.id || ''}
                onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm outline-none focus:border-teal-deep focus:bg-surface"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-deep px-4 py-3 text-sm font-semibold text-white transition hover:bg-teal-bright disabled:opacity-60"
              >
                {submitting ? 'Creating MPI Identity...' : 'Complete Registration'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
