'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BarChart3,
  Bell,
  CalendarClock,
  Check,
  CreditCard,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  MonitorPlay,
  ShieldCheck,
  Stethoscope,
  Users,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import type { Role } from '@/lib/types';
import { ToastStack } from '@/components/CraftPrimitives';

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  icon: React.ElementType;
  roles: Role[];
}

const NAV_ITEMS: NavItem[] = [
  {
    href: '/dashboard',
    label: 'Command Home',
    shortLabel: 'Home',
    icon: LayoutDashboard,
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/appointments',
    label: 'Scheduling & Recovery',
    shortLabel: 'Book',
    icon: CalendarClock,
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/queue',
    label: 'Live Clinical Queue',
    shortLabel: 'Queue',
    icon: Activity,
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/doctors',
    label: 'Doctors & Overrides',
    shortLabel: 'Doctors',
    icon: Stethoscope,
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/patients',
    label: 'Unified MPI Directory',
    shortLabel: 'Patients',
    icon: Users,
    roles: ['RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/lab',
    label: 'Diagnostic Lab & Reports',
    shortLabel: 'Lab',
    icon: FlaskConical,
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/billing',
    label: 'Billing & Ledger',
    shortLabel: 'Billing',
    icon: CreditCard,
    roles: ['PATIENT', 'RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/analytics',
    label: 'Branch Analytics',
    shortLabel: 'Metrics',
    icon: BarChart3,
    roles: ['RECEPTIONIST', 'DOCTOR', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/audit',
    label: 'Audit & Outbox',
    shortLabel: 'Audit',
    icon: ShieldCheck,
    roles: ['FINANCE_ADMIN', 'PATHOLOGIST', 'SUPER_ADMIN'],
  },
];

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
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  if (!user) return null;

  const userBranch = branches.find((b) => b.id === user.branchId);
  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  return (
    <div className="flex min-h-screen bg-surface-subtle/50">
      {/* Desktop Deep-Emerald Left Rail */}
      <aside className="no-print hidden w-64 shrink-0 flex-col bg-teal-rail text-white lg:flex">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#D94826] font-display text-sm font-extrabold text-white">
              CP
            </span>
            <div>
              <div className="font-display text-base font-bold leading-none">CarePulse</div>
              <div className="mt-0.5 font-mono text-[10px] text-emerald-200/80">
                {userBranch ? userBranch.code : 'ALL BRANCHES'}
              </div>
            </div>
          </Link>
        </div>

        <div className="border-b border-white/10 px-5 py-3.5">
          <div className="text-sm font-semibold text-white">{user.fullName}</div>
          <div className="mt-1 inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-200">
            <span>{user.role.replace(/_/g, ' ')}</span>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Workspace navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm transition-all ${
                  active
                    ? 'bg-white/15 font-bold text-white shadow-xs'
                    : 'font-medium text-emerald-100/75 hover:bg-white/8 hover:text-white'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#D94826]"
                  />
                )}
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {active && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden="true" />}
              </Link>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-white/10 p-4">
          <Link
            href="/queue-board"
            target="_blank"
            className="flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-white/15"
          >
            <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
            <span>TV Queue Board</span>
          </Link>
          <button
            type="button"
            onClick={async () => {
              await logout();
              router.push('/login');
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-emerald-200/80 transition hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Switch Role / Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-0">
        {/* Morphing Top Telemetry Bar */}
        <div className="no-print sticky top-0 z-20 px-4 pt-3 lg:px-8">
          <header
            className={`flex items-center justify-between transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              scrolled
                ? 'rounded-full border border-border bg-white/95 px-5 py-2.5 shadow-md backdrop-blur-md'
                : 'rounded-2xl border border-border bg-white px-5 py-3 shadow-xs'
            }`}
          >
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-subtle px-2.5 py-1 font-mono text-[11px] font-medium text-ink">
                <span
                  className={`h-2 w-2 rounded-full ${
                    socketConnected ? 'live-pulse bg-emerald-ok' : 'bg-amber-alert'
                  }`}
                />
                {socketConnected ? 'Live sync' : 'Reconnecting'}
              </span>
              <span className="hidden text-xs font-medium text-ink-muted sm:inline">
                {userBranch ? `${userBranch.name} (${userBranch.code})` : 'Downtown · Northside · Westgate'}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <Link
                href="/queue-board"
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle lg:hidden"
              >
                <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
                <span>TV Board</span>
              </Link>

              {/* Labeled Notifications Button (Icons need labels) */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  aria-expanded={notifOpen}
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-white px-3.5 py-1.5 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
                >
                  <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Alerts</span>
                  {unreadCount > 0 && (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D94826] px-1 font-mono text-[10px] font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-border bg-white shadow-xl sm:w-96">
                    <div className="flex items-center justify-between border-b border-border px-4 py-3">
                      <span className="font-display text-sm font-bold">Notifications</span>
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="text-xs font-semibold text-[#04392C] hover:underline"
                      >
                        Mark all read
                      </button>
                    </div>
                    <div className="max-h-80 divide-y divide-border overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-ink-muted">
                          No alerts yet. Queue calls, schedule changes, and lab approvals appear here automatically.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} className={`p-3.5 text-xs ${n.readAt ? 'bg-white' : 'bg-teal-soft/50'}`}>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-ink">{n.title}</span>
                              <span className="font-mono text-[10px] text-ink-muted">{n.channel}</span>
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

        <main className="flex-1 p-4 lg:p-8">{children}</main>
      </div>

      {/* Mobile Bottom Morphing Floating Pill Navigation (with Icon + Label!) */}
      <nav
        aria-label="Mobile navigation"
        className="no-print fixed right-3 bottom-3 left-3 z-30 flex items-center justify-around gap-1 overflow-x-auto rounded-full border border-white/15 bg-[#042b22]/95 px-2 py-2 text-white shadow-2xl backdrop-blur-md lg:hidden"
      >
        {visibleNav.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] transition-all ${
                active ? 'bg-[#D94826] font-bold text-white' : 'font-medium text-emerald-100/80'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>

      {/* Stacked Live Toasts */}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
