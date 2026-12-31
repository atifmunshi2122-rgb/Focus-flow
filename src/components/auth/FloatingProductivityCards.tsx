import React, { Suspense, lazy } from 'react';
import { motion } from 'motion/react';
import { Flame, Gem, Sparkles, Timer, Trophy } from 'lucide-react';

const NeuralOrbCanvas = lazy(() => import('./NeuralOrbCanvas.tsx'));

interface FloatingProductivityCardsProps {
  reducedMotion: boolean;
  isMobile: boolean;
}

const OrbFallback: React.FC<{ size: number }> = ({ size }) => (
  <div
    aria-hidden="true"
    style={{ width: size, height: size }}
    className="relative flex items-center justify-center"
  >
    <div className="h-40 w-40 rounded-full bg-gradient-to-br from-[#8B5CF6]/35 via-[#3B82F6]/25 to-[#22D3EE]/30 blur-md ring-1 ring-white/15" />
    <div className="absolute h-56 w-56 rounded-full border border-[#8B5CF6]/25" />
  </div>
);

/**
 * Left-side Desktop Brand & Experience Showcase:
 * FocusFlow emblem, headline, interactive 3D neural orb, and 4 clearly labeled
 * decorative Sample Preview widgets reflecting FocusFlow's productivity + RPG identity.
 */
export const FloatingProductivityCards: React.FC<FloatingProductivityCardsProps> = ({
  reducedMotion,
  isMobile,
}) => {
  const floatTransition = (delay: number, duration: number) =>
    reducedMotion
      ? undefined
      : {
          y: {
            duration,
            repeat: Infinity,
            repeatType: 'reverse' as const,
            ease: 'easeInOut' as const,
            delay,
          },
        };

  return (
    <div className="hidden lg:flex flex-col justify-between pr-6 xl:pr-10">
      {/* Brand Lockup & Headline */}
      <motion.div
        initial={reducedMotion ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
      >
        <div className="inline-flex items-center gap-3 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 backdrop-blur-md">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] shadow-[0_0_20px_rgba(139,92,246,0.55)]">
            <Sparkles className="h-3.5 w-3.5 text-white" aria-hidden="true" />
          </div>
          <span className="text-xs font-semibold tracking-wide text-[#F8FAFC]">
            FocusFlow
          </span>
          <span className="h-3 w-px bg-white/15" aria-hidden="true" />
          <span className="text-[11px] font-medium text-[#C4B5FD]">
            Command Center
          </span>
        </div>

        <h1 className="mt-6 max-w-xl text-4xl xl:text-[2.85rem] font-semibold leading-[1.12] tracking-tight text-[#F8FAFC]">
          Your Focus.{' '}
          <span className="bg-gradient-to-r from-[#C4B5FD] via-[#3B82F6] to-[#22D3EE] bg-clip-text text-transparent">
            Your Progress.
          </span>{' '}
          Your Flow.
        </h1>

        <p className="mt-4 max-w-lg text-base leading-relaxed text-[#94A3B8]">
          One space to organize your goals, build consistency and unlock your potential.
        </p>
      </motion.div>

      {/* Centerpiece: Interactive 3D Neural Orb + 4 Decorative Sample Preview Widgets */}
      <motion.div
        initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.55, delay: 0.12, ease: 'easeOut' }}
        className="relative my-6 flex min-h-[340px] items-center justify-center"
      >
        <Suspense fallback={<OrbFallback size={320} />}>
          <NeuralOrbCanvas reducedMotion={reducedMotion} isMobile={isMobile} size={320} />
        </Suspense>

        {/* Top-Left Widget: Focus Session (Sample Preview) */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, x: -12, y: 8 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, x: 0, y: [-3, 3] }}
          transition={{
            opacity: { duration: 0.45, delay: 0.2 },
            x: { duration: 0.45, delay: 0.2 },
            ...floatTransition(0.2, 4.2),
          }}
          className="pointer-events-none absolute top-3 left-0 xl:left-2 w-48 rounded-2xl border border-white/12 bg-[#0B1020]/75 p-3.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.7)] backdrop-blur-xl"
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#C4B5FD]">
              <Timer className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              Focus Session
            </span>
            <span className="rounded-full border border-[#22D3EE]/30 bg-[#22D3EE]/10 px-1.5 py-0.5 text-[9px] font-medium text-[#22D3EE]">
              Preview
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-xl font-semibold tracking-tight text-[#F8FAFC]">
              25:00
            </span>
            <span className="text-xs font-medium text-[#94A3B8]">Deep Work</span>
          </div>
        </motion.div>

        {/* Top-Right Widget: Daily Progress Ring (Sample Preview) */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, x: 12, y: 8 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, x: 0, y: [3, -3] }}
          transition={{
            opacity: { duration: 0.45, delay: 0.26 },
            x: { duration: 0.45, delay: 0.26 },
            ...floatTransition(0.6, 4.6),
          }}
          className="pointer-events-none absolute top-6 right-0 xl:right-4 w-48 rounded-2xl border border-white/12 bg-[#0B1020]/75 p-3.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.7)] backdrop-blur-xl"
        >
          <div className="flex items-center gap-3">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
              <svg className="h-11 w-11 -rotate-90" viewBox="0 0 40 40" aria-hidden="true">
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="3.5"
                />
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  fill="none"
                  stroke="url(#ffPreviewRing)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray="100.5"
                  strokeDashoffset="26"
                />
                <defs>
                  <linearGradient id="ffPreviewRing" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#8B5CF6" />
                    <stop offset="100%" stopColor="#22D3EE" />
                  </linearGradient>
                </defs>
              </svg>
              <Gem className="absolute h-4 w-4 text-[#C4B5FD]" aria-hidden="true" />
            </div>
            <div>
              <div className="text-xs font-semibold text-[#F8FAFC]">Daily Progress</div>
              <div className="mt-0.5 text-[10px] font-medium text-[#94A3B8]">
                Sample preview
              </div>
            </div>
          </div>
        </motion.div>

        {/* Bottom-Left Widget: Achievement Emblem (Sample Preview) */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, x: -12, y: -6 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, x: 0, y: [2, -4] }}
          transition={{
            opacity: { duration: 0.45, delay: 0.32 },
            x: { duration: 0.45, delay: 0.32 },
            ...floatTransition(0.4, 5.0),
          }}
          className="pointer-events-none absolute bottom-4 left-2 xl:left-6 w-52 rounded-2xl border border-[#8B5CF6]/25 bg-[#17102D]/75 p-3.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.7)] backdrop-blur-xl"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#8B5CF6]/30 to-[#3B82F6]/30 ring-1 ring-[#C4B5FD]/30">
              <Trophy className="h-4 w-4 text-[#C4B5FD]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                  Focus Master
                </span>
              </div>
              <div className="mt-0.5 text-[10px] text-[#94A3B8]">
                Achievement · Sample preview
              </div>
            </div>
          </div>
        </motion.div>

        {/* Bottom-Right Widget: Streak (Sample Preview) */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, x: 12, y: -6 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, x: 0, y: [-3, 3] }}
          transition={{
            opacity: { duration: 0.45, delay: 0.36 },
            x: { duration: 0.45, delay: 0.36 },
            ...floatTransition(0.8, 4.4),
          }}
          className="pointer-events-none absolute bottom-6 right-2 xl:right-6 w-48 rounded-2xl border border-white/12 bg-[#0B1020]/75 p-3.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.7)] backdrop-blur-xl"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#3B82F6]/20 ring-1 ring-[#3B82F6]/40">
              <Flame className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
            </div>
            <div>
              <div className="text-xs font-semibold text-[#F8FAFC]">7 Day Streak</div>
              <div className="text-[10px] text-[#94A3B8]">Decorative preview</div>
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* Subtle footer note */}
      <div className="flex items-center gap-2 text-xs text-[#94A3B8]/80">
        <span className="h-1.5 w-1.5 rounded-full bg-[#22D3EE]" aria-hidden="true" />
        <span>Illustrative preview — your verified progress loads after sign-in.</span>
      </div>
    </div>
  );
};
