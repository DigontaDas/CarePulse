'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BarChart3,
  Bell,
  CalendarClock,
  CreditCard,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  MonitorPlay,
  ShieldCheck,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import type { Role } from '@/lib/types';

interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  roles: Role[];
}

const NAV_ITEMS: NavItem[] = [
  {
    href: '/dashboard',
    label: 'Command Home',
    icon: LayoutDashboard,
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/appointments',
    label: 'Scheduling & Recovery',
    icon: CalendarClock,
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/queue',
    label: 'Live Clinical Queue',
    icon: Activity,
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/doctors',
    label: 'Doctors & Overrides',
    icon: Stethoscope,
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/patients',
    label: 'Unified MPI Directory',
    icon: Users,
    roles: ['RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/lab',
    label: 'Diagnostic Lab & Reports',
    icon: FlaskConical,
    roles: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'LAB_TECH', 'PATHOLOGIST', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/billing',
    label: 'Billing & Ledger',
    icon: CreditCard,
    roles: ['PATIENT', 'RECEPTIONIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/analytics',
    label: 'Branch Analytics',
    icon: BarChart3,
    roles: ['RECEPTIONIST', 'DOCTOR', 'PATHOLOGIST', 'FINANCE_ADMIN', 'SUPER_ADMIN'],
  },
  {
    href: '/dashboard/audit',
    label: 'Audit & Outbox',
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
    liveAlert,
    dismissLiveAlert,
    logout,
    markAllNotificationsRead,
  } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [notifOpen, setNotifOpen] = useState(false);

  if (!user) return null;

  const userBranch = branches.find((b) => b.id === user.branchId);
  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Surgical Teal Left Rail */}
      <aside className="no-print hidden w-64 shrink-0 flex-col bg-teal-rail text-white lg:flex">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-bright font-display text-lg font-extrabold text-white shadow-sm">
              CP
            </div>
            <div>
              <div className="font-display text-base font-bold leading-none tracking-tight">CarePulse</div>
              <div className="mt-0.5 font-mono text-[10px] uppercase tracking-widest text-teal-200/80">
                Clinical OS
              </div>
            </div>
          </Link>
        </div>

        <div className="border-b border-white/10 px-5 py-3.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-teal-200/70">Active Role</div>
          <div className="mt-0.5 text-sm font-semibold text-white">{user.fullName}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-teal-100">
              {user.role.replace(/_/g, ' ')}
            </span>
            <span className="rounded bg-teal-bright/30 px-1.5 py-0.5 font-mono text-[10px] text-teal-100">
              {userBranch ? userBranch.code : 'ALL BRANCHES'}
            </span>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-teal-bright text-white shadow-sm'
                    : 'text-teal-100/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-white/10 p-4">
          <Link
            href="/queue-board"
            target="_blank"
            className="flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-teal-100 transition hover:bg-white/15"
          >
            <MonitorPlay className="h-3.5 w-3.5" />
            Public TV Queue Board
          </Link>
          <button
            onClick={async () => {
              await logout();
              router.push('/login');
            }}
            className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-teal-200/80 transition hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Switch Role / Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Telemetry Bar */}
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-surface/95 px-4 backdrop-blur lg:px-8">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-canvas px-2.5 py-1 font-mono text-[11px] text-ink-muted">
              <span
                className={`h-2 w-2 rounded-full ${
                  socketConnected ? 'live-pulse bg-emerald-ok' : 'bg-amber-alert'
                }`}
              />
              {socketConnected ? 'LIVE SYNC' : 'RECONNECTING'}
            </span>
            <span className="hidden text-xs text-ink-muted sm:inline">
              {userBranch ? `${userBranch.name} (${userBranch.code})` : 'Multi-Branch Network (DTN · NSD · WGT)'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/queue-board"
              className="rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:bg-surface-subtle lg:hidden"
            >
              TV Queue
            </Link>

            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-ink hover:bg-surface-subtle"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-crimson px-1 font-mono text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-border bg-surface shadow-xl sm:w-96">
                  <div className="flex items-center justify-between border-b border-border px-4 py-3">
                    <span className="font-display text-sm font-semibold">Live Outbox Notifications</span>
                    <button
                      onClick={markAllNotificationsRead}
                      className="text-xs font-medium text-teal-deep hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-80 divide-y divide-border overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-ink-muted">No notifications yet.</div>
                    ) : (
                      notifications.map((n) => (
                        <div key={n.id} className={`p-3.5 text-xs ${n.readAt ? 'bg-surface' : 'bg-teal-soft/40'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-ink">{n.title}</span>
                            <span className="font-mono text-[10px] uppercase text-ink-muted">{n.channel}</span>
                          </div>
                          <p className="mt-1 leading-relaxed text-ink-muted">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Mobile Nav Ribbon */}
        <div className="no-print flex gap-1.5 overflow-x-auto border-b border-border bg-surface px-4 py-2 lg:hidden">
          {visibleNav.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                  active ? 'bg-teal-deep text-white' : 'bg-surface-subtle text-ink-muted'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>

        {/* Real-Time Push Alert Banner */}
        {liveAlert && (
          <div
            className={`no-print flex items-center justify-between gap-4 border-b px-4 py-3 text-sm lg:px-8 ${
              liveAlert.tone === 'crimson'
                ? 'border-crimson/30 bg-crimson-soft text-crimson'
                : liveAlert.tone === 'amber'
                ? 'border-amber-alert/30 bg-amber-soft text-amber-900'
                : 'border-teal-deep/20 bg-teal-soft text-teal-deep'
            }`}
          >
            <div>
              <span className="font-display font-bold">{liveAlert.title}: </span>
              <span>{liveAlert.message}</span>
            </div>
            <button onClick={dismissLiveAlert} className="rounded p-1 hover:bg-black/5">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <main className="flex-1 p-4 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
