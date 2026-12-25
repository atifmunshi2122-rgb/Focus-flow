import React from 'react';
import { motion } from 'motion/react';
import { Calendar } from 'lucide-react';
import type { PublicMilestone } from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { PASSPORT_EASE } from './passportMotion.ts';

interface CinematicTimelineProps {
  items: PublicMilestone[];
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  heading: string;
  headingId: string;
  compact?: boolean;
}

/**
 * Chronological progression timeline with glowing vertical spine,
 * animated energy nodes, and truthful dates ("Date not recorded" when absent).
 */
export const CinematicTimeline: React.FC<CinematicTimelineProps> = ({
  items,
  world,
  reducedMotion,
  heading,
  headingId,
  compact = false,
}) => {
  if (!items || items.length === 0) return null;

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2
          id={headingId}
          className={`font-bold tracking-tight text-white ${
            compact ? 'text-xs uppercase tracking-[0.2em] text-slate-300' : 'text-lg sm:text-xl'
          }`}
        >
          {heading}
        </h2>
        <span className="font-mono text-[11px] text-slate-400">{items.length} recorded</span>
      </div>

      <ol className="relative space-y-3 pl-6">
        {/* Animated Glowing Connector Spine */}
        <motion.span
          aria-hidden="true"
          initial={reducedMotion ? false : { scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={reducedMotion ? { duration: 0.01 } : { duration: 0.75, ease: PASSPORT_EASE }}
          className="absolute bottom-2 left-2 top-2 w-[2px] origin-top rounded-full"
          style={{
            background: `linear-gradient(180deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent} 70%, transparent)`,
            boxShadow: `0 0 12px ${world.palette.primaryAccent}55`,
          }}
        />

        {items.map((milestone, index) => (
          <motion.li
            key={milestone.id}
            initial={reducedMotion ? false : { opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={
              reducedMotion
                ? { duration: 0.01 }
                : { duration: 0.36, delay: Math.min(index * 0.075, 0.45), ease: PASSPORT_EASE }
            }
            className={`relative rounded-2xl border backdrop-blur-xl ${compact ? 'p-3' : 'p-4'}`}
            style={{
              background: `linear-gradient(145deg, ${world.palette.surfaceElevated}, ${world.palette.surfaceGlass})`,
              borderColor: world.palette.borderSubtle,
            }}
          >
            {/* Node Indicator */}
            <span
              aria-hidden="true"
              className="absolute -left-[1.33rem] top-4 h-3 w-3 rounded-full ring-4"
              style={{
                backgroundColor: world.palette.primaryAccent,
                boxShadow: `0 0 12px ${world.palette.primaryAccent}`,
                ['--tw-ring-color' as string]: `${world.palette.voidBg}`,
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={`font-semibold text-white ${compact ? 'text-xs' : 'text-sm sm:text-base'}`}>
                {milestone.title}
              </p>
              <p className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-400">
                <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{milestone.occurredAtMonth || 'Date not recorded'}</span>
              </p>
            </div>
          </motion.li>
        ))}
      </ol>
    </section>
  );
};
