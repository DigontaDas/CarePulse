'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, Clock, Megaphone, MonitorPlay, Play, CheckCircle2, SkipForward, RotateCcw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { LiveQueueEntry, LiveQueueGroup } from '@/lib/types';
import { StatusBadge } from '@/components/StatusBadge';

export default function LiveQueuePage() {
  const { user, branches } = useAuth();
  const [branchId, setBranchId] = useState('');
  const [queues, setQueues] = useState<LiveQueueGroup[]>([]);
  const [notesModal, setNotesModal] = useState<LiveQueueEntry | null>(null);
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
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

    return () => {
      s.off('connect', join);
      s.off('queue:updated', onUpdate);
      s.off('queue:called', onUpdate);
    };
  }, [branchId, loadQueues]);

  async function transition(entryId: string, status: string, notes?: string) {
    setError(null);
    setBusyId(entryId);
    try {
      await apiRequest(`/queues/${entryId}/status`, {
        method: 'PATCH',
        body: { status, ...(notes ? { clinicalNotes: notes } : {}) },
      });
      setNotesModal(null);
      setClinicalNotes('');
      await loadQueues();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Status update failed');
    } finally {
      setBusyId(null);
    }
  }

  const canControl = user && ['RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'].includes(user.role);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-xs uppercase tracking-wider text-teal-deep">
            Pillar 02 · Real-Time Socket.IO Queue Orchestrator
          </div>
          <h1 className="mt-1 font-display text-3xl font-bold text-ink">Live Clinical Queue</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Every status change broadcasts instantaneously to waiting-room TV screens and patient portals without page
            refreshes.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {user?.role === 'SUPER_ADMIN' || user?.role === 'PATIENT' ? (
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink"
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          ) : null}

          <Link
            href="/queue-board"
            target="_blank"
            className="inline-flex items-center gap-2 rounded-xl bg-teal-rail px-4 py-2 text-xs font-semibold text-white hover:bg-teal-deep"
          >
            <MonitorPlay className="h-4 w-4" />
            Open TV Display
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-crimson/30 bg-crimson-soft px-4 py-3 text-sm font-medium text-crimson">
          {error}
        </div>
      )}

      {queues.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-12 text-center">
          <Activity className="mx-auto h-8 w-8 text-teal-deep" />
          <h2 className="mt-3 font-display text-lg font-bold">No Checked-In Patients Today</h2>
          <p className="mt-1 text-xs text-ink-muted">
            Go to Scheduling & Recovery and click &ldquo;Check In&rdquo; on a confirmed appointment to issue a live
            serial token.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {queues.map((q) => (
            <section
              key={`${q.branch.id}-${q.doctor.id}`}
              className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-teal-rail px-6 py-4 text-white">
                <div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-teal-200">
                    {q.branch.name} ({q.branch.code}) · {q.doctor.roomNumber ?? 'Room 101'}
                  </div>
                  <h2 className="mt-0.5 font-display text-xl font-bold">
                    {q.doctor.fullName} — <span className="font-normal text-teal-200">{q.doctor.specialty}</span>
                  </h2>
                </div>
                <div className="flex items-center gap-6">
                  <div className="text-right">
                    <div className="font-mono text-[10px] uppercase text-teal-200">Now Serving</div>
                    <div className="font-display text-3xl font-extrabold tabular-nums text-amber-300">
                      {q.nowServingToken ? `#${q.nowServingToken}` : '—'}
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs text-teal-100">
                    <div>{q.waitingCount} Waiting</div>
                    <div className="text-teal-200/80">Rolling avg: {q.doctor.avgConsultMinutes}m</div>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-border">
                {q.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex flex-wrap items-center justify-between gap-4 px-6 py-4 ${
                      entry.status === 'IN_CONSULTATION'
                        ? 'bg-teal-soft/40'
                        : entry.status === 'CALLED'
                        ? 'bg-amber-soft/60'
                        : ''
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <div className="flex h-12 w-14 items-center justify-center rounded-xl border border-border bg-canvas font-display text-xl font-extrabold tabular-nums text-teal-deep">
                        #{entry.tokenNumber}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink">{entry.patientDisplayName}</span>
                          {entry.uhid && (
                            <span className="font-mono text-[11px] text-ink-muted">{entry.uhid}</span>
                          )}
                          <StatusBadge status={entry.status} />
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                          <span className="font-mono">{entry.bookingCode}</span>
                          {entry.patientsAhead !== null && entry.status === 'WAITING' && (
                            <span className="inline-flex items-center gap-1 font-mono text-teal-deep">
                              <Clock className="h-3 w-3" />
                              {entry.patientsAhead} ahead · ~{entry.estimatedWaitMinutes}m ETA
                            </span>
                          )}
                          {entry.reason && <span>· {entry.reason}</span>}
                        </div>
                      </div>
                    </div>

                    {canControl && (
                      <div className="flex flex-wrap items-center gap-2">
                        {entry.status === 'WAITING' && (
                          <>
                            <button
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'CALLED')}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-alert px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                            >
                              <Megaphone className="h-3.5 w-3.5" />
                              Call Next
                            </button>
                            <button
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'SKIPPED')}
                              className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-ink-muted hover:bg-surface-subtle"
                            >
                              <SkipForward className="h-3.5 w-3.5" />
                              Skip
                            </button>
                          </>
                        )}
                        {entry.status === 'CALLED' && (
                          <>
                            <button
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'IN_CONSULTATION')}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-deep px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-bright"
                            >
                              <Play className="h-3.5 w-3.5" />
                              Start Consult
                            </button>
                            <button
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'SKIPPED')}
                              className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-ink-muted"
                            >
                              Skip
                            </button>
                          </>
                        )}
                        {entry.status === 'IN_CONSULTATION' && (
                          <button
                            disabled={busyId === entry.id}
                            onClick={() => setNotesModal(entry)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-ok px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Complete Visit
                          </button>
                        )}
                        {(entry.status === 'SKIPPED' || entry.status === 'NO_SHOW') && (
                          <button
                            disabled={busyId === entry.id}
                            onClick={() => transition(entry.id, 'WAITING')}
                            className="inline-flex items-center gap-1 rounded-lg border border-teal-deep/30 bg-teal-soft px-3 py-1.5 text-xs font-semibold text-teal-deep"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Re-Queue
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Consultation Completion Modal */}
      {notesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">
              Complete Consultation — Serial #{notesModal.tokenNumber}
            </h3>
            <p className="mt-1 text-xs text-ink-muted">{notesModal.patientDisplayName}</p>
            <textarea
              rows={4}
              value={clinicalNotes}
              onChange={(e) => setClinicalNotes(e.target.value)}
              placeholder="Enter brief consultation summary / follow-up instructions..."
              className="mt-4 w-full rounded-xl border border-border bg-canvas p-3 text-sm outline-none focus:border-teal-deep"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setNotesModal(null)}
                className="rounded-lg border border-border px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={() => transition(notesModal.id, 'COMPLETED', clinicalNotes)}
                className="rounded-lg bg-emerald-ok px-4 py-2 text-xs font-semibold text-white"
              >
                Complete & Update Queue ETA
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
