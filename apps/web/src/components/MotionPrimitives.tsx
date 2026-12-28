'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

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

/**
 * Ambient HD Clinic & Diagnostic Video Showcase with Play/Pause accessibility control.
 */
export function AmbientVideoShowcase() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(true);
  const [videoFailed, setVideoFailed] = useState(false);

  function togglePlayback() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  }

  return (
    <div className="group relative overflow-hidden rounded-3xl border border-white/15 bg-[#031b15] shadow-2xl">
      {!videoFailed ? (
        <video
          ref={videoRef}
          src="/videos/carepulse-ambient.mp4"
          poster="/images/clinic-hero.jpg"
          autoPlay
          muted
          loop
          playsInline
          onError={() => setVideoFailed(true)}
          className="aspect-[16/9] max-h-[560px] w-full object-cover"
        />
      ) : (
        <img
          src="/images/clinic-hero.jpg"
          alt="Doctor consulting with a patient inside a sunlit CarePulse clinic room"
          className="ken-burns-slow aspect-[16/9] max-h-[560px] w-full object-cover"
        />
      )}

      {/* Subtle multi-tone bottom scrim for legible caption & motion toggle */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#031b15]/90 via-[#031b15]/40 to-transparent" />

      <div className="absolute right-4 bottom-4 left-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 rounded-full border border-white/20 bg-black/45 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-md">
          <span className="h-2 w-2 rounded-full bg-cyan-400 live-pulse" />
          <span>Downtown · Northside · Westgate Clinic Walkthrough</span>
        </div>

        {!videoFailed && (
          <button
            type="button"
            onClick={togglePlayback}
            aria-label={playing ? 'Pause clinic reel' : 'Play clinic reel'}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/55 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-black/80"
          >
            {playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{playing ? 'Pause Reel' : 'Play Reel'}</span>
          </button>
        )}
      </div>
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
