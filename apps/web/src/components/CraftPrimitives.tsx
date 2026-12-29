'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Info, X } from 'lucide-react';

/**
 * 1. Tap Pill Glide + Non-Color Selected State (Checkmark + bold + aria-selected)
 */
export interface TabOption {
  id: string;
  label: string;
  count?: number;
}

export function SlidingTabs({
  options,
  value,
  onChange,
  ariaLabel = 'Filter options',
  tone = 'slate',
}: {
  options: TabOption[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  tone?: 'slate' | 'dark';
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pillStyle, setPillStyle] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  useLayoutEffect(() => {
    const update = () => {
      const activeBtn = buttonRefs.current[value];
      const container = containerRef.current;
      if (activeBtn && container) {
        setPillStyle({
          left: activeBtn.offsetLeft,
          width: activeBtn.offsetWidth,
          ready: true,
        });
      }
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [value, options.length]);

  const isDark = tone === 'dark';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`hide-scrollbar relative inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border p-1 ${
        isDark ? 'border-white/15 bg-white/8' : 'border-border bg-surface-subtle'
      }`}
    >
      {pillStyle.ready && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-1 bottom-1 rounded-lg shadow-xs transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isDark ? 'bg-[#E5482B]' : 'bg-[#0F172A]'
          }`}
          style={{ left: pillStyle.left, width: pillStyle.width }}
        />
      )}
      {options.map((opt) => {
        const selected = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              buttonRefs.current[opt.id] = el;
            }}
            role="tab"
            type="button"
            aria-selected={selected}
            onClick={() => onChange(opt.id)}
            className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs transition-colors ${
              selected
                ? 'font-bold text-white'
                : isDark
                ? 'font-medium text-slate-300 hover:text-white'
                : 'font-medium text-ink-muted hover:text-ink'
            }`}
          >
            {selected && <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.75]" aria-hidden="true" />}
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`rounded px-1.5 py-0.2 text-[10px] tabular-nums ${
                  selected
                    ? 'bg-white/20 text-white'
                    : isDark
                    ? 'bg-white/10 text-slate-300'
                    : 'bg-white text-ink-muted'
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * 2. Hold-to-Confirm Destructive Action Button
 */
export function HoldToConfirmButton({
  label,
  holdingLabel = 'Keep holding to confirm...',
  durationMs = 1100,
  disabled = false,
  onConfirm,
  className = '',
}: {
  label: string;
  holdingLabel?: string;
  durationMs?: number;
  disabled?: boolean;
  onConfirm: () => void;
  className?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<number | null>(null);

  const stopHold = () => {
    setHolding(false);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const startHold = () => {
    if (disabled) return;
    setHolding(true);
    timerRef.current = window.setTimeout(() => {
      setHolding(false);
      timerRef.current = null;
      onConfirm();
    }, durationMs);
  };

  useEffect(() => stopHold, []);

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={startHold}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !holding) {
          e.preventDefault();
          startHold();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          stopHold();
        }
      }}
      title="Press and hold for 1 second to confirm this action"
      className={`relative overflow-hidden rounded-lg border border-crimson/40 bg-crimson-soft px-3.5 py-2 text-xs font-semibold text-crimson select-none transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 bg-crimson transition-[width] ease-linear"
        style={{
          width: holding ? '100%' : '0%',
          transitionDuration: holding ? `${durationMs}ms` : '150ms',
        }}
      />
      <span className={`relative z-10 transition-colors ${holding ? 'text-white' : 'text-crimson'}`}>
        {holding ? holdingLabel : label}
      </span>
    </button>
  );
}

/**
 * 3. Rolling Number Odometer for Live Serial Numbers & Counters
 */
export function OdometerNumber({
  value,
  prefix = '',
  className = '',
}: {
  value: number | null;
  prefix?: string;
  className?: string;
}) {
  if (value === null || Number.isNaN(value)) {
    return <span className={`tabular-nums ${className}`}>—</span>;
  }
  const digits = String(value).split('');

  return (
    <span className={`inline-flex items-baseline tabular-nums ${className}`} aria-label={`${prefix}${value}`}>
      {prefix && <span>{prefix}</span>}
      {digits.map((d, idx) => {
        const num = Number(d);
        if (Number.isNaN(num)) {
          return <span key={`${idx}-${d}`}>{d}</span>;
        }
        return (
          <span key={idx} className="relative inline-block h-[1.1em] w-[0.65em] overflow-hidden align-bottom">
            <span
              className="flex flex-col transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ transform: `translateY(-${num * 10}%)` }}
            >
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <span key={n} className="block h-[1.1em] leading-[1.1em] text-center">
                  {n}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/**
 * 4. Departure-Board Text Decode Reveal (High-Craft Transition #3)
 */
const DECODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#';

export function TextDecode({ text, className = '' }: { text: string; className?: string }) {
  const [display, setDisplay] = useState(text);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(text);
      return;
    }
    let frame = 0;
    const totalFrames = Math.min(14, Math.max(6, text.length));
    const timer = window.setInterval(() => {
      frame += 1;
      const settled = Math.floor((frame / totalFrames) * text.length);
      const next = text
        .split('')
        .map((ch, idx) => {
          if (ch === ' ' || ch === '·' || idx < settled) return ch;
          return DECODE_CHARS[(idx * 7 + frame * 3) % DECODE_CHARS.length];
        })
        .join('');
      setDisplay(next);
      if (frame >= totalFrames) {
        window.clearInterval(timer);
        setDisplay(text);
      }
    }, 24);
    return () => window.clearInterval(timer);
  }, [text]);

  return <span className={`tabular-nums ${className}`}>{display}</span>;
}

/**
 * 5. Elastic Squash-and-Stretch Toggle Switch (High-Craft Transition #1)
 */
export function SquashToggle({
  checked,
  onChange,
  label,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean, e: React.MouseEvent<HTMLButtonElement>) => void;
  label?: string;
  ariaLabel: string;
}) {
  const [squashing, setSquashing] = useState(false);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={(e) => {
        setSquashing(true);
        window.setTimeout(() => setSquashing(false), 180);
        onChange(!checked, e);
      }}
      className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink transition hover:border-[#0e7490]/50"
    >
      {label && <span className="font-mono text-[10px] tracking-wider uppercase">{label}</span>}
      <span
        className={`relative inline-flex h-4.5 w-8.5 items-center rounded-full p-0.5 transition-colors duration-300 ${
          checked ? 'bg-[#0F172A]' : 'bg-slate-300'
        }`}
      >
        <span
          className={`h-3.5 rounded-full bg-white shadow-xs transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
            squashing ? 'w-4.5' : 'w-3.5'
          } ${checked ? 'translate-x-4' : 'translate-x-0'}`}
        />
      </span>
    </button>
  );
}

/**
 * 6. Interactive Overlapping Avatar Fan-Out (High-Craft Transition #5)
 */
export interface FanAvatarItem {
  initials: string;
  name: string;
  role: string;
  accentBg: string;
}

export function AvatarFanOut({ items, caption }: { items: FanAvatarItem[]; caption?: string }) {
  const [fanned, setFanned] = useState(false);

  return (
    <div
      className="inline-flex items-center gap-3 select-none"
      onMouseEnter={() => setFanned(true)}
      onMouseLeave={() => setFanned(false)}
      onClick={() => setFanned((v) => !v)}
    >
      <div className="flex items-center">
        {items.map((item, idx) => (
          <div
            key={item.name}
            title={`${item.name} · ${item.role}`}
            style={{
              marginLeft: idx === 0 ? 0 : fanned ? 4 : -10,
              transform: fanned
                ? `translateY(${idx % 2 === 0 ? -2 : 1}px) rotate(${(idx - 1) * 2.5}deg)`
                : 'translateY(0) rotate(0deg)',
              zIndex: items.length - idx,
            }}
            className={`flex h-8 w-8 items-center justify-center rounded-full border-2 border-white font-mono text-[10px] font-bold text-white shadow-xs transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${item.accentBg}`}
          >
            {item.initials}
          </div>
        ))}
      </div>
      {caption && <span className="font-mono text-[11px] text-ink-muted">{caption}</span>}
    </div>
  );
}

/**
 * 7. Native-Feel Mobile Swipe Action Row (High-Craft Transition #7)
 * Swipe right for primary action (e.g. Call Next), swipe left for secondary (e.g. Skip).
 */
export function SwipeActionRow({
  children,
  rightAction,
  leftAction,
  disabled = false,
}: {
  children: React.ReactNode;
  rightAction?: { label: string; colorClass: string; onTrigger: () => void };
  leftAction?: { label: string; colorClass: string; onTrigger: () => void };
  disabled?: boolean;
}) {
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const THRESHOLD = 74;

  const onTouchStart = (e: React.TouchEvent) => {
    if (disabled || (!rightAction && !leftAction)) return;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    setDragging(true);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (startXRef.current === null || startYRef.current === null) return;
    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;
    // Ignore vertical scrolling gestures
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(offsetX) < 10) {
      return;
    }
    const maxRight = rightAction ? 108 : 0;
    const maxLeft = leftAction ? -108 : 0;
    const clamped = Math.max(maxLeft, Math.min(maxRight, dx));
    setOffsetX(clamped);
  };

  const onTouchEnd = () => {
    if (offsetX >= THRESHOLD && rightAction) {
      rightAction.onTrigger();
    } else if (offsetX <= -THRESHOLD && leftAction) {
      leftAction.onTrigger();
    }
    startXRef.current = null;
    startYRef.current = null;
    setDragging(false);
    setOffsetX(0);
  };

  return (
    <div className="relative overflow-hidden">
      {/* Revealed Swipe Action Backdrop */}
      {(rightAction || leftAction) && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-between text-xs font-bold tracking-wide text-white uppercase"
        >
          <div
            className={`flex h-full items-center px-5 transition-opacity ${
              rightAction ? rightAction.colorClass : ''
            } ${offsetX > 12 ? 'opacity-100' : 'opacity-0'}`}
          >
            {rightAction?.label}
          </div>
          <div
            className={`flex h-full items-center px-5 transition-opacity ${
              leftAction ? leftAction.colorClass : ''
            } ${offsetX < -12 ? 'opacity-100' : 'opacity-0'}`}
          >
            {leftAction?.label}
          </div>
        </div>
      )}

      {/* Foreground Card */}
      <div
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: dragging ? 'none' : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="relative bg-surface"
      >
        {children}
      </div>
    </div>
  );
}

/**
 * 8. Mobile 3D Depth Snap Carousel (High-Craft Transition #9)
 */
export function DepthCarousel({
  children,
  className = '',
}: {
  children: React.ReactNode[];
  className?: string;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || children.length === 0) return;
    const cardWidth = el.scrollWidth / children.length;
    const idx = Math.round(el.scrollLeft / Math.max(1, cardWidth));
    setActiveIndex(Math.max(0, Math.min(children.length - 1, idx)));
  };

  return (
    <div className={className}>
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="hide-scrollbar flex snap-x snap-mandatory gap-3.5 overflow-x-auto pb-2"
      >
        {children.map((child, idx) => {
          const isFocused = idx === activeIndex;
          return (
            <div
              key={idx}
              style={{
                transform: isFocused ? 'scale(1)' : 'scale(0.95)',
                opacity: isFocused ? 1 : 0.78,
              }}
              className="w-[86%] shrink-0 snap-center transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:w-[46%]"
            >
              {child}
            </div>
          );
        })}
      </div>
      {children.length > 1 && (
        <div className="mt-2 flex items-center justify-center gap-1.5" aria-hidden="true">
          {children.map((_, idx) => (
            <span
              key={idx}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx === activeIndex ? 'w-5 bg-[#E5482B]' : 'w-1.5 bg-border'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 9. Button-to-Progress Morphing Action Button (High-Craft Transition #6)
 */
export function ProgressActionButton({
  busy,
  label,
  busyLabel,
  onClick,
  disabled = false,
  className = '',
  type = 'button',
}: {
  busy: boolean;
  label: string;
  busyLabel: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      onClick={onClick}
      className={`relative overflow-hidden transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-65 ${className}`}
    >
      {busy && (
        <span
          aria-hidden="true"
          className="btn-progress-bar pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-white/25"
        />
      )}
      <span className="relative z-10">{busy ? busyLabel : label}</span>
    </button>
  );
}

/**
 * 10. Multi-Step Progress Indicator (Completed / Active / Remaining)
 */
export function StepProgress({
  steps,
  currentIndex,
}: {
  steps: string[];
  currentIndex: number;
}) {
  return (
    <ol className="flex flex-wrap items-center gap-2 text-xs" aria-label="Workflow progress">
      {steps.map((label, idx) => {
        const done = idx < currentIndex;
        const active = idx === currentIndex;
        return (
          <li key={label} className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] transition-all ${
                done
                  ? 'border-emerald-ok/30 bg-emerald-soft font-semibold text-emerald-ok'
                  : active
                  ? 'border-[#0F172A] bg-[#0F172A] font-bold text-white shadow-xs'
                  : 'border-border bg-white text-ink-muted'
              }`}
              aria-current={active ? 'step' : undefined}
            >
              {done ? (
                <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
              ) : (
                <span>{idx + 1}</span>
              )}
              <span>{label}</span>
            </span>
            {idx < steps.length - 1 && (
              <span aria-hidden="true" className={`h-px w-4 ${done ? 'bg-emerald-ok' : 'bg-border'}`} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * 11. SVG Stroke-Draw Animated Checkmark
 */
export function AnimatedCheckmark({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" className="opacity-25" />
      <path
        d="M7.5 12.5L10.5 15.5L16.5 9"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="checkmark-draw"
      />
    </svg>
  );
}

/**
 * 12. Inline Field Error That Explains Both What Happened & How to Fix It
 */
export function FieldError({ message, fix }: { message: string; fix?: string }) {
  return (
    <div role="alert" className="mt-1.5 flex items-start gap-1.5 text-xs text-crimson">
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <p className="max-w-[58ch] leading-snug">
        <strong className="font-semibold">{message}</strong>
        {fix ? ` ${fix}` : ''}
      </p>
    </div>
  );
}

/**
 * 13. Explicit Helper Explaining Why a Button Is Disabled & How to Enable It
 */
export function DisabledActionHint({ reason }: { reason: string }) {
  return (
    <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
      <Info className="h-3.5 w-3.5 shrink-0 text-amber-alert" aria-hidden="true" />
      <span>{reason}</span>
    </p>
  );
}

/**
 * 14. Teaching Empty State (Explains Why Empty + Next Action)
 */
export function EmptyStateGuide({
  icon: Icon,
  title,
  reason,
  actionLabel,
  onAction,
}: {
  icon: React.ElementType;
  title: string;
  reason: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-white p-10 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-subtle text-ink">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="mt-4 font-display text-lg font-bold text-ink">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-[50ch] text-sm leading-relaxed text-ink-muted">{reason}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 rounded-xl bg-[#0F172A] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/**
 * 15. Structural Skeleton Handoff
 */
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading clinical records">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="flex items-center justify-between gap-4 rounded-xl border border-border bg-white p-4"
        >
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-44 animate-pulse rounded bg-surface-subtle" />
            <div className="h-3 w-72 max-w-full animate-pulse rounded bg-surface-subtle/80" />
          </div>
          <div className="h-7 w-24 animate-pulse rounded-lg bg-surface-subtle" />
        </div>
      ))}
    </div>
  );
}

/**
 * 16. Stacked Toast Notifications (Depth + Smooth Entrance)
 */
export interface ToastMessage {
  id: string;
  title: string;
  message: string;
  tone: 'teal' | 'amber' | 'crimson';
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="no-print fixed right-4 bottom-20 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2.5 lg:bottom-4"
    >
      {toasts.slice(0, 3).map((t, index) => (
        <div
          key={t.id}
          style={{ transform: `scale(${1 - index * 0.025})`, opacity: 1 - index * 0.12 }}
          className={`toast-enter flex items-start justify-between gap-3 rounded-xl border p-4 shadow-lg backdrop-blur-md transition-all ${
            t.tone === 'crimson'
              ? 'border-crimson/35 bg-white text-crimson'
              : t.tone === 'amber'
              ? 'border-amber-alert/40 bg-white text-amber-950'
              : 'border-[#0e7490]/30 bg-white text-ink'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {t.tone === 'teal' ? (
              <AnimatedCheckmark className="mt-0.5 h-4 w-4 shrink-0 text-emerald-ok" />
            ) : (
              <AlertCircle
                className={`mt-0.5 h-4 w-4 shrink-0 ${t.tone === 'crimson' ? 'text-crimson' : 'text-amber-alert'}`}
              />
            )}
            <div className="text-xs leading-relaxed">
              <div className="font-display font-bold text-ink">{t.title}</div>
              <p className="mt-0.5 text-ink-muted">{t.message}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
            className="rounded-md p-1 text-ink-muted hover:bg-surface-subtle hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
