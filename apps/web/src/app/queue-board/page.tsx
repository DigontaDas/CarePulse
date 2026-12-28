'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, Clock, RefreshCw } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { connectSocket } from '@/lib/socket';
import type { Branch, LiveQueueGroup } from '@/lib/types';
import { StatusBadge } from '@/components/StatusBadge';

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
    <div className="min-h-screen bg-teal-rail text-white">
      <header className="border-b border-white/10 bg-black/20 px-6 py-4">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-bright font-display text-xl font-extrabold">
              CP
            </div>
            <div>
              <h1 className="font-display text-xl font-bold">CarePulse Live Waiting Room Display</h1>
              <div className="flex items-center gap-2 font-mono text-[11px] text-teal-200">
                <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400 live-pulse' : 'bg-amber-400'}`} />
                {connected ? 'REAL-TIME SOCKET.IO CONNECTED' : 'RECONNECTING'} · PHI PRIVACY MASKED
                {lastUpdated && ` · SYNCED ${lastUpdated}`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white outline-none"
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
              onClick={() => loadQueues(selectedBranchId)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>

            <Link
              href="/dashboard"
              className="rounded-lg bg-teal-bright px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
            >
              Staff / Patient Portal
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-6">
        {queues.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/5 p-16 text-center">
            <Activity className="mx-auto h-10 w-10 text-teal-300" />
            <h2 className="mt-4 font-display text-2xl font-bold">No Active Queues Right Now</h2>
            <p className="mt-2 text-sm text-teal-200/80">
              When reception checks patients in for today&apos;s consultations, serial numbers and live ETAs appear here
              automatically without refreshing.
            </p>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {queues.map((q) => {
              const upcoming = q.entries.filter((e) => e.status === 'WAITING' || e.status === 'CALLED');
              return (
                <div
                  key={`${q.branch.id}-${q.doctor.id}`}
                  className="overflow-hidden rounded-2xl border border-white/15 bg-white/5 backdrop-blur"
                >
                  <div className="flex items-center justify-between border-b border-white/10 bg-black/20 px-6 py-4">
                    <div>
                      <div className="font-mono text-[11px] uppercase tracking-wider text-teal-200">
                        {q.branch.name} · {q.doctor.roomNumber ?? 'Room TBD'}
                      </div>
                      <h2 className="mt-0.5 font-display text-2xl font-bold">{q.doctor.fullName}</h2>
                      <div className="text-xs text-teal-200/80">{q.doctor.specialty}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-[10px] uppercase tracking-widest text-teal-200">Now Serving</div>
                      <div className="font-display text-5xl font-extrabold tabular-nums text-amber-300">
                        {q.nowServingToken ? `#${q.nowServingToken}` : '—'}
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-teal-200">
                        Avg ~{q.doctor.avgConsultMinutes}m / patient
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-white/10 p-4">
                    {upcoming.length === 0 ? (
                      <div className="py-6 text-center text-sm text-teal-200/70">
                        No patients currently waiting in queue.
                      </div>
                    ) : (
                      upcoming.map((entry) => (
                        <div key={entry.id} className="flex items-center justify-between gap-4 py-3 px-2">
                          <div className="flex items-center gap-4">
                            <span className="flex h-11 w-14 items-center justify-center rounded-xl bg-white/10 font-display text-xl font-bold tabular-nums">
                              #{entry.tokenNumber}
                            </span>
                            <div>
                              <div className="text-base font-semibold">{entry.patientDisplayName}</div>
                              <div className="mt-0.5 flex items-center gap-2 text-xs text-teal-200/80">
                                <StatusBadge status={entry.status} />
                                {entry.patientsAhead !== null && entry.status === 'WAITING' && (
                                  <span>{entry.patientsAhead} ahead</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono">
                            {entry.status === 'CALLED' ? (
                              <span className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white">
                                PROCEED TO {entry.roomNumber ?? 'ROOM'}
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-1.5 text-sm text-teal-100 tabular-nums">
                                <Clock className="h-3.5 w-3.5 text-teal-300" />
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
