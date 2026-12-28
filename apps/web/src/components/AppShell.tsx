'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { AnalyticsOverview, Role } from '@/lib/types';
import { ToastStack } from '@/components/CraftPrimitives';
import { CarePulse3DLogo } from '@/components/CarePulse3DLogo';

type NavGroup = 'OPERATIONS' | 'CLINICAL & LAB' | 'FINANCE & GOVERNANCE';

interface NavItem {
  code: string;
  href: string;
  label: string;
  shortLabel: string;
  group: NavGroup;
  description: string;
  roles: Role[];
  badgeKey?: 'recovery' | 'queue' | 'lab';
}

const NAV_ITEMS: NavItem[] = [
  {
    code: '01',
    href: '/dashboard',
    label: 'Command Home',
    shortLabel: 'Home',
    group: 'OPERATIONS',
    description: 'Live branch telemetry, queue pulse, and active workstreams',
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    code: '02',
    href: '/dashboard/appointments',
    label: 'Scheduling & Recovery',
    shortLabel: 'Schedule',
    group: 'OPERATIONS',
    description: 'Conflict-free slot booking, check-in, and emergency recovery',
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'],
    badgeKey: 'recovery',
  },
  {
    code: '03',
    href: '/dashboard/queue',
    label: 'Live Clinical Queue',
    shortLabel: 'Queue',
    group: 'OPERATIONS',
    description: 'Real-time consultation calling, room assignment, and rolling ETAs',
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'],
    badgeKey: 'queue',
  },
  {
    code: '04',
    href: '/dashboard/doctors',
    label: 'Doctors & Overrides',
    shortLabel: 'Doctors',
    group: 'CLINICAL & LAB',
    description: 'Multi-branch sessions and atomic emergency leave cascades',
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'],
  },
  {
    code: '05',
    href: '/dashboard/patients',
    label: 'Unified MPI Directory',
    shortLabel: 'Patients',
    group: 'CLINICAL & LAB',
    description: 'Shared cross-branch patient charts with version conflict locks',
    roles: ['RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    code: '06',
    href: '/dashboard/lab',
    label: 'Diagnostic Lab & Reports',
    shortLabel: 'Lab',
    group: 'CLINICAL & LAB',
    description: 'Sample barcoding, analyzer results, and SHA-256 pathologist sign-off',
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'SUPER_ADMIN'],
    badgeKey: 'lab',
  },
  {
    code: '07',
    href: '/dashboard/billing',
    label: 'Billing & Ledger',
    shortLabel: 'Billing',
    group: 'FINANCE & GOVERNANCE',
    description: 'Integer-cent invoices, discounts, partial payments, and refunds',
    roles: ['PATIENT', 'RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    code: '08',
    href: '/dashboard/analytics',
    label: 'Branch Analytics',
    shortLabel: 'Metrics',
    group: 'FINANCE & GOVERNANCE',
    description: 'Cross-branch revenue, receivables, wait times, and lab turnaround',
    roles: ['RECEPTIONIST', 'DOCTOR', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    code: '09',
    href: '/dashboard/audit',
    label: 'Audit & Outbox',
    shortLabel: 'Audit',
    group: 'FINANCE & GOVERNANCE',
    description: 'Immutable JSON state diffs and transactional notification queue',
    roles: ['FINANCE_ADMIN', 'PATHOLOGIST', 'SUPER_ADMIN'],
  },
];

const NAV_GROUPS: NavGroup[] = ['OPERATIONS', 'CLINICAL & LAB', 'FINANCE & GOVERNANCE'];

function formatUtcClock(d: Date): string {
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    user,
    branches,
    socketConnected,
    notifications,
    unreadCount,
    toasts,
    dismissToast,
    logout,
    markAllNotificationsRead,
  } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [notifOpen, setNotifOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdIndex, setCmdIndex] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [utcClock, setUtcClock] = useState(() => formatUtcClock(new Date()));
  const [railCounts, setRailCounts] = useState<{ recovery: number; queue: number; lab: number }>({
    recovery: 0,
    queue: 0,
    lab: 0,
  });

  const cmdInputRef = useRef<HTMLInputElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  // Scroll morph detection
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Subtle ticking UTC clock in top bar
  useEffect(() => {
    const id = window.setInterval(() => setUtcClock(formatUtcClock(new Date())), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Close notifications dropdown on outside click
  useEffect(() => {
    if (!notifOpen) return;
    const onDown = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [notifOpen]);

  // Global Cmd+K / Ctrl+K quick jump palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        setCmdQuery('');
        setCmdIndex(0);
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (cmdOpen) {
      window.setTimeout(() => cmdInputRef.current?.focus(), 20);
    }
  }, [cmdOpen]);

  // Live operational rail counters (synced via Socket.IO)
  const loadRailTelemetry = useCallback(async () => {
    if (!user) return;
    if (['SUPER_ADMIN', 'FINANCE_ADMIN', 'PATHOLOGIST', 'RECEPTIONIST', 'DOCTOR'].includes(user.role)) {
      try {
        const res = await apiRequest<{ data: AnalyticsOverview }>('/analytics/overview');
        setRailCounts({
          recovery: res.data.summary.rescheduleRequiredCount,
          queue: res.data.summary.liveQueueWaiting + res.data.summary.liveQueueInProgress,
          lab: res.data.summary.labPendingReview,
        });
      } catch {
        // Ignore silent telemetry failures
      }
    }
  }, [user]);

  useEffect(() => {
    loadRailTelemetry();
    const s = getSocket();
    const refresh = () => loadRailTelemetry();
    s.on('queue:updated', refresh);
    s.on('schedule:override', refresh);
    s.on('lab:status-changed', refresh);
    s.on('lab:report-ready', refresh);
    return () => {
      s.off('queue:updated', refresh);
      s.off('schedule:override', refresh);
      s.off('lab:status-changed', refresh);
      s.off('lab:report-ready', refresh);
    };
  }, [loadRailTelemetry]);

  const visibleNav = useMemo(
    () => (user ? NAV_ITEMS.filter((item) => item.roles.includes(user.role)) : []),
    [user]
  );

  const cmdEntries = useMemo(() => {
    const base: Array<{ id: string; tag: string; title: string; subtitle: string; action: () => void }> =
      visibleNav.map((item) => ({
        id: item.href,
        tag: item.group,
        title: item.label,
        subtitle: item.description,
        action: () => router.push(item.href),
      }));
    base.push(
      {
        id: 'tv-board',
        tag: 'DISPLAY',
        title: 'Open Waiting-Room TV Queue Board',
        subtitle: 'PHI-masked live display for waiting rooms across branches',
        action: () => window.open('/queue-board', '_blank', 'noopener,noreferrer'),
      },
      {
        id: 'switch-role',
        tag: 'SESSION',
        title: 'Switch Demo Role / Sign Out',
        subtitle: 'Sign out and return to the 7-role evaluator login screen',
        action: async () => {
          await logout();
          router.push('/login');
        },
      }
    );

    const q = cmdQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (entry) =>
        entry.title.toLowerCase().includes(q) ||
        entry.subtitle.toLowerCase().includes(q) ||
        entry.tag.toLowerCase().includes(q)
    );
  }, [visibleNav, cmdQuery, router, logout]);

  if (!user) return null;

  const userBranch = branches.find((b) => b.id === user.branchId);
  const activeRoute = NAV_ITEMS.find((item) => item.href === pathname);

  const initials = user.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="flex min-h-screen bg-[#F5F7F5] text-ink">
      {/* Desktop Architectural Forest-Slate Left Rail (Typography-First, Zero Repetitive Icons) */}
      <aside className="no-print hidden w-68 shrink-0 flex-col border-r border-[#0c3f33] bg-[#03261d] text-white lg:flex">
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-5">
          <Link href="/dashboard" className="flex items-center gap-3">
            <CarePulse3DLogo size="sm" />
            <div>
              <div className="font-display text-base font-extrabold tracking-tight text-white">CarePulse</div>
              <div className="mt-0.5 font-mono text-[10px] tracking-wider text-cyan-300/90">
                {userBranch ? `${userBranch.code} · ${userBranch.name.split(' ')[0].toUpperCase()}` : 'MULTI-BRANCH OS'}
              </div>
            </div>
          </Link>
        </div>

        {/* Active Operator Identity Strip */}
        <div className="border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/8 font-mono text-xs font-bold text-cyan-200">
              {initials || 'CP'}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">{user.fullName}</div>
              <div className="mt-0.5 font-mono text-[10px] tracking-wider text-emerald-300/85">
                {user.role.replace(/_/g, ' ')}
              </div>
            </div>
          </div>
        </div>

        {/* Domain-Grouped Typographic Navigation */}
        <nav className="flex-1 space-y-6 overflow-y-auto px-4 py-5" aria-label="Workspace navigation">
          {NAV_GROUPS.map((group) => {
            const items = visibleNav.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <div className="px-3 font-mono text-[10px] font-semibold tracking-[0.14em] text-emerald-200/45">
                  {group}
                </div>
                <div className="mt-2 space-y-0.5">
                  {items.map((item) => {
                    const active = pathname === item.href;
                    const count = item.badgeKey ? railCounts[item.badgeKey] : 0;
                    const badgeStyle =
                      item.badgeKey === 'recovery'
                        ? 'bg-[#D94826] text-white'
                        : item.badgeKey === 'lab'
                        ? 'bg-amber-400/20 text-amber-200 border border-amber-300/25'
                        : 'bg-cyan-400/15 text-cyan-200 border border-cyan-300/20';

                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        className={`group relative flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-[13px] transition-all ${
                          active
                            ? 'bg-white/12 font-semibold text-white'
                            : 'font-medium text-emerald-100/72 hover:bg-white/6 hover:text-white'
                        }`}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-[#D94826]"
                          />
                        )}
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`font-mono text-[10px] tabular-nums ${
                              active ? 'font-bold text-[#ff8a6b]' : 'text-emerald-200/35 group-hover:text-emerald-200/60'
                            }`}
                          >
                            {item.code}
                          </span>
                          <span className="truncate">{item.label}</span>
                        </span>
                        {count > 0 ? (
                          <span
                            className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${badgeStyle}`}
                          >
                            {count}
                          </span>
                        ) : active ? (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#D94826]" aria-hidden="true" />
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Clean Rail Footer Actions */}
        <div className="space-y-2 border-t border-white/10 p-4">
          <Link
            href="/queue-board"
            target="_blank"
            className="flex items-center justify-between rounded-lg border border-white/12 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-emerald-100 transition hover:border-cyan-300/40 hover:bg-white/10"
          >
            <span>TV Queue Display</span>
            <span className="font-mono text-[10px] text-cyan-300">LIVE ↗</span>
          </Link>
          <button
            type="button"
            onClick={async () => {
              await logout();
              router.push('/login');
            }}
            className="flex w-full items-center justify-between rounded-lg px-3.5 py-2 text-xs font-medium text-emerald-200/70 transition hover:bg-white/8 hover:text-white"
          >
            <span>Switch Role / Sign Out</span>
            <span className="font-mono text-[10px] opacity-70">ESC</span>
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-0">
        {/* Morphing Top Telemetry & Command Bar */}
        <div className="no-print sticky top-0 z-20 px-4 pt-3 lg:px-8">
          <header
            className={`flex items-center justify-between gap-3 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              scrolled
                ? 'rounded-2xl border border-[#cfd8d4] bg-white/95 px-5 py-2.5 shadow-md backdrop-blur-md'
                : 'rounded-xl border border-[#dfe6e2] bg-white px-5 py-3 shadow-2xs'
            }`}
          >
            {/* Dynamic Route Breadcrumb + Live Telemetry */}
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="hidden font-mono text-[11px] font-semibold text-ink-muted sm:inline">
                  {userBranch ? userBranch.code : 'ALL'}
                </span>
                <span className="hidden text-border sm:inline">/</span>
                <span className="truncate font-display text-sm font-bold text-[#04392C]">
                  {activeRoute?.label ?? 'Workspace'}
                </span>
              </div>

              <span className="hidden h-4 w-px bg-border md:inline-block" aria-hidden="true" />

              <span className="inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-[#F5F7F5] px-2 py-0.5 font-mono text-[10px] font-semibold text-ink">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    socketConnected ? 'live-pulse bg-emerald-ok' : 'bg-amber-alert'
                  }`}
                />
                <span>{socketConnected ? 'SYNCED' : 'RETRY'}</span>
              </span>

              <span className="hidden font-mono text-[11px] tabular-nums text-ink-muted xl:inline">{utcClock}</span>
            </div>

            {/* Command Trigger & Alerts */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCmdOpen(true);
                  setCmdQuery('');
                  setCmdIndex(0);
                }}
                className="hidden items-center gap-3 rounded-lg border border-border bg-[#F7F9F8] px-3 py-1.5 text-xs text-ink-muted transition hover:border-[#04392C]/40 hover:bg-white hover:text-ink sm:inline-flex"
              >
                <span>Quick jump...</span>
                <kbd className="rounded border border-border bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
                  Ctrl K
                </kbd>
              </button>

              <Link
                href="/queue-board"
                target="_blank"
                className="inline-flex items-center rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-[#F5F7F5] lg:hidden"
              >
                TV Board
              </Link>

              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  aria-expanded={notifOpen}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    notifOpen
                      ? 'border-[#04392C] bg-[#04392C] text-white'
                      : 'border-border bg-white text-ink hover:bg-[#F5F7F5]'
                  }`}
                >
                  <span>Alerts</span>
                  {unreadCount > 0 && (
                    <span
                      className={`flex h-4 min-w-4 items-center justify-center rounded px-1 font-mono text-[10px] font-bold tabular-nums ${
                        notifOpen ? 'bg-white text-[#04392C]' : 'bg-[#D94826] text-white'
                      }`}
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-84 overflow-hidden rounded-xl border border-border bg-white shadow-xl sm:w-96">
                    <div className="flex items-center justify-between border-b border-border bg-[#F8FAF9] px-4 py-3">
                      <div>
                        <span className="font-display text-sm font-bold text-ink">Operational Alerts</span>
                        <span className="ml-2 font-mono text-[10px] text-ink-muted">{unreadCount} unread</span>
                      </div>
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="font-mono text-[11px] font-semibold text-[#04392C] hover:underline"
                      >
                        Mark all read
                      </button>
                    </div>
                    <div className="max-h-80 divide-y divide-border overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-ink-muted">
                          All clear. Queue calls, override alerts, and approved lab notifications appear here live.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`px-4 py-3 text-xs transition ${
                              n.readAt ? 'bg-white' : 'border-l-2 border-l-[#D94826] bg-[#fdfaf8]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-ink">{n.title}</span>
                              <span className="rounded bg-[#F5F7F5] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-ink-muted">
                                {n.channel}
                              </span>
                            </div>
                            <p className="mt-1 max-w-[46ch] leading-relaxed text-ink-muted">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>
        </div>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:px-8 lg:py-6">{children}</main>
      </div>

      {/* Mobile Floating Morphing Navigation Pill (Clean Typography — No Cramped Icons) */}
      <nav
        aria-label="Mobile navigation"
        className="no-print fixed right-3 bottom-3 left-3 z-30 flex items-center justify-around gap-1 overflow-x-auto rounded-full border border-white/15 bg-[#03261d]/95 px-2 py-2 text-white shadow-2xl backdrop-blur-md lg:hidden"
      >
        {visibleNav.slice(0, 5).map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs transition-all ${
                active ? 'bg-[#D94826] font-bold text-white' : 'font-medium text-emerald-100/80 hover:text-white'
              }`}
            >
              {item.shortLabel}
            </Link>
          );
        })}
      </nav>

      {/* Quick Command Palette Modal (Ctrl+K / Cmd+K) */}
      {cmdOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-20 backdrop-blur-[2px]"
          onClick={() => setCmdOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Quick command navigation"
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <input
                ref={cmdInputRef}
                value={cmdQuery}
                onChange={(e) => {
                  setCmdQuery(e.target.value);
                  setCmdIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setCmdIndex((i) => Math.min(i + 1, Math.max(0, cmdEntries.length - 1)));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setCmdIndex((i) => Math.max(i - 1, 0));
                  } else if (e.key === 'Enter' && cmdEntries[cmdIndex]) {
                    e.preventDefault();
                    const fn = cmdEntries[cmdIndex].action;
                    setCmdOpen(false);
                    fn();
                  }
                }}
                placeholder="Jump to workspace module, TV board, or role switch..."
                className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-muted"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-ink-muted hover:text-ink"
              >
                ESC
              </button>
            </div>
            <div className="max-h-80 divide-y divide-border/70 overflow-y-auto p-1.5">
              {cmdEntries.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-ink-muted">
                  No modules matched &ldquo;{cmdQuery}&rdquo;.
                </div>
              ) : (
                cmdEntries.map((entry, idx) => (
                  <button
                    key={entry.id}
                    type="button"
                    onMouseEnter={() => setCmdIndex(idx)}
                    onClick={() => {
                      setCmdOpen(false);
                      entry.action();
                    }}
                    className={`flex w-full items-center justify-between gap-4 rounded-xl px-3.5 py-2.5 text-left transition ${
                      idx === cmdIndex ? 'bg-[#04392C] text-white' : 'text-ink hover:bg-[#F5F7F5]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">{entry.title}</div>
                      <div
                        className={`truncate text-xs ${
                          idx === cmdIndex ? 'text-emerald-100/80' : 'text-ink-muted'
                        }`}
                      >
                        {entry.subtitle}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        idx === cmdIndex ? 'bg-white/15 text-cyan-200' : 'bg-[#F5F7F5] text-ink-muted'
                      }`}
                    >
                      {entry.tag}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stacked Live Toasts */}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
