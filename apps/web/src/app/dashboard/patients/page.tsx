'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, Plus, Search, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import type { PatientRecord } from '@/lib/types';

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
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [selectedTimeline, setSelectedTimeline] = useState<PatientTimeline | null>(null);

  // Optimistic-lock edit modal state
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

  // Register MPI patient modal
  const [showCreate, setShowCreate] = useState(false);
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

  const loadPatients = useCallback(async (searchTerm = '') => {
    const qs = searchTerm.trim() ? `?q=${encodeURIComponent(searchTerm.trim())}` : '';
    const res = await apiRequest<{ data: PatientRecord[] }>(`/patients${qs}`);
    setPatients(res.data);
  }, []);

  useEffect(() => {
    loadPatients().catch(() => {});
  }, [loadPatients]);

  async function openTimeline(id: string) {
    const res = await apiRequest<{ data: PatientTimeline }>(`/patients/${id}`);
    setSelectedTimeline(res.data);
  }

  function openEditor(p: PatientRecord) {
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
        text: `Updated ${res.data.uhid} safely (version incremented to v${res.data.version}) & recorded before/after audit diff.`,
      });
      setEditTarget(null);
      await loadPatients(query);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'OPTIMISTIC_LOCK_CONFLICT') {
        const latest = (err.details as { currentRecord?: PatientRecord } | undefined)?.currentRecord ?? null;
        setConflictSnapshot(latest);
      } else {
        setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Update failed' });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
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
      setShowCreate(false);
      await loadPatients(query);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Registration failed' });
    } finally {
      setBusy(false);
    }
  }

  const canRegister = user && ['RECEPTIONIST', 'SUPER_ADMIN'].includes(user.role);
  const canEdit = user && ['RECEPTIONIST', 'DOCTOR', 'SUPER_ADMIN'].includes(user.role);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-xs uppercase tracking-wider text-teal-deep">
            Cross-Branch Master Patient Index · Optimistic Locking (vN)
          </div>
          <h1 className="mt-1 font-display text-3xl font-bold text-ink">Unified Patient Directory</h1>
          <p className="mt-1 text-sm text-ink-muted">
            One global UHID shared across Downtown, Northside, and Westgate. Concurrent edits are protected by version
            checks (409 Conflict) and logged with full diffs.
          </p>
        </div>

        {canRegister && (
          <button
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-deep px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-bright"
          >
            <Plus className="h-4 w-4" />
            Register MPI Patient
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
              : 'border-crimson/30 bg-crimson-soft text-crimson'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          {feedback.text}
        </div>
      )}

      {/* Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadPatients(query);
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-ink-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search across all branches by UHID (CP-2026-...), full name, phone, or national ID..."
            className="w-full rounded-xl border border-border bg-surface py-2.5 pl-10 pr-4 text-sm outline-none focus:border-teal-deep"
          />
        </div>
        <button
          type="submit"
          className="rounded-xl bg-teal-rail px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-deep"
        >
          Search MPI
        </button>
      </form>

      {/* Patients Table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-canvas font-mono text-[11px] uppercase text-ink-muted">
              <tr>
                <th className="px-5 py-3">Global UHID</th>
                <th className="px-5 py-3">Patient</th>
                <th className="px-5 py-3">Home Branch</th>
                <th className="px-5 py-3">Allergies / Blood</th>
                <th className="px-5 py-3">Record Version</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {patients.map((p) => (
                <tr key={p.id} className="hover:bg-canvas/60">
                  <td className="px-5 py-3.5 font-mono text-xs font-bold text-teal-deep">{p.uhid}</td>
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-ink">{p.fullName}</div>
                    <div className="font-mono text-[11px] text-ink-muted">{p.phone}</div>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-ink-muted">
                    {p.registeredBranch?.name ?? '—'} ({p.registeredBranch?.code})
                  </td>
                  <td className="px-5 py-3.5 text-xs">
                    <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono font-semibold text-ink">
                      {p.bloodGroup ?? 'N/A'}
                    </span>
                    <span className="ml-2 text-ink-muted">{p.allergies || 'No known allergies'}</span>
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs text-ink-muted">v{p.version}</td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex gap-2">
                      <button
                        onClick={() => openTimeline(p.id)}
                        className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle"
                      >
                        Cross-Branch Chart
                      </button>
                      {canEdit && (
                        <button
                          onClick={() => openEditor(p)}
                          className="inline-flex items-center gap-1 rounded-lg bg-teal-soft px-2.5 py-1.5 text-xs font-semibold text-teal-deep hover:bg-teal-deep hover:text-white"
                        >
                          <Edit3 className="h-3 w-3" />
                          Edit (v{p.version})
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Optimistic Locking Edit Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold">
                  Edit {editTarget.fullName} ({editTarget.uhid})
                </h3>
                <div className="font-mono text-[11px] text-teal-deep">
                  Optimistic Lock Check · Submitting expectedVersion = {editForm.expectedVersion}
                </div>
              </div>
              <button
                onClick={() => setEditTarget(null)}
                className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>

            {conflictSnapshot && (
              <div className="mt-4 rounded-xl border border-crimson/40 bg-crimson-soft p-4 text-xs text-crimson">
                <div className="flex items-center gap-2 font-bold">
                  <ShieldAlert className="h-4 w-4" />
                  409 OPTIMISTIC LOCK CONFLICT — Record modified concurrently!
                </div>
                <p className="mt-1">
                  Another employee updated this patient to <strong>v{conflictSnapshot.version}</strong> while you were
                  editing. Latest allergies: <code className="font-mono">{conflictSnapshot.allergies ?? 'None'}</code>.
                </p>
                <button
                  type="button"
                  onClick={() => openEditor(conflictSnapshot)}
                  className="mt-2.5 rounded-lg bg-crimson px-3 py-1.5 font-semibold text-white"
                >
                  Reload Latest Server State (v{conflictSnapshot.version})
                </button>
              </div>
            )}

            <form onSubmit={saveOptimisticUpdate} className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold">Full Name</label>
                <input
                  required
                  value={editForm.fullName}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Phone</label>
                <input
                  required
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Blood Group</label>
                <input
                  value={editForm.bloodGroup}
                  onChange={(e) => setEditForm({ ...editForm, bloodGroup: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Expected Version (demo test)</label>
                <input
                  type="number"
                  min={1}
                  value={editForm.expectedVersion}
                  onChange={(e) => setEditForm({ ...editForm, expectedVersion: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold">Allergies / Clinical Alerts</label>
                <input
                  value={editForm.allergies}
                  onChange={(e) => setEditForm({ ...editForm, allergies: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold">Audit Reason</label>
                <input
                  required
                  value={editForm.reason}
                  onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-teal-deep px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-bright"
                >
                  {busy ? 'Saving...' : 'Save Versioned Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Longitudinal Cross-Branch Chart Modal */}
      {selectedTimeline && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-border pb-4">
              <div>
                <div className="font-mono text-xs font-bold text-teal-deep">{selectedTimeline.uhid}</div>
                <h3 className="font-display text-2xl font-bold">{selectedTimeline.fullName}</h3>
                <div className="mt-1 text-xs text-ink-muted">
                  Phone: {selectedTimeline.phone} · Blood: {selectedTimeline.bloodGroup ?? 'N/A'} · Allergies:{' '}
                  {selectedTimeline.allergies || 'None'}
                </div>
              </div>
              <button
                onClick={() => setSelectedTimeline(null)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold"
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
                    <div key={a.id} className="rounded-lg border border-border bg-canvas p-3 text-xs">
                      <div className="flex justify-between font-semibold">
                        <span>{a.doctor.user.fullName}</span>
                        <span className="font-mono text-teal-deep">{a.branch.code}</span>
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
                    <div key={l.id} className="rounded-lg border border-border bg-canvas p-3 text-xs">
                      <div className="flex justify-between font-semibold">
                        <span>{l.test.name}</span>
                        <span className="font-mono text-teal-deep">{l.branch.code}</span>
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
          <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Register Unified MPI Patient</h3>
              <button
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleCreate} className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold">Full Name</label>
                <input
                  required
                  value={createForm.fullName}
                  onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Phone (Deduplicated across branches)</label>
                <input
                  required
                  value={createForm.phone}
                  onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                  placeholder="+15553008899"
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Date of Birth</label>
                <input
                  type="date"
                  required
                  value={createForm.dateOfBirth}
                  onChange={(e) => setCreateForm({ ...createForm, dateOfBirth: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Gender</label>
                <select
                  value={createForm.gender}
                  onChange={(e) => setCreateForm({ ...createForm, gender: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                >
                  <option value="FEMALE">Female</option>
                  <option value="MALE">Male</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold">Blood Group</label>
                <input
                  value={createForm.bloodGroup}
                  onChange={(e) => setCreateForm({ ...createForm, bloodGroup: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold">Allergies</label>
                <input
                  value={createForm.allergies}
                  onChange={(e) => setCreateForm({ ...createForm, allergies: e.target.value })}
                  placeholder="Optional known allergies"
                  className="mt-1 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end sm:col-span-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-teal-deep px-5 py-2.5 text-xs font-semibold text-white"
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
