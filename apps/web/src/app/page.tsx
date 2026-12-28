import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  CalendarCheck2,
  CreditCard,
  FlaskConical,
  MonitorPlay,
  ShieldCheck,
} from 'lucide-react';

export default function LandingPage() {
  const pillars = [
    {
      num: '01',
      title: 'Zero Double-Booking & Emergency Cascades',
      desc: 'PostgreSQL row-level locking + partial unique slot indexes guarantee conflict-free scheduling. Emergency doctor leaves atomically flag bookings, dispatch outbox alerts, and open a one-click reception recovery queue.',
      icon: CalendarCheck2,
    },
    {
      num: '02',
      title: 'Zero-Refresh Live Waiting Room Queue',
      desc: 'Concurrency-safe serial issuance with Socket.IO broadcasts to waiting-room TV displays and personal patient mobile trackers showing patients ahead and dynamic ETA.',
      icon: Activity,
    },
    {
      num: '03',
      title: 'Four-Eyes Diagnostic Lab Pipeline',
      desc: 'Barcode sample chain-of-custody from collection to analyzer entry to Pathologist digital SHA-256 sign-off—automatically notifying patients and publishing cross-branch printable reports.',
      icon: FlaskConical,
    },
    {
      num: '04',
      title: 'Integer-Cent Ledger, Optimistic Locks & Audit Trail',
      desc: 'Immutable payment & refund ledger with overpayment guards, versioned record conflict detection (409 Conflict), and append-only before/after JSON audit logs across all branches.',
      icon: CreditCard,
    },
  ];

  return (
    <div className="min-h-screen bg-canvas clinical-grid-bg">
      {/* Top Bar */}
      <header className="border-b border-border bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-deep font-display text-lg font-extrabold text-white">
              CP
            </div>
            <div>
              <div className="font-display text-base font-bold leading-none text-ink">CarePulse</div>
              <div className="mt-0.5 font-mono text-[10px] uppercase tracking-widest text-ink-muted">
                Multi-Branch Clinical Operations
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/queue-board"
              className="hidden items-center gap-2 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-surface-subtle sm:inline-flex"
            >
              <MonitorPlay className="h-3.5 w-3.5 text-teal-deep" />
              Live Queue Board
            </Link>
            <Link
              href="/register"
              className="rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
            >
              Patient Register
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-deep px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-bright"
            >
              Sign In / Demo Roles
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Asymmetric Hero */}
      <main className="mx-auto max-w-7xl px-6 py-16 lg:py-24">
        <div className="grid items-start gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-teal-deep/20 bg-teal-soft px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-teal-deep">
              <span className="h-2 w-2 rounded-full bg-teal-deep live-pulse" />
              3 Branches · Unified MPI · Real-Time Sync
            </div>

            <h1 className="mt-6 font-display text-4xl font-extrabold leading-[1.06] text-ink sm:text-6xl">
              Dependable clinical operations, engineered for real-world scale.
            </h1>

            <p className="mt-6 max-w-2xl text-base leading-relaxed text-ink-muted sm:text-lg">
              CarePulse replaces fragmented spreadsheets, phone queues, and manual report handoffs with a single
              transaction-safe platform built for patients, doctors, receptionists, diagnostic labs, pathologists,
              and multi-branch finance teams.
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-xl bg-teal-deep px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-bright"
              >
                Launch 7-Role Interactive Demo
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/queue-board"
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-6 py-3.5 text-sm font-semibold text-ink transition hover:bg-surface-subtle"
              >
                <MonitorPlay className="h-4 w-4 text-teal-deep" />
                Open Public Waiting-Room Display
              </Link>
            </div>
          </div>

          {/* Right Clinical Telemetry Card */}
          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-lg">
              <div className="flex items-center justify-between bg-teal-rail px-5 py-4 text-white">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-teal-200">
                    Architecture Guarantees
                  </div>
                  <div className="mt-0.5 font-display text-lg font-bold">Production Engineering Controls</div>
                </div>
                <ShieldCheck className="h-6 w-6 text-teal-200" />
              </div>
              <div className="divide-y divide-border p-5">
                {[
                  ['Double-Booking Guard', 'SELECT FOR UPDATE + Partial Unique Index'],
                  ['Concurrent Edit Safety', 'Optimistic Locking (version -> 409 Diff)'],
                  ['Lab Sign-Off Integrity', 'Four-Eyes RBAC + SHA-256 Digest'],
                  ['Financial Precision', 'Integer-Cent Ledger + Idempotency Keys'],
                  ['Reliable Alerts', 'Transactional Outbox + Socket.IO Rooms'],
                  ['Privacy & Traceability', 'IDOR Guards + Append-Only Audit Logs'],
                ].map(([label, detail]) => (
                  <div key={label} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                    <span className="text-xs font-semibold text-ink">{label}</span>
                    <span className="rounded bg-surface-subtle px-2 py-1 font-mono text-[11px] text-teal-deep">
                      {detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 4 Cohesive Pillars */}
        <section className="mt-20 grid gap-5 md:grid-cols-2">
          {pillars.map((p) => {
            const Icon = p.icon;
            return (
              <div
                key={p.num}
                className="group rounded-2xl border border-border bg-surface p-6 transition hover:border-teal-deep/40 hover:shadow-md"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-teal-deep">PILLAR {p.num}</span>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-soft text-teal-deep">
                    <Icon className="h-5 w-5" />
                  </div>
                </div>
                <h2 className="mt-4 font-display text-xl font-bold text-ink">{p.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-ink-muted">{p.desc}</p>
              </div>
            );
          })}
        </section>
      </main>
    </div>
  );
}
