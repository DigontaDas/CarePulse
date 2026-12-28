import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import { MorphingNav } from '@/components/MorphingNav';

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
  },
  {
    quote:
      'When I had an emergency cath-lab procedure, blocking my morning schedule alerted every booked patient and lined them up for reception to rebook in seconds.',
    author: 'Dr. Aris Thorne',
    context: 'Cardiology · CarePulse (Fictional demo story)',
  },
  {
    quote:
      'No report leaves our lab until a pathologist signs it digitally. The moment I approve, the patient gets notified and can print it from home.',
    author: 'Dr. Henrik Lindholm',
    context: 'Lead Pathologist · Downtown Lab (Fictional demo story)',
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-white text-ink">
      {/* Top Morphing Navigation with exactly 3 links */}
      <MorphingNav />

      {/* Monumental Plain-English Hero (Zero eyebrow pill, zero italics, single focal button) */}
      <section className="mx-auto max-w-7xl px-6 pt-12 pb-10 lg:pt-18">
        <div className="max-w-5xl">
          <h1 className="font-display text-5xl font-extrabold leading-[0.98] tracking-[-0.035em] text-[#04392C] sm:text-7xl lg:text-[5.25rem]">
            Book a doctor without double-bookings. Track your turn live.
          </h1>

          <p className="mt-6 max-w-[54ch] text-lg leading-relaxed text-ink-muted sm:text-xl">
            One patient profile across our Downtown, Northside, and Westgate clinics. See real open slots, watch your
            waiting-room serial on your phone, and download pathologist-signed lab reports the moment they are ready.
          </p>

          {/* Single Primary CTA that states exactly what happens on click */}
          <div className="mt-8">
            <Link
              href="/login"
              className="inline-flex items-center gap-2.5 rounded-full bg-[#D94826] px-7 py-4 text-base font-semibold text-white shadow-sm transition hover:bg-[#b8381b]"
            >
              <span>Open the 7-Role Clinic Demo</span>
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* One Big Editorial Photograph */}
        <div className="mt-12 overflow-hidden rounded-3xl border border-border bg-[#04392C]">
          <img
            src="/images/clinic-hero.jpg"
            alt="Doctor speaking calmly with a patient in a sunlit CarePulse consultation room"
            className="aspect-[16/9] max-h-[540px] w-full object-cover object-center"
          />
        </div>
      </section>

      {/* Asymmetric Editorial Walkthrough (Broken-up layout, zero matching card grid) */}
      <section className="mx-auto max-w-7xl px-6 py-16 lg:py-24">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <h2 className="font-display text-3xl font-extrabold text-[#04392C] sm:text-5xl">
              How every visit runs smoothly.
            </h2>
            <p className="mt-4 max-w-[44ch] text-base leading-relaxed text-ink-muted">
              Built to remove the friction between reception desks, consulting rooms, diagnostic benches, and billing
              counters.
            </p>
          </div>

          <div className="divide-y divide-border lg:col-span-7">
            {[
              {
                step: '01',
                title: 'One patient record at every branch',
                body: 'Register once with your phone number. Your history, allergies, and approved lab reports travel with you between Downtown, Northside, and Westgate.',
              },
              {
                step: '02',
                title: 'Locked time slots & instant emergency recovery',
                body: 'PostgreSQL row locks stop two patients from booking the same slot. If a doctor has an emergency, affected bookings flag automatically and patients are notified immediately.',
              },
              {
                step: '03',
                title: 'Live waiting room & four-eyes lab reports',
                body: 'Check in for a live serial number with dynamic wait times. Every diagnostic sample is barcoded and released to your portal only after an authorized pathologist signs off.',
              },
            ].map((item) => (
              <div key={item.step} className="grid gap-3 py-7 first:pt-0 sm:grid-cols-12">
                <div className="font-mono text-sm font-bold text-[#D94826] sm:col-span-2">{item.step}</div>
                <div className="sm:col-span-10">
                  <h3 className="font-display text-xl font-bold text-ink">{item.title}</h3>
                  <p className="mt-2 max-w-[54ch] text-sm leading-relaxed text-ink-muted">{item.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Bold Deep-Emerald Upfront Pricing & Services Ledger */}
      <section id="pricing" className="bg-[#04392C] py-16 text-white lg:py-24">
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <h2 className="font-display text-3xl font-extrabold sm:text-5xl">Upfront clinic &amp; lab pricing.</h2>
              <p className="mt-3 max-w-[52ch] text-base text-emerald-100/85">
                Every fee below matches the live billing ledger inside CarePulse—partial payments, authorized discounts,
                and audited refunds included.
              </p>
            </div>
            <Link
              href="/register"
              className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#04392C] transition hover:bg-emerald-50"
            >
              <span>Create a Patient Profile</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-12 grid gap-10 lg:grid-cols-12">
            {/* Consultations Column */}
            <div className="lg:col-span-6">
              <h3 className="font-display text-xl font-bold text-emerald-200">Specialist Consultations</h3>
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
            </div>

            {/* Diagnostic Panels Column */}
            <div className="lg:col-span-6">
              <h3 className="font-display text-xl font-bold text-emerald-200">Diagnostic Laboratory Panels</h3>
              <div className="mt-4 divide-y divide-white/15 border-t border-white/15">
                {LAB_PRICES.map((t) => (
                  <div key={t.code} className="flex items-center justify-between gap-4 py-4">
                    <div>
                      <div className="font-semibold text-white">
                        {t.name}{' '}
                        <span className="ml-1 font-mono text-xs text-emerald-200">({t.code})</span>
                      </div>
                      <div className="text-xs text-emerald-100/75">Typical report turnaround: {t.turnaround}</div>
                    </div>
                    <div className="font-mono text-xl font-bold tabular-nums text-white">{t.price}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Patient & Clinician Feedback (Asymmetric Layout, Zero Cliché Cards) */}
      <section className="mx-auto max-w-7xl px-6 py-16 lg:py-24">
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl font-extrabold text-[#04392C] sm:text-4xl">
            What patients &amp; staff experience.
          </h2>
          <p className="mt-2 max-w-[56ch] text-sm text-ink-muted">
            Representative scenarios modeled directly in our seeded demo accounts.
          </p>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-12">
          {/* Featured Large Review */}
          <blockquote className="flex flex-col justify-between rounded-3xl bg-surface-subtle p-8 lg:col-span-7">
            <p className="max-w-[44ch] font-display text-2xl font-bold leading-snug text-ink sm:text-3xl">
              &ldquo;{DEMO_REVIEWS[0].quote}&rdquo;
            </p>
            <footer className="mt-8 border-t border-border pt-4">
              <div className="font-semibold text-ink">{DEMO_REVIEWS[0].author}</div>
              <div className="text-xs text-ink-muted">{DEMO_REVIEWS[0].context}</div>
            </footer>
          </blockquote>

          {/* Two Stacked Clinical Quotes */}
          <div className="flex flex-col justify-between gap-6 lg:col-span-5">
            {DEMO_REVIEWS.slice(1).map((r) => (
              <blockquote key={r.author} className="rounded-3xl border border-border bg-white p-6">
                <p className="max-w-[48ch] text-sm leading-relaxed text-ink">&ldquo;{r.quote}&rdquo;</p>
                <footer className="mt-4 flex items-center gap-2 text-xs">
                  <Check className="h-3.5 w-3.5 text-emerald-ok" aria-hidden="true" />
                  <span className="font-semibold text-ink">{r.author}</span>
                  <span className="text-ink-muted">· {r.context}</span>
                </footer>
              </blockquote>
            ))}
          </div>
        </div>
      </section>

      {/* Named Footer */}
      <footer className="border-t border-border bg-surface-subtle/60">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-xs text-ink-muted">
          <div>
            <span className="font-display text-sm font-bold text-[#04392C]">CarePulse Medical &amp; Diagnostics</span>
            <span className="ml-2">· Built by Digonta Das</span>
          </div>
          <div className="flex flex-wrap items-center gap-5 font-medium">
            <Link href="/queue-board" className="hover:text-[#04392C]">
              Live Waiting Room Board
            </Link>
            <Link href="/login" className="hover:text-[#04392C]">
              7-Role Demo Sign In
            </Link>
            <Link href="/register" className="hover:text-[#04392C]">
              Patient Registration
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
