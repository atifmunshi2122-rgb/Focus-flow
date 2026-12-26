import React from 'react';
import { Award, BookOpen, Clock, Flame, Sparkles, Swords, Target } from 'lucide-react';
import type { AchievementPassportSnapshot } from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { HolographicMetricCard } from './HolographicMetricCard.tsx';

interface PassportProgressionTelemetryProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
}

interface TelemetryItem {
  label: string;
  valueText: string;
  numericValue?: number;
  suffix?: string;
  sublabel?: string;
  icon: React.ReactNode;
}

export const PassportProgressionTelemetry: React.FC<PassportProgressionTelemetryProps> = ({
  snapshot,
  world,
  reducedMotion,
  compact = false,
}) => {
  const focusItems: TelemetryItem[] = [];
  if (snapshot.totalFocusSessions !== undefined) {
    focusItems.push({
      label: 'Verified Sessions',
      valueText: snapshot.totalFocusSessions.toLocaleString(),
      numericValue: snapshot.totalFocusSessions,
      sublabel: 'Completed work sessions',
      icon: <Target className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.totalFocusMinutes !== undefined) {
    focusItems.push({
      label: 'Total Focus Minutes',
      valueText: `${snapshot.totalFocusMinutes.toLocaleString()}m`,
      numericValue: snapshot.totalFocusMinutes,
      suffix: 'm',
      sublabel: `${(snapshot.totalFocusMinutes / 60).toFixed(1)} actual hours`,
      icon: <Clock className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.longestFocusSessionMinutes !== undefined) {
    focusItems.push({
      label: 'Longest Session',
      valueText: `${snapshot.longestFocusSessionMinutes.toLocaleString()}m`,
      numericValue: snapshot.longestFocusSessionMinutes,
      suffix: 'm',
      sublabel: 'Single verified session',
      icon: <Flame className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.bestDailyFocusMinutes !== undefined) {
    focusItems.push({
      label: 'Best Daily Focus',
      valueText: `${snapshot.bestDailyFocusMinutes.toLocaleString()}m`,
      numericValue: snapshot.bestDailyFocusMinutes,
      suffix: 'm',
      sublabel: 'Peak verified day',
      icon: <Clock className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.bestStreakDays !== undefined) {
    focusItems.push({
      label: 'Best Streak',
      valueText: `${snapshot.bestStreakDays.toLocaleString()}d`,
      numericValue: snapshot.bestStreakDays,
      suffix: 'd',
      sublabel: 'Longest recorded streak',
      icon: <Flame className="h-4 w-4" aria-hidden="true" />,
    });
  }

  const hunterItems: TelemetryItem[] = [];
  if (snapshot.completedQuestsCount !== undefined) {
    hunterItems.push({
      label: 'Quests Cleared',
      valueText: snapshot.completedQuestsCount.toLocaleString(),
      numericValue: snapshot.completedQuestsCount,
      sublabel: 'Total completed quests',
      icon: <Sparkles className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.todayVerifiedPomodoros !== undefined) {
    hunterItems.push({
      label: 'Today Verified Focus',
      valueText: snapshot.todayVerifiedPomodoros.toLocaleString(),
      numericValue: snapshot.todayVerifiedPomodoros,
      sublabel: 'Sessions completed today',
      icon: <Target className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.clearedDungeonsCount !== undefined) {
    hunterItems.push({
      label: 'Gates Cleared',
      valueText: snapshot.clearedDungeonsCount.toLocaleString(),
      numericValue: snapshot.clearedDungeonsCount,
      sublabel: 'Dungeon portals conquered',
      icon: <Swords className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.habitConsistencyPct !== undefined) {
    hunterItems.push({
      label: 'Habit Consistency',
      valueText: `${snapshot.habitConsistencyPct}%`,
      numericValue: snapshot.habitConsistencyPct,
      suffix: '%',
      sublabel: '30-day scheduled rate',
      icon: <Award className="h-4 w-4" aria-hidden="true" />,
    });
  }

  const academicItems: TelemetryItem[] = [];
  if (snapshot.academicLevel !== undefined) {
    academicItems.push({
      label: 'Hunter Academic Archive',
      valueText: `Lv.${snapshot.academicLevel}`,
      numericValue: snapshot.academicLevel,
      sublabel: 'Historical archive progression',
      icon: <BookOpen className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.completedStudyTopicsCount !== undefined) {
    academicItems.push({
      label: 'Completed Topics',
      valueText: snapshot.completedStudyTopicsCount.toLocaleString(),
      numericValue: snapshot.completedStudyTopicsCount,
      sublabel: 'Mastered syllabus topics',
      icon: <BookOpen className="h-4 w-4" aria-hidden="true" />,
    });
  }

  const allGroups = [
    { key: 'focus', title: 'Focus Telemetry', items: focusItems },
    { key: 'hunter', title: 'Hunter Progression', items: hunterItems },
    { key: 'academic', title: 'Academic Aggregate', items: academicItems },
  ].filter((g) => g.items.length > 0);

  if (allGroups.length === 0) return null;

  return (
    <section aria-label="Progression Telemetry" className="space-y-5">
      <div>
        <p
          className="font-mono text-[10px] font-bold uppercase tracking-[0.22em]"
          style={{ color: world.palette.primaryAccent }}
        >
          VERIFIED TELEMETRY
        </p>
        <h2 className="mt-0.5 text-lg font-bold tracking-tight text-white">
          Progression Showcase
        </h2>
      </div>

      <div className={compact ? 'space-y-4' : 'space-y-6'}>
        {allGroups.map((group) => (
          <div key={group.key} className="space-y-2.5">
            <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
              {group.title}
            </h3>
            <div
              className={`grid gap-3 ${
                compact ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
              }`}
            >
              {group.items.map((item, idx) => (
                <HolographicMetricCard
                  key={`${group.key}_${item.label}`}
                  label={item.label}
                  valueText={item.valueText}
                  numericValue={item.numericValue}
                  suffix={item.suffix}
                  sublabel={item.sublabel}
                  icon={item.icon}
                  world={world}
                  index={idx}
                  reducedMotion={reducedMotion}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
