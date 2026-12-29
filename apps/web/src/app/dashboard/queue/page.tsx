'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Activity } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { LiveQueueEntry, LiveQueueGroup } from '@/lib/types';
import { StatusBadge } from '@/components/StatusBadge';
import {
  AnimatedCheckmark,
  EmptyStateGuide,
  OdometerNumber,
  ProgressActionButton,
  SlidingTabs,
  SwipeActionRow,
  TextDecode,
} from '@/components/CraftPrimitives';

function branchPalette(code: string) {
  switch (code) {
    case 'DTN':
      return {
        topBar: 'bg-[#4F46E5]',
        badge: 'bg-[#4F46E5] text-white',
        soft: 'text-indigo-300',
      };
    case 'NSD':
      return {
        topBar: 'bg-[#0284C7]',
        badge: 'bg-[#0284C7] text-white',
        soft: 'text-sky-300',
      };
    case 'WGT':
      return {
        topBar: 'bg-[#EA580C]',
        badge: 'bg-[#EA580C] text-white',
        soft: 'text-orange-300',
      };
    default:
      return {
        topBar: 'bg-[#0F172A]',
        badge: 'bg-[#0F172A] text-white',
        soft: 'text-slate-300',
      };
  }
}

export default function LiveQueuePage() {
  const { user, branches } = useAuth();
  const router = useRouter();
  const [branchId, setBranchId] = useState('');
  const [queues, setQueues] = useState<LiveQueueGroup[]>([]);
  const [notesModal, setNotesModal] = useState<LiveQueueEntry | null>(null);
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [showCompleted, setShowCompleted] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadQueues = useCallback(async () => {
    const params = new URLSearchParams();
    if (branchId) params.set('branchId', branchId);
    if (user?.role === 'DOCTOR' && user.doctorProfileId) {
      params.set('doctorId', user.doctorProfileId);
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await apiRequest<{ data: LiveQueueGroup[] }>(`/queues/live${qs}`);
    setQueues(res.data);
  }, [branchId, user]);

  useEffect(() => {
    if (!branchId && user?.branchId) {
      setBranchId(user.branchId);
    }
  }, [branchId, user?.branchId]);

  useEffect(() => {
    loadQueues().catch(() => {});
    const s = getSocket();
    const join = () => {
      if (branchId) s.emit('join:queue-board', { branchId });
    };
    const onUpdate = () => loadQueues().catch(() => {});

    s.on('connect', join);
    s.on('queue:updated', onUpdate);
    s.on('queue:called', onUpdate);
    if (s.connected) join();

    // Resilient serverless/offline fallback: poll every 10s when WebSocket is not connected
    const pollId = window.setInterval(() => {
      if (!s.connected) loadQueues().catch(() => {});
    }, 10000);

    return () => {
      window.clearInterval(pollId);
      s.off('connect', join);
      s.off('queue:updated', onUpdate);
      s.off('queue:called', onUpdate);
    };
  }, [branchId, loadQueues]);

  async function transition(entryId: string, status: string, notes?: string) {
    setFeedback(null);
    setBusyId(entryId);
    try {
      await apiRequest(`/queues/${entryId}/status`, {
        method: 'PATCH',
        body: { status, ...(notes ? { clinicalNotes: notes } : {}) },
      });
      setNotesModal(null);
      setClinicalNotes('');
      setFeedback({
        type: 'ok',
        text: `Queue updated to ${status.replace(/_/g, ' ')} — waiting-room display and patient trackers synced.`,
      });
      await loadQueues();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to update queue state.',
      });
    } finally {
      setBusyId(null);
    }
  }

  const metrics = useMemo(() => {
    let called = 0;
    let inConsult = 0;
    let waiting = 0;
    let completed = 0;
    for (const q of queues) {
      for (const e of q.entries) {
        if (e.status === 'CALLED') called += 1;
        else if (e.status === 'IN_CONSULTATION') inConsult += 1;
        else if (e.status === 'WAITING') waiting += 1;
        else if (e.status === 'COMPLETED') completed += 1;
      }
    }
    return { called, inConsult, waiting, completed };
  }, [queues]);

  const canControl = user && ['RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'].includes(user.role);
  const branchOptions = [
    { id: '', label: 'All Branches' },
    ...branches.map((b) => ({ id: b.id, label: `${b.code} · ${b.name.split(' ')[0]}` })),
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#4F46E5]">
            <TextDecode text="REAL-TIME CLINICAL FLOW CONTROLLER" />
          </div>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-ink">Live Clinical Queue</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
            Color-coded clinical states push instantaneously over Socket.IO. On mobile, swipe any patient card right to
            advance or left to skip.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {(user?.role === 'SUPER_ADMIN' || user?.role === 'PATIENT') && branches.length > 0 && (
            <SlidingTabs
              options={branchOptions}
              value={branchId}
              onChange={setBranchId}
              ariaLabel="Filter live queue by branch"
            />
          )}

          <Link
            href="/queue-board"
            target="_blank"
            className="rounded-xl bg-[#0B1320] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            Open TV Departure Board ↗
          </Link>
        </div>
      </div>

      {/* Multi-Tonal 4-Signal Status Telemetry Strip (Vermilion / Cobalt / Marigold / Slate) */}
      <div className="grid grid-cols-2 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-white shadow-2xs sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="border-t-3 border-t-[#E5482B] p-4 sm:p-5">
          <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-[#E5482B]">
            <span>Calling Now</span>
            {metrics.called > 0 && <span className="h-2 w-2 rounded-full bg-[#E5482B] call-beacon" />}
          </div>
          <OdometerNumber value={metrics.called} className="mt-2 font-display text-3xl font-extrabold text-ink" />
          <div className="mt-0.5 text-[11px] text-ink-muted">Proceeding to room</div>
        </div>

        <div className="border-t-3 border-t-[#2563EB] p-4 sm:p-5">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
            In Consultation
          </div>
          <OdometerNumber value={metrics.inConsult} className="mt-2 font-display text-3xl font-extrabold text-ink" />
          <div className="mt-0.5 text-[11px] text-ink-muted">Active with clinician</div>
        </div>

        <div className="border-t-3 border-t-[#D97706] p-4 sm:p-5">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#D97706]">Waiting Queue</div>
          <OdometerNumber value={metrics.waiting} className="mt-2 font-display text-3xl font-extrabold text-ink" />
          <div className="mt-0.5 text-[11px] text-ink-muted">Dynamic rolling ETA</div>
        </div>

        <div className="border-t-3 border-t-slate-500 p-4 sm:p-5">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted">Completed</div>
          <OdometerNumber value={metrics.completed} className="mt-2 font-display text-3xl font-extrabold text-ink" />
          <div className="mt-0.5 text-[11px] text-ink-muted">Finished visits today</div>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-sky-500/30 bg-cyan-soft text-[#0e7490]'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          {feedback.type === 'ok' && <AnimatedCheckmark />}
          <span>{feedback.text}</span>
        </div>
      )}

      {queues.length === 0 ? (
        <EmptyStateGuide
          icon={Activity}
          title="No checked-in patients in this queue today"
          reason="Patients enter the live queue as soon as reception clicks Check In on a confirmed appointment."
          actionLabel="Go to Scheduling & Check-In"
          onAction={() => router.push('/dashboard/appointments')}
        />
      ) : (
        <div className="space-y-6">
          {queues.map((q, laneIdx) => {
            const laneKey = `${q.branch.id}-${q.doctor.id}`;
            const palette = branchPalette(q.branch.code);
            const activeEntries = q.entries.filter((e) => e.status !== 'COMPLETED');
            const completedEntries = q.entries.filter((e) => e.status === 'COMPLETED');
            const hasInConsult = activeEntries.some((e) => e.status === 'IN_CONSULTATION');
            const hasCalling = activeEntries.some((e) => e.status === 'CALLED');

            return (
              <section
                key={laneKey}
                style={{ animationDelay: `${laneIdx * 70}ms` }}
                className="stagger-card overflow-hidden rounded-2xl border border-border bg-white shadow-xs"
              >
                {/* Branch-Tinted Accent Top Bar */}
                <div className={`h-1.5 w-full ${palette.topBar}`} />

                {/* Midnight Slate Obsidian Doctor Lane Header (Zero Generic Green!) */}
                <div className="relative overflow-hidden bg-[#0F172A] px-5 py-4 text-white sm:px-6 sm:py-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${palette.badge}`}>
                          {q.branch.code}
                        </span>
                        <span className="font-mono text-[11px] uppercase tracking-wider text-slate-300">
                          {q.branch.name} · {q.doctor.roomNumber ?? 'Room 101'}
                        </span>
                      </div>
                      <h2 className="mt-1.5 font-display text-xl font-extrabold tracking-tight text-white">
                        {q.doctor.fullName}
                        <span className="ml-2 text-sm font-medium text-slate-400">{q.doctor.specialty}</span>
                      </h2>
                    </div>

                    <div className="flex items-center gap-5">
                      <div className="text-right">
                        <div className="font-mono text-[10px] uppercase tracking-widest text-slate-400">
                          {hasCalling ? 'Calling Now' : 'Now Serving'}
                        </div>
                        <OdometerNumber
                          value={q.nowServingToken}
                          prefix="#"
                          className={`font-display text-3xl font-extrabold sm:text-4xl ${
                            hasCalling ? 'text-[#ff7a59]' : 'text-sky-300'
                          }`}
                        />
                      </div>
                      <div className="border-l border-white/12 pl-5 text-right font-mono text-xs text-slate-300">
                        <div className="font-bold text-white">{q.waitingCount} waiting</div>
                        <div className="text-[11px] text-slate-400">Pace ~{q.doctor.avgConsultMinutes}m</div>
                      </div>
                    </div>
                  </div>

                  {/* Animated Cobalt Consultation Activity Bar */}
                  {hasInConsult && (
                    <div className="mt-4">
                      <div className="flex items-center justify-between font-mono text-[10px] text-sky-300">
                        <span>CONSULTATION IN PROGRESS</span>
                        <span>LIVE ETA CALIBRATING</span>
                      </div>
                      <div className="relative mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
                        <div className="consult-sweep absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-transparent via-sky-400 to-transparent" />
                      </div>
                    </div>
                  )}
                </div>

                {/* Mobile Swipe Hint Bar */}
                {canControl && activeEntries.length > 0 && (
                  <div className="border-b border-border bg-surface-subtle/60 px-5 py-1.5 font-mono text-[10px] text-ink-muted sm:hidden">
                    Tip: Swipe row right → Call / Start · Swipe left ← Skip
                  </div>
                )}

                {/* Active Queue Rows with Mobile Touch Swipe Actions */}
                <div className="divide-y divide-border">
                  {activeEntries.length === 0 ? (
                    <div className="px-6 py-8 text-center text-xs text-ink-muted">
                      All checked-in patients for {q.doctor.fullName} have completed their consultation.
                    </div>
                  ) : (
                    activeEntries.map((entry, idx) => {
                      const isCalled = entry.status === 'CALLED';
                      const isInConsult = entry.status === 'IN_CONSULTATION';
                      const isWaiting = entry.status === 'WAITING';
                      const isSkipped = entry.status === 'SKIPPED' || entry.status === 'NO_SHOW';

                      const rightSwipe = !canControl
                        ? undefined
                        : isWaiting
                        ? {
                            label: 'Call Next',
                            colorClass: 'bg-[#E5482B]',
                            onTrigger: () => transition(entry.id, 'CALLED'),
                          }
                        : isCalled
                        ? {
                            label: 'Start Consult',
                            colorClass: 'bg-[#1D4ED8]',
                            onTrigger: () => transition(entry.id, 'IN_CONSULTATION'),
                          }
                        : isInConsult
                        ? {
                            label: 'Complete',
                            colorClass: 'bg-[#0F766E]',
                            onTrigger: () => setNotesModal(entry),
                          }
                        : {
                            label: 'Re-Queue',
                            colorClass: 'bg-[#0F172A]',
                            onTrigger: () => transition(entry.id, 'WAITING'),
                          };

                      const leftSwipe =
                        canControl && (isWaiting || isCalled)
                          ? {
                              label: 'Skip',
                              colorClass: 'bg-[#D97706]',
                              onTrigger: () => transition(entry.id, 'SKIPPED'),
                            }
                          : undefined;

                      return (
                        <SwipeActionRow
                          key={entry.id}
                          rightAction={rightSwipe}
                          leftAction={leftSwipe}
                          disabled={busyId === entry.id}
                        >
                          <div
                            style={{ animationDelay: `${idx * 45}ms` }}
                            className={`stagger-card flex flex-col justify-between gap-4 px-5 py-4 transition sm:flex-row sm:items-center sm:px-6 ${
                              isCalled
                                ? 'border-l-4 border-l-[#E5482B] bg-[#fff5f2]'
                                : isInConsult
                                ? 'border-l-4 border-l-[#2563EB] bg-[#eff6ff]/70'
                                : isSkipped
                                ? 'border-l-4 border-l-slate-300 opacity-75'
                                : 'border-l-4 border-l-transparent hover:bg-surface-subtle/40'
                            }`}
                          >
                            <div className="flex items-start gap-3.5 sm:items-center sm:gap-4">
                              <div
                                className={`flex h-12 w-14 shrink-0 items-center justify-center rounded-xl font-display text-xl font-extrabold tabular-nums ${
                                  isCalled
                                    ? 'bg-[#E5482B] text-white call-beacon'
                                    : isInConsult
                                    ? 'bg-[#1D4ED8] text-white'
                                    : 'border border-border bg-surface-subtle text-ink'
                                }`}
                              >
                                #{entry.tokenNumber}
                              </div>

                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-ink">{entry.patientDisplayName}</span>
                                  {entry.uhid && (
                                    <span className="font-mono text-[11px] text-ink-muted">{entry.uhid}</span>
                                  )}
                                  <StatusBadge status={entry.status} />
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-ink-muted">
                                  <span className="font-mono">{entry.bookingCode}</span>
                                  {entry.patientsAhead !== null && isWaiting && (
                                    <span className="rounded-md bg-amber-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-[#b45309]">
                                      {entry.patientsAhead} ahead · ~{entry.estimatedWaitMinutes}m ETA
                                    </span>
                                  )}
                                  {isCalled && (
                                    <span className="font-mono text-[11px] font-bold text-[#E5482B]">
                                      <TextDecode text={`PROCEED TO ${entry.roomNumber ?? 'CONSULTATION ROOM'}`} />
                                    </span>
                                  )}
                                  {entry.reason && <span className="truncate">· {entry.reason}</span>}
                                </div>
                              </div>
                            </div>

                            {canControl && (
                              <div className="flex flex-wrap items-center gap-2">
                                {isWaiting && (
                                  <>
                                    <ProgressActionButton
                                      busy={busyId === entry.id}
                                      label="Call Next"
                                      busyLabel="Calling..."
                                      onClick={() => transition(entry.id, 'CALLED')}
                                      className="min-h-[40px] flex-1 rounded-xl bg-[#E5482B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#c83b21] sm:flex-initial"
                                    />
                                    <button
                                      type="button"
                                      disabled={busyId === entry.id}
                                      onClick={() => transition(entry.id, 'SKIPPED')}
                                      className="min-h-[40px] rounded-xl border border-border px-3.5 py-2 text-xs font-semibold text-ink-muted hover:bg-surface-subtle hover:text-ink"
                                    >
                                      Skip
                                    </button>
                                  </>
                                )}
                                {isCalled && (
                                  <>
                                    <ProgressActionButton
                                      busy={busyId === entry.id}
                                      label="Start Consult"
                                      busyLabel="Starting..."
                                      onClick={() => transition(entry.id, 'IN_CONSULTATION')}
                                      className="min-h-[40px] flex-1 rounded-xl bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e40af] sm:flex-initial"
                                    />
                                    <button
                                      type="button"
                                      disabled={busyId === entry.id}
                                      onClick={() => transition(entry.id, 'SKIPPED')}
                                      className="min-h-[40px] rounded-xl border border-border px-3.5 py-2 text-xs font-semibold text-ink-muted hover:bg-surface-subtle"
                                    >
                                      Skip
                                    </button>
                                  </>
                                )}
                                {isInConsult && (
                                  <button
                                    type="button"
                                    disabled={busyId === entry.id}
                                    onClick={() => setNotesModal(entry)}
                                    className="min-h-[40px] w-full rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#115e59] sm:w-auto"
                                  >
                                    Complete Visit
                                  </button>
                                )}
                                {isSkipped && (
                                  <ProgressActionButton
                                    busy={busyId === entry.id}
                                    label="Re-Queue Patient"
                                    busyLabel="Restoring..."
                                    onClick={() => transition(entry.id, 'WAITING')}
                                    className="min-h-[40px] rounded-xl border border-slate-300 bg-surface-subtle px-4 py-2 text-xs font-semibold text-ink hover:bg-white"
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        </SwipeActionRow>
                      );
                    })
                  )}
                </div>

                {/* Collapsible Completed Visits Drawer */}
                {completedEntries.length > 0 && (
                  <div className="border-t border-border bg-surface-subtle/50 px-5 py-2.5 sm:px-6">
                    <button
                      type="button"
                      onClick={() => setShowCompleted((prev) => ({ ...prev, [laneKey]: !prev[laneKey] }))}
                      className="flex w-full items-center justify-between font-mono text-[11px] font-semibold text-ink-muted hover:text-ink"
                    >
                      <span>Completed Today ({completedEntries.length})</span>
                      <span>{showCompleted[laneKey] ? 'Hide −' : 'Show +'}</span>
                    </button>
                    {showCompleted[laneKey] && (
                      <div className="mt-2.5 divide-y divide-border/70 border-t border-border/70">
                        {completedEntries.map((c) => (
                          <div key={c.id} className="flex items-center justify-between py-2 text-xs text-ink-muted">
                            <span>
                              <strong className="font-mono text-ink">#{c.tokenNumber}</strong> · {c.patientDisplayName}
                            </span>
                            <StatusBadge status={c.status} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Mobile Bottom-Sheet / Desktop Modal for Consultation Completion */}
      {notesModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setNotesModal(null)}
        >
          <div
            className="sheet-slide-up w-full max-w-lg rounded-t-3xl border border-border bg-white p-6 shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border sm:hidden" aria-hidden="true" />
            <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#1D4ED8]">
              Close Clinical Consultation
            </div>
            <h3 className="mt-1 font-display text-lg font-bold text-ink">
              Serial #{notesModal.tokenNumber} — {notesModal.patientDisplayName}
            </h3>
            <label htmlFor="consult-notes" className="mt-4 block text-xs font-semibold text-ink">
              Clinical Summary &amp; Follow-Up Notes
            </label>
            <textarea
              id="consult-notes"
              rows={4}
              value={clinicalNotes}
              onChange={(e) => setClinicalNotes(e.target.value)}
              placeholder="Summarize diagnosis, prescriptions, or diagnostic tests ordered..."
              className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 p-3 text-sm text-ink outline-none focus:border-[#1D4ED8] focus:bg-white"
            />
            <div className="mt-5 flex items-center justify-end gap-2 border-t border-border pt-4">
              <button
                type="button"
                onClick={() => setNotesModal(null)}
                className="rounded-xl border border-border px-4 py-2.5 text-xs font-semibold text-ink"
              >
                Cancel
              </button>
              <ProgressActionButton
                busy={busyId === notesModal.id}
                label="Complete & Recalculate ETA"
                busyLabel="Saving..."
                onClick={() => transition(notesModal.id, 'COMPLETED', clinicalNotes)}
                className="rounded-xl bg-[#0F766E] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#115e59]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
