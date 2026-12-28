'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUp, ArrowUpRight, MapPin, ShieldCheck } from 'lucide-react';
import { CarePulse3DLogo } from '@/components/CarePulse3DLogo';
import { LiveEcgDivider, MagneticWrap } from '@/components/MotionPrimitives';

const BRANCH_PILLS = [
  { code: 'DTN', name: 'Downtown Central Diagnostics', tone: 'bg-emerald-400' },
  { code: 'NSD', name: 'Northside Specialist & Lab', tone: 'bg-cyan-400' },
  { code: 'WGT', name: 'Westgate Family Health Hub', tone: 'bg-amber-400' },
];

const SWAGGER_DOCS_URL =
  (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/api\/v1\/?$/, '') + '/api/docs';

export function CreativeFooter() {
  return (
    <footer className="relative overflow-hidden bg-[#031b15] text-white">
      {/* Flowing Multi-Tone ECG Pulse Top Border */}
      <div className="border-t border-white/10 pt-2">
        <LiveEcgDivider />
      </div>

      {/* Soft Multi-Tone Ambient Radial Mesh (Emerald + Cyan + Coral) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-cyan-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-0 bottom-10 h-96 w-96 rounded-full bg-orange-500/15 blur-3xl"
      />

      <div className="relative mx-auto max-w-7xl px-6 pt-12 pb-10">
        <div className="grid gap-12 lg:grid-cols-12">
          {/* Brand Column with Interactive 3D Icon */}
          <div className="lg:col-span-5">
            <div className="flex items-center gap-4">
              <CarePulse3DLogo size="lg" />
              <div>
                <div className="font-display text-2xl font-extrabold tracking-tight">CarePulse</div>
                <div className="font-mono text-xs text-cyan-300">Medical &amp; Diagnostic Operations</div>
              </div>
            </div>

            <p className="mt-5 max-w-[44ch] text-sm leading-relaxed text-emerald-100/80">
              Conflict-free scheduling, live waiting-room queues, four-eyes pathologist report signing, and audited
              integer-cent billing built for multi-branch care.
            </p>

            {/* Live Branch Network Pills */}
            <div className="mt-6 flex flex-wrap gap-2">
              {BRANCH_PILLS.map((b) => (
                <span
                  key={b.code}
                  className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-emerald-50 backdrop-blur-xs"
                >
                  <span className={`h-2 w-2 rounded-full ${b.tone} live-pulse`} />
                  <MapPin className="h-3 w-3 text-emerald-200/70" aria-hidden="true" />
                  <span className="font-mono font-bold text-white">{b.code}</span>
                  <span className="hidden text-emerald-200/80 sm:inline">{b.name}</span>
                </span>
              ))}
            </div>
          </div>

          {/* Structured Multi-Column Navigation */}
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7">
            <div>
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-cyan-300">Patient Care</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-emerald-100/80">
                <li>
                  <a href="#pricing" className="transition hover:text-white">
                    Services &amp; Pricing
                  </a>
                </li>
                <li>
                  <Link href="/register" className="transition hover:text-white">
                    Create MPI Profile
                  </Link>
                </li>
                <li>
                  <Link href="/queue-board" className="transition hover:text-white">
                    Live Waiting Room TV
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-orange-300">Workbenches</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-emerald-100/80">
                <li>
                  <Link href="/login" className="transition hover:text-white">
                    7-Role Clinic Demo
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard/lab" className="transition hover:text-white">
                    Four-Eyes Lab Portal
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard/billing" className="transition hover:text-white">
                    Billing &amp; Refunds Ledger
                  </Link>
                </li>
              </ul>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-300">Engineering</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-emerald-100/80">
                <li>
                  <a
                    href={SWAGGER_DOCS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 transition hover:text-white"
                  >
                    <span>Swagger API Docs</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </li>
                <li>
                  <Link href="/dashboard/audit" className="transition hover:text-white">
                    Audit Diff Explorer
                  </Link>
                </li>
                <li className="inline-flex items-center gap-1.5 pt-1 font-mono text-[11px] text-cyan-200/90">
                  <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                  <span>RBAC + IDOR Hardened</span>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Bottom Colophon + Magnetic Back-to-Top */}
        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-emerald-200/75">
          <div>
            <span className="font-semibold text-white">CarePulse Medical &amp; Diagnostics</span>
            <span className="mx-2 text-white/30">·</span>
            <span>Engineered by Digonta Das</span>
            <span className="mx-2 text-white/30">·</span>
            <span>All demo clinical records are fictional</span>
          </div>

          <MagneticWrap>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 py-2 font-mono text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-[#D94826] hover:border-[#D94826]"
            >
              <span>Back to top</span>
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </MagneticWrap>
        </div>

        {/* Monumental Kinetic Display Wordmark */}
        <div
          aria-hidden="true"
          className="mt-8 select-none overflow-hidden text-center font-display text-[14vw] font-extrabold leading-[0.82] tracking-[-0.05em] text-transparent bg-clip-text bg-gradient-to-r from-emerald-400/20 via-cyan-300/30 to-orange-400/25 lg:text-[10.5rem]"
        >
          CAREPULSE
        </div>
      </div>
    </footer>
  );
}
