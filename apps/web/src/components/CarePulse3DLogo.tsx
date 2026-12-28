'use client';

import React, { useState } from 'react';

type LogoSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<LogoSize, string> = {
  sm: 'h-9 w-9',
  md: 'h-11 w-11',
  lg: 'h-16 w-16',
  xl: 'h-24 w-24',
};

/**
 * Interactive 3D CarePulse Clinical Emblem
 * Uses true CSS 3D perspective layers (extruded depth base, specular glass dome,
 * elevated vermilion medical cross, and glowing white ECG pulse) with live pointer tilt.
 */
export function CarePulse3DLogo({
  size = 'md',
  interactive = true,
  className = '',
}: {
  size?: LogoSize;
  interactive?: boolean;
  className?: string;
}) {
  const [tilt, setTilt] = useState({ rx: -6, ry: 8 });

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!interactive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -y * 28, ry: x * 28 });
  }

  function handlePointerLeave() {
    if (!interactive) return;
    setTilt({ rx: -6, ry: 8 });
  }

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{ perspective: '700px' }}
      className={`relative inline-flex shrink-0 select-none items-center justify-center ${SIZE_CLASSES[size]} ${className}`}
      aria-hidden="true"
    >
      <div
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          transformStyle: 'preserve-3d',
        }}
        className="relative h-full w-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
      >
        {/* Back 3D Ambient Glow */}
        <span
          style={{ transform: 'translateZ(-12px)' }}
          className="absolute inset-0 rounded-[28%] bg-gradient-to-br from-cyan-400/50 via-emerald-500/40 to-orange-500/40 blur-md"
        />

        {/* Extruded Solid Depth Base */}
        <span
          style={{ transform: 'translateZ(-6px) translateY(3px)' }}
          className="absolute inset-0 rounded-[28%] bg-[#021e17] shadow-xl"
        />

        {/* Glossy Multi-Tonal Emerald → Cyan Clinical Body */}
        <div
          style={{ transform: 'translateZ(0px)' }}
          className="absolute inset-0 overflow-hidden rounded-[28%] border border-cyan-200/40 bg-gradient-to-br from-[#0e7490] via-[#044938] to-[#02241c] shadow-[inset_0_2px_6px_rgba(255,255,255,0.35),inset_0_-4px_8px_rgba(0,0,0,0.45)]"
        >
          {/* Specular Glass Highlight Sweep */}
          <span className="pointer-events-none absolute -top-1/2 -left-1/3 h-full w-[160%] -rotate-12 rounded-full bg-gradient-to-b from-white/40 to-transparent" />
        </div>

        {/* Elevated 3D Coral Medical Cross + Glowing ECG Pulse */}
        <div
          style={{ transform: 'translateZ(10px)' }}
          className="absolute inset-0 flex items-center justify-center p-[18%]"
        >
          <svg viewBox="0 0 48 48" fill="none" className="h-full w-full drop-shadow-[0_4px_6px_rgba(2,24,18,0.65)]">
            <defs>
              <linearGradient id="cp3dCross" x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FF7F50" />
                <stop offset="100%" stopColor="#D94826" />
              </linearGradient>
            </defs>
            <rect x="18" y="6" width="12" height="36" rx="4" fill="#7A1F0C" transform="translate(0,2)" />
            <rect x="6" y="18" width="36" height="12" rx="4" fill="#7A1F0C" transform="translate(0,2)" />
            <rect x="18" y="6" width="12" height="36" rx="4" fill="url(#cp3dCross)" />
            <rect x="6" y="18" width="36" height="12" rx="4" fill="url(#cp3dCross)" />
            <path
              d="M7 24H16L20 15L25.5 33L30 20L33 24H41"
              stroke="#FFFFFF"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="ecg-logo-pulse"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}
