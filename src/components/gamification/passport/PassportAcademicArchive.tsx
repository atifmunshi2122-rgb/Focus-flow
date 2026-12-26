import React from 'react';
import { BookOpen, GraduationCap, RefreshCw, Target } from 'lucide-react';
import type { AchievementPassportSnapshot } from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';

interface PassportAcademicArchiveProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  compact?: boolean;
}

/**
 * Academic Achievement Archive displaying owner-approved aggregate study data ONLY.
 * Clearly separates Hunter Academic XP/Level from Study RPG Academic Level.
 * Never exposes private study notes, mistakes, journals, or raw sessions.
 */
export const PassportAcademicArchive: React.FC<PassportAcademicArchiveProps> = ({
  snapshot,
  world,
  compact = false,
}) => {
  const hasAny =
    snapshot.academicLevel !== undefined ||
    snapshot.academicXp !== undefined ||
    snapshot.studyRpgLevel !== undefined ||
    snapshot.studyRpgXp !== undefined ||
    snapshot.completedStudyTopicsCount !== undefined ||
    snapshot.completedRevisionsCount !== undefined ||
    snapshot.completedGoalsCount !== undefined ||
    snapshot.verifiedStudySessionsCount !== undefined ||
    (Array.isArray(snapshot.academicMilestones) && snapshot.academicMilestones.length > 0);

  if (!hasAny) return null;

  const milestones = snapshot.academicMilestones ?? [];

  return (
    <section
      aria-label="Academic Achievement Archive"
      className={`rounded-3xl border border-sky-400/20 bg-slate-900/55 backdrop-blur-xl ${
        compact ? 'p-4 space-y-3' : 'p-6 sm:p-7 space-y-5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-sky-300">
            ACADEMIC ARCHIVE
          </p>
          <h2 className="mt-0.5 flex items-center gap-2 text-lg font-bold tracking-tight text-white">
            <GraduationCap className="h-5 w-5 text-sky-300" aria-hidden="true" />
            Study & Academic Progression
          </h2>
        </div>
        <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2.5 py-0.5 font-mono text-[10px] text-sky-200">
          Aggregated · No private notes
        </span>
      </div>

      {/* Clearly separated progression tiles */}
      <div className={`grid gap-3 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'}`}>
        {snapshot.academicLevel !== undefined && (
          <div className="rounded-2xl border border-sky-400/20 bg-sky-500/5 p-3.5">
            <div className="text-[11px] text-sky-300">Hunter Academic Archive</div>
            <div className="mt-1 text-xl font-black text-white">Lv.{snapshot.academicLevel}</div>
            {snapshot.academicXp !== undefined && (
              <div className="text-[10px] font-mono text-slate-400">
                {snapshot.academicXp.toLocaleString()} legacy AXP
              </div>
            )}
          </div>
        )}
        {snapshot.studyRpgLevel !== undefined && (
          <div className="rounded-2xl border border-indigo-400/20 bg-indigo-500/5 p-3.5">
            <div className="text-[11px] text-indigo-300">Study RPG Lv.</div>
            <div className="mt-1 text-xl font-black text-white">Lv.{snapshot.studyRpgLevel}</div>
            <div className="text-[10px] font-mono text-slate-400">
              {snapshot.studyRpgXp !== undefined
                ? `${snapshot.studyRpgXp.toLocaleString()} Study RPG XP`
                : 'Separate Study RPG source'}
            </div>
          </div>
        )}
        {snapshot.completedStudyTopicsCount !== undefined && (
          <div className="rounded-2xl border border-white/10 bg-black/25 p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-slate-400">
              <BookOpen className="h-3.5 w-3.5" style={{ color: world.palette.primaryAccent }} />
              Topics Mastered
            </div>
            <div className="mt-1 text-xl font-black text-white">
              {snapshot.completedStudyTopicsCount.toLocaleString()}
            </div>
          </div>
        )}
        {snapshot.completedRevisionsCount !== undefined && (
          <div className="rounded-2xl border border-white/10 bg-black/25 p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-slate-400">
              <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
              Revisions
            </div>
            <div className="mt-1 text-xl font-black text-white">
              {snapshot.completedRevisionsCount.toLocaleString()}
            </div>
          </div>
        )}
        {snapshot.completedGoalsCount !== undefined && (
          <div className="rounded-2xl border border-white/10 bg-black/25 p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-slate-400">
              <Target className="h-3.5 w-3.5 text-amber-400" />
              Study Goals
            </div>
            <div className="mt-1 text-xl font-black text-white">
              {snapshot.completedGoalsCount.toLocaleString()}
            </div>
          </div>
        )}
        {snapshot.verifiedStudySessionsCount !== undefined && (
          <div className="rounded-2xl border border-white/10 bg-black/25 p-3.5">
            <div className="text-[11px] text-slate-400">Study Sessions</div>
            <div className="mt-1 text-xl font-black text-white">
              {snapshot.verifiedStudySessionsCount.toLocaleString()}
            </div>
          </div>
        )}
      </div>

      {milestones.length > 0 && (
        <div className="border-t border-white/10 pt-4 space-y-2">
          <h3 className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
            Verified Academic Milestones ({milestones.length})
          </h3>
          <div className={`grid gap-2 ${compact ? 'grid-cols-1' : 'sm:grid-cols-2'}`}>
            {milestones.slice(0, 6).map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs"
              >
                <span className="truncate font-medium text-slate-200">{m.title}</span>
                <span className="shrink-0 font-mono text-[10px] text-slate-400">
                  {m.occurredAtMonth || 'Date not recorded'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
