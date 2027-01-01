import React from 'react';
import { motion, useTransform, type MotionValue } from 'motion/react';

interface LoginBackground3DProps {
  mouseX: MotionValue<number>;
  mouseY: MotionValue<number>;
  enableInteractive: boolean;
  reduceMotion: boolean;
  isPageVisible: boolean;
  isLightMode?: boolean;
  variant?: 'login' | 'ready';
}

/**
 * Architectural Obsidian & Graphite 3D Identity Portal Backdrop:
 * - Deep obsidian-to-graphite tonal gradients with restrained zenith lighting
 * - Controlled electric-blue and soft-cyan atmospheric depth (zero excessive neon)
 * - Subtle 3D architectural glass depth planes and precision horizon perspective grid
 * - Smooth GPU-composited mouse parallax (strictly disabled on touch / reduced-motion)
 */
export const LoginBackground3D: React.FC<LoginBackground3DProps> = ({
  mouseX,
  mouseY,
  enableInteractive,
  reduceMotion,
  isPageVisible,
  isLightMode = false,
  variant = 'login',
}) => {
  const shiftX = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [-18, 18] : [0, 0]);
  const shiftY = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [-14, 14] : [0, 0]);
  const counterX = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [12, -12] : [0, 0]);
  const counterY = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [10, -10] : [0, 0]);
  const planeRotateY = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [-3.5, 3.5] : [0, 0]);
  const planeRotateX = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [3, -3] : [0, 0]);

  const isReady = variant === 'ready';
  const pausedStyle: React.CSSProperties | undefined =
    reduceMotion || !isPageVisible ? { animationPlayState: 'paused' } : undefined;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden select-none transition-colors duration-500"
      style={{
        background: isLightMode
          ? 'radial-gradient(120% 85% at 20% 0%, #EFF6FF 0%, #F1F5F9 48%, #F8FAFC 100%)'
          : 'radial-gradient(120% 85% at 18% 8%, #11192A 0%, #090D16 46%, #05070B 100%)',
      }}
    >
      {/* Controlled Ambient Architectural Lighting */}
      <motion.div
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.85, ease: 'easeOut' }}
        style={{ x: shiftX, y: shiftY }}
        className="absolute inset-0 will-change-transform"
      >
        {/* Top-left Zenith Metallic Wash */}
        <div
          className={`absolute -top-48 left-[10%] h-[460px] w-[720px] rounded-full blur-[140px] ${
            isReady
              ? isLightMode
                ? 'bg-emerald-300/22'
                : 'bg-emerald-500/12'
              : isLightMode
                ? 'bg-sky-200/38'
                : 'bg-[#2563EB]/14'
          }`}
        />

        {/* Right Electric-Blue Depth Light */}
        <div
          className={`absolute top-[18%] right-[6%] h-[420px] w-[520px] rounded-full blur-[145px] ${
            isLightMode ? 'bg-blue-200/32' : 'bg-[#38BDF8]/10'
          }`}
        />

        {/* Bottom Graphite/Silver Rim Reflection */}
        <div
          className={`absolute -bottom-52 left-[32%] h-[360px] w-[620px] rounded-full blur-[140px] ${
            isLightMode ? 'bg-slate-200/45' : 'bg-slate-400/[0.06]'
          }`}
        />
      </motion.div>

      {/* Subtle 3D Architectural Glass Planes (Desktop) */}
      <motion.div
        style={{
          x: counterX,
          y: counterY,
          rotateX: planeRotateX,
          rotateY: planeRotateY,
          perspective: '1200px',
        }}
        className="hidden lg:block absolute inset-0 will-change-transform"
      >
        <div
          className={`absolute left-[6%] top-[14%] h-[360px] w-[260px] rounded-[28px] border backdrop-blur-[2px] -rotate-6 ${
            isLightMode
              ? 'border-slate-300/45 bg-gradient-to-br from-white/35 via-white/10 to-transparent'
              : 'border-slate-200/[0.06] bg-gradient-to-br from-slate-200/[0.03] via-transparent to-[#2563EB]/[0.02]'
          }`}
        />
        <div
          className={`absolute right-[7%] bottom-[16%] h-[300px] w-[240px] rounded-[28px] border backdrop-blur-[2px] rotate-6 ${
            isLightMode
              ? 'border-sky-300/40 bg-gradient-to-tl from-sky-100/25 via-transparent to-white/25'
              : 'border-[#38BDF8]/[0.07] bg-gradient-to-tl from-[#38BDF8]/[0.03] via-transparent to-slate-200/[0.02]'
          }`}
        />
      </motion.div>

      {/* Precision Concentric Portal Aperture Rings (Tablet/Desktop) */}
      <motion.div
        style={{ x: counterX, y: counterY }}
        className="hidden md:flex pointer-events-none absolute inset-0 items-center justify-center will-change-transform"
      >
        <div className="relative flex items-center justify-center">
          <div
            className={`h-[560px] w-[560px] rounded-full border ${
              isLightMode
                ? 'border-slate-300/45 bg-gradient-to-tr from-sky-100/12 via-transparent to-blue-100/12'
                : 'border-slate-200/[0.08] bg-gradient-to-tr from-[#2563EB]/[0.025] via-transparent to-[#38BDF8]/[0.03]'
            } ${reduceMotion ? '' : 'ff-login-orb-ring-1'}`}
            style={pausedStyle}
          />
          <div
            className={`absolute h-[410px] w-[410px] rounded-full border ${
              isLightMode ? 'border-sky-400/25' : 'border-[#38BDF8]/[0.11]'
            } ${reduceMotion ? '' : 'ff-login-orb-ring-2'}`}
            style={pausedStyle}
          />
          <div
            className={`absolute h-[260px] w-[260px] rounded-full border ${
              isLightMode ? 'border-slate-300/35' : 'border-slate-300/[0.07]'
            }`}
          />
        </div>
      </motion.div>

      {/* Restrained Architectural Perspective Horizon Grid */}
      <motion.div
        style={{ x: counterX, y: counterY }}
        className="hidden sm:block absolute inset-x-0 bottom-0 h-[38vh] will-change-transform"
      >
        <div
          className={`h-full w-full ${isLightMode ? 'opacity-[0.18]' : 'opacity-[0.11]'}`}
          style={{
            perspective: '580px',
            maskImage: 'linear-gradient(to top, rgba(0,0,0,0.85) 0%, transparent 88%)',
            WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.85) 0%, transparent 88%)',
          }}
        >
          <div
            className="h-full w-full origin-bottom"
            style={{
              transform: 'rotateX(70deg) scale(1.3)',
              backgroundImage: isLightMode
                ? 'linear-gradient(rgba(37, 99, 235, 0.2) 1px, transparent 1px), linear-gradient(90deg, rgba(14, 165, 233, 0.16) 1px, transparent 1px)'
                : 'linear-gradient(rgba(148, 163, 184, 0.2) 1px, transparent 1px), linear-gradient(90deg, rgba(56, 189, 248, 0.18) 1px, transparent 1px)',
              backgroundSize: '56px 56px',
            }}
          />
        </div>
      </motion.div>

      {/* Subtle Precision Architectural Micro-Grid */}
      <div
        className={`absolute inset-0 ${isLightMode ? 'opacity-[0.045]' : 'opacity-[0.028]'}`}
        style={{
          backgroundImage: isLightMode
            ? 'radial-gradient(circle at 1px 1px, rgba(15, 23, 42, 0.75) 1px, transparent 0)'
            : 'radial-gradient(circle at 1px 1px, rgba(226, 232, 240, 0.85) 1px, transparent 0)',
          backgroundSize: '34px 34px',
        }}
      />
    </div>
  );
};
