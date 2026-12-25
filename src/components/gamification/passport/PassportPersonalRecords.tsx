import React from 'react';
import { motion } from 'motion/react';
import { Award, Clock, Flame, Trophy } from 'lucide-react';
import type { AchievementPassportSnapshot } from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { PASSPORT_EASE } from './passportMotion.ts';

interface PassportPersonalRecordsProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
}

function categoryIcon(cat: string) {
  switch (cat) {
    case 'focus':
      return <Clock className="h-4 w-4" aria-hidden="true" />;
    case 'consistency':
      return <Flame className="h-4 w-4" aria-hidden="true" />;
    case 'academic':
      return <Award className="h-4 w-4" aria-hidden="true" />;
    default:
      return <Trophy className="h-4 w-4" aria-hidden="true" />;
  }
}

/**
 * Record chamber displaying verified Personal Best records ONLY.
 * Never fabricates or infers records from incomplete history.
 */
export const PassportPersonalRecords: React.FC<PassportPersonalRecordsProps> = ({
  snapshot,
  world,
  reducedMotion,
  compact = false,
}) => {
  const records = snapshot.personalRecords;
  if (!Array.isArray(records) || records.length === 0) {
    return null;
  }

  return (
    <motion.section
      initial={reducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0.01 } : { duration: 0.4, ease: PASSPORT_EASE }}
      aria-label="Personal Best Records"
      className={`rounded-3xl border border-white/12 bg-slate-900/50 backdrop-blur-xl ${
        compact ? 'p-4 space-y-3' : 'p-6 sm:p-7 space-y-5'
      }`}
    >
      <div>
        <p
          className="font-mono text-[10px] font-bold uppercase tracking-[0.22em]"
          style={{ color: world.palette.secondaryAccent }}
        >
          HALL OF RECORDS
        </p>
        <h2 className="mt-0.5 text-lg font-bold tracking-tight text-white">
          Personal Best Records
        </h2>
      </div>

      <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
        {records.map((rec, idx) => (
          <motion.div
            key={rec.id}
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              reducedMotion
                ? { duration: 0.01 }
                : { duration: 0.3, delay: Math.min(idx * 0.04, 0.2), ease: PASSPORT_EASE }
            }
            className="rounded-2xl border border-white/10 bg-black/25 p-4 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
              <span className="flex items-center gap-1.5 font-medium">
                <span style={{ color: world.palette.primaryAccent }}>
                  {categoryIcon(rec.category)}
                </span>
                {rec.label}
              </span>
              {rec.recordedAtMonth && (
                <span className="font-mono text-[10px] text-slate-500">
                  {rec.recordedAtMonth}
                </span>
              )}
            </div>
            <div className="text-xl font-black text-white">{rec.valueText}</div>
            {rec.description && (
              <p className="text-[11px] text-slate-400">{rec.description}</p>
            )}
          </motion.div>
        ))}
      </div>
    </motion.section>
  );
};
