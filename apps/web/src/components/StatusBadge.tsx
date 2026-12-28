'use client';

export function formatCents(cents: number): string {
  const abs = Math.abs(cents) / 100;
  const formatted = abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cents < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function formatUtcDateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.toISOString().slice(0, 10)} · ${d.toISOString().slice(11, 16)} UTC`;
}

const BADGE_STYLES: Record<string, string> = {
  CONFIRMED: 'bg-teal-soft text-teal-deep border-teal-deep/20',
  CHECKED_IN: 'bg-sky-50 text-sky-800 border-sky-200',
  WAITING: 'bg-amber-soft text-amber-alert border-amber-alert/25',
  CALLED: 'bg-amber-500 text-white border-amber-600',
  IN_CONSULTATION: 'bg-teal-deep text-white border-teal-deep',
  COMPLETED: 'bg-emerald-soft text-emerald-ok border-emerald-ok/25',
  APPROVED: 'bg-emerald-soft text-emerald-ok border-emerald-ok/25',
  PAID: 'bg-emerald-soft text-emerald-ok border-emerald-ok/25',
  SENT: 'bg-emerald-soft text-emerald-ok border-emerald-ok/25',
  NORMAL: 'bg-emerald-soft text-emerald-ok border-emerald-ok/25',
  PARTIALLY_PAID: 'bg-amber-soft text-amber-alert border-amber-alert/25',
  PENDING_REVIEW: 'bg-amber-soft text-amber-alert border-amber-alert/25',
  PROCESSING: 'bg-sky-50 text-sky-800 border-sky-200',
  SAMPLE_COLLECTED: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  ORDERED: 'bg-surface-subtle text-ink-muted border-border',
  PENDING: 'bg-amber-soft text-amber-alert border-amber-alert/25',
  RESCHEDULE_REQUIRED: 'bg-crimson-soft text-crimson border-crimson/30',
  REVISION_REQUIRED: 'bg-crimson-soft text-crimson border-crimson/30',
  UNPAID: 'bg-crimson-soft text-crimson border-crimson/30',
  HIGH: 'bg-crimson-soft text-crimson border-crimson/30',
  LOW: 'bg-amber-soft text-amber-alert border-amber-alert/30',
  CRITICAL: 'bg-crimson text-white border-crimson',
  STAT: 'bg-crimson text-white border-crimson',
  URGENT: 'bg-amber-soft text-amber-alert border-amber-alert/30',
  ROUTINE: 'bg-surface-subtle text-ink-muted border-border',
  CANCELLED: 'bg-zinc-100 text-zinc-600 border-zinc-200',
  SKIPPED: 'bg-zinc-100 text-zinc-700 border-zinc-300',
  PARTIALLY_REFUNDED: 'bg-purple-50 text-purple-800 border-purple-200',
  REFUNDED: 'bg-purple-50 text-purple-800 border-purple-200',
};

export function StatusBadge({ status }: { status: string }) {
  const cls = BADGE_STYLES[status] ?? 'bg-surface-subtle text-ink-muted border-border';
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide uppercase ${cls}`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}
