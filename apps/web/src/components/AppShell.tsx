'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { AnalyticsOverview, NotificationItem, Role } from '@/lib/types';
import {
  ProgressActionButton,
  SquashToggle,
  SwipeActionRow,
  ToastStack,
} from '@/components/CraftPrimitives';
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
    href: '/dashboard/store',
    label: 'Packages & Checkout',
    shortLabel: 'Store',
    group: 'FINANCE & GOVERNANCE',
    description: 'Buy diagnostic panels & preventive checkup bundles with instant receipts',
    roles: ['PATIENT', 'RECEPTIONIST', 'SUPER_ADMIN'],
  },
  {
    code: '08',
    href: '/dashboard/billing',
    label: 'Billing & Ledger',
    shortLabel: 'Billing',
    group: 'FINANCE & GOVERNANCE',
    description: 'Integer-cent invoices, online self-pay, discounts, and audited refunds',
    roles: ['PATIENT', 'RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    code: '09',
    href: '/dashboard/analytics',
    label: 'Branch Analytics',
    shortLabel: 'Metrics',
    group: 'FINANCE & GOVERNANCE',
    description: 'Cross-branch revenue, receivables, wait times, and lab turnaround',
    roles: ['RECEPTIONIST', 'DOCTOR', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    code: '10',
    href: '/dashboard/audit',
    label: 'Audit & Email Outbox',
    shortLabel: 'Audit',
    group: 'FINANCE & GOVERNANCE',
    description: 'Immutable JSON diffs and clinical email/SMS outbox delivery',
    roles: ['FINANCE_ADMIN', 'PATHOLOGIST', 'SUPER_ADMIN'],
  },
  {
    code: '11',
    href: '/dashboard/profile',
    label: 'Profile & Privacy',
    shortLabel: 'Profile',
    group: 'FINANCE & GOVERNANCE',
    description: 'Manage account details and two-step confirmed profile deletion',
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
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
    pushToast,
    logout,
    refreshNotifications,
    markAllNotificationsRead,
  } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdIndex, setCmdIndex] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [utcClock, setUtcClock] = useState(() => formatUtcClock(new Date()));
  const [darkMode, setDarkMode] = useState(false);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [emailPreview, setEmailPreview] = useState<NotificationItem | null>(null);
  const [railCounts, setRailCounts] = useState<{ recovery: number; queue: number; lab: number }>({
    recovery: 0,
    queue: 0,
    lab: 0,
  });

  const cmdInputRef = useRef<HTMLInputElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    setDarkMode(isDark);
  }, []);

  // High-Craft Transition #1: Circular radial Dark Mode Wipe via View Transitions API
  const toggleDarkMode = (next: boolean, e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = `${Math.round(rect.left + rect.width / 2)}px`;
    const y = `${Math.round(rect.top + rect.height / 2)}px`;
    document.documentElement.style.setProperty('--wipe-x', x);
    document.documentElement.style.setProperty('--wipe-y', y);

    const applyTheme = () => {
      document.documentElement.setAttribute('data-theme', next ? 'dark' : 'light');
      setDarkMode(next);
    };

    const docWithVT = document as Document & { startViewTransition?: (cb: () => void) => void };
    if (typeof docWithVT.startViewTransition === 'function') {
      docWithVT.startViewTransition(applyTheme);
    } else {
      applyTheme();
    }
  };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setUtcClock(formatUtcClock(new Date())), 30000);
    return () => window.clearInterval(id);
  }, []);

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
        setMobileMenuOpen(false);
        setEmailPreview(null);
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

  async function markSingleRead(id: string) {
    try {
      await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
      await refreshNotifications();
    } catch {
      // Ignore
    }
  }

  async function sendQuickTestEmail() {
    setSendingTestEmail(true);
    try {
      const res = await apiRequest<{ data: NotificationItem; meta: { transport: { mode: string } } }>(
        '/notifications/test-email',
        { method: 'POST', body: {} }
      );
      await refreshNotifications();
      setEmailPreview(res.data);
      pushToast({
        title: `Email Dispatched (${res.meta.transport.mode})`,
        message: `Delivered to ${res.data.metadata?.emailDelivery?.recipientEmail ?? user?.email}.`,
        tone: 'teal',
      });
    } catch (err) {
      pushToast({
        title: 'Email Dispatch Failed',
        message: err instanceof ApiError ? err.message : 'Unable to send test email.',
        tone: 'crimson',
      });
    } finally {
      setSendingTestEmail(false);
    }
  }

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
        id: 'send-test-email',
        tag: 'EMAIL',
        title: 'Send Test Clinical Email & Preview HTML',
        subtitle: 'Dispatches a real transactional outbox email and opens the preview',
        action: () => {
          sendQuickTestEmail();
        },
      },
      {
        id: 'tv-board',
        tag: 'DISPLAY',
        title: 'Open Waiting-Room TV Queue Board',
        subtitle: 'PHI-masked live departure board across all branches',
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
    <div className="flex min-h-screen bg-[#F7F6F2] text-ink transition-colors duration-300">
      {/* Desktop Sticky Full-Height Midnight-Slate Left Rail (Footer Always Visible — Zero Page Scroll Needed!) */}
      <aside className="no-print sticky top-0 hidden h-screen w-68 shrink-0 flex-col border-r border-slate-800/80 bg-[#0B1320] text-slate-100 lg:flex">
        <div className="flex items-center justify-between border-b border-white/8 px-6 py-5">
          <Link href="/dashboard" className="flex items-center gap-3">
            <CarePulse3DLogo size="sm" />
            <div>
              <div className="font-display text-base font-extrabold tracking-tight text-white">CarePulse</div>
              <div className="mt-0.5 font-mono text-[10px] tracking-wider text-sky-300/90">
                {userBranch ? `${userBranch.code} · ${userBranch.name.split(' ')[0].toUpperCase()}` : 'MULTI-BRANCH OS'}
              </div>
            </div>
          </Link>
        </div>

        <div className="border-b border-white/8 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-slate-800 font-mono text-xs font-bold text-sky-300">
              {initials || 'CP'}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">{user.fullName}</div>
              <div className="mt-0.5 font-mono text-[10px] tracking-wider text-slate-400">
                {user.role.replace(/_/g, ' ')}
              </div>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-4 py-5" aria-label="Workspace navigation">
          {NAV_GROUPS.map((group) => {
            const items = visibleNav.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <div className="px-3 font-mono text-[10px] font-semibold tracking-[0.14em] text-slate-500">
                  {group}
                </div>
                <div className="mt-2 space-y-0.5">
                  {items.map((item) => {
                    const active = pathname === item.href;
                    const count = item.badgeKey ? railCounts[item.badgeKey] : 0;
                    const badgeStyle =
                      item.badgeKey === 'recovery'
                        ? 'bg-[#E5482B] text-white'
                        : item.badgeKey === 'lab'
                        ? 'bg-amber-400/18 text-amber-200 border border-amber-300/25'
                        : 'bg-sky-400/15 text-sky-200 border border-sky-300/20';

                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        className={`group relative flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-[13px] transition-all ${
                          active
                            ? 'bg-white/10 font-semibold text-white'
                            : 'font-medium text-slate-400 hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-[#E5482B]"
                          />
                        )}
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`font-mono text-[10px] tabular-nums ${
                              active ? 'font-bold text-[#ff8a6b]' : 'text-slate-600 group-hover:text-slate-400'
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
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#E5482B]" aria-hidden="true" />
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-white/8 p-4">
          <Link
            href="/queue-board"
            target="_blank"
            className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-sky-400/40 hover:bg-white/10"
          >
            <span>TV Queue Display</span>
            <span className="font-mono text-[10px] text-sky-300">LIVE ↗</span>
          </Link>
          <button
            type="button"
            onClick={async () => {
              await logout();
              router.push('/login');
            }}
            className="flex w-full items-center justify-between rounded-lg px-3.5 py-2 text-xs font-medium text-slate-400 transition hover:bg-white/6 hover:text-white"
          >
            <span>Switch Role / Sign Out</span>
            <span className="font-mono text-[10px] opacity-60">OUT</span>
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-0">
        {/* Morphing Top Telemetry & Command Bar */}
        <div className="no-print sticky top-0 z-20 px-3 pt-2.5 sm:px-4 sm:pt-3 lg:px-8">
          <header
            className={`flex items-center justify-between gap-2 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              scrolled
                ? 'rounded-2xl border border-border bg-white/95 px-3.5 py-2 shadow-md backdrop-blur-md sm:px-5 sm:py-2.5'
                : 'rounded-xl border border-border bg-white px-3.5 py-2.5 shadow-2xs sm:px-5 sm:py-3'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-lg border border-border bg-surface-subtle px-2.5 py-1.5 font-mono text-[11px] font-bold text-ink lg:hidden"
              >
                Menu
              </button>

              <div className="flex min-w-0 items-center gap-2 text-xs">
                <span className="hidden font-mono text-[11px] font-semibold text-ink-muted sm:inline">
                  {userBranch ? userBranch.code : 'ALL'}
                </span>
                <span className="hidden text-border sm:inline">/</span>
                <span className="truncate font-display text-sm font-bold text-ink">
                  {activeRoute?.label ?? 'Workspace'}
                </span>
              </div>

              <span className="hidden h-4 w-px bg-border md:inline-block" aria-hidden="true" />

              <span className="hidden items-center gap-1.5 rounded-md border border-border bg-surface-subtle px-2 py-0.5 font-mono text-[10px] font-semibold text-ink sm:inline-flex">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    socketConnected ? 'live-pulse bg-sky-500' : 'bg-amber-alert'
                  }`}
                />
                <span>{socketConnected ? 'SYNCED' : 'RETRY'}</span>
              </span>

              <span className="hidden font-mono text-[11px] tabular-nums text-ink-muted xl:inline">{utcClock}</span>
            </div>

            {/* Right Controls: Dark Mode Wipe, Cmd+K, Alerts & Email */}
            <div className="flex items-center gap-2">
              <SquashToggle
                checked={darkMode}
                onChange={toggleDarkMode}
                label={darkMode ? 'Night' : 'Paper'}
                ariaLabel="Toggle dark mode wipe theme"
              />

              <button
                type="button"
                onClick={() => {
                  setCmdOpen(true);
                  setCmdQuery('');
                  setCmdIndex(0);
                }}
                className="hidden items-center gap-3 rounded-lg border border-border bg-surface-subtle px-3 py-1.5 text-xs text-ink-muted transition hover:border-slate-400 hover:bg-white hover:text-ink md:inline-flex"
              >
                <span>Quick jump...</span>
                <kbd className="rounded border border-border bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
                  Ctrl K
                </kbd>
              </button>

              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  aria-expanded={notifOpen}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    notifOpen
                      ? 'border-[#0F172A] bg-[#0F172A] text-white'
                      : 'border-border bg-white text-ink hover:bg-surface-subtle'
                  }`}
                >
                  <span>Inbox</span>
                  {unreadCount > 0 && (
                    <span
                      className={`flex h-4 min-w-4 items-center justify-center rounded px-1 font-mono text-[10px] font-bold tabular-nums ${
                        notifOpen ? 'bg-white text-[#0F172A]' : 'bg-[#E5482B] text-white'
                      }`}
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="origin-menu-enter fixed right-3 left-3 mt-2 overflow-hidden rounded-2xl border border-border bg-white shadow-2xl sm:absolute sm:right-0 sm:left-auto sm:w-[25rem]">
                    <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-subtle/60 px-4 py-3">
                      <div>
                        <span className="font-display text-sm font-bold text-ink">Notifications &amp; Email</span>
                        <span className="ml-2 font-mono text-[10px] text-ink-muted">{unreadCount} unread</span>
                      </div>
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="font-mono text-[11px] font-semibold text-[#0e7490] hover:underline"
                      >
                        Mark all read
                      </button>
                    </div>

                    {/* One-Click Live Test Email Dispatch Bar */}
                    <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5 text-[11px]">
                      <span className="text-ink-muted">Verify live HTML email outbox:</span>
                      <ProgressActionButton
                        busy={sendingTestEmail}
                        label="Send Test Email"
                        busyLabel="Dispatching..."
                        onClick={sendQuickTestEmail}
                        className="rounded-lg bg-[#0F172A] px-2.5 py-1 font-mono text-[10px] font-semibold text-white hover:bg-slate-800"
                      />
                    </div>

                    <div className="max-h-84 divide-y divide-border overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-ink-muted">
                          All clear. Appointment confirmations, queue calls, lab sign-offs, and clinical emails appear
                          here automatically.
                        </div>
                      ) : (
                        notifications.map((n) => {
                          const hasHtml = Boolean(n.metadata?.emailDelivery?.htmlPreview);
                          return (
                            <SwipeActionRow
                              key={n.id}
                              leftAction={
                                !n.readAt
                                  ? {
                                      label: 'Read',
                                      colorClass: 'bg-[#0e7490]',
                                      onTrigger: () => markSingleRead(n.id),
                                    }
                                  : undefined
                              }
                            >
                              <div
                                className={`px-4 py-3 text-xs transition ${
                                  n.readAt ? 'bg-surface' : 'border-l-2 border-l-[#E5482B] bg-surface-subtle/40'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-ink">{n.title}</span>
                                  <span
                                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                      n.channel === 'EMAIL'
                                        ? 'bg-sky-500/15 text-sky-700'
                                        : 'bg-surface-subtle text-ink-muted'
                                    }`}
                                  >
                                    {n.channel}
                                  </span>
                                </div>
                                <p className="mt-1 max-w-[46ch] leading-relaxed text-ink-muted">{n.message}</p>
                                <div className="mt-2 flex items-center justify-between gap-2">
                                  <span className="font-mono text-[10px] text-ink-muted">
                                    {n.status}
                                    {n.metadata?.emailDelivery?.mode ? ` · ${n.metadata.emailDelivery.mode}` : ''}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    {hasHtml && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEmailPreview(n);
                                          setNotifOpen(false);
                                        }}
                                        className="rounded border border-border px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0e7490] hover:bg-surface-subtle"
                                      >
                                        Preview Email
                                      </button>
                                    )}
                                    {!n.readAt && (
                                      <button
                                        type="button"
                                        onClick={() => markSingleRead(n.id)}
                                        className="font-mono text-[10px] text-ink-muted hover:text-ink"
                                      >
                                        Done
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </SwipeActionRow>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
              <Link
                href="/dashboard/profile"
                className={`hidden items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition sm:inline-flex ${
                  pathname === '/dashboard/profile'
                    ? 'border-[#0F172A] bg-[#0F172A] text-white'
                    : 'border-border bg-white text-ink hover:bg-surface-subtle'
                }`}
              >
                <span>Profile</span>
              </Link>

              <button
                type="button"
                onClick={async () => {
                  await logout();
                  router.push('/login');
                }}
                className="inline-flex items-center rounded-lg border border-crimson/25 bg-crimson-soft/60 px-3 py-1.5 text-xs font-semibold text-crimson transition hover:bg-crimson hover:text-white"
              >
                Sign Out
              </button>
            </div>
          </header>
        </div>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-3.5 sm:p-5 lg:px-8 lg:py-6">{children}</main>
      </div>

      {/* Mobile Floating Morphing Bottom Pill Bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print fixed right-3 bottom-3 left-3 z-30 flex items-center justify-around gap-1 overflow-x-auto rounded-full border border-white/12 bg-[#0B1320]/95 px-2 py-2 text-white shadow-2xl backdrop-blur-md lg:hidden"
      >
        {visibleNav.slice(0, 5).map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`shrink-0 rounded-full px-3.5 py-2 text-xs transition-all active:scale-95 ${
                active ? 'bg-[#E5482B] font-bold text-white shadow-sm' : 'font-medium text-slate-300 hover:text-white'
              }`}
            >
              {item.shortLabel}
            </Link>
          );
        })}
      </nav>

      {/* Mobile Slide-Up Full Workspace Drawer */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end bg-black/55 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="sheet-slide-up max-h-[82vh] w-full overflow-y-auto rounded-t-3xl border-t border-slate-700 bg-[#0B1320] p-5 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-600" aria-hidden="true" />
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <div className="font-display text-base font-bold">{user.fullName}</div>
                <div className="font-mono text-[10px] text-sky-300">
                  {user.role.replace(/_/g, ' ')} · {userBranch ? userBranch.code : 'ALL BRANCHES'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg border border-white/15 px-3 py-1.5 font-mono text-xs text-slate-300"
              >
                Close
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {NAV_GROUPS.map((group) => {
                const items = visibleNav.filter((i) => i.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group}>
                    <div className="font-mono text-[10px] font-semibold tracking-widest text-slate-500">{group}</div>
                    <div className="mt-1.5 grid gap-1.5">
                      {items.map((item) => {
                        const active = pathname === item.href;
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setMobileMenuOpen(false)}
                            className={`flex items-center justify-between rounded-xl px-3.5 py-3 text-sm ${
                              active ? 'bg-[#E5482B] font-bold text-white' : 'bg-white/5 text-slate-200'
                            }`}
                          >
                            <span>
                              <span className="mr-2 font-mono text-[10px] opacity-70">{item.code}</span>
                              {item.label}
                            </span>
                            <span className="font-mono text-[10px] opacity-75">→</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2 border-t border-white/10 pt-4">
              <Link
                href="/queue-board"
                target="_blank"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl border border-white/15 bg-white/5 py-2.5 text-center text-xs font-semibold text-sky-300"
              >
                TV Queue Board ↗
              </Link>
              <button
                type="button"
                onClick={async () => {
                  setMobileMenuOpen(false);
                  await logout();
                  router.push('/login');
                }}
                className="rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-slate-300"
              >
                Switch Role / Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sandboxed Rendered HTML Clinical Email Preview Modal */}
      {emailPreview && emailPreview.metadata?.emailDelivery && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setEmailPreview(null)}
        >
          <div
            role="dialog"
            aria-label="Clinical Email Preview"
            className="sheet-slide-up flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-border bg-white shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-border bg-surface-subtle/60 px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-[#0F172A] px-2 py-0.5 font-mono text-[10px] font-bold text-white uppercase">
                    {emailPreview.metadata.emailDelivery.mode}
                  </span>
                  <span className="font-mono text-[11px] text-ink-muted">
                    To: {emailPreview.metadata.emailDelivery.recipientEmail}
                  </span>
                </div>
                <h3 className="mt-1 truncate font-display text-base font-bold text-ink">
                  {emailPreview.metadata.emailDelivery.subject}
                </h3>
                <div className="mt-0.5 truncate font-mono text-[10px] text-ink-muted">
                  Message-ID: {emailPreview.metadata.emailDelivery.messageId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEmailPreview(null)}
                className="shrink-0 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-ink"
              >
                Close
              </button>
            </div>
            <iframe
              title="Rendered Clinical Email Preview"
              sandbox=""
              srcDoc={emailPreview.metadata.emailDelivery.htmlPreview}
              className="h-[460px] w-full flex-1 bg-[#f4f5f7]"
            />
          </div>
        </div>
      )}

      {/* Quick Command Palette Modal (Ctrl+K / Cmd+K) */}
      {cmdOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-16 backdrop-blur-[2px] sm:pt-20"
          onClick={() => setCmdOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Quick command navigation"
            className="sheet-slide-up w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-white shadow-2xl"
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
                placeholder="Jump to workspace module, send test email, or open TV board..."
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
                      idx === cmdIndex ? 'bg-[#0F172A] text-white' : 'text-ink hover:bg-surface-subtle'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">{entry.title}</div>
                      <div
                        className={`truncate text-xs ${
                          idx === cmdIndex ? 'text-slate-300' : 'text-ink-muted'
                        }`}
                      >
                        {entry.subtitle}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        idx === cmdIndex ? 'bg-white/15 text-sky-300' : 'bg-surface-subtle text-ink-muted'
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

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
