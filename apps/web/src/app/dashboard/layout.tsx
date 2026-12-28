'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { AppShell } from '@/components/AppShell';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-3 rounded-xl border border-border bg-surface px-5 py-3 text-sm text-ink-muted shadow-sm">
          <span className="h-2.5 w-2.5 rounded-full bg-teal-deep live-pulse" />
          Restoring encrypted clinical session...
        </div>
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}
