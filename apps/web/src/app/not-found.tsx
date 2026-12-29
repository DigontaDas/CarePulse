import Link from 'next/link';
import { CarePulse3DLogo } from '@/components/CarePulse3DLogo';

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7F6F2] px-4 py-12">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <CarePulse3DLogo size="sm" />
          <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#0e7490]">404 · Not Found</span>
        </div>
        <h1 className="mt-4 font-display text-3xl font-extrabold text-ink">Page not found</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          The CarePulse route you requested does not exist or may have moved. Head back to the home page, sign in, or
          check the live waiting-room board.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/"
            className="rounded-xl bg-[#E5482B] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#c83b21]"
          >
            ← Back to Home
          </Link>
          <Link
            href="/dashboard"
            className="rounded-xl border border-border px-5 py-2.5 text-xs font-semibold text-ink hover:bg-surface-subtle"
          >
            Open Dashboard
          </Link>
          <Link
            href="/queue-board"
            className="rounded-xl border border-border px-5 py-2.5 text-xs font-semibold text-ink hover:bg-surface-subtle"
          >
            Live Queue Board
          </Link>
        </div>
      </div>
    </div>
  );
}
