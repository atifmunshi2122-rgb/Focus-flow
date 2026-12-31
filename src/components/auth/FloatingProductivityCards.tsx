import React from 'react';
import { motion, useTransform, type MotionValue } from 'motion/react';
import { Timer, Trophy, Flame } from 'lucide-react';

interface FloatingProductivityCardsProps {
  mouseX: MotionValue<number>;
  mouseY: MotionValue<number>;
  enableInteractive: boolean;
  reduceMotion: boolean;
  isPageVisible: boolean;
  isLightMode?: boolean;
}

/**
 * Luxury RPG-inspired floating sample preview widgets framing the 3D Neural Orb on desktop.
 * All metrics are explicitly marked as visual previews—never live user data.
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
    ? 'border-indigo-200/80 bg-white/75 text-slate-900 shadow-[0_14px_34px_-14px_rgba(79,70,229,0.22),inset_0_1px_0_rgba(255,255,255,0.9)]'
    : 'border-white/10 bg-[#0B1020]/75 text-[#F8FAFC] shadow-[0_18px_44px_-14px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.09)]';

  const subText = isLightMode ? 'text-slate-500' : 'text-[#94A3B8]';
  const previewPill = isLightMode
    ? 'bg-indigo-50 text-indigo-600 border-indigo-200/80'
    : 'bg-white/[0.05] text-[#C4B5FD]/85 border-white/10';

  return (
    <div aria-hidden="true" className="pointer-events-none select-none">
      {/* 1. Focus Session — Top Left */}
      <motion.div
        style={{ x: nearX, y: nearY }}
        initial={reduceMotion ? false : { opacity: 0, x: -18, y: 10 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.65, delay: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="absolute -left-2 xl:-left-6 top-2 z-20"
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
              <span>Focus Session</span>
              <span className="h-1.5 w-1.5 rounded-full bg-[#22D3EE] shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
            </div>
            <div className={`font-mono text-[11px] ${subText}`}>25:00 · Deep Work</div>
          </div>
        </div>
      </motion.div>

      {/* 2. Daily Progress Ring — Top Right */}
      <motion.div
        style={{ x: farX, y: farY }}
        initial={reduceMotion ? false : { opacity: 0, x: 18, y: -8 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.65, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="absolute -right-2 xl:-right-4 top-6 z-20"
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
            <span className="absolute font-mono text-[9px] font-bold">78%</span>
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold">Daily Progress</span>
              <span className={`rounded-full border px-1.5 py-0.2 text-[9px] font-medium ${previewPill}`}>
                Preview
              </span>
            </div>
            <div className={`text-[11px] ${subText}`}>Level Ring · Sample</div>
          </div>
        </div>
      </motion.div>

      {/* 3. Achievement Badge — Bottom Left */}
      <motion.div
        style={{ x: farX, y: farY }}
        initial={reduceMotion ? false : { opacity: 0, x: -16, y: 14 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.65, delay: 0.42, ease: [0.22, 1, 0.36, 1] }}
        className="absolute left-0 xl:-left-2 bottom-4 z-20"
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
            <div className="text-xs font-semibold">Focus Master</div>
            <div className={`text-[11px] ${subText}`}>Achievement Preview</div>
          </div>
        </div>
      </motion.div>

      {/* 4. Streak Preview — Bottom Right */}
      <motion.div
        style={{ x: nearX, y: nearY }}
        initial={reduceMotion ? false : { opacity: 0, x: 16, y: 14 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.65, delay: 0.48, ease: [0.22, 1, 0.36, 1] }}
        className="absolute -right-1 xl:-right-4 bottom-2 z-20"
      >
        <div
          className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-xl ${cardSurface} ${
            reduceMotion ? '' : 'ff-login-float-card'
          }`}
          style={
            {
              ...pauseStyle,
              '--ff-float-dur': '8.4s',
              '--ff-float-delay': '2.0s',
            } as React.CSSProperties
          }
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3B82F6]/18 ring-1 ring-[#3B82F6]/35 text-[#3B82F6]">
            <Flame className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-semibold">7 Day Streak</div>
            <div className={`text-[11px] ${subText}`}>Consistency Preview</div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
