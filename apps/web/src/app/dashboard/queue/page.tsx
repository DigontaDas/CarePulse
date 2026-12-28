'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Activity } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { LiveQueueEntry, LiveQueueGroup } from '@/lib/types';
import { StatusBadge } from '@/components/StatusBadge';
import { EmptyStateGuide, OdometerNumber, SlidingTabs } from '@/components/CraftPrimitives';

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
  const branchOptions = [
    { id: '', label: 'All Branches' },
    ...branches.map((b) => ({ id: b.id, label: `${b.code} · ${b.name.split(' ')[0]}` })),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
            Real-Time Flow Controller
          </div>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-[#04392C]">Live Clinical Queue</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
            Every status change streams instantly to waiting-room TV displays and patient mobile trackers with zero
            refresh.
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
            className="rounded-xl bg-[#04392C] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#065f46]"
          >
            Open TV Display ↗
          </Link>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-crimson/30 bg-crimson-soft px-4 py-3 text-sm font-medium text-crimson">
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
              className="overflow-hidden rounded-2xl border border-border bg-white shadow-2xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-[#03261d] px-6 py-4 text-white">
                <div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-cyan-200">
                    {q.branch.name} ({q.branch.code}) · {q.doctor.roomNumber ?? 'Room 101'}
                  </div>
                  <h2 className="mt-0.5 font-display text-xl font-bold">
                    {q.doctor.fullName} — <span className="font-normal text-emerald-200">{q.doctor.specialty}</span>
                  </h2>
                </div>
                <div className="flex items-center gap-6">
                  <div className="text-right">
                    <div className="font-mono text-[10px] uppercase text-emerald-200/80">Now Serving</div>
                    <OdometerNumber
                      value={q.nowServingToken}
                      prefix="#"
                      className="font-display text-3xl font-extrabold text-amber-300"
                    />
                  </div>
                  <div className="border-l border-white/15 pl-6 text-right font-mono text-xs text-emerald-100">
                    <div className="font-semibold">{q.waitingCount} Waiting</div>
                    <div className="text-emerald-200/75">Pace: {q.doctor.avgConsultMinutes}m avg</div>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-border">
                {q.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex flex-wrap items-center justify-between gap-4 px-6 py-4 transition ${
                      entry.status === 'IN_CONSULTATION'
                        ? 'border-l-4 border-l-[#04392C] bg-[#f2f9f6]'
                        : entry.status === 'CALLED'
                        ? 'border-l-4 border-l-[#D94826] bg-[#fdf6f2]'
                        : ''
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <div className="flex h-12 w-14 items-center justify-center rounded-xl border border-border bg-[#F8FAF9] font-display text-xl font-extrabold tabular-nums text-[#04392C]">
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
                            <span className="font-mono text-[#04392C]">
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
                              className="rounded-lg bg-[#D94826] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#b8381b]"
                            >
                              Call Next
                            </button>
                            <button
                              type="button"
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'SKIPPED')}
                              className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink-muted hover:bg-[#F5F7F5] hover:text-ink"
                            >
                              Skip
                            </button>
                          </>
                        )}
                        {entry.status === 'CALLED' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'IN_CONSULTATION')}
                              className="rounded-lg bg-[#04392C] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#065f46]"
                            >
                              Start Consult
                            </button>
                            <button
                              type="button"
                              disabled={busyId === entry.id}
                              onClick={() => transition(entry.id, 'SKIPPED')}
                              className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink-muted hover:bg-[#F5F7F5]"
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
                            className="rounded-lg bg-emerald-ok px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90"
                          >
                            Complete Visit
                          </button>
                        )}
                        {(entry.status === 'SKIPPED' || entry.status === 'NO_SHOW') && (
                          <button
                            type="button"
                            disabled={busyId === entry.id}
                            onClick={() => transition(entry.id, 'WAITING')}
                            className="rounded-lg border border-[#04392C]/30 bg-teal-soft px-3.5 py-2 text-xs font-semibold text-[#04392C]"
                          >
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
              className="mt-1.5 w-full rounded-xl border border-border bg-[#F8FAF9] p-3 text-sm outline-none focus:border-[#04392C] focus:bg-white"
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
