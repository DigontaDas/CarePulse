'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Edit3, Search, ShieldAlert, Users } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import type { PatientRecord } from '@/lib/types';
import { AnimatedCheckmark, EmptyStateGuide, FieldError, SkeletonRows } from '@/components/CraftPrimitives';

interface PatientTimeline extends PatientRecord {
  appointments: Array<{
    id: string;
    bookingCode: string;
    slotStart: string;
    status: string;
    branch: { code: string; name: string };
    doctor: { specialty: string; user: { fullName: string } };
  }>;
  labOrders: Array<{
    id: string;
    orderNumber: string;
    status: string;
    test: { code: string; name: string };
    branch: { code: string; name: string };
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    totalCents: number;
    balanceDueCents: number;
    status: string;
    branch: { code: string; name: string };
  }>;
}

export default function PatientsMpiPage() {
  const { user, branches } = useAuth();
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const scrollPosRef = useRef(0);

  const [selectedTimeline, setSelectedTimeline] = useState<PatientTimeline | null>(null);
  const [editTarget, setEditTarget] = useState<PatientRecord | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    phone: '',
    bloodGroup: '',
    allergies: '',
    address: '',
    emergencyContact: '',
    reason: 'Clinical intake demographic update',
    expectedVersion: 1,
  });
  const [conflictSnapshot, setConflictSnapshot] = useState<PatientRecord | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [createError, setCreateError] = useState<{ msg: string; fix: string } | null>(null);
  const [createForm, setCreateForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    dateOfBirth: '1992-08-10',
    gender: 'FEMALE',
    bloodGroup: 'O+',
    nationalId: '',
    allergies: '',
    registeredBranchId: '',
  });

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const openModal = (fn: () => void) => {
    scrollPosRef.current = window.scrollY;
    fn();
  };
  const closeModal = (fn: () => void) => {
    fn();
    requestAnimationFrame(() => window.scrollTo({ top: scrollPosRef.current, behavior: 'instant' as ScrollBehavior }));
  };

  const loadPatients = useCallback(async (searchTerm = '') => {
    setLoading(true);
    try {
      const qs = searchTerm.trim() ? `?q=${encodeURIComponent(searchTerm.trim())}` : '';
      const res = await apiRequest<{ data: PatientRecord[] }>(`/patients${qs}`);
      setPatients(res.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPatients().catch(() => {});
  }, [loadPatients]);

  async function openTimeline(id: string) {
    const res = await apiRequest<{ data: PatientTimeline }>(`/patients/${id}`);
    openModal(() => setSelectedTimeline(res.data));
  }

  function openEditor(p: PatientRecord) {
    openModal(() => {
      setConflictSnapshot(null);
      setEditTarget(p);
      setEditForm({
        fullName: p.fullName,
        phone: p.phone,
        bloodGroup: p.bloodGroup ?? '',
        allergies: p.allergies ?? '',
        address: p.address ?? '',
        emergencyContact: p.emergencyContact ?? '',
        reason: 'Updated patient allergies / contact info',
        expectedVersion: p.version,
      });
    });
  }

  async function saveOptimisticUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setBusy(true);
    setConflictSnapshot(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{ data: PatientRecord }>(`/patients/${editTarget.id}`, {
        method: 'PATCH',
        body: {
          expectedVersion: editForm.expectedVersion,
          fullName: editForm.fullName,
          phone: editForm.phone,
          bloodGroup: editForm.bloodGroup || null,
          allergies: editForm.allergies || null,
          address: editForm.address || null,
          emergencyContact: editForm.emergencyContact || null,
          reason: editForm.reason,
        },
      });
      setFeedback({
        type: 'ok',
        text: `Updated ${res.data.uhid} to v${res.data.version} and logged the before/after audit diff.`,
      });
      closeModal(() => setEditTarget(null));
      await loadPatients(query);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'OPTIMISTIC_LOCK_CONFLICT') {
        const latest = (err.details as { currentRecord?: PatientRecord } | undefined)?.currentRecord ?? null;
        setConflictSnapshot(latest);
      } else {
        setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Update failed.' });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setCreateError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{ data: PatientRecord }>('/patients', {
        method: 'POST',
        body: {
          ...createForm,
          registeredBranchId: createForm.registeredBranchId || user?.branchId || branches[0]?.id,
        },
      });
      setFeedback({
        type: 'ok',
        text: `Registered unified MPI patient ${res.data.fullName} with global UHID ${res.data.uhid}.`,
      });
      closeModal(() => setShowCreate(false));
      await loadPatients(query);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MPI_DUPLICATE_PATIENT') {
        setCreateError({
          msg: err.message,
          fix: 'Close this dialog and search by phone number to reuse the existing cross-branch patient record.',
        });
      } else {
        setCreateError({
          msg: err instanceof ApiError ? err.message : 'Registration failed.',
          fix: 'Verify phone number format and required fields, then try again.',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  const canRegister = user && ['RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role);
  const canEdit = user && ['RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'].includes(user.role);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
            Cross-Branch Master Patient Index
          </div>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-[#04392C]">Unified Patient Directory</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
            One global UHID shared across all branches. Concurrent edits are guarded by version checks (409 Conflict).
          </p>
        </div>

        {canRegister && (
          <button
            type="button"
            onClick={() =>
              openModal(() => {
                setCreateError(null);
                setShowCreate(true);
              })
            }
            className="rounded-xl bg-[#D94826] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#b8381b]"
          >
            + Register MPI Patient
          </button>
        )}
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          {feedback.type === 'ok' ? <AnimatedCheckmark /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Search Expand Micro-Interaction */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadPatients(query);
        }}
        className="flex flex-wrap items-center gap-2.5"
      >
        <div
          className={`relative transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            searchFocused || query ? 'w-full sm:w-[32rem]' : 'w-full sm:w-96'
          }`}
        >
          <label htmlFor="mpi-search" className="sr-only">
            Search patients by UHID, name, phone, or national ID
          </label>
          <Search className="absolute top-3 left-3.5 h-4 w-4 text-ink-muted" aria-hidden="true" />
          <input
            id="mpi-search"
            value={query}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search UHID, name, phone (with or without dashes), or NID..."
            className="w-full rounded-xl border border-border bg-white py-2.5 pr-4 pl-10 text-sm outline-none focus:border-[#04392C] focus:ring-2 focus:ring-[#04392C]/15"
          />
        </div>
        <button
          type="submit"
          className="rounded-xl bg-[#04392C] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#065f46]"
        >
          Search MPI
        </button>
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              loadPatients('');
            }}
            className="rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs font-semibold text-ink-muted hover:text-ink"
          >
            Clear
          </button>
        )}
      </form>

      {/* Patients Table with Skeleton Handoff */}
      <div className="overflow-hidden rounded-2xl border border-border bg-white shadow-xs">
        {loading ? (
          <div className="p-6">
            <SkeletonRows rows={4} />
          </div>
        ) : patients.length === 0 ? (
          <div className="p-6">
            <EmptyStateGuide
              icon={Users}
              title="No matching patients found"
              reason="No patient matched that UHID, phone, or name across any CarePulse branch."
              actionLabel={query ? 'Reset Search' : canRegister ? 'Register New Patient' : undefined}
              onAction={
                query
                  ? () => {
                      setQuery('');
                      loadPatients('');
                    }
                  : canRegister
                  ? () => openModal(() => setShowCreate(true))
                  : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-surface-subtle/60 font-mono text-[11px] uppercase text-ink-muted">
                <tr>
                  <th className="px-5 py-3">Global UHID</th>
                  <th className="px-5 py-3">Patient</th>
                  <th className="px-5 py-3">Home Branch</th>
                  <th className="px-5 py-3">Blood &amp; Allergies</th>
                  <th className="px-5 py-3">Version</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {patients.map((p) => (
                  <tr key={p.id} className="hover:bg-surface-subtle/30">
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-[#04392C]">{p.uhid}</td>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-ink">{p.fullName}</div>
                      <div className="font-mono text-[11px] text-ink-muted">{p.phone}</div>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-ink-muted">
                      {p.registeredBranch?.name ?? '—'} ({p.registeredBranch?.code})
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono font-semibold text-ink">
                        {p.bloodGroup ?? 'N/A'}
                      </span>
                      <span className="ml-2 text-ink-muted">{p.allergies || 'No known allergies'}</span>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-ink-muted">v{p.version}</td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex gap-2">
                        <button
                          type="button"
                          onClick={() => openTimeline(p.id)}
                          className="rounded-xl border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle"
                        >
                          Cross-Branch Chart
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditor(p)}
                            className="inline-flex items-center gap-1 rounded-xl bg-teal-soft px-3 py-1.5 text-xs font-semibold text-[#04392C] hover:bg-[#04392C] hover:text-white"
                          >
                            <Edit3 className="h-3 w-3" aria-hidden="true" />
                            <span>Edit (v{p.version})</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Optimistic Locking Edit Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">
              Edit {editTarget.fullName} ({editTarget.uhid})
            </h3>
            <p className="mt-0.5 font-mono text-[11px] text-[#04392C]">
              Optimistic Lock Active · Submitting expectedVersion = v{editForm.expectedVersion}
            </p>

            {conflictSnapshot && (
              <div role="alert" className="mt-4 rounded-xl border border-crimson/40 bg-crimson-soft p-4 text-xs text-crimson">
                <div className="flex items-center gap-2 font-bold">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  <span>409 Conflict — Another staff member saved v{conflictSnapshot.version} first</span>
                </div>
                <p className="mt-1 max-w-[54ch]">
                  Latest saved allergies: <code className="font-mono">{conflictSnapshot.allergies ?? 'None'}</code>.
                  Reload the latest server record before applying your change so no clinical data is lost.
                </p>
                <button
                  type="button"
                  onClick={() => openEditor(conflictSnapshot)}
                  className="mt-2.5 rounded-xl bg-crimson px-3.5 py-2 font-semibold text-white"
                >
                  Reload Latest Server State (v{conflictSnapshot.version})
                </button>
              </div>
            )}

            <form onSubmit={saveOptimisticUpdate} className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="edit-name" className="block text-xs font-semibold text-ink">
                  Full Name
                </label>
                <input
                  id="edit-name"
                  required
                  value={editForm.fullName}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="edit-phone" className="block text-xs font-semibold text-ink">
                  Phone
                </label>
                <input
                  id="edit-phone"
                  required
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="edit-blood" className="block text-xs font-semibold text-ink">
                  Blood Group
                </label>
                <input
                  id="edit-blood"
                  value={editForm.bloodGroup}
                  onChange={(e) => setEditForm({ ...editForm, bloodGroup: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="edit-ver" className="block text-xs font-semibold text-ink">
                  Expected Version (try lowering to test 409)
                </label>
                <input
                  id="edit-ver"
                  type="number"
                  min={1}
                  value={editForm.expectedVersion}
                  onChange={(e) => setEditForm({ ...editForm, expectedVersion: Number(e.target.value) })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="edit-allergies" className="block text-xs font-semibold text-ink">
                  Allergies / Clinical Alerts
                </label>
                <input
                  id="edit-allergies"
                  value={editForm.allergies}
                  onChange={(e) => setEditForm({ ...editForm, allergies: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="edit-reason" className="block text-xs font-semibold text-ink">
                  Audit Reason
                </label>
                <input
                  id="edit-reason"
                  required
                  value={editForm.reason}
                  onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-border pt-4 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => closeModal(() => setEditTarget(null))}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#D94826] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#b8381b]"
                >
                  {busy ? 'Saving...' : 'Save Versioned Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cross-Branch Chart Modal */}
      {selectedTimeline && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-border pb-4">
              <div>
                <div className="font-mono text-xs font-bold text-[#04392C]">{selectedTimeline.uhid}</div>
                <h3 className="font-display text-2xl font-bold">{selectedTimeline.fullName}</h3>
                <div className="mt-1 text-xs text-ink-muted">
                  Phone: {selectedTimeline.phone} · Blood: {selectedTimeline.bloodGroup ?? 'N/A'} · Allergies:{' '}
                  {selectedTimeline.allergies || 'None'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => closeModal(() => setSelectedTimeline(null))}
                className="rounded-xl border border-border px-3.5 py-2 text-xs font-semibold"
              >
                Close
              </button>
            </div>

            <div className="mt-5 grid gap-5 md:grid-cols-2">
              <div>
                <h4 className="font-display text-sm font-bold text-ink">
                  Cross-Branch Visits ({selectedTimeline.appointments.length})
                </h4>
                <div className="mt-2 space-y-2">
                  {selectedTimeline.appointments.map((a) => (
                    <div key={a.id} className="rounded-xl border border-border bg-surface-subtle/50 p-3 text-xs">
                      <div className="flex justify-between font-semibold">
                        <span>{a.doctor.user.fullName}</span>
                        <span className="font-mono text-[#04392C]">{a.branch.code}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                        {a.bookingCode} · {a.status}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="font-display text-sm font-bold text-ink">
                  Cross-Branch Diagnostics ({selectedTimeline.labOrders.length})
                </h4>
                <div className="mt-2 space-y-2">
                  {selectedTimeline.labOrders.map((l) => (
                    <div key={l.id} className="rounded-xl border border-border bg-surface-subtle/50 p-3 text-xs">
                      <div className="flex justify-between font-semibold">
                        <span>{l.test.name}</span>
                        <span className="font-mono text-[#04392C]">{l.branch.code}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                        {l.orderNumber} · {l.status}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Register MPI Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 shadow-2xl">
            <h3 className="font-display text-lg font-bold">Register Unified MPI Patient</h3>
            {createError && <FieldError message={createError.msg} fix={createError.fix} />}
            <form onSubmit={handleCreate} className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="mpi-name" className="block text-xs font-semibold text-ink">
                  Full Name
                </label>
                <input
                  id="mpi-name"
                  required
                  value={createForm.fullName}
                  onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="mpi-phone" className="block text-xs font-semibold text-ink">
                  Phone (Deduplicated Cross-Branch)
                </label>
                <input
                  id="mpi-phone"
                  required
                  value={createForm.phone}
                  onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                  placeholder="+15553008899"
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="mpi-dob" className="block text-xs font-semibold text-ink">
                  Date of Birth
                </label>
                <input
                  id="mpi-dob"
                  type="date"
                  required
                  value={createForm.dateOfBirth}
                  onChange={(e) => setCreateForm({ ...createForm, dateOfBirth: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="mpi-gender" className="block text-xs font-semibold text-ink">
                  Gender
                </label>
                <select
                  id="mpi-gender"
                  value={createForm.gender}
                  onChange={(e) => setCreateForm({ ...createForm, gender: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                >
                  <option value="FEMALE">Female</option>
                  <option value="MALE">Male</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label htmlFor="mpi-blood" className="block text-xs font-semibold text-ink">
                  Blood Group
                </label>
                <input
                  id="mpi-blood"
                  value={createForm.bloodGroup}
                  onChange={(e) => setCreateForm({ ...createForm, bloodGroup: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="mpi-allergies" className="block text-xs font-semibold text-ink">
                  Allergies
                </label>
                <input
                  id="mpi-allergies"
                  value={createForm.allergies}
                  onChange={(e) => setCreateForm({ ...createForm, allergies: e.target.value })}
                  placeholder="Optional known allergies"
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-border pt-4 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => closeModal(() => setShowCreate(false))}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#D94826] px-5 py-2.5 text-xs font-semibold text-white"
                >
                  {busy ? 'Registering...' : 'Create Global MPI Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
