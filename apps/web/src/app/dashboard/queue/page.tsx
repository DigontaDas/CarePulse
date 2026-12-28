'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Activity, Clock, Megaphone, MonitorPlay, Play, CheckCircle2, SkipForward, RotateCcw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { LiveQueueEntry, LiveQueueGroup } from '@/lib/types';
import { StatusBadge } from '@/components/StatusBadge';
import { EmptyStateGuide, OdometerNumber } from '@/components/CraftPrimitives';

export default function LiveQueuePage() {
  const { user, branches } = useAuth();
  const router = useRouter();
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
      setError(err instanceof ApiError ? err.message : 'Unable to update queue state.');
    } finally {
      setBusyId(null);
    }
  }

  const canControl = user && ['RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'].includes(user.role);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold text-[#04392C]">Live Clinical Queue</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
            Every status update pushes instantly to waiting-room TV screens and patients&apos; phones without a refresh.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {user?.role === 'SUPER_ADMIN' || user?.role === 'PATIENT' ? (
            <select
              aria-label="Filter queue by branch"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="rounded-xl border border-border bg-white px-3.5 py-2 text-xs font-semibold text-ink"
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
            className="inline-flex items-center gap-2 rounded-xl bg-[#04392C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#065f46]"
          >
            <MonitorPlay className="h-4 w-4" aria-hidden="true" />
            <span>Open TV Display</span>
          </Link>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-crimson/30 bg-crimson-soft px-4 py-3 text-sm font-medium text-crimson">
          {error}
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
          {queues.map((q) => (
            <section
              key={`${q.branch.id}-${q.doctor.id}`}
              className="overflow-hidden rounded-2xl border border-border bg-white shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-[#04392C] px-6 py-4 text-white">
                <div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-emerald-200">
                    {q.branch.name} ({q.branch.code}) · {q.doctor.roomNumber ?? 'Room 101'}
                  </div>
                  <h2 className="mt-0.5 font-display text-xl font-bold">
                    {q.doctor.fullName} — <span className="font-normal text-emerald-200">{q.doctor.specialty}</span>
                  </h2>
                </div>
                <div className="flex items-center gap-6">
                  <div className="text-right">
                    <div className="font-mono text-[10px] uppercase text-emerald-200">Now Serving</div>
                    <OdometerNumber
                      value={q.nowServingToken}
                      prefix="#"
                      className="font-display text-3xl font-extrabold text-amber-300"
                    />
                  </div>
                  <div className="text-right font-mono text-xs text-emerald-100">
                    <div>{q.waitingCount} Waiting</div>
                    <div className="text-emerald-200/80">Avg: {q.doctor.avgConsultMinutes}m</div>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-border">
                {q.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex flex-wrap items-center justify-between gap-4 px-6 py-4 ${
                      entry.status === 'IN_CONSULTATION'
                        ? 'bg-teal-soft/50'
                        : entry.status === 'CALLED'
                        ? 'bg-amber-soft/70'
                        : ''
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <div className="flex h-12 w-14 items-center justify-center rounded-xl border border-border bg-surface-subtle font-display text-xl font-extrabold tabular-nums text-[#04392C]">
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
                            <span className="inline-flex items-center gap-1 font-mono text-[#04392C]">
                              <Clock className="h-3 w-3" aria-hidden="true" />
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
                              type="button"
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'CALLED')}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#D94826] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#b8381b]"
                            >
                              <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Call Next</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'SKIPPED')}
                              className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-ink-muted hover:bg-surface-subtle"
                            >
                              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Skip</span>
                            </button>
                          </>
                        )}
                        {entry.status === 'CALLED' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'IN_CONSULTATION')}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#04392C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#065f46]"
                            >
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Start Consult</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'SKIPPED')}
                              className="rounded-xl border border-border px-3 py-2 text-xs font-semibold text-ink-muted"
                            >
                              Skip
                            </button>
                          </>
                        )}
                        {entry.status === 'IN_CONSULTATION' && (
                          <button
                            type="button"
                            disabled={busyId === entry.id}
                            onClick={() => setNotesModal(entry)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-ok px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Complete Visit</span>
                          </button>
                        )}
                        {(entry.status === 'SKIPPED' || entry.status === 'NO_SHOW') && (
                          <button
                            type="button"
                            disabled={busyId === entry.id}
                            onClick={() => transition(entry.id, 'WAITING')}
                            className="inline-flex items-center gap-1 rounded-xl border border-[#04392C]/30 bg-teal-soft px-3.5 py-2 text-xs font-semibold text-[#04392C]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Re-Queue</span>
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

      {notesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">
              Complete Consultation — Serial #{notesModal.tokenNumber}
            </h3>
            <p className="mt-1 text-xs text-ink-muted">{notesModal.patientDisplayName}</p>
            <label htmlFor="consult-notes" className="mt-4 block text-xs font-semibold text-ink">
              Clinical Summary &amp; Follow-Up Notes
            </label>
            <textarea
              id="consult-notes"
              rows={4}
              value={clinicalNotes}
              onChange={(e) => setClinicalNotes(e.target.value)}
              placeholder="Summarize diagnosis, prescriptions, or diagnostic tests ordered..."
              className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 p-3 text-sm outline-none focus:border-[#04392C] focus:bg-white"
            />
            <div className="mt-4 flex justify-end gap-2 border-t border-border pt-4">
              <button
                type="button"
                onClick={() => setNotesModal(null)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => transition(notesModal.id, 'COMPLETED', clinicalNotes)}
                className="rounded-xl bg-emerald-ok px-5 py-2 text-xs font-semibold text-white"
              >
                Complete &amp; Update Queue ETA
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
