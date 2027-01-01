import React from 'react';
import { motion, useTransform, type MotionValue } from 'motion/react';

interface NeuralOrbProps {
  mouseX: MotionValue<number>;
  mouseY: MotionValue<number>;
  enableInteractive: boolean;
  reduceMotion: boolean;
  isPageVisible: boolean;
  isLightMode?: boolean;
  compact?: boolean;
  isIlluminated?: boolean;
}

/**
 * FocusFlow 3D Identity Core:
 * Precision-crafted obsidian glass sphere with metallic silver & soft cyan orbital rings,
 * geometric prism lattice, and restrained specular refraction.
 * Illuminates cleanly on authentication success using GPU-composited transforms only.
 */
export const NeuralOrb: React.FC<NeuralOrbProps> = ({
  mouseX,
  mouseY,
  enableInteractive,
  reduceMotion,
  isPageVisible,
  isLightMode = false,
  compact = false,
  isIlluminated = false,
}) => {
  const orbX = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [16, -16] : [0, 0]);
  const orbY = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [12, -12] : [0, 0]);
  const orbRotateY = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [-10, 10] : [0, 0]);
  const orbRotateX = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [10, -10] : [0, 0]);

  const animPausedStyle: React.CSSProperties | undefined =
    reduceMotion || !isPageVisible ? { animationPlayState: 'paused' } : undefined;

  const sizeClass = compact
    ? 'h-24 w-24 sm:h-28 sm:w-28'
    : 'h-60 w-60 xl:h-[296px] xl:w-[296px]';

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, scale: 0.9 }}
      animate={{
        opacity: 1,
        scale: isIlluminated ? 1.05 : 1,
      }}
      transition={{
        duration: isIlluminated ? 0.32 : 0.7,
        delay: isIlluminated ? 0 : 0.14,
        ease: [0.22, 1, 0.36, 1],
      }}
      style={{
        x: orbX,
        y: orbY,
        perspective: '1100px',
      }}
      className="relative flex items-center justify-center select-none pointer-events-none will-change-transform"
      aria-hidden="true"
    >
      <motion.div
        style={{
          rotateX: orbRotateX,
          rotateY: orbRotateY,
          transformStyle: 'preserve-3d',
        }}
        className={`relative ${sizeClass}`}
      >
        {/* Restrained Atmospheric Halo */}
        <div
          className={`absolute -inset-5 rounded-full blur-3xl transition-all duration-500 ${
            isIlluminated
              ? 'bg-gradient-to-tr from-[#38BDF8]/42 via-[#2563EB]/32 to-emerald-400/32 opacity-100'
              : isLightMode
                ? 'bg-gradient-to-tr from-sky-300/28 via-blue-300/22 to-slate-200/28'
                : 'bg-gradient-to-tr from-[#2563EB]/24 via-[#38BDF8]/16 to-slate-300/12'
          }`}
        />

        {/* Sculpted Obsidian & Brushed-Silver Core Sphere */}
        <div
          className={`absolute ${compact ? 'inset-4' : 'inset-11'} rounded-full transition-shadow duration-500 ${
            reduceMotion ? '' : 'ff-login-orb-core'
          }`}
          style={{
            ...animPausedStyle,
            background: isLightMode
              ? 'radial-gradient(circle at 30% 24%, rgba(255, 255, 255, 0.98) 0%, rgba(226, 232, 240, 0.88) 28%, rgba(56, 189, 248, 0.45) 60%, rgba(37, 99, 235, 0.65) 100%)'
              : 'radial-gradient(circle at 30% 24%, rgba(226, 232, 240, 0.86) 0%, rgba(103, 232, 249, 0.42) 22%, rgba(37, 99, 235, 0.46) 52%, rgba(15, 23, 42, 0.92) 78%, rgba(5, 7, 11, 0.98) 100%)',
            boxShadow: isIlluminated
              ? 'inset 0 0 32px rgba(103, 232, 249, 0.65), 0 0 72px 4px rgba(56, 189, 248, 0.48)'
              : isLightMode
                ? 'inset -12px -16px 32px rgba(15, 23, 42, 0.24), inset 10px 10px 24px rgba(255, 255, 255, 0.88), 0 18px 42px -16px rgba(37, 99, 235, 0.35)'
                : 'inset -18px -22px 44px rgba(5, 7, 11, 0.92), inset 10px 10px 24px rgba(226, 232, 240, 0.28), 0 24px 60px -14px rgba(2, 6, 16, 0.92), 0 0 44px -14px rgba(56, 189, 248, 0.32)',
          }}
        >
          {/* Precision Glass Specular Reflection */}
          <div
            className="absolute left-[14%] top-[10%] h-[32%] w-[44%] rounded-full blur-[4px] opacity-70"
            style={{
              background:
                'linear-gradient(135deg, rgba(255,255,255,0.88) 0%, rgba(186,230,253,0.22) 65%, transparent 100%)',
            }}
          />

          {/* Precision Faceted Identity Emblem Geometry */}
          <svg
            viewBox="0 0 120 120"
            className="absolute inset-0 h-full w-full opacity-85"
            fill="none"
          >
            <polygon
              points="60,14 96,42 86,86 60,106 34,86 24,42"
              stroke={
                isIlluminated
                  ? '#67E8F9'
                  : isLightMode
                    ? 'rgba(255,255,255,0.88)'
                    : 'rgba(226, 232, 240, 0.48)'
              }
              strokeWidth="1.15"
              fill={isIlluminated ? 'rgba(56, 189, 248, 0.14)' : 'rgba(37, 99, 235, 0.1)'}
            />
            <polygon
              points="60,28 82,48 75,76 60,90 45,76 38,48"
              stroke={isLightMode ? 'rgba(255,255,255,0.75)' : 'rgba(56, 189, 248, 0.42)'}
              strokeWidth="0.85"
              fill="none"
            />
            <g
              stroke={isLightMode ? 'rgba(255,255,255,0.7)' : 'rgba(148, 163, 184, 0.42)'}
              strokeWidth="0.8"
            >
              <line x1="60" y1="14" x2="60" y2="106" />
              <line x1="24" y1="42" x2="96" y2="42" />
              <line x1="34" y1="86" x2="96" y2="42" />
              <line x1="24" y1="42" x2="86" y2="86" />
            </g>

            {/* Precision Core Nodes */}
            {[
              [60, 28],
              [82, 48],
              [38, 48],
              [60, 60],
              [45, 76],
              [75, 76],
            ].map(([cx, cy], idx) => (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r={idx === 3 ? 2.6 : 1.75}
                fill={idx === 3 ? '#67E8F9' : idx % 2 === 0 ? '#E2E8F0' : '#38BDF8'}
              />
            ))}
          </svg>
        </div>

        {/* Orbital Ring 1 — Brushed Metallic Silver */}
        <div
          className={`absolute inset-1 rounded-full border ${
            isLightMode
              ? 'border-sky-500/35'
              : 'border-slate-200/26 shadow-[0_0_18px_rgba(226,232,240,0.12)]'
          } ${reduceMotion ? '' : 'ff-login-orb-ring-1'}`}
          style={{
            ...animPausedStyle,
            transform: reduceMotion ? 'rotateX(68deg) rotateY(18deg)' : undefined,
          }}
        >
          <span className="absolute -top-1 left-1/2 -translate-x-1/2 h-2 w-2 rounded-full bg-[#67E8F9] shadow-[0_0_12px_2px_rgba(56,189,248,0.75)]" />
        </div>

        {/* Orbital Ring 2 — Electric Blue / Soft Cyan */}
        {!compact && (
          <div
            className={`absolute inset-4 rounded-full border ${
              isLightMode
                ? 'border-blue-500/30'
                : 'border-[#38BDF8]/28 shadow-[0_0_18px_rgba(56,189,248,0.16)]'
            } ${reduceMotion ? '' : 'ff-login-orb-ring-2'}`}
            style={{
              ...animPausedStyle,
              transform: reduceMotion ? 'rotateX(74deg) rotateY(-28deg)' : undefined,
            }}
          >
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 h-2 w-2 rounded-full bg-[#E2E8F0] shadow-[0_0_10px_2px_rgba(226,232,240,0.65)]" />
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};
