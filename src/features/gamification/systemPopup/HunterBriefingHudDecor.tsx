import React from 'react';
import { motion } from 'motion/react';
import { HUNTER_EASE_OUT, HUNTER_TIMING } from './hunterSystemMotion.tsx';

interface HunterBriefingHudDecorProps {
  accentHex: string;
  noAnim: boolean;
  isTouchDevice?: boolean;
  parallaxOffset?: { x: number; y: number };
}

/**
 * Original FocusFlow Hunter System HUD framing, angular corner brackets, one-shot
 * opening energy ignition, one-shot horizontal scanning beam, thin luminous border,
 * and restrained multi-layer depth with desktop pointer parallax (zero constant
 * particle loops, disabled on touch devices & reduced motion).
 */
export const HunterBriefingHudDecor: React.FC<HunterBriefingHudDecorProps> = ({
  accentHex,
  noAnim,
  isTouchDevice = false,
  parallaxOffset = { x: 0, y: 0 },
}) => {
  const px = noAnim || isTouchDevice ? 0 : parallaxOffset.x;
  const py = noAnim || isTouchDevice ? 0 : parallaxOffset.y;

  return (
    <>
      {/* Thin luminous HUD outer border */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-[1px] rounded-[1.35rem] border opacity-75"
        style={{
          borderColor: `${accentHex}80`,
          boxShadow: `inset 0 0 18px ${accentHex}1A`,
        }}
      />

      {/* Restrained multi-layer glass-metal depth planes with subtle desktop pointer parallax */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[1.35rem]"
      >
        {/* Top atmospheric horizon plane */}
        <div
          className="absolute inset-x-0 top-0 h-48 transition-transform duration-300 ease-out will-change-transform"
          style={{
            transform:
              noAnim || isTouchDevice
                ? 'translate3d(0px, 0px, 0)'
                : parallaxOffset.x !== 0 || parallaxOffset.y !== 0
                  ? `translate3d(${px}px, ${py}px, 0)`
                  : 'translate3d(var(--ff-px, 0px), var(--ff-py, 0px), 0)',
          }}
        >
          <div
            className="absolute -left-16 -top-12 h-44 w-64 rounded-full blur-2xl opacity-16"
            style={{ background: 'radial-gradient(circle, rgba(99,102,241,0.55) 0%, transparent 72%)' }}
          />
          <div
            className="absolute -right-16 -top-12 h-44 w-64 rounded-full blur-2xl opacity-16"
            style={{ background: 'radial-gradient(circle, rgba(124,58,237,0.52) 0%, transparent 72%)' }}
          />
          <div
            className="absolute left-1/2 -top-14 h-40 w-[26rem] -translate-x-1/2 rounded-full blur-2xl opacity-22"
            style={{ background: `radial-gradient(circle, ${accentHex} 0%, rgba(56,189,248,0.22) 45%, transparent 72%)` }}
          />
        </div>

        {/* Deep lower depth plane (inverse subtle parallax for dimensional depth) */}
        <div
          className="absolute inset-x-0 bottom-0 h-36 transition-transform duration-300 ease-out will-change-transform"
          style={{
            transform:
              noAnim || isTouchDevice
                ? 'translate3d(0px, 0px, 0)'
                : parallaxOffset.x !== 0 || parallaxOffset.y !== 0
                  ? `translate3d(${-px * 0.65}px, ${-py * 0.65}px, 0)`
                  : 'translate3d(calc(var(--ff-px, 0px) * -0.65), calc(var(--ff-py, 0px) * -0.65), 0)',
          }}
        >
          <div
            className="absolute left-1/4 -bottom-16 h-36 w-72 rounded-full blur-2xl opacity-12"
            style={{ background: `radial-gradient(circle, ${accentHex} 0%, transparent 72%)` }}
          />
        </div>
      </div>

      {/* Subtle architectural HUD grid + fine scanning-line texture */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[1.35rem] opacity-[0.045]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(148,163,184,0.35) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.35) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[1.35rem] opacity-[0.03]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, transparent, transparent 3px, rgba(186,230,253,0.45) 3px, rgba(186,230,253,0.45) 4px)',
        }}
      />

      {/* One-shot opening sequence: subtle energy ignition + single horizontal scanning beam */}
      {!noAnim && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[1.35rem]"
        >
          {/* Step 2: Subtle one-shot energy ignition in the center */}
          <motion.div
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: [0, 0.38, 0], scale: [0.5, 1.25, 1.5] }}
            transition={{ duration: HUNTER_TIMING.centerPulse, delay: 0.04, ease: HUNTER_EASE_OUT }}
            className="absolute left-1/2 top-1/2 h-56 w-56 -translate-x-1/2 -translate-y-1/2 rounded-full blur-2xl"
            style={{
              background: `radial-gradient(circle, ${accentHex}70 0%, rgba(56,189,248,0.22) 45%, transparent 72%)`,
            }}
          />

          {/* Step 3: One-shot horizontal scanning beam traveling across the HUD frame */}
          <motion.div
            initial={{ y: '-20%', opacity: 0 }}
            animate={{ y: '1080%', opacity: [0, 0.72, 0.45, 0] }}
            transition={{ duration: HUNTER_TIMING.scanBeam, delay: 0.12, ease: HUNTER_EASE_OUT }}
            className="absolute inset-x-0 top-0 h-8 will-change-transform"
            style={{
              background: `linear-gradient(180deg, transparent 0%, ${accentHex}26 45%, rgba(224,242,254,0.5) 52%, transparent 100%)`,
            }}
          />
        </div>
      )}

      {/* Precision HUD Corner Geometry */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute left-2 top-2 h-6 w-6 opacity-85"
        viewBox="0 0 24 24"
        fill="none"
      >
        <path d="M2 16V4L4 2H16" stroke={accentHex} strokeWidth="1.75" strokeLinecap="square" />
        <path d="M6 10V6H10" stroke="rgba(224,242,254,0.7)" strokeWidth="1" />
      </svg>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute right-2 top-2 h-6 w-6 opacity-85"
        viewBox="0 0 24 24"
        fill="none"
      >
        <path d="M22 16V4L20 2H8" stroke={accentHex} strokeWidth="1.75" strokeLinecap="square" />
        <path d="M18 10V6H14" stroke="rgba(224,242,254,0.7)" strokeWidth="1" />
      </svg>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 left-2 h-6 w-6 opacity-80"
        viewBox="0 0 24 24"
        fill="none"
      >
        <path d="M2 8V20L4 22H16" stroke={accentHex} strokeWidth="1.75" strokeLinecap="square" />
      </svg>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 right-2 h-6 w-6 opacity-80"
        viewBox="0 0 24 24"
        fill="none"
      >
        <path d="M22 8V20L20 22H8" stroke={accentHex} strokeWidth="1.75" strokeLinecap="square" />
      </svg>

      {/* Subtle lower mountain/citadel horizon silhouette for calm atmospheric depth */}
      <svg
        aria-hidden="true"
        viewBox="0 0 800 180"
        preserveAspectRatio="xMidYMax slice"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-36 w-full opacity-[0.14]"
      >
        <path
          d="M0 180 L0 128 L54 114 L92 132 L134 86 L154 112 L198 62 L212 96 L248 118 L314 138 L400 144 L486 138 L552 118 L588 96 L602 62 L646 112 L666 86 L708 132 L746 114 L800 128 L800 180 Z"
          fill={accentHex}
          fillOpacity="0.22"
        />
        <path
          d="M0 180 L0 146 L76 134 L126 142 L176 112 L226 142 L320 154 L400 158 L480 154 L574 142 L624 112 L674 142 L724 134 L800 146 L800 180 Z"
          fill="#020617"
          fillOpacity="0.72"
        />
      </svg>

      {/* Bottom centered gold/cyan keystone accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2"
      >
        <div
          className="h-2.5 w-2.5 rotate-45 border bg-[#060C1B]"
          style={{
            borderColor: '#FBBF24',
            boxShadow: '0 0 12px rgba(251,191,36,0.55)',
          }}
        />
      </div>
    </>
  );
};

/** Subtle atmospheric citadel silhouette inside the TODAY'S OBJECTIVE hero card */
export const ObjectiveHorizonBackdropSvg: React.FC<{ accentHex: string; className?: string }> = ({
  accentHex,
  className = '',
}) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 560 120"
    preserveAspectRatio="xMaxYMax slice"
    className={`pointer-events-none select-none ${className}`}
  >
    <defs>
      <linearGradient id="ffObjSkyGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="transparent" />
        <stop offset="45%" stopColor={accentHex} stopOpacity="0.14" />
        <stop offset="100%" stopColor="#818CF8" stopOpacity="0.2" />
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="560" height="120" fill="url(#ffObjSkyGrad)" />
    <path
      d="M210 120 L256 92 L292 104 L334 62 L364 88 L402 42 L416 66 L440 24 L452 60 L476 74 L512 46 L534 78 L560 66 L560 120 Z"
      fill="#0B1936"
      fillOpacity="0.72"
    />
    <path
      d="M268 120 L318 96 L354 106 L396 76 L432 94 L468 68 L508 92 L560 82 L560 120 Z"
      fill="#050C1F"
      fillOpacity="0.88"
    />
    <circle cx="440" cy="24" r="1.4" fill="#E0F2FE" fillOpacity="0.7" />
    <circle cx="402" cy="42" r="1.2" fill={accentHex} fillOpacity="0.65" />
    <circle cx="512" cy="46" r="1.1" fill="#C7D2FE" fillOpacity="0.6" />
  </svg>
);

/** Original FocusFlow System Emblem (left hero identity) */
export const FocusFlowEmblemSvg: React.FC<{ accentHex: string; className?: string }> = ({
  accentHex,
  className = 'h-8 w-8',
}) => (
  <svg aria-hidden="true" viewBox="0 0 36 36" fill="none" className={className}>
    <path
      d="M18 2L31 9.5V26.5L18 34L5 26.5V9.5L18 2Z"
      fill="rgba(8, 22, 46, 0.9)"
      stroke={accentHex}
      strokeWidth="1.5"
    />
    <path
      d="M18 7.5L26.5 18L18 28.5L9.5 18L18 7.5Z"
      fill={`${accentHex}24`}
      stroke="rgba(224,242,254,0.85)"
      strokeWidth="1.2"
    />
    <circle cx="18" cy="18" r="2.8" fill={accentHex} />
  </svg>
);

/** Original FocusFlow Starlight Awakening Crest (top-center hero medallion) */
export const AwakeningCrestSvg: React.FC<{ accentHex: string; className?: string }> = ({
  accentHex,
  className = 'h-11 w-11',
}) => (
  <svg aria-hidden="true" viewBox="0 0 48 48" fill="none" className={className}>
    <circle
      cx="24"
      cy="24"
      r="21"
      fill="rgba(6, 15, 34, 0.92)"
      stroke={accentHex}
      strokeWidth="1.5"
    />
    <circle
      cx="24"
      cy="24"
      r="16"
      stroke="rgba(186, 230, 253, 0.35)"
      strokeWidth="1"
      strokeDasharray="3 3"
    />
    <path
      d="M24 6L27.2 19.6L40 24L27.2 28.4L24 42L20.8 28.4L8 24L20.8 19.6L24 6Z"
      fill="url(#ffCrestGrad)"
    />
    <circle cx="24" cy="24" r="3.2" fill="#FFFFFF" />
    <defs>
      <linearGradient id="ffCrestGrad" x1="24" y1="6" x2="24" y2="42" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#E0F2FE" />
        <stop offset="50%" stopColor={accentHex} />
        <stop offset="100%" stopColor="#818CF8" />
      </linearGradient>
    </defs>
  </svg>
);
