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
 * Signature 3D Neural Crystal representing FocusFlow's intelligence, focus, and RPG progression.
 * Combines a faceted translucent crystal core, internal particle network, layered 3D orbital rings,
 * and an authentication-success illumination pulse using GPU-composited transforms.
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
  const orbX = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [18, -18] : [0, 0]);
  const orbY = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [14, -14] : [0, 0]);
  const orbRotateY = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [-11, 11] : [0, 0]);
  const orbRotateX = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [11, -11] : [0, 0]);

  const animPausedStyle: React.CSSProperties | undefined =
    reduceMotion || !isPageVisible ? { animationPlayState: 'paused' } : undefined;

  const sizeClass = compact
    ? 'h-32 w-32 sm:h-36 sm:w-36'
    : 'h-64 w-64 xl:h-[310px] xl:w-[310px]';

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, scale: 0.88 }}
      animate={{
        opacity: 1,
        scale: isIlluminated ? 1.06 : 1,
      }}
      transition={{ duration: isIlluminated ? 0.35 : 0.75, delay: isIlluminated ? 0 : 0.16, ease: [0.22, 1, 0.36, 1] }}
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
        {/* Outer Ambient Aura (intensifies briefly on auth success) */}
        <div
          className={`absolute -inset-6 rounded-full blur-3xl transition-all duration-500 ${
            isIlluminated
              ? 'bg-gradient-to-tr from-[#22D3EE]/55 via-[#8B5CF6]/50 to-emerald-400/40 opacity-100'
              : isLightMode
                ? 'bg-gradient-to-tr from-violet-400/30 via-blue-400/25 to-cyan-300/30'
                : 'bg-gradient-to-tr from-[#8B5CF6]/35 via-[#3B82F6]/28 to-[#22D3EE]/30'
          }`}
        />

        {/* Sculptural Translucent Neural Core Sphere */}
        <div
          className={`absolute ${compact ? 'inset-6' : 'inset-12'} rounded-full transition-shadow duration-500 ${
            reduceMotion ? '' : 'ff-login-orb-core'
          }`}
          style={{
            ...animPausedStyle,
            background: isLightMode
              ? 'radial-gradient(circle at 32% 26%, rgba(255, 255, 255, 0.95) 0%, rgba(196, 181, 253, 0.78) 28%, rgba(59, 130, 246, 0.55) 62%, rgba(79, 70, 229, 0.72) 100%)'
              : 'radial-gradient(circle at 32% 26%, rgba(196, 181, 253, 0.92) 0%, rgba(34, 211, 238, 0.52) 24%, rgba(59, 130, 246, 0.5) 50%, rgba(139, 92, 246, 0.42) 72%, rgba(8, 10, 18, 0.92) 100%)',
            boxShadow: isIlluminated
              ? 'inset 0 0 36px rgba(34, 211, 238, 0.75), 0 0 88px 8px rgba(34, 211, 238, 0.65)'
              : isLightMode
                ? 'inset -14px -18px 34px rgba(49, 46, 129, 0.35), inset 10px 10px 24px rgba(255, 255, 255, 0.75), 0 18px 46px -14px rgba(99, 102, 241, 0.45)'
                : 'inset -18px -22px 46px rgba(8, 10, 18, 0.88), inset 10px 10px 26px rgba(196, 181, 253, 0.38), 0 0 64px -10px rgba(139, 92, 246, 0.55)',
          }}
        >
          {/* Specular Glass Reflection */}
          <div
            className="absolute left-[14%] top-[11%] h-[34%] w-[46%] rounded-full blur-[5px] opacity-65"
            style={{
              background:
                'linear-gradient(135deg, rgba(255,255,255,0.85) 0%, rgba(34,211,238,0.22) 65%, transparent 100%)',
            }}
          />

          {/* Multi-Faceted Neural Crystal Geometry + Internal Particle Network */}
          <svg
            viewBox="0 0 120 120"
            className="absolute inset-0 h-full w-full opacity-80"
            fill="none"
          >
            {/* Outer Octahedral Crystal Facets */}
            <polygon
              points="60,12 96,42 86,88 60,108 34,88 24,42"
              stroke={isIlluminated ? '#22D3EE' : isLightMode ? 'rgba(255,255,255,0.82)' : 'rgba(196, 181, 253, 0.55)'}
              strokeWidth="1.15"
              fill={isIlluminated ? 'rgba(34, 211, 238, 0.16)' : 'rgba(139, 92, 246, 0.12)'}
            />
            {/* Inner Prismatic Facet Lines */}
            <g
              stroke={isLightMode ? 'rgba(255,255,255,0.72)' : 'rgba(34, 211, 238, 0.45)'}
              strokeWidth="0.85"
            >
              <line x1="60" y1="12" x2="60" y2="108" />
              <line x1="24" y1="42" x2="96" y2="42" />
              <line x1="34" y1="88" x2="96" y2="42" />
              <line x1="24" y1="42" x2="86" y2="88" />
            </g>

            {/* Neural Constellation Links */}
            <g
              stroke={isLightMode ? 'rgba(255,255,255,0.78)' : 'rgba(196, 181, 253, 0.72)'}
              strokeWidth="0.9"
            >
              <line x1="38" y1="44" x2="60" y2="30" />
              <line x1="60" y1="30" x2="84" y2="48" />
              <line x1="38" y1="44" x2="60" y2="60" />
              <line x1="60" y1="60" x2="84" y2="48" />
              <line x1="60" y1="60" x2="44" y2="82" />
              <line x1="60" y1="60" x2="76" y2="82" />
              <line x1="44" y1="82" x2="76" y2="82" />
            </g>
            {[
              [38, 44],
              [60, 30],
              [84, 48],
              [60, 60],
              [44, 82],
              [76, 82],
            ].map(([cx, cy], idx) => (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r={idx === 3 ? 2.8 : 2.0}
                fill={idx % 2 === 0 ? '#22D3EE' : '#C4B5FD'}
              />
            ))}
          </svg>
        </div>

        {/* Layered 3D Orbital Ring 1 (Cyan) */}
        <div
          className={`absolute inset-1 rounded-full border ${
            isLightMode
              ? 'border-cyan-500/35'
              : 'border-[#22D3EE]/35 shadow-[0_0_22px_rgba(34,211,238,0.2)]'
          } ${reduceMotion ? '' : 'ff-login-orb-ring-1'}`}
          style={{
            ...animPausedStyle,
            transform: reduceMotion ? 'rotateX(68deg) rotateY(18deg)' : undefined,
          }}
        >
          <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-[#22D3EE] shadow-[0_0_16px_4px_rgba(34,211,238,0.85)]" />
        </div>

        {/* Layered 3D Orbital Ring 2 (Electric Violet) */}
        {!compact && (
          <div
            className={`absolute inset-4 rounded-full border ${
              isLightMode
                ? 'border-violet-500/35'
                : 'border-[#8B5CF6]/35 shadow-[0_0_22px_rgba(139,92,246,0.22)]'
            } ${reduceMotion ? '' : 'ff-login-orb-ring-2'}`}
            style={{
              ...animPausedStyle,
              transform: reduceMotion ? 'rotateX(74deg) rotateY(-28deg)' : undefined,
            }}
          >
            <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-[#C4B5FD] shadow-[0_0_14px_3px_rgba(196,181,253,0.85)]" />
          </div>
        )}

        {/* Decorative Floating RPG XP Crystal Facet (desktop showcase only) */}
        {!compact && (
          <div
            className={`absolute -right-2 top-8 flex h-8 w-8 items-center justify-center rounded-xl border backdrop-blur-md ${
              isLightMode
                ? 'border-violet-300/60 bg-white/75 shadow-md'
                : 'border-[#C4B5FD]/30 bg-[#17102D]/75 shadow-[0_0_20px_-4px_rgba(139,92,246,0.6)]'
            } ${reduceMotion ? '' : 'ff-login-float-card'}`}
            style={
              {
                ...animPausedStyle,
                '--ff-float-dur': '6.2s',
                '--ff-float-delay': '0.5s',
              } as React.CSSProperties
            }
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
              <path
                d="M12 2L19 9L12 22L5 9L12 2Z"
                fill="url(#ff-xp-crystal-grad)"
                stroke="#C4B5FD"
                strokeWidth="1.2"
              />
              <defs>
                <linearGradient id="ff-xp-crystal-grad" x1="5" y1="2" x2="19" y2="22">
                  <stop stopColor="#22D3EE" />
                  <stop offset="0.55" stopColor="#8B5CF6" />
                  <stop offset="1" stopColor="#3B82F6" />
                </linearGradient>
              </defs>
            </svg>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};
