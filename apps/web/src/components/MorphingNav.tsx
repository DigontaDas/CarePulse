'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';

/**
 * Top Morphing Navigation (with exact 3 menu links):
 * Smoothly morphs on scroll from a full-width editorial header into a compact,
 * floating dark-emerald capsule pill, and morphs into a crisp sheet on mobile.
 */
export function MorphingNav() {
  const [morphed, setMorphed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setMorphed(window.scrollY > 44);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="sticky top-0 z-40 px-4 pt-3 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]">
      <header
        className={`mx-auto transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          morphed
            ? 'max-w-3xl rounded-full border border-emerald-900/20 bg-[#04392C]/95 px-5 py-2.5 text-white shadow-[0_18px_40px_-14px_rgba(4,57,44,0.45)] backdrop-blur-md'
            : 'max-w-7xl rounded-2xl border border-border bg-white/95 px-6 py-3.5 text-ink shadow-xs backdrop-blur'
        }`}
      >
        <div className="flex items-center justify-between gap-4">
          {/* Brand */}
          <Link href="/" className="flex items-center gap-2.5">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-full font-display text-sm font-extrabold transition-colors duration-300 ${
                morphed ? 'bg-[#D94826] text-white' : 'bg-[#04392C] text-white'
              }`}
            >
              CP
            </span>
            <span className="font-display text-base font-bold tracking-tight">CarePulse</span>
          </Link>

          {/* Exactly 3 Navigation Links */}
          <nav className="hidden items-center gap-7 text-sm font-medium sm:flex" aria-label="Primary">
            <a
              href="#pricing"
              className={`transition-colors ${
                morphed ? 'text-emerald-100 hover:text-white' : 'text-ink-muted hover:text-[#04392C]'
              }`}
            >
              Services &amp; Pricing
            </a>
            <Link
              href="/queue-board"
              className={`transition-colors ${
                morphed ? 'text-emerald-100 hover:text-white' : 'text-ink-muted hover:text-[#04392C]'
              }`}
            >
              Live Queue
            </Link>
            <Link
              href="/login"
              className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-all duration-300 ${
                morphed
                  ? 'bg-[#D94826] text-white hover:bg-[#bf3b1d]'
                  : 'bg-[#04392C] text-white hover:bg-[#065f46]'
              }`}
            >
              Sign In
            </Link>
          </nav>

          {/* Mobile Morph Toggle */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold sm:hidden ${
              morphed ? 'bg-white/10 text-white' : 'bg-surface-subtle text-ink'
            }`}
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            <span>{mobileOpen ? 'Close' : 'Menu'}</span>
          </button>
        </div>

        {/* Morphing Mobile Drawer Expansion */}
        <div
          className={`grid transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:hidden ${
            mobileOpen ? 'mt-3 grid-rows-[1fr] border-t border-current/15 pt-3 opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="overflow-hidden">
            <div className="flex flex-col gap-2 pb-1 text-sm font-medium">
              <a
                href="#pricing"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl px-3 py-2 hover:bg-black/5"
              >
                Services &amp; Pricing
              </a>
              <Link
                href="/queue-board"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl px-3 py-2 hover:bg-black/5"
              >
                Live Queue
              </Link>
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className="mt-1 rounded-xl bg-[#D94826] px-3 py-2.5 text-center font-semibold text-white"
              >
                Sign In
              </Link>
            </div>
          </div>
        </div>
      </header>
    </div>
  );
}
