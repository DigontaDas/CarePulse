'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { ApiError, apiRequest } from '@/lib/api';
import {
  AnimatedCheckmark,
  DisabledActionHint,
  FieldError,
  HoldToConfirmButton,
  ProgressActionButton,
  StepProgress,
} from '@/components/CraftPrimitives';

interface FullProfile {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: string;
  branch: { code: string; name: string } | null;
  patientProfile: {
    id: string;
    uhid: string;
    bloodGroup: string | null;
    dateOfBirth: string;
    gender: string;
  } | null;
  doctorProfile: {
    id: string;
    licenseNumber: string;
    specialty: string;
    roomNumber: string | null;
  } | null;
}

export default function ProfileAndPrivacyPage() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [profile, setProfile] = useState<FullProfile | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Two-Step Verified Account Deletion State
  const [deleteStep, setDeleteStep] = useState<0 | 1 | 2>(0);
  const [ackChecked, setAckChecked] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<{ msg: string; fix: string } | null>(null);

  useEffect(() => {
    apiRequest<{ data: FullProfile }>('/auth/me')
      .then((res) => {
        setProfile(res.data);
        setFullName(res.data.fullName);
        setPhone(res.data.phone ?? '');
      })
      .catch(() => {});
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const res = await apiRequest<{ data: FullProfile }>('/auth/me', {
        method: 'PATCH',
        body: { fullName: fullName.trim(), phone: phone.trim() || undefined },
      });
      setProfile(res.data);
      setProfileFeedback({ type: 'ok', text: 'Profile updated and recorded in the compliance audit trail.' });
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to save profile changes.',
      });
    } finally {
      setSavingProfile(false);
    }
  }

  const phraseMatches = confirmPhrase === 'DELETE MY ACCOUNT';
  const step2Ready = phraseMatches && currentPassword.length >= 6 && !deleting;

  async function executeAccountDeletion() {
    if (!step2Ready) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiRequest('/auth/me', {
        method: 'DELETE',
        body: {
          password: currentPassword,
          confirmationPhrase: confirmPhrase,
          reason: deleteReason.trim() || undefined,
        },
      });
      await logout();
      router.push('/login?deleted=1');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'LAST_ADMIN_PROTECTED') {
        setDeleteError({
          msg: err.message,
          fix: 'To test self-service deletion safely, register a fresh patient account on /register or sign in as a non-admin role.',
        });
      } else if (err instanceof ApiError && err.status === 401) {
        setDeleteError({
          msg: 'Current password did not match your account.',
          fix: 'Re-enter your account password (seeded accounts use CarePulse@2026) and hold to confirm again.',
        });
      } else {
        setDeleteError({
          msg: err instanceof ApiError ? err.message : 'Account deletion failed.',
          fix: 'Verify both the confirmation phrase and password, then retry.',
        });
      }
    } finally {
      setDeleting(false);
    }
  }

  if (!user) return null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="border-b border-border pb-5">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0e7490]">
          Account Identity &amp; Data Privacy
        </div>
        <h1 className="mt-1 font-display text-3xl font-extrabold text-ink">Profile &amp; Privacy Controls</h1>
        <p className="mt-1 max-w-[60ch] text-sm text-ink-muted">
          Update your contact information, inspect your unified cross-branch identity, or initiate two-step verified
          account deletion with GDPR PII anonymization.
        </p>
      </div>

      {/* Account Identity Card */}
      <section className="rounded-2xl border border-border bg-white p-6 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">Account Details</h2>
            <p className="text-xs text-ink-muted">
              Role: <strong className="font-mono text-ink">{user.role}</strong>
              {profile?.branch ? ` · Assigned Branch: ${profile.branch.name} (${profile.branch.code})` : ' · Multi-Branch Scope'}
            </p>
          </div>
          {profile?.patientProfile && (
            <span className="rounded-lg bg-[#0F172A] px-3 py-1.5 font-mono text-xs font-bold text-sky-300">
              UHID: {profile.patientProfile.uhid}
            </span>
          )}
        </div>

        {profileFeedback && (
          <div
            role={profileFeedback.type === 'err' ? 'alert' : 'status'}
            className={`mt-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
              profileFeedback.type === 'ok'
                ? 'border-emerald-ok/30 bg-emerald-soft text-emerald-ok'
                : 'border-crimson/30 bg-crimson-soft text-crimson'
            }`}
          >
            {profileFeedback.type === 'ok' && <AnimatedCheckmark />}
            <span>{profileFeedback.text}</span>
          </div>
        )}

        <form onSubmit={saveProfile} className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prof-name" className="block text-xs font-semibold text-ink">
              Full Name
            </label>
            <input
              id="prof-name"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3.5 py-2.5 text-sm outline-none focus:border-[#0F172A] focus:bg-white"
            />
          </div>

          <div>
            <label htmlFor="prof-phone" className="block text-xs font-semibold text-ink">
              Phone Number
            </label>
            <input
              id="prof-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+15550001234"
              className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3.5 py-2.5 text-sm outline-none focus:border-[#0F172A] focus:bg-white"
            />
          </div>

          <div>
            <label htmlFor="prof-email" className="block text-xs font-semibold text-ink">
              Email Address (Read-Only Login Identifier)
            </label>
            <input
              id="prof-email"
              readOnly
              value={profile?.email ?? user.email}
              className="mt-1.5 w-full cursor-not-allowed rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5 font-mono text-xs text-ink-muted"
            />
          </div>

          <div className="flex items-end justify-end">
            <ProgressActionButton
              type="submit"
              busy={savingProfile}
              label="Save Profile Changes"
              busyLabel="Saving..."
              className="w-full rounded-xl bg-[#0F172A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 sm:w-auto"
            />
          </div>
        </form>
      </section>

      {/* Danger Zone — Spatially Separated Two-Step Confirmed Profile Deletion */}
      <section className="rounded-2xl border border-crimson/25 border-l-4 border-l-crimson bg-white p-6 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-crimson">
              Danger Zone · Irreversible Privacy Action
            </div>
            <h2 className="mt-1 font-display text-xl font-bold text-ink">Delete My Profile</h2>
            <p className="mt-1 max-w-[60ch] text-xs leading-relaxed text-ink-muted">
              Permanently deactivate your CarePulse account, revoke all active refresh sessions, release future booked
              appointments, and anonymize personal PII while retaining anonymized medical/financial audit hashes for
              regulatory compliance.
            </p>
          </div>

          {deleteStep === 0 && (
            <button
              type="button"
              onClick={() => {
                setDeleteStep(1);
                setDeleteError(null);
              }}
              className="shrink-0 rounded-xl border border-crimson/40 bg-crimson-soft px-4 py-2.5 text-xs font-bold text-crimson transition hover:bg-crimson hover:text-white"
            >
              Begin Two-Step Deletion
            </button>
          )}
        </div>

        {deleteStep > 0 && (
          <div className="mt-6 space-y-5 border-t border-border pt-5">
            <StepProgress
              steps={['Step 1: Review Impact & Consent', 'Step 2: Verify Password & Phrase']}
              currentIndex={deleteStep - 1}
            />

            {deleteError && <FieldError message={deleteError.msg} fix={deleteError.fix} />}

            {deleteStep === 1 ? (
              <div className="space-y-4 rounded-2xl border border-crimson/20 bg-crimson-soft/35 p-5">
                <h3 className="font-display text-sm font-bold text-crimson">
                  Step 1 of 2 — Confirm what will happen to your account
                </h3>
                <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-ink">
                  <li>
                    Any upcoming <strong>CONFIRMED</strong> or <strong>RESCHEDULE_REQUIRED</strong> appointments are
                    automatically cancelled so other patients can book those doctor slots.
                  </li>
                  <li>
                    Your name, email, phone, national ID, address, and emergency contact are scrubbed and anonymized
                    immediately.
                  </li>
                  <li>
                    All active sessions and refresh tokens are revoked — you will be signed out immediately and cannot
                    sign back in.
                  </li>
                  <li>
                    <strong>Safety guard:</strong> The sole remaining active <code>SUPER_ADMIN</code> cannot delete
                    themselves to prevent organization lockout.
                  </li>
                </ul>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-white p-3.5 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={ackChecked}
                    onChange={(e) => setAckChecked(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-crimson"
                  />
                  <span>
                    I understand this action is permanent, cancels my upcoming appointments, and anonymizes my personal
                    profile data.
                  </span>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteStep(0);
                      setAckChecked(false);
                    }}
                    className="rounded-xl border border-border bg-white px-4 py-2 text-xs font-semibold text-ink"
                  >
                    Cancel &amp; Keep Account
                  </button>
                  <button
                    type="button"
                    disabled={!ackChecked}
                    onClick={() => setDeleteStep(2)}
                    className="rounded-xl bg-crimson px-5 py-2.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Continue to Step 2 Verification →
                  </button>
                </div>
                {!ackChecked && (
                  <DisabledActionHint reason="Check the acknowledgement box above to unlock Step 2 verification." />
                )}
              </div>
            ) : (
              <div className="space-y-4 rounded-2xl border border-crimson/25 bg-white p-5">
                <h3 className="font-display text-sm font-bold text-crimson">
                  Step 2 of 2 — Identity Verification &amp; Final Confirmation
                </h3>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="del-phrase" className="block text-xs font-semibold text-ink">
                      Type exact phrase: <code className="font-mono text-crimson">DELETE MY ACCOUNT</code>
                    </label>
                    <input
                      id="del-phrase"
                      autoComplete="off"
                      value={confirmPhrase}
                      onChange={(e) => setConfirmPhrase(e.target.value)}
                      placeholder="DELETE MY ACCOUNT"
                      className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3.5 py-2.5 font-mono text-xs outline-none focus:border-crimson focus:bg-white"
                    />
                  </div>

                  <div>
                    <label htmlFor="del-password" className="block text-xs font-semibold text-ink">
                      Re-enter Current Password
                    </label>
                    <input
                      id="del-password"
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Your account password"
                      className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3.5 py-2.5 text-sm outline-none focus:border-crimson focus:bg-white"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="del-reason" className="block text-xs font-semibold text-ink">
                      Optional Reason (stored in compliance audit log)
                    </label>
                    <input
                      id="del-reason"
                      value={deleteReason}
                      onChange={(e) => setDeleteReason(e.target.value)}
                      placeholder="e.g., No longer using clinic services"
                      className="mt-1.5 w-full rounded-xl border border-border bg-surface-subtle/50 px-3.5 py-2.5 text-sm outline-none focus:border-crimson focus:bg-white"
                    />
                  </div>
                </div>

                {!step2Ready && (
                  <DisabledActionHint reason='Enter exact phrase "DELETE MY ACCOUNT" and your current password (6+ chars) to unlock permanent deletion.' />
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <button
                    type="button"
                    onClick={() => setDeleteStep(1)}
                    className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-ink"
                  >
                    ← Back to Step 1
                  </button>

                  <HoldToConfirmButton
                    label="Hold to Permanently Delete Profile"
                    holdingLabel="Deleting & Anonymizing..."
                    disabled={!step2Ready}
                    onConfirm={executeAccountDeletion}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
