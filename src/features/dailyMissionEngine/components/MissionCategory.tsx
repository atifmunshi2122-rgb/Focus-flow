import React from 'react';
import {
  MISSION_CATEGORY_META,
  type DailyMission,
  type MissionCategoryId,
} from '../types/mission.types.ts';
import { MissionCard } from './MissionCard.tsx';

export const MissionCategory: React.FC<{
  category: MissionCategoryId;
  missions: readonly DailyMission[];
  busyMissionId: string | null;
  recentlyCompletedId: string | null;
  reducedMotion?: boolean;
  onComplete: (mission: DailyMission) => void;
  onOpenDetails: (mission: DailyMission) => void;
  onStartFocus: (mission: DailyMission) => void;
  onOpenSource: (mission: DailyMission) => void;
  onDeleteConfigured?: (objectiveId: string) => void;
}> = ({
  category,
  missions,
  busyMissionId,
  recentlyCompletedId,
  reducedMotion,
  onComplete,
  onOpenDetails,
  onStartFocus,
  onOpenSource,
  onDeleteConfigured,
}) => {
  const meta = MISSION_CATEGORY_META[category];
  if (missions.length === 0) return null;

  return (
    <section className="space-y-2.5" aria-label={`${meta.label} missions`}>
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: meta.accentHex }}
            aria-hidden="true"
          />
          <h3 className="font-mono text-xs font-extrabold uppercase tracking-[0.18em] text-slate-100 truncate">
            {meta.label}
          </h3>
          <span className="font-mono text-[10px] text-slate-400 tabular-nums">
            ({missions.length})
          </span>
        </div>
        <span className="hidden sm:inline text-[11px] text-slate-500 truncate">
          {meta.description}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2">
        {missions.map((mission) => (
          <MissionCard
            key={mission.missionId}
            mission={mission}
            busy={busyMissionId === mission.missionId}
            justCompleted={recentlyCompletedId === mission.missionId}
            reducedMotion={reducedMotion}
            onComplete={onComplete}
            onOpenDetails={onOpenDetails}
            onStartFocus={onStartFocus}
            onOpenSource={onOpenSource}
            onDeleteConfigured={onDeleteConfigured}
          />
        ))}
      </div>
    </section>
  );
};
