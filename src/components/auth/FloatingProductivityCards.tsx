import React from 'react';
import { motion, useTransform, type MotionValue } from 'motion/react';
import { Flame, ShieldCheck, Timer } from 'lucide-react';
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
 * Restrained, balanced 3-panel obsidian glass telemetry showcase framing the 3D Identity Core.
 * Communicates FocusFlow's productivity + RPG progression identity without cluttering the viewport.
 */
export const FloatingProductivityCards: React.FC<FloatingProductivityCardsProps> = ({
  mouseX,
  mouseY,
  enableInteractive,
  reduceMotion,
  isPageVisible,
  isLightMode = false,
}) => {
  const nearX = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [-12, 12] : [0, 0]);
  const nearY = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [-9, 9] : [0, 0]);
  const farX = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [9, -9] : [0, 0]);
  const farY = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [7, -7] : [0, 0]);

  const pauseStyle: React.CSSProperties | undefined =
    reduceMotion || !isPageVisible ? { animationPlayState: 'paused' } : undefined;

  const cardSurface = isLightMode
    ? AUTH_DESIGN_TOKENS.surfaces.lightPreviewCard
    : AUTH_DESIGN_TOKENS.surfaces.darkPreviewCard;

  const subText = isLightMode ? 'text-slate-500' : 'text-slate-400';
  const badgePill = isLightMode
    ? 'bg-slate-100 text-slate-600 border-slate-200/90'
    : 'bg-slate-200/[0.06] text-slate-300 border-slate-300/15';

  return (
    <div aria-hidden="true" className="pointer-events-none select-none">
      {/* 1. Focus Protocol — Top Left */}
      <motion.div
        style={{ x: nearX, y: nearY }}
        initial={reduceMotion ? false : { opacity: 0, x: -16, y: 8 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.6, delay: 0.22, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
        className="absolute -left-2 xl:-left-4 top-3 z-20"
      >
        <div
          className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-xl ${cardSurface} ${
            reduceMotion ? '' : 'ff-login-float-card'
          }`}
          style={
            {
              ...pauseStyle,
              '--ff-float-dur': '7.6s',
              '--ff-float-delay': '0s',
            } as React.CSSProperties
          }
        >
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
              isLightMode
                ? 'border-sky-200 bg-sky-50 text-sky-600'
                : 'border-[#38BDF8]/30 bg-[#38BDF8]/10 text-[#67E8F9]'
            }`}
          >
            <Timer className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold tracking-tight">
              <span>Deep Focus</span>
              <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8]" />
            </div>
            <div className={`font-mono text-[11px] ${subText}`}>25:00 · Active Block</div>
          </div>
        </div>
      </motion.div>

      {/* 2. RPG Progression Rank — Top Right */}
      <motion.div
        style={{ x: farX, y: farY }}
        initial={reduceMotion ? false : { opacity: 0, x: 16, y: -6 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.6, delay: 0.28, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
        className="absolute -right-2 xl:-right-4 top-8 z-20"
      >
        <div
          className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-xl ${cardSurface} ${
            reduceMotion ? '' : 'ff-login-float-card'
          }`}
          style={
            {
              ...pauseStyle,
              '--ff-float-dur': '8.4s',
              '--ff-float-delay': '0.8s',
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
                stroke={isLightMode ? 'rgba(15,23,42,0.1)' : 'rgba(226,232,240,0.12)'}
                strokeWidth="2.75"
              />
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="none"
                stroke="url(#ff-portal-ring-grad)"
                strokeWidth="2.75"
                strokeLinecap="round"
                strokeDasharray="87.96"
                strokeDashoffset="20"
              />
              <defs>
                <linearGradient id="ff-portal-ring-grad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#3B82F6" />
                  <stop offset="100%" stopColor="#67E8F9" />
                </linearGradient>
              </defs>
            </svg>
            <ShieldCheck
              className={`absolute h-3.5 w-3.5 ${isLightMode ? 'text-blue-600' : 'text-slate-200'}`}
            />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold tracking-tight">System Rank</span>
              <span className={`rounded-full border px-1.5 py-0.2 text-[9px] font-medium ${badgePill}`}>
                Preview
              </span>
            </div>
            <div className={`font-mono text-[11px] ${subText}`}>+120 XP · Verified</div>
          </div>
        </div>
      </motion.div>

      {/* 3. Streak & Continuity — Bottom Center-Left */}
      <motion.div
        style={{ x: nearX, y: farY }}
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.34, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
        className="absolute left-6 xl:left-10 bottom-3 z-20"
      >
        <div
          className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-xl ${cardSurface} ${
            reduceMotion ? '' : 'ff-login-float-card'
          }`}
          style={
            {
              ...pauseStyle,
              '--ff-float-dur': '7.2s',
              '--ff-float-delay': '1.2s',
            } as React.CSSProperties
          }
        >
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
              isLightMode
                ? 'border-blue-200 bg-blue-50 text-blue-600'
                : 'border-[#3B82F6]/30 bg-[#2563EB]/15 text-[#93C5FD]'
            }`}
          >
            <Flame className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-semibold tracking-tight">Momentum Streak</div>
            <div className={`font-mono text-[11px] ${subText}`}>Cloud Synced · RPG OS</div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
