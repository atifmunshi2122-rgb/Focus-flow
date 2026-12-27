import React from 'react';
import { motion } from 'motion/react';

interface HunterBriefingHudDecorProps {
  accentHex: string;
  noAnim: boolean;
}

/**
 * Original FocusFlow Hunter System HUD framing, corner brackets, subtle energy pulse,
 * and top/bottom diamond crests. Pure CSS + inline SVG + motion/react (zero Three.js,
 * zero heavy continuous animation loops, fully honors reduced motion / noAnim).
 */
export const HunterBriefingHudDecor: React.FC<HunterBriefingHudDecorProps> = ({
  accentHex,
  noAnim,
}) => {
  return (
    <>
      {/* Ambient midnight cyan & controlled violet atmospheric glow behind Hero */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-56 overflow-hidden rounded-t-[1.5rem]"
      >
        <div
          className="absolute -left-16 -top-10 h-52 w-72 rounded-full blur-3xl opacity-30"
          style={{ background: 'radial-gradient(circle, rgba(124,58,237,0.75) 0%, transparent 72%)' }}
        />
        <div
          className="absolute -right-16 -top-10 h-52 w-72 rounded-full blur-3xl opacity-30"
          style={{ background: 'radial-gradient(circle, rgba(99,102,241,0.75) 0%, transparent 72%)' }}
        />
        <div
          className="absolute left-1/2 -top-14 h-44 w-[28rem] -translate-x-1/2 rounded-full blur-3xl opacity-30"
          style={{ background: `radial-gradient(circle, ${accentHex} 0%, transparent 70%)` }}
        />
      </div>

      {/* Subtle architectural HUD grid texture */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[1.5rem] opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(148,163,184,0.35) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.35) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />

      {/* Restrained one-shot opening energy pulse & perimeter light sweep */}
      {!noAnim && (
        <>
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.72 }}
            animate={{ opacity: [0, 0.45, 0], scale: [0.72, 1.12, 1.24] }}
            transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none absolute left-1/2 top-8 h-36 w-80 -translate-x-1/2 rounded-full blur-2xl"
            style={{
              background: `radial-gradient(ellipse at center, ${accentHex}88 0%, rgba(139,92,246,0.32) 48%, transparent 74%)`,
            }}
          />
          <motion.div
            aria-hidden="true"
            initial={{ x: '-110%', opacity: 0 }}
            animate={{ x: '110%', opacity: [0, 0.55, 0] }}
            transition={{ duration: 0.85, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
            style={{
              background: `linear-gradient(90deg, transparent 0%, ${accentHex} 50%, transparent 100%)`,
            }}
          />
        </>
      )}

      {/* Precision HUD Corner Geometry */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute left-2 top-2 h-6 w-6 opacity-80"
        viewBox="0 0 24 24"
        fill="none"
      >
        <path d="M2 16V4L4 2H16" stroke={accentHex} strokeWidth="1.75" strokeLinecap="square" />
        <path d="M6 10V6H10" stroke="rgba(224,242,254,0.65)" strokeWidth="1" />
      </svg>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute right-2 top-2 h-6 w-6 opacity-80"
        viewBox="0 0 24 24"
        fill="none"
      >
        <path d="M22 16V4L20 2H8" stroke={accentHex} strokeWidth="1.75" strokeLinecap="square" />
        <path d="M18 10V6H14" stroke="rgba(224,242,254,0.65)" strokeWidth="1" />
      </svg>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 left-2 h-6 w-6 opacity-75"
        viewBox="0 0 24 24"
        fill="none"
      >
        <path d="M2 8V20L4 22H16" stroke={accentHex} strokeWidth="1.75" strokeLinecap="square" />
      </svg>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 right-2 h-6 w-6 opacity-75"
        viewBox="0 0 24 24"
        fill="none"
      >
        <path d="M22 8V20L20 22H8" stroke={accentHex} strokeWidth="1.75" strokeLinecap="square" />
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

/** Original FocusFlow System Emblem (left hero identity) */
export const FocusFlowEmblemSvg: React.FC<{ accentHex: string; className?: string }> = ({
  accentHex,
  className = 'h-8 w-8',
}) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 36 36"
    fill="none"
    className={className}
  >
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
  <svg
    aria-hidden="true"
    viewBox="0 0 48 48"
    fill="none"
    className={className}
  >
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
