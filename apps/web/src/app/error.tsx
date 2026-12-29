'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { CarePulse3DLogo } from '@/components/CarePulse3DLogo';

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('CarePulse UI Error Boundary caught:', error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7F6F2] px-4 py-12">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <CarePulse3DLogo size="sm" />
          <span className="font-mono text-xs font-bold uppercase tracking-widest text-crimson">
            Runtime Recovery
          </span>
        </div>
        <h1 className="mt-4 font-display text-2xl font-extrabold text-ink">Something interrupted this view</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          Your clinical records and database transactions remain completely safe. Retry rendering this view or return to
          the main workspace.
        </p>
        {error.digest && (
          <div className="mt-3 rounded-lg bg-surface-subtle px-3 py-2 font-mono text-[11px] text-ink-muted">
            Error Reference: {error.digest}
          </div>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-xl bg-[#0F172A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Try Again
          </button>
          <Link
            href="/"
            className="rounded-xl border border-border px-5 py-2.5 text-xs font-semibold text-ink hover:bg-surface-subtle"
          >
            Return to Home
          </Link>
        </div>
      </div>
    </div>
  );
}
