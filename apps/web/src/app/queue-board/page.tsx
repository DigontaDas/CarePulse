'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, Clock, RefreshCw } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { connectSocket } from '@/lib/socket';
import type { Branch, LiveQueueGroup } from '@/lib/types';
import { StatusBadge } from '@/components/StatusBadge';
import { OdometerNumber } from '@/components/CraftPrimitives';

export default function PublicQueueBoardPage() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [queues, setQueues] = useState<LiveQueueGroup[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [connected, setConnected] = useState(false);

  const loadQueues = useCallback(async (branchId: string) => {
    try {
      const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
      const res = await apiRequest<{ data: LiveQueueGroup[]; meta: { generatedAt: string } }>(
        `/queues/live${qs}`,
        { skipAuthRetry: true }
      );
      setQueues(res.data);
      setLastUpdated(new Date(res.meta.generatedAt).toLocaleTimeString());
    } catch {
      // keep previous view on transient error
    }
  }, []);

  useEffect(() => {
    apiRequest<{ data: Branch[] }>('/branches', { skipAuthRetry: true })
      .then((res) => {
        setBranches(res.data);
        if (res.data[0]) setSelectedBranchId(res.data[0].id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadQueues(selectedBranchId);
    const s = connectSocket();

    const joinRoom = () => {
      setConnected(true);
      if (selectedBranchId) {
        s.emit('join:queue-board', { branchId: selectedBranchId });
      }
    };

    const onUpdate = () => loadQueues(selectedBranchId);

    s.on('connect', joinRoom);
    s.on('disconnect', () => setConnected(false));
    s.on('queue:updated', onUpdate);
    if (s.connected) joinRoom();

    return () => {
      if (selectedBranchId) {
        s.emit('leave:queue-board', { branchId: selectedBranchId });
      }
      s.off('connect', joinRoom);
      s.off('queue:updated', onUpdate);
    };
  }, [selectedBranchId, loadQueues]);

  return (
    <div className="min-h-screen bg-[#042b22] text-white">
      <header className="border-b border-white/10 bg-black/20 px-6 py-4">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#D94826] font-display text-base font-extrabold">
              CP
            </span>
            <div>
              <h1 className="font-display text-xl font-bold">CarePulse Waiting Room Display</h1>
              <div className="flex items-center gap-2 font-mono text-[11px] text-emerald-200">
                <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400 live-pulse' : 'bg-amber-400'}`} />
                {connected ? 'Live updates connected' : 'Reconnecting'} · Names masked for privacy
                {lastUpdated && ` · Synced ${lastUpdated}`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label htmlFor="tv-branch-select" className="sr-only">
              Select branch
            </label>
            <select
              id="tv-branch-select"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white outline-none"
            >
              <option value="" className="text-ink">
                All Branches
              </option>
              {branches.map((b) => (
                <option key={b.id} value={b.id} className="text-ink">
                  {b.name} ({b.code})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => loadQueues(selectedBranchId)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold hover:bg-white/20"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>

            <Link
              href="/dashboard"
              className="rounded-full bg-[#D94826] px-4 py-2 text-xs font-semibold text-white hover:bg-[#b8381b]"
            >
              Open Portal
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-6">
        {queues.length === 0 ? (
          <div className="rounded-3xl border border-white/10 bg-white/5 p-16 text-center">
            <Activity className="mx-auto h-10 w-10 text-emerald-300" aria-hidden="true" />
            <h2 className="mt-4 font-display text-2xl font-bold">No patients checked in right now</h2>
            <p className="mx-auto mt-2 max-w-[52ch] text-sm text-emerald-100/80">
              As soon as reception checks in an appointment for this branch, serial numbers and wait estimates appear
              automatically without refreshing this screen.
            </p>
            <Link
              href="/login"
              className="mt-6 inline-block rounded-full bg-[#D94826] px-5 py-2.5 text-xs font-semibold text-white"
            >
              Sign in as Reception to Check In a Patient
            </Link>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {queues.map((q) => {
              const upcoming = q.entries.filter((e) => e.status === 'WAITING' || e.status === 'CALLED');
              return (
                <div
                  key={`${q.branch.id}-${q.doctor.id}`}
                  className="overflow-hidden rounded-3xl border border-white/15 bg-white/5 backdrop-blur"
                >
                  <div className="flex items-center justify-between border-b border-white/10 bg-black/20 px-6 py-5">
                    <div>
                      <div className="font-mono text-[11px] uppercase tracking-wider text-emerald-200">
                        {q.branch.name} · {q.doctor.roomNumber ?? 'Room assigned'}
                      </div>
                      <h2 className="mt-1 font-display text-2xl font-bold">{q.doctor.fullName}</h2>
                      <div className="text-xs text-emerald-200/80">{q.doctor.specialty}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-[10px] uppercase tracking-widest text-emerald-200">
                        Now Serving
                      </div>
                      <OdometerNumber
                        value={q.nowServingToken}
                        prefix="#"
                        className="font-display text-5xl font-extrabold text-amber-300"
                      />
                      <div className="mt-1 font-mono text-[11px] text-emerald-200">
                        ~{q.doctor.avgConsultMinutes}m / consult
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-white/10 p-4">
                    {upcoming.length === 0 ? (
                      <div className="py-6 text-center text-sm text-emerald-200/75">
                        No patients currently waiting in this doctor&apos;s queue.
                      </div>
                    ) : (
                      upcoming.map((entry) => (
                        <div key={entry.id} className="flex items-center justify-between gap-4 px-2 py-3.5">
                          <div className="flex items-center gap-4">
                            <span className="flex h-11 w-14 items-center justify-center rounded-xl bg-white/10 font-display text-xl font-bold tabular-nums">
                              #{entry.tokenNumber}
                            </span>
                            <div>
                              <div className="text-base font-semibold">{entry.patientDisplayName}</div>
                              <div className="mt-0.5 flex items-center gap-2 text-xs text-emerald-200/80">
                                <StatusBadge status={entry.status} />
                                {entry.patientsAhead !== null && entry.status === 'WAITING' && (
                                  <span>{entry.patientsAhead} ahead</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono">
                            {entry.status === 'CALLED' ? (
                              <span className="rounded-full bg-[#D94826] px-3.5 py-1.5 text-xs font-bold text-white">
                                Proceed to {entry.roomNumber ?? 'Room'}
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-1.5 text-sm text-emerald-100 tabular-nums">
                                <Clock className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                                ~{entry.estimatedWaitMinutes ?? 0} min
                              </div>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
