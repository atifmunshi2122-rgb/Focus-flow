import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';

/* ================================================================== *
 * 1. 7-DAY MICRO-SPARKLINE SVG (Smooth Gradient Area + Curve)
 * ================================================================== */
export const MicroSparkline: React.FC<{
  values: number[];
  stroke?: string;
  height?: number;
  width?: number;
  className?: string;
}> = ({ values, stroke = '#34d399', height = 28, width = 88, className = '' }) => {
  const safe = values.length >= 2 ? values : [0, ...values, 0];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = Math.max(1, max - min);
  const pad = 3;

  const pts = safe.map((v, idx) => {
    const x = pad + (idx / Math.max(1, safe.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return { x, y };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${height} L ${pts[0].x.toFixed(1)} ${height} Z`;
  const gradId = `ffSpark_${stroke.replace(/[^a-zA-Z0-9]/g, '')}`;
  const last = pts[pts.length - 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={`overflow-visible ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r="2.6" fill={stroke} />
    </svg>
  );
};

/* ================================================================== *
 * 2. SMOOTH ANIMATED NUMBER COUNTER (Respects prefers-reduced-motion)
 * ================================================================== */
export const AnimatedCounter: React.FC<{
  value: number;
  durationMs?: number;
  formatter?: (n: number) => string;
  className?: string;
}> = ({ value, durationMs = 520, formatter = (n) => Math.round(n).toLocaleString(), className = '' }) => {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (typeof window === 'undefined') {
      setDisplay(value);
      return;
    }
    const reduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setDisplay(value);
      return;
    }

    const startVal = display;
    const diff = value - startVal;
    if (Math.abs(diff) < 0.01) {
      setDisplay(value);
      return;
    }

    let rafId = 0;
    const startTs = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - startTs) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(startVal + diff * eased);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setDisplay(value);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  return <span className={`tabular-nums ${className}`}>{formatter(display)}</span>;
};

/* ================================================================== *
 * 3. MINIMAL ILLUSTRATED EMPTY STATE (SVG Artwork + Primary CTA)
 * ================================================================== */
export const IllustratedEmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="py-8 px-4 rounded-2xl border border-dashed border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35 flex flex-col items-center text-center gap-3">
    <svg viewBox="0 0 120 84" className="w-24 h-16 opacity-90" aria-hidden="true">
      <rect x="18" y="16" width="84" height="54" rx="12" fill="rgba(99,102,241,0.12)" stroke="rgba(129,140,248,0.45)" strokeWidth="1.5" />
      <rect x="30" y="28" width="42" height="6" rx="3" fill="rgba(129,140,248,0.55)" />
      <rect x="30" y="40" width="60" height="5" rx="2.5" fill="rgba(148,163,184,0.35)" />
      <rect x="30" y="50" width="46" height="5" rx="2.5" fill="rgba(148,163,184,0.28)" />
      <circle cx="94" cy="22" r="10" fill="rgba(16,185,129,0.22)" stroke="#34d399" strokeWidth="1.5" />
      <path d="M90 22 L93 25 L98 19" fill="none" stroke="#34d399" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
    <div className="space-y-1 max-w-xs">
      <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{title}</h4>
      <p className="text-xs text-[var(--ff-text-muted)] leading-relaxed">{description}</p>
    </div>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--ff-accent)] hover:opacity-90 text-white text-xs font-bold transition"
      >
        <Sparkles className="w-3.5 h-3.5" />
        {actionLabel}
      </button>
    )}
  </div>
);
