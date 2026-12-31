import React from 'react';
import { motion, useTransform, type MotionValue } from 'motion/react';
import { Timer, ShieldCheck, Zap, Layers } from 'lucide-react';

interface LoginFuturisticBackdropProps {
  mouseX: MotionValue<number>;
  mouseY: MotionValue<number>;
  enableParallax: boolean;
  reduceMotion: boolean;
  variant?: 'login' | 'ready';
}

interface ParticleConfig {
  id: number;
  left: string;
  top: string;
  size: number;
  color: string;
  dx: string;
  dy: string;
  dur: string;
  delay: string;
}

const PARTICLES: readonly ParticleConfig[] = [
  { id: 1, left: '12%', top: '18%', size: 3, color: 'bg-cyan-300/75', dx: '10px', dy: '-24px', dur: '7.5s', delay: '0s' },
  { id: 2, left: '22%', top: '74%', size: 2.5, color: 'bg-violet-400/75', dx: '-8px', dy: '-18px', dur: '9.2s', delay: '1.1s' },
  { id: 3, left: '34%', top: '26%', size: 2, color: 'bg-indigo-300/70', dx: '12px', dy: '-20px', dur: '8.4s', delay: '2.2s' },
  { id: 4, left: '46%', top: '12%', size: 3, color: 'bg-sky-300/70', dx: '-10px', dy: '-16px', dur: '10.1s', delay: '0.6s' },
  { id: 5, left: '68%', top: '16%', size: 3.5, color: 'bg-violet-300/80', dx: '9px', dy: '-26px', dur: '8.8s', delay: '1.7s' },
  { id: 6, left: '84%', top: '24%', size: 2.5, color: 'bg-cyan-300/80', dx: '-12px', dy: '-22px', dur: '7.9s', delay: '0.4s' },
  { id: 7, left: '78%', top: '68%', size: 3, color: 'bg-blue-400/75', dx: '8px', dy: '-20px', dur: '9.6s', delay: '2.8s' },
  { id: 8, left: '89%', top: '79%', size: 2, color: 'bg-violet-300/70', dx: '-9px', dy: '-18px', dur: '8.2s', delay: '1.4s' },
  { id: 9, left: '15%', top: '48%', size: 2, color: 'bg-sky-400/70', dx: '7px', dy: '-19px', dur: '10.5s', delay: '3.1s' },
  { id: 10, left: '61%', top: '86%', size: 2.5, color: 'bg-cyan-400/70', dx: '-8px', dy: '-24px', dur: '9.0s', delay: '0.9s' },
  { id: 11, left: '28%', top: '89%', size: 2, color: 'bg-indigo-400/65', dx: '11px', dy: '-16px', dur: '8.7s', delay: '2.0s' },
  { id: 12, left: '92%', top: '46%', size: 2.5, color: 'bg-violet-400/70', dx: '-11px', dy: '-21px', dur: '9.8s', delay: '1.6s' },
];

export const LoginFuturisticBackdrop: React.FC<LoginFuturisticBackdropProps> = ({
  mouseX,
  mouseY,
  enableParallax,
  reduceMotion,
  variant = 'login',
}) => {
  // Multi-depth mouse-responsive parallax transforms (zero React re-renders)
  const bgShiftX = useTransform(mouseX, [-0.5, 0.5], enableParallax ? [-18, 18] : [0, 0]);
  const bgShiftY = useTransform(mouseY, [-0.5, 0.5], enableParallax ? [-14, 14] : [0, 0]);

  const orbShiftX = useTransform(mouseX, [-0.5, 0.5], enableParallax ? [28, -28] : [0, 0]);
  const orbShiftY = useTransform(mouseY, [-0.5, 0.5], enableParallax ? [22, -22] : [0, 0]);

  const badgeNearX = useTransform(mouseX, [-0.5, 0.5], enableParallax ? [-22, 22] : [0, 0]);
  const badgeNearY = useTransform(mouseY, [-0.5, 0.5], enableParallax ? [-16, 16] : [0, 0]);

  const badgeFarX = useTransform(mouseX, [-0.5, 0.5], enableParallax ? [16, -16] : [0, 0]);
  const badgeFarY = useTransform(mouseY, [-0.5, 0.5], enableParallax ? [12, -12] : [0, 0]);

  const isReady = variant === 'ready';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden select-none"
      style={{
        background:
          'radial-gradient(120% 85% at 50% 0%, #151036 0%, #090c22 45%, #040612 100%)',
      }}
    >
      {/* Ambient Gradient Lighting Blobs */}
      <motion.div
        style={{ x: bgShiftX, y: bgShiftY }}
        className="absolute inset-0 will-change-transform"
      >
        <div
          className={`absolute -top-36 left-1/2 -translate-x-1/2 h-[420px] w-[760px] rounded-full blur-[120px] ${
            isReady
              ? 'bg-gradient-to-r from-emerald-500/20 via-cyan-500/18 to-indigo-500/20'
              : 'bg-gradient-to-r from-violet-600/24 via-indigo-500/22 to-cyan-500/16'
          }`}
        />
        <div
          className={`absolute -bottom-44 -left-24 h-[380px] w-[520px] rounded-full blur-[110px] ${
            isReady ? 'bg-teal-500/15' : 'bg-blue-600/18'
          }`}
        />
        <div
          className={`absolute top-1/3 -right-24 h-[360px] w-[480px] rounded-full blur-[115px] ${
            isReady ? 'bg-indigo-600/18' : 'bg-purple-600/20'
          }`}
        />
      </motion.div>

      {/* Subtle Perspective Cyber Grid Horizon (desktop/tablet) */}
      <div
        className="hidden sm:block absolute inset-x-0 bottom-0 h-[44vh] opacity-[0.14]"
        style={{
          perspective: '520px',
          maskImage: 'linear-gradient(to top, rgba(0,0,0,0.85) 0%, transparent 92%)',
          WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.85) 0%, transparent 92%)',
        }}
      >
        <div
          className="h-full w-full origin-bottom"
          style={{
            transform: 'rotateX(68deg) scale(1.4)',
            backgroundImage:
              'linear-gradient(rgba(99, 102, 241, 0.32) 1px, transparent 1px), linear-gradient(90deg, rgba(34, 211, 238, 0.25) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
      </div>

      {/* Subtle Radial Dot Matrix */}
      <div
        className="absolute inset-0 opacity-[0.04]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(196, 181, 253, 0.85) 1px, transparent 0)',
          backgroundSize: '30px 30px',
        }}
      />

      {/* Animated 3D Abstract Orb (lightweight CSS 3D transforms; simplified on small mobile) */}
      <motion.div
        style={{ x: orbShiftX, y: orbShiftY, perspective: '1000px' }}
        className="absolute left-1/2 top-[14%] sm:top-[18%] lg:left-[62%] lg:top-[22%] -translate-x-1/2 -translate-y-1/2 will-change-transform"
      >
        <div
          className="relative h-52 w-52 sm:h-72 sm:w-72 lg:h-[360px] lg:w-[360px]"
          style={{ transformStyle: 'preserve-3d' }}
        >
          {/* Outer Luminous Halo */}
          <div
            className={`absolute inset-4 rounded-full blur-3xl opacity-55 ${
              isReady
                ? 'bg-gradient-to-tr from-emerald-500/40 via-cyan-400/35 to-indigo-500/35'
                : 'bg-gradient-to-tr from-violet-600/45 via-blue-500/35 to-cyan-400/35'
            }`}
          />

          {/* Sculptural Iridescent 3D Sphere Core */}
          <div
            className={`absolute inset-12 sm:inset-16 rounded-full ${
              reduceMotion ? '' : 'ff-login-orb-core'
            }`}
            style={{
              background: isReady
                ? 'radial-gradient(circle at 32% 28%, rgba(167, 243, 208, 0.9) 0%, rgba(34, 211, 238, 0.55) 28%, rgba(79, 70, 229, 0.45) 64%, rgba(9, 12, 34, 0.9) 100%)'
                : 'radial-gradient(circle at 32% 28%, rgba(165, 243, 252, 0.88) 0%, rgba(99, 102, 241, 0.62) 30%, rgba(124, 58, 237, 0.48) 62%, rgba(9, 12, 34, 0.92) 100%)',
              boxShadow: isReady
                ? 'inset -18px -22px 44px rgba(4, 6, 18, 0.85), inset 10px 10px 26px rgba(167, 243, 208, 0.35), 0 0 60px -10px rgba(34, 211, 238, 0.45)'
                : 'inset -18px -22px 44px rgba(4, 6, 18, 0.85), inset 10px 10px 26px rgba(165, 243, 252, 0.35), 0 0 70px -12px rgba(124, 58, 237, 0.5)',
            }}
          >
            {/* Specular Crescent Highlight */}
            <div
              className="absolute left-[14%] top-[12%] h-[34%] w-[46%] rounded-full blur-[6px] opacity-60"
              style={{
                background:
                  'linear-gradient(135deg, rgba(255,255,255,0.75) 0%, rgba(165,243,252,0.18) 65%, transparent 100%)',
              }}
            />
          </div>

          {/* 3D Tilted Orbital Ring 1 (hidden on very small mobile to keep GPU light) */}
          <div
            className={`hidden sm:block absolute inset-2 rounded-full border border-cyan-300/30 shadow-[0_0_24px_rgba(34,211,238,0.2)] ${
              reduceMotion ? '' : 'ff-login-orb-ring-1'
            }`}
            style={{
              transform: reduceMotion ? 'rotateX(68deg) rotateY(18deg)' : undefined,
            }}
          >
            <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-cyan-300 shadow-[0_0_16px_4px_rgba(34,211,238,0.85)]" />
          </div>

          {/* 3D Tilted Orbital Ring 2 */}
          <div
            className={`hidden sm:block absolute inset-6 rounded-full border border-violet-400/30 shadow-[0_0_24px_rgba(139,92,246,0.2)] ${
              reduceMotion ? '' : 'ff-login-orb-ring-2'
            }`}
            style={{
              transform: reduceMotion ? 'rotateX(74deg) rotateY(-28deg)' : undefined,
            }}
          >
            <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-violet-300 shadow-[0_0_14px_3px_rgba(167,139,250,0.85)]" />
          </div>
        </div>
      </motion.div>

      {/* Subtle Floating Particles (desktop & tablet only) */}
      <div className="hidden sm:block absolute inset-0 overflow-hidden">
        {PARTICLES.map((p) => (
          <span
            key={p.id}
            className={`absolute rounded-full ${p.color} ${
              reduceMotion ? 'opacity-30' : 'ff-login-particle'
            }`}
            style={
              {
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                boxShadow: '0 0 10px currentColor',
                '--ff-p-dx': p.dx,
                '--ff-p-dy': p.dy,
                '--ff-p-dur': p.dur,
                '--ff-p-delay': p.delay,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      {/* Floating Productivity-Themed Decorative Elements (desktop lg+ only, framed cleanly outside the central auth card) */}
      <div className="hidden lg:block absolute inset-0">
        {/* Top-Left: Deep Focus Pill */}
        <motion.div
          style={{ x: badgeNearX, y: badgeNearY }}
          initial={reduceMotion ? false : { opacity: 0, x: -24, y: 12 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          transition={{ duration: 0.7, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="absolute left-[6%] xl:left-[10%] top-[20%]"
        >
          <div
            className={`flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0d1129]/65 px-4 py-3 backdrop-blur-xl shadow-[0_16px_40px_-14px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)] ${
              reduceMotion ? '' : 'ff-login-float-card'
            }`}
            style={{ '--ff-float-dur': '7.4s', '--ff-float-delay': '0s' } as React.CSSProperties}
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 ring-1 ring-cyan-400/30 text-cyan-300">
              <Timer className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <span>Deep Focus</span>
                <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
              </div>
              <div className="font-mono text-[11px] text-slate-400">25:00 • Flow State</div>
            </div>
          </div>
        </motion.div>

        {/* Bottom-Left: FocusFlow Sync Pill */}
        <motion.div
          style={{ x: badgeFarX, y: badgeFarY }}
          initial={reduceMotion ? false : { opacity: 0, x: -20, y: 20 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          transition={{ duration: 0.75, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="absolute left-[7%] xl:left-[12%] bottom-[19%]"
        >
          <div
            className={`flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0d1129]/65 px-4 py-3 backdrop-blur-xl shadow-[0_16px_40px_-14px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)] ${
              reduceMotion ? '' : 'ff-login-float-card'
            }`}
            style={{ '--ff-float-dur': '8.2s', '--ff-float-delay': '1.2s' } as React.CSSProperties}
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 ring-1 ring-violet-400/30 text-violet-300">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-white">FocusFlow ID</div>
              <div className="text-[11px] text-slate-400">Instant Cloud Sync</div>
            </div>
          </div>
        </motion.div>

        {/* Top-Right: Peak Momentum Pill */}
        <motion.div
          style={{ x: badgeFarX, y: badgeFarY }}
          initial={reduceMotion ? false : { opacity: 0, x: 24, y: -12 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          transition={{ duration: 0.7, delay: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="absolute right-[6%] xl:right-[10%] top-[22%]"
        >
          <div
            className={`flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0d1129]/65 px-4 py-3 backdrop-blur-xl shadow-[0_16px_40px_-14px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)] ${
              reduceMotion ? '' : 'ff-login-float-card'
            }`}
            style={{ '--ff-float-dur': '7.8s', '--ff-float-delay': '0.7s' } as React.CSSProperties}
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/15 ring-1 ring-blue-400/30 text-blue-300">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-white">Daily Momentum</div>
              <div className="text-[11px] text-slate-400">Habits • XP • Quests</div>
            </div>
          </div>
        </motion.div>

        {/* Bottom-Right: Unified Workspace Pill */}
        <motion.div
          style={{ x: badgeNearX, y: badgeNearY }}
          initial={reduceMotion ? false : { opacity: 0, x: 20, y: 18 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          transition={{ duration: 0.75, delay: 0.42, ease: [0.22, 1, 0.36, 1] }}
          className="absolute right-[7%] xl:right-[12%] bottom-[20%]"
        >
          <div
            className={`flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0d1129]/65 px-4 py-3 backdrop-blur-xl shadow-[0_16px_40px_-14px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)] ${
              reduceMotion ? '' : 'ff-login-float-card'
            }`}
            style={{ '--ff-float-dur': '8.6s', '--ff-float-delay': '1.9s' } as React.CSSProperties}
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 ring-1 ring-indigo-400/30 text-indigo-300">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-white">Unified OS</div>
              <div className="text-[11px] text-slate-400">Focus • Study • Finance</div>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
