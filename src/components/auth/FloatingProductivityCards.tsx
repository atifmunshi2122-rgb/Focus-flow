import React from 'react';
import { motion, useTransform, type MotionValue } from 'motion/react';
import { BarChart3, CheckCircle2, Flame, Gem, Timer, Trophy } from 'lucide-react';
import { AUTH_DESIGN_TOKENS } from './authDesignTokens.ts';

interface FloatingProductivityCardsProps {
  mouseX: MotionValue<number>;
  mouseY: MotionValue<number>;
  enableInteractive: boolean;
  reduceMotion: boolean;
  isPageVisible: boolean;
  isLightMode?: boolean;
}

/**
 * Luxury RPG-inspired living productivity showcase framing the 3D Neural Crystal on desktop.
 * Includes 6 illustrative preview cards (Focus Sessions, Daily Quests, XP Progress,
 * Achievement Collection, Daily Streak, Productivity Statistics) — explicitly labeled as
 * decorative previews and never presented as live user statistics.
 */
export const FloatingProductivityCards: React.FC<FloatingProductivityCardsProps> = ({
  mouseX,
  mouseY,
  enableInteractive,
  reduceMotion,
  isPageVisible,
  isLightMode = false,
}) => {
  const nearX = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [-14, 14] : [0, 0]);
  const nearY = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [-10, 10] : [0, 0]);
  const farX = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [10, -10] : [0, 0]);
  const farY = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [8, -8] : [0, 0]);

  const pauseStyle: React.CSSProperties | undefined =
    reduceMotion || !isPageVisible ? { animationPlayState: 'paused' } : undefined;

  const cardSurface = isLightMode
    ? AUTH_DESIGN_TOKENS.surfaces.lightPreviewCard
    : AUTH_DESIGN_TOKENS.surfaces.darkPreviewCard;

  const subText = isLightMode ? 'text-slate-500' : 'text-[#94A3B8]';
  const previewPill = isLightMode
    ? 'bg-indigo-50 text-indigo-600 border-indigo-200/80'
    : 'bg-white/[0.05] text-[#C4B5FD]/85 border-white/10';

  return (
    <div aria-hidden="true" className="pointer-events-none select-none">
      {/* 1. Focus Sessions — Top Left */}
      <motion.div
        style={{ x: nearX, y: nearY }}
        initial={reduceMotion ? false : { opacity: 0, x: -18, y: 10 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.65, delay: 0.24, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
        className="absolute -left-2 xl:-left-6 top-0 z-20"
      >
        <div
          className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-xl ${cardSurface} ${
            reduceMotion ? '' : 'ff-login-float-card'
          }`}
          style={
            {
              ...pauseStyle,
              '--ff-float-dur': '7.2s',
              '--ff-float-delay': '0s',
            } as React.CSSProperties
          }
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#22D3EE]/15 ring-1 ring-[#22D3EE]/35 text-[#22D3EE]">
            <Timer className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <span>Focus Sessions</span>
              <span className="h-1.5 w-1.5 rounded-full bg-[#22D3EE] shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
            </div>
            <div className={`font-mono text-[11px] ${subText}`}>25:00 · Deep Work</div>
          </div>
        </div>
      </motion.div>

      {/* 2. XP Progress & Daily Ring — Top Right */}
      <motion.div
        style={{ x: farX, y: farY }}
        initial={reduceMotion ? false : { opacity: 0, x: 18, y: -8 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.65, delay: 0.3, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
        className="absolute -right-2 xl:-right-4 top-2 z-20"
      >
        <div
          className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-xl ${cardSurface} ${
            reduceMotion ? '' : 'ff-login-float-card'
          }`}
          style={
            {
              ...pauseStyle,
              '--ff-float-dur': '8.0s',
              '--ff-float-delay': '0.9s',
            } as React.CSSProperties
          }
        >
          <div className="relative flex h-9 w-9 items-center justify-center">
            <svg viewBox="0 0 36 36" className="h-9 w-9 -rotate-90">
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="none"
                stroke={isLightMode ? 'rgba(99,102,241,0.16)' : 'rgba(255,255,255,0.1)'}
                strokeWidth="3"
              />
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="none"
                stroke="url(#ff-ring-grad)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray="87.96"
                strokeDashoffset="19.35"
              />
              <defs>
                <linearGradient id="ff-ring-grad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#8B5CF6" />
                  <stop offset="100%" stopColor="#22D3EE" />
                </linearGradient>
              </defs>
            </svg>
            <Gem className="absolute h-3.5 w-3.5 text-[#C4B5FD]" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold">XP Progress</span>
              <span className={`rounded-full border px-1.5 py-0.2 text-[9px] font-medium ${previewPill}`}>
                Sample
              </span>
            </div>
            <div className={`font-mono text-[11px] ${subText}`}>+120 XP · Ring</div>
          </div>
        </div>
      </motion.div>

      {/* 3. Daily Quests — Mid Left (xl+) */}
      <motion.div
        style={{ x: farX, y: nearY }}
        initial={reduceMotion ? false : { opacity: 0, x: -14 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.65, delay: 0.34, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
        className="hidden xl:block absolute -left-8 top-1/2 -translate-y-1/2 z-20"
      >
        <div
          className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2 backdrop-blur-xl ${cardSurface} ${
            reduceMotion ? '' : 'ff-login-float-card'
          }`}
          style={
            {
              ...pauseStyle,
              '--ff-float-dur': '8.4s',
              '--ff-float-delay': '0.4s',
            } as React.CSSProperties
          }
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 ring-1 ring-emerald-400/35 text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-semibold">Daily Quests</div>
            <div className={`text-[10px] ${subText}`}>2 / 3 · Sample</div>
          </div>
        </div>
      </motion.div>

      {/* 4. Productivity Statistics — Mid Right (xl+) */}
      <motion.div
        style={{ x: nearX, y: farY }}
        initial={reduceMotion ? false : { opacity: 0, x: 14 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.65, delay: 0.38, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
        className="hidden xl:block absolute -right-8 top-1/2 -translate-y-1/2 z-20"
      >
        <div
          className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2 backdrop-blur-xl ${cardSurface} ${
            reduceMotion ? '' : 'ff-login-float-card'
          }`}
          style={
            {
              ...pauseStyle,
              '--ff-float-dur': '7.6s',
              '--ff-float-delay': '1.2s',
            } as React.CSSProperties
          }
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#3B82F6]/15 ring-1 ring-[#3B82F6]/35 text-[#3B82F6]">
            <BarChart3 className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-semibold">Productivity Stats</div>
            <div className={`font-mono text-[10px] ${subText}`}>94% Focus · Preview</div>
          </div>
        </div>
      </motion.div>

      {/* 5. Achievement Collection — Bottom Left */}
      <motion.div
        style={{ x: farX, y: farY }}
        initial={reduceMotion ? false : { opacity: 0, x: -16, y: 14 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.65, delay: 0.42, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
        className="absolute left-0 xl:-left-2 bottom-2 z-20"
      >
        <div
          className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-xl ${cardSurface} ${
            reduceMotion ? '' : 'ff-login-float-card'
          }`}
          style={
            {
              ...pauseStyle,
              '--ff-float-dur': '7.8s',
              '--ff-float-delay': '1.4s',
            } as React.CSSProperties
          }
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#8B5CF6]/18 ring-1 ring-[#C4B5FD]/35 text-[#C4B5FD]">
            <Trophy className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold">Focus Master</span>
              <span className={`rounded-full border px-1.5 py-0.2 text-[9px] font-medium ${previewPill}`}>
                Preview
              </span>
            </div>
            <div className={`text-[11px] ${subText}`}>Achievement Emblem</div>
          </div>
        </div>
      </motion.div>

      {/* 6. Daily Streak — Bottom Right */}
      <motion.div
        style={{ x: nearX, y: nearY }}
        initial={reduceMotion ? false : { opacity: 0, x: 16, y: 12 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.65, delay: 0.48, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
        className="absolute right-0 xl:right-2 bottom-0 z-20"
      >
        <div
          className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-xl ${cardSurface} ${
            reduceMotion ? '' : 'ff-login-float-card'
          }`}
          style={
            {
              ...pauseStyle,
              '--ff-float-dur': '6.8s',
              '--ff-float-delay': '0.5s',
            } as React.CSSProperties
          }
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 ring-1 ring-amber-400/35 text-amber-400">
            <Flame className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-semibold">7 Day Streak</div>
            <div className={`text-[11px] ${subText}`}>Decorative Preview</div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
