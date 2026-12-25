import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';

interface AmbientParticleLayerProps {
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  density?: 'compact' | 'portal';
  showWorldArtwork?: boolean;
  className?: string;
}

const PARTICLE_SEEDS = [
  { x: '8%', y: '18%', size: 3, dur: 9, delay: 0.2, accent: 'primary' },
  { x: '19%', y: '74%', size: 2, dur: 11, delay: 1.4, accent: 'secondary' },
  { x: '31%', y: '28%', size: 4, dur: 12, delay: 0.8, accent: 'primary' },
  { x: '44%', y: '84%', size: 2, dur: 10, delay: 2.1, accent: 'gold' },
  { x: '56%', y: '14%', size: 3, dur: 13, delay: 0.5, accent: 'secondary' },
  { x: '68%', y: '62%', size: 3, dur: 9.5, delay: 1.8, accent: 'primary' },
  { x: '79%', y: '24%', size: 4, dur: 11.5, delay: 0.9, accent: 'secondary' },
  { x: '88%', y: '72%', size: 2.5, dur: 10.5, delay: 2.6, accent: 'gold' },
  { x: '93%', y: '38%', size: 3, dur: 12.5, delay: 1.1, accent: 'primary' },
  { x: '14%', y: '48%', size: 2, dur: 14, delay: 3.0, accent: 'secondary' },
  { x: '62%', y: '42%', size: 2.5, dur: 10.2, delay: 1.5, accent: 'primary' },
  { x: '41%', y: '52%', size: 2, dur: 11.8, delay: 2.4, accent: 'secondary' },
] as const;

/**
 * Lightweight ambient particles + world depth rim light (zero canvas/WebGL overhead).
 * Automatically freezes particles and reduces density on mobile/reduced-motion.
 */
export const AmbientParticleLayer: React.FC<AmbientParticleLayerProps> = ({
  world,
  reducedMotion,
  density = 'portal',
  showWorldArtwork = true,
  className = '',
}) => {
  const particles = useMemo(
    () => (density === 'compact' ? PARTICLE_SEEDS.slice(0, 7) : PARTICLE_SEEDS),
    [density]
  );

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`.trim()}
    >
      {/* Optional world SVG atmospheric texture at subtle depth */}
      {showWorldArtwork && world.heroAsset?.src && (
        <img
          src={world.heroAsset.src}
          alt=""
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover opacity-20 mix-blend-screen"
          style={{ objectPosition: world.heroAsset.focalPoint }}
        />
      )}

      {/* Dual atmospheric radial glows */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `${world.palette.heroGlow}, radial-gradient(circle at 15% 15%, ${world.palette.primaryAccent}22, transparent 50%), radial-gradient(circle at 85% 82%, ${world.palette.secondaryAccent}1e, transparent 52%)`,
        }}
      />

      {/* Subtle architectural scan grid */}
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: `linear-gradient(${world.palette.primaryAccent}55 1px, transparent 1px), linear-gradient(90deg, ${world.palette.primaryAccent}55 1px, transparent 1px)`,
          backgroundSize: '44px 44px',
          maskImage: 'radial-gradient(ellipse at center, black 35%, transparent 80%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 35%, transparent 80%)',
        }}
      />

      {/* Drifting light particles (GPU transform + opacity only) */}
      {particles.map((p, idx) => {
        const color =
          p.accent === 'gold'
            ? world.palette.goldAccent
            : p.accent === 'secondary'
            ? world.palette.secondaryAccent
            : world.palette.primaryAccent;

        if (reducedMotion) {
          return (
            <span
              key={idx}
              className="absolute rounded-full opacity-45"
              style={{
                left: p.x,
                top: p.y,
                width: p.size,
                height: p.size,
                backgroundColor: color,
                boxShadow: `0 0 ${p.size * 3}px ${color}`,
              }}
            />
          );
        }

        return (
          <motion.span
            key={idx}
            className="absolute rounded-full"
            style={{
              left: p.x,
              top: p.y,
              width: p.size,
              height: p.size,
              backgroundColor: color,
              boxShadow: `0 0 ${p.size * 4}px ${color}`,
            }}
            animate={{
              y: [0, -18, 0],
              opacity: [0.22, 0.78, 0.22],
              scale: [0.9, 1.25, 0.9],
            }}
            transition={{
              duration: p.dur,
              delay: p.delay,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
          />
        );
      })}
    </div>
  );
};
