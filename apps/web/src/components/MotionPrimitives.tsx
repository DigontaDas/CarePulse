'use client';

import React, { useEffect, useRef, useState } from 'react';

/**
 * Scroll-triggered entrance reveal using IntersectionObserver (GPU-accelerated, zero jank).
 */
export function ScrollReveal({
  children,
  delayMs = 0,
  className = '',
}: {
  children: React.ReactNode;
  delayMs?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delayMs}ms` }}
      className={`transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        visible ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0'
      } ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Interactive 3D perspective card with live pointer-tracked specular sheen.
 */
export function Tilt3DCard({
  children,
  className = '',
  maxTilt = 6,
}: {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
}) {
  const [style, setStyle] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });

  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setStyle({
      rx: -(py - 0.5) * maxTilt * 2,
      ry: (px - 0.5) * maxTilt * 2,
      gx: px * 100,
      gy: py * 100,
      active: true,
    });
  }

  function onLeave() {
    setStyle({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  }

  return (
    <div style={{ perspective: '1000px' }} onPointerMove={onMove} onPointerLeave={onLeave}>
      <div
        style={{
          transform: `rotateX(${style.rx}deg) rotateY(${style.ry}deg) translateZ(0)`,
        }}
        className={`relative overflow-hidden transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${className}`}
      >
        <div
          aria-hidden="true"
          style={{
            opacity: style.active ? 1 : 0,
            background: `radial-gradient(420px circle at ${style.gx}% ${style.gy}%, rgba(255,255,255,0.22), transparent 65%)`,
          }}
          className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-300"
        />
        {children}
      </div>
    </div>
  );
}

/**
 * Magnetic Button Wrapper — subtly pulls primary CTAs toward the pointer for tactile craft.
 */
export function MagneticWrap({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width - 0.5) * 10;
    const y = ((e.clientY - rect.top) / rect.height - 0.5) * 8;
    setOffset({ x, y });
  }

  return (
    <div
      onPointerMove={onMove}
      onPointerLeave={() => setOffset({ x: 0, y: 0 })}
      style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
      className={`inline-block transition-transform duration-200 ease-out ${className}`}
    >
      {children}
    </div>
  );
}

const CINEMA_SLIDES = [
  {
    src: '/images/clinic-hero.jpg',
    alt: 'Cardiologist speaking calmly with a patient inside a sunlit CarePulse consultation room',
  },
  {
    src: '/images/lab-diagnostics.webp',
    alt: 'Diagnostic laboratory specialists examining clinical samples with precision',
  },
  {
    src: '/images/clinic-care-team.jpg',
    alt: 'Doctor and nurse reviewing a unified patient record with a patient',
  },
];

/**
 * Silky 60fps GPU-Composited Editorial Cinema Reel
 * Uses pure hardware-accelerated CSS opacity + scale3d crossfades across crisp full-resolution
 * clinical photographs (zero 16fps video judder, zero floating AI pills overlaid on the image).
 */
export function AmbientVideoShowcase() {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % CINEMA_SLIDES.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="relative aspect-[16/9] max-h-[560px] w-full overflow-hidden rounded-3xl border border-border bg-[#031b15] shadow-xl">
      {CINEMA_SLIDES.map((slide, idx) => {
        const isActive = idx === activeIndex;
        return (
          <img
            key={slide.src}
            src={slide.src}
            alt={slide.alt}
            loading={idx === 0 ? 'eager' : 'lazy'}
            style={{
              transform: isActive ? 'scale3d(1.045, 1.045, 1)' : 'scale3d(1.0, 1.0, 1)',
              transitionProperty: 'opacity, transform',
              transitionDuration: '1200ms, 6000ms',
              transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1), linear',
              willChange: 'opacity, transform',
            }}
            className={`absolute inset-0 h-full w-full object-cover object-center ${
              isActive ? 'z-10 opacity-100' : 'z-0 opacity-0'
            }`}
          />
        );
      })}
    </div>
  );
}

/**
 * Flowing Multi-Tone Clinical ECG Pulse Wave Divider (Emerald -> Cyan -> Coral)
 */
export function LiveEcgDivider({ className = '' }: { className?: string }) {
  return (
    <div className={`w-full overflow-hidden ${className}`} aria-hidden="true">
      <svg viewBox="0 0 1200 64" fill="none" preserveAspectRatio="none" className="h-10 w-full">
        <defs>
          <linearGradient id="ecgWaveGrad" x1="0" y1="0" x2="1200" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0D9488" stopOpacity="0.2" />
            <stop offset="30%" stopColor="#22D3EE" stopOpacity="0.95" />
            <stop offset="65%" stopColor="#F97316" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#0D9488" stopOpacity="0.2" />
          </linearGradient>
        </defs>
        <path
          d="M0 36 H220 L240 36 L252 16 L266 54 L280 24 L292 36 H540 L560 36 L574 10 L590 58 L606 20 L620 36 H870 L890 36 L904 16 L918 52 L932 24 L944 36 H1200"
          stroke="url(#ecgWaveGrad)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="ecg-sweep"
        />
      </svg>
    </div>
  );
}
