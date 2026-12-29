'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { connectSocket } from '@/lib/socket';
import type { Branch, LiveQueueGroup } from '@/lib/types';
import { StatusBadge } from '@/components/StatusBadge';
import { DepthCarousel, OdometerNumber, SlidingTabs, TextDecode } from '@/components/CraftPrimitives';
import { CarePulse3DLogo } from '@/components/CarePulse3DLogo';

function branchStripe(code: string): { bar: string; pill: string } {
  switch (code) {
    case 'DTN':
      return { bar: 'from-[#4F46E5] to-[#6366F1]', pill: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30' };
    case 'NSD':
      return { bar: 'from-[#0284C7] to-[#38BDF8]', pill: 'bg-sky-500/20 text-sky-200 border-sky-400/30' };
    case 'WGT':
      return { bar: 'from-[#EA580C] to-[#FB923C]', pill: 'bg-orange-500/20 text-orange-200 border-orange-400/30' };
    default:
      return { bar: 'from-slate-500 to-slate-400', pill: 'bg-white/10 text-slate-200 border-white/20' };
  }
}

export default function PublicQueueBoardPage() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [queues, setQueues] = useState<LiveQueueGroup[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [clock, setClock] = useState<string>('');
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadQueues = useCallback(async (branchId: string) => {
    try {
      const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
      const res = await apiRequest<{ data: LiveQueueGroup[]; meta: { generatedAt: string } }>(
        `/queues/live${qs}`,
        { skipAuthRetry: true }
      );
      setQueues(res.data);
      setLastUpdated(new Date(res.meta.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch {
      // Preserve last rendered queue board on transient failure
    }
  }, []);

  useEffect(() => {
    apiRequest<{ data: Branch[] }>('/branches', { skipAuthRetry: true })
      .then((res) => {
        setBranches(res.data);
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

    // Resilient serverless fallback: auto-poll every 10s whenever WebSocket is unavailable
    const pollId = window.setInterval(() => {
      if (!s.connected) loadQueues(selectedBranchId);
    }, 10000);

    return () => {
      window.clearInterval(pollId);
      if (selectedBranchId) {
        s.emit('leave:queue-board', { branchId: selectedBranchId });
      }
      s.off('connect', joinRoom);
      s.off('queue:updated', onUpdate);
    };
  }, [selectedBranchId, loadQueues]);

  // Extract any currently CALLED tokens for the prominent acoustic departure banner
  const activeCalls = useMemo(() => {
    const calls: Array<{
      id: string;
      tokenNumber: number;
      patientDisplayName: string;
      roomNumber: string;
      doctorName: string;
      branchCode: string;
    }> = [];
    for (const q of queues) {
      for (const e of q.entries) {
        if (e.status === 'CALLED') {
          calls.push({
            id: e.id,
            tokenNumber: e.tokenNumber,
            patientDisplayName: e.patientDisplayName,
            roomNumber: e.roomNumber ?? q.doctor.roomNumber ?? 'Consultation Room',
            doctorName: q.doctor.fullName,
            branchCode: q.branch.code,
          });
        }
      }
    }
    return calls;
  }, [queues]);

  const branchTabOptions = [
    { id: '', label: 'All Branches' },
    ...branches.map((b) => ({ id: b.id, label: `${b.code} · ${b.name.split(' ')[0]}` })),
  ];

  const renderDoctorBoardCard = (q: LiveQueueGroup, idx: number) => {
    const stripe = branchStripe(q.branch.code);
    const activeEntries = q.entries.filter((e) => e.status === 'WAITING' || e.status === 'CALLED');
    const inConsult = q.entries.find((e) => e.status === 'IN_CONSULTATION');

    return (
      <article
        key={`${q.branch.id}-${q.doctor.id}`}
        style={{ animationDelay: `${idx * 80}ms` }}
        className="stagger-card flex h-full flex-col overflow-hidden rounded-3xl border border-slate-800 bg-[#111827] shadow-2xl"
      >
        <div className={`h-1.5 w-full bg-gradient-to-r ${stripe.bar}`} />

        {/* Doctor & Now Serving Split Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 bg-[#0D1422] px-5 py-5 sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${stripe.pill}`}>
                {q.branch.code}
              </span>
              <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                {q.doctor.roomNumber ?? 'Room Assigned'}
              </span>
            </div>
            <h2 className="mt-2 truncate font-display text-xl font-extrabold text-white sm:text-2xl">
              {q.doctor.fullName}
            </h2>
            <div className="text-xs font-medium text-slate-400">{q.doctor.specialty}</div>
          </div>

          <div className="shrink-0 rounded-2xl border border-slate-700/80 bg-[#090D16] px-4 py-2.5 text-right">
            <div className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Now Serving
            </div>
            <OdometerNumber
              value={q.nowServingToken}
              prefix="#"
              className="font-display text-4xl font-extrabold text-sky-400 sm:text-5xl"
            />
            <div className="font-mono text-[10px] text-slate-400">~{q.doctor.avgConsultMinutes}m pace</div>
          </div>
        </div>

        {/* Active Cobalt In-Room Strip */}
        {inConsult && (
          <div className="relative overflow-hidden border-b border-slate-800 bg-[#172554]/45 px-5 py-2.5 sm:px-6">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 font-mono font-semibold text-sky-300">
                <span className="h-2 w-2 rounded-full bg-sky-400 live-pulse" />
                IN CONSULTATION · #{inConsult.tokenNumber} ({inConsult.patientDisplayName})
              </span>
              <span className="font-mono text-[10px] text-sky-200/80">{inConsult.roomNumber ?? q.doctor.roomNumber}</span>
            </div>
            <div className="relative mt-2 h-0.5 overflow-hidden rounded-full bg-sky-400/20">
              <div className="consult-sweep absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-sky-400 to-transparent" />
            </div>
          </div>
        )}

        {/* Upcoming Queue Departure Rows */}
        <div className="flex-1 divide-y divide-slate-800/80 p-3 sm:p-4">
          {activeEntries.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-400">
              No patients waiting in this doctor&apos;s lane right now.
            </div>
          ) : (
            activeEntries.map((entry) => {
              const isCalled = entry.status === 'CALLED';
              return (
                <div
                  key={entry.id}
                  className={`flex items-center justify-between gap-3 rounded-2xl px-3 py-3.5 transition ${
                    isCalled ? 'bg-[#E5482B]/15 ring-1 ring-[#E5482B]/45' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <span
                      className={`flex h-11 w-14 shrink-0 items-center justify-center rounded-xl font-display text-xl font-extrabold tabular-nums ${
                        isCalled
                          ? 'bg-[#E5482B] text-white call-beacon'
                          : 'border border-slate-700 bg-[#090D16] text-slate-100'
                      }`}
                    >
                      #{entry.tokenNumber}
                    </span>
                    <div>
                      <div className="text-base font-bold text-white">{entry.patientDisplayName}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <StatusBadge status={entry.status} />
                        {entry.patientsAhead !== null && entry.status === 'WAITING' && (
                          <span className="font-mono text-[11px]">{entry.patientsAhead} ahead</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right font-mono">
                    {isCalled ? (
                      <span className="inline-block rounded-xl bg-[#E5482B] px-3 py-1.5 text-[11px] font-bold text-white">
                        <TextDecode text={`GO TO ${entry.roomNumber ?? 'ROOM'}`} />
                      </span>
                    ) : (
                      <div className="rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-xs font-bold tabular-nums text-amber-300">
                        ~{entry.estimatedWaitMinutes ?? 0} min
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100">
      {/* Subtle Ambient Multi-Tonal Glow (Indigo + Sky + Coral — Zero Green Wall) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-indigo-950/45 via-sky-950/20 to-transparent"
      />

      {/* Sticky Obsidian Departure Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800/90 bg-[#090D16]/90 px-4 py-3.5 backdrop-blur-md sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CarePulse3DLogo size="sm" />
            <div>
              <h1 className="font-display text-lg font-extrabold tracking-tight text-white sm:text-xl">
                CarePulse Live Departure Board
              </h1>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400 sm:text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-sky-300">
                  <span className={`h-2 w-2 rounded-full ${connected ? 'bg-sky-400 live-pulse' : 'bg-amber-400'}`} />
                  {connected ? 'LIVE SOCKET' : 'RECONNECTING'}
                </span>
                <span>· PHI Names Masked</span>
                {clock && <span className="hidden tabular-nums text-slate-300 sm:inline">· {clock}</span>}
                {lastUpdated && <span className="hidden md:inline">· Synced {lastUpdated}</span>}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {branches.length > 0 && (
              <SlidingTabs
                options={branchTabOptions}
                value={selectedBranchId}
                onChange={setSelectedBranchId}
                tone="dark"
                ariaLabel="Filter waiting room display by branch"
              />
            )}

            <button
              type="button"
              onClick={() => loadQueues(selectedBranchId)}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 font-mono text-xs font-semibold text-slate-200 transition hover:border-sky-400/50 hover:text-white"
            >
              Sync
            </button>

            <Link
              href="/dashboard"
              className="rounded-xl bg-[#E5482B] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#c83b21]"
            >
              Portal →
            </Link>
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* Giant Acoustic NOW CALLING Banner (when any token is actively CALLED) */}
        {activeCalls.length > 0 && (
          <section className="stagger-card overflow-hidden rounded-3xl border border-[#E5482B]/45 bg-gradient-to-r from-[#2e120d] via-[#1c1016] to-[#111827] p-5 shadow-2xl sm:p-6">
            <div className="flex items-center gap-2.5 font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[#ff8a6b]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#E5482B] call-beacon" />
              <span>Now Calling — Please Proceed Immediately</span>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {activeCalls.map((call) => (
                <div
                  key={call.id}
                  className="flex items-center justify-between gap-4 rounded-2xl border border-[#E5482B]/35 bg-[#090D16]/75 px-4 py-3.5"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="rounded-xl bg-[#E5482B] px-3 py-2 font-display text-2xl font-extrabold tabular-nums text-white">
                      <OdometerNumber value={call.tokenNumber} prefix="#" />
                    </div>
                    <div>
                      <div className="font-display text-base font-bold text-white">{call.patientDisplayName}</div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {call.branchCode} · {call.doctorName}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs font-bold text-[#ff8a6b]">
                    <TextDecode text={call.roomNumber} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {queues.length === 0 ? (
          <div className="rounded-3xl border border-slate-800 bg-[#111827] p-12 text-center sm:p-16">
            <div className="font-mono text-xs font-semibold uppercase tracking-widest text-sky-400">
              Waiting Room Standby
            </div>
            <h2 className="mt-3 font-display text-2xl font-extrabold text-white">No patients checked in right now</h2>
            <p className="mx-auto mt-2 max-w-[52ch] text-sm text-slate-400">
              As soon as reception checks in an appointment, serial tokens and dynamic wait times stream onto this board
              automatically with zero refresh.
            </p>
            <Link
              href="/login"
              className="mt-6 inline-block rounded-xl bg-[#E5482B] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#c83b21]"
            >
              Sign in as Reception to Check In a Patient
            </Link>
          </div>
        ) : (
          <>
            {/* Mobile 3D Depth Swipeable Carousel */}
            <div className="sm:hidden">
              <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                Swipe horizontally across active clinician lanes
              </div>
              <DepthCarousel>{queues.map((q, i) => renderDoctorBoardCard(q, i))}</DepthCarousel>
            </div>

            {/* Tablet / Desktop / TV Wall Multi-Column Grid */}
            <div className="hidden gap-6 sm:grid lg:grid-cols-2">
              {queues.map((q, i) => renderDoctorBoardCard(q, i))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
