import Link from 'next/link';
import { ArrowRight, Check, FlaskConical, Radio, ShieldCheck } from 'lucide-react';
import { MorphingNav } from '@/components/MorphingNav';
import { CreativeFooter } from '@/components/CreativeFooter';
import {
  AmbientVideoShowcase,
  MagneticWrap,
  ScrollReveal,
  Tilt3DCard,
} from '@/components/MotionPrimitives';

const CONSULTATION_FEES = [
  { name: 'Pediatrics — Dr. Clara Santos', branch: 'Westgate & Northside', duration: '15 min', price: '$75' },
  { name: 'Internal Medicine — Dr. Ananya Patel', branch: 'Downtown & Westgate', duration: '15 min', price: '$85' },
  { name: 'Endocrinology — Dr. Marcus Chen', branch: 'Northside & Downtown', duration: '20 min', price: '$110' },
  { name: 'Cardiology — Dr. Aris Thorne', branch: 'Downtown & Northside', duration: '15 min', price: '$120' },
];

const LAB_PRICES = [
  { code: 'CBC', name: 'Complete Blood Count', turnaround: '90 min', price: '$35' },
  { code: 'TSH', name: 'Thyroid Stimulating Hormone', turnaround: '150 min', price: '$42' },
  { code: 'HBA1C', name: 'Hemoglobin A1c (Diabetes)', turnaround: '120 min', price: '$45' },
  { code: 'LIPID', name: 'Comprehensive Lipid Panel', turnaround: '150 min', price: '$55' },
  { code: 'LFT', name: 'Liver Function Panel', turnaround: '180 min', price: '$60' },
];

const DEMO_REVIEWS = [
  {
    quote:
      'I watched serial #3 move live from the coffee shop across the street and walked into Room 204 two minutes before Dr. Thorne called me.',
    author: 'Amina Rahman',
    context: 'Patient · Downtown & Northside (Fictional demo story)',
    cardClass: 'bg-gradient-to-br from-[#fff4ed] via-white to-[#ecfdf3] border-[#d94826]/20',
  },
  {
    quote:
      'When I had an emergency cath-lab procedure, blocking my morning schedule alerted every booked patient and lined them up for reception to rebook in seconds.',
    author: 'Dr. Aris Thorne',
    context: 'Cardiology · CarePulse (Fictional demo story)',
    cardClass: 'bg-gradient-to-br from-[#ecfeff] to-white border-[#0e7490]/20',
  },
  {
    quote:
      'No report leaves our lab until a pathologist signs it digitally. The moment I approve, the patient gets notified and can print it from home.',
    author: 'Dr. Henrik Lindholm',
    context: 'Lead Pathologist · Downtown Lab (Fictional demo story)',
    cardClass: 'bg-gradient-to-br from-[#e6f6f0] to-white border-[#04392c]/20',
  },
];

export default function LandingPage() {
  return (
    <div className="relative min-h-screen overflow-x-clip bg-white text-ink">
      {/* Multi-Tonal Ambient Atmospheric Washes (Cyan + Emerald + Warm Apricot) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-gradient-to-r from-emerald-200/35 via-cyan-200/35 to-orange-200/35 blur-3xl"
      />

      {/* Top Morphing Navigation (3D Logo + 3 Links) */}
      <MorphingNav />

      {/* Monumental Hero with Live Ambient Video Showcase */}
      <section className="relative mx-auto max-w-7xl px-6 pt-12 pb-14 lg:pt-18">
        <div className="max-w-5xl">
          <h1 className="font-display text-5xl font-extrabold leading-[0.97] tracking-[-0.035em] text-[#04392C] sm:text-7xl lg:text-[5.25rem]">
            Book a doctor without double-bookings.{' '}
            <span className="bg-gradient-to-r from-[#0e7490] via-[#04392C] to-[#D94826] bg-clip-text text-transparent">
              Track your turn live.
            </span>
          </h1>

          <p className="mt-6 max-w-[54ch] text-lg leading-relaxed text-ink-muted sm:text-xl">
            One patient profile across Downtown, Northside, and Westgate. See open slots in real time, watch your
            waiting-room serial on your phone, and print pathologist-signed lab reports from home.
          </p>

          {/* Single Magnetic Primary CTA stating exactly what happens on click */}
          <div className="mt-8">
            <MagneticWrap>
              <Link
                href="/login"
                className="inline-flex items-center gap-2.5 rounded-full bg-gradient-to-r from-[#D94826] to-[#ea580c] px-8 py-4 text-base font-semibold text-white shadow-[0_14px_30px_-8px_rgba(217,72,38,0.5)] transition hover:brightness-105"
              >
                <span>Open the 7-Role Clinic Demo</span>
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Link>
            </MagneticWrap>
          </div>
        </div>

        {/* Cinematic Looping HD Ambient Clinic & Lab Reel */}
        <ScrollReveal delayMs={80} className="mt-12">
          <AmbientVideoShowcase />
        </ScrollReveal>
      </section>

      {/* Multi-Tonal Editorial Visual Gallery (Broken-Up Asymmetric Layout — Zero Identical Cards) */}
      <section className="relative mx-auto max-w-7xl px-6 py-16 lg:py-24">
        <ScrollReveal>
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-extrabold text-[#04392C] sm:text-5xl">
              Every department, in sync.
            </h2>
            <p className="mt-3 max-w-[52ch] text-base leading-relaxed text-ink-muted">
              Real-time queues, four-eyes diagnostic laboratories, and unified cross-branch records working on one
              transactional backbone.
            </p>
          </div>
        </ScrollReveal>

        <div className="mt-12 grid gap-8 lg:grid-cols-12">
          {/* Large Left Feature: Diagnostic Lab (Ocean Cyan / Cobalt Tone) */}
          <ScrollReveal className="lg:col-span-7">
            <Tilt3DCard className="h-full rounded-3xl border border-cyan-700/15 bg-gradient-to-br from-[#ecfeff] via-white to-[#e0f2fe] p-6 shadow-sm">
              <div className="overflow-hidden rounded-2xl">
                <img
                  src="/images/lab-diagnostics.webp"
                  alt="Laboratory scientists inspecting diagnostic test samples under clinical lighting"
                  className="aspect-[16/10] w-full object-cover transition duration-700 hover:scale-[1.03]"
                />
              </div>
              <div className="mt-6 flex items-start gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0e7490] text-white shadow-sm">
                  <FlaskConical className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="font-display text-2xl font-bold text-[#0c4a6e]">
                    Barcoded samples &amp; four-eyes pathologist sign-off
                  </h3>
                  <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-ink-muted">
                    Technicians barcode samples and log results against clinical reference ranges, but reports only
                    unlock for patients after an authorized pathologist signs them with a tamper-evident SHA-256 digest.
                  </p>
                </div>
              </div>
            </Tilt3DCard>
          </ScrollReveal>

          {/* Right Stacked Asymmetric Features (Warm Apricot + Soft Mint) */}
          <div className="flex flex-col gap-8 lg:col-span-5">
            <ScrollReveal delayMs={100}>
              <Tilt3DCard className="rounded-3xl border border-orange-600/15 bg-gradient-to-br from-[#fff4ed] via-white to-[#fef6e4] p-6 shadow-sm">
                <div className="overflow-hidden rounded-2xl">
                  <img
                    src="/images/clinic-care-team.jpg"
                    alt="Doctor and nurse consulting with a patient using unified clinical records"
                    className="aspect-[16/10] w-full object-cover transition duration-700 hover:scale-[1.03]"
                  />
                </div>
                <div className="mt-5 flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D94826] text-white shadow-sm">
                    <Radio className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-display text-xl font-bold text-ink">
                      Zero double-booking &amp; live queue ETAs
                    </h3>
                    <p className="mt-1.5 max-w-[44ch] text-sm leading-relaxed text-ink-muted">
                      Row locks stop slot collisions. Emergency doctor overrides automatically flag affected visits and
                      queue recovery alerts for reception.
                    </p>
                  </div>
                </div>
              </Tilt3DCard>
            </ScrollReveal>

            <ScrollReveal delayMs={180}>
              <Tilt3DCard className="rounded-3xl border border-emerald-800/15 bg-gradient-to-br from-[#e6f6f0] via-white to-[#ecfdf5] p-6 shadow-sm">
                <div className="flex items-start gap-3.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#04392C] text-white shadow-sm">
                    <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-display text-xl font-bold text-[#04392C]">
                      One MPI record + optimistic conflict safety
                    </h3>
                    <p className="mt-1.5 max-w-[44ch] text-sm leading-relaxed text-ink-muted">
                      Visit Downtown today and Northside next week without re-registering. Version checks catch
                      concurrent staff edits with a 409 diff modal and log every change.
                    </p>
                  </div>
                </div>
              </Tilt3DCard>
            </ScrollReveal>
          </div>
        </div>
      </section>

      {/* Rich Deep-Emerald & Ocean-Cyan Upfront Pricing Ledger */}
      <section
        id="pricing"
        className="relative overflow-hidden bg-gradient-to-br from-[#03261d] via-[#04392c] to-[#0a4d5c] py-18 text-white lg:py-24"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-cyan-400/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-orange-400/15 blur-3xl"
        />

        <div className="relative mx-auto max-w-7xl px-6">
          <ScrollReveal>
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div>
                <h2 className="font-display text-3xl font-extrabold sm:text-5xl">Upfront clinic &amp; lab pricing.</h2>
                <p className="mt-3 max-w-[52ch] text-base text-cyan-100/90">
                  Every fee below matches the live integer-cent billing ledger inside CarePulse—partial payments,
                  discounts, and audited refunds supported.
                </p>
              </div>
              <MagneticWrap>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#04392C] shadow-md transition hover:bg-cyan-50"
                >
                  <span>Create a Patient Profile</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </MagneticWrap>
            </div>
          </ScrollReveal>

          <div className="mt-12 grid gap-10 lg:grid-cols-12">
            <ScrollReveal className="rounded-3xl border border-white/15 bg-white/6 p-7 backdrop-blur-xs lg:col-span-6">
              <h3 className="font-display text-xl font-bold text-amber-300">Specialist Consultations</h3>
              <div className="mt-4 divide-y divide-white/15 border-t border-white/15">
                {CONSULTATION_FEES.map((c) => (
                  <div key={c.name} className="flex items-center justify-between gap-4 py-4">
                    <div>
                      <div className="font-semibold text-white">{c.name}</div>
                      <div className="text-xs text-emerald-100/75">
                        {c.branch} · {c.duration} slot
                      </div>
                    </div>
                    <div className="font-mono text-xl font-bold tabular-nums text-white">{c.price}</div>
                  </div>
                ))}
              </div>
            </ScrollReveal>

            <ScrollReveal
              delayMs={100}
              className="rounded-3xl border border-white/15 bg-white/6 p-7 backdrop-blur-xs lg:col-span-6"
            >
              <h3 className="font-display text-xl font-bold text-cyan-300">Diagnostic Laboratory Panels</h3>
              <div className="mt-4 divide-y divide-white/15 border-t border-white/15">
                {LAB_PRICES.map((t) => (
                  <div key={t.code} className="flex items-center justify-between gap-4 py-4">
                    <div>
                      <div className="font-semibold text-white">
                        {t.name} <span className="ml-1 font-mono text-xs text-cyan-200">({t.code})</span>
                      </div>
                      <div className="text-xs text-emerald-100/75">Typical report turnaround: {t.turnaround}</div>
                    </div>
                    <div className="font-mono text-xl font-bold tabular-nums text-white">{t.price}</div>
                  </div>
                ))}
              </div>
            </ScrollReveal>
          </div>
        </div>
      </section>

      {/* Multi-Tone Patient & Clinician Stories */}
      <section className="mx-auto max-w-7xl px-6 py-18 lg:py-24">
        <ScrollReveal>
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-extrabold text-[#04392C] sm:text-4xl">
              What patients &amp; clinicians experience.
            </h2>
            <p className="mt-2 max-w-[54ch] text-sm text-ink-muted">
              Representative workflows you can test live across our 7 seeded demo accounts.
            </p>
          </div>
        </ScrollReveal>

        <div className="mt-10 grid gap-8 lg:grid-cols-12">
          <ScrollReveal className="lg:col-span-7">
            <Tilt3DCard
              maxTilt={4}
              className={`flex h-full flex-col justify-between rounded-3xl border p-8 shadow-xs ${DEMO_REVIEWS[0].cardClass}`}
            >
              <p className="max-w-[44ch] font-display text-2xl font-bold leading-snug text-ink sm:text-3xl">
                &ldquo;{DEMO_REVIEWS[0].quote}&rdquo;
              </p>
              <footer className="mt-8 flex items-center justify-between gap-4 border-t border-black/10 pt-4">
                <div>
                  <div className="font-semibold text-ink">{DEMO_REVIEWS[0].author}</div>
                  <div className="text-xs text-ink-muted">{DEMO_REVIEWS[0].context}</div>
                </div>
                <img
                  src="/images/clinic-intake.jpg"
                  alt="Patient consultation desk"
                  className="h-12 w-20 rounded-xl object-cover shadow-xs"
                />
              </footer>
            </Tilt3DCard>
          </ScrollReveal>

          <div className="flex flex-col justify-between gap-6 lg:col-span-5">
            {DEMO_REVIEWS.slice(1).map((r, i) => (
              <ScrollReveal key={r.author} delayMs={(i + 1) * 90}>
                <Tilt3DCard maxTilt={4} className={`rounded-3xl border p-6 shadow-xs ${r.cardClass}`}>
                  <p className="max-w-[48ch] text-sm leading-relaxed text-ink">&ldquo;{r.quote}&rdquo;</p>
                  <footer className="mt-4 flex items-center gap-2 text-xs">
                    <Check className="h-3.5 w-3.5 text-emerald-ok" aria-hidden="true" />
                    <span className="font-semibold text-ink">{r.author}</span>
                    <span className="text-ink-muted">· {r.context}</span>
                  </footer>
                </Tilt3DCard>
              </ScrollReveal>
            ))}
          </div>
        </div>
      </section>

      {/* Creative Midnight-Emerald & Cyan-Coral Footer with 3D Logo & ECG Divider */}
      <CreativeFooter />
    </div>
  );
}
