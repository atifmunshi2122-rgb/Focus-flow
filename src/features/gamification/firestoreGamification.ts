import type { LeaderboardProfile } from '../../types/leaderboard.ts';
import { DEFAULT_TIMEZONE } from '../../lib/dateTime.ts';
import { getCurrentPeriodKeys, getEffectivePeriodMinutes } from '../../lib/leaderboardService.ts';
import { XP_REWARDS } from './reward-config.ts';
import type { GamificationLeaderboardCategory } from './types.ts';
import { calculateXPProgress } from './xp-calculator.ts';
import type { LeaderboardEntry } from '../../components/gamification/Leaderboard.tsx';

export {
  computeGamificationFromRealData,
  type ComputedGamificationData,
} from './realDataGamificationCore.ts';

export function computeLeaderboardEntriesFromProfiles(input: {
  profiles: LeaderboardProfile[];
  category: GamificationLeaderboardCategory;
  currentUid: string;
  currentUserXP?: number;
  timezone?: string;
  now?: Date;
}): LeaderboardEntry[] {
  const { profiles, category, currentUid, currentUserXP } = input;
  const tz = input.timezone || DEFAULT_TIMEZONE;
  const periodKeys = getCurrentPeriodKeys(tz, input.now || new Date());

  const mapped = profiles.map((p) => {
    const effectiveWeekMinutes = getEffectivePeriodMinutes(p, 'week', periodKeys);
    const effectiveMonthMinutes = getEffectivePeriodMinutes(p, 'month', periodKeys);
    const isCurrentWeek = p.weekKey === periodKeys.weekKey;
    const isCurrentMonth = p.monthKey === periodKeys.monthKey;

    let xp = 0;
    if (category === 'weekly') {
      xp = isCurrentWeek
        ? Math.round(effectiveWeekMinutes * 0.8) + (p.streakDays || 0) * 10
        : 0;
    } else if (category === 'monthly') {
      xp = isCurrentMonth
        ? Math.round(effectiveMonthMinutes * 0.8) + (p.streakDays || 0) * 10
        : 0;
    } else {
      xp =
        (p.totalSessionsCount || 0) * XP_REWARDS.focus_session +
        Math.round(effectiveMonthMinutes * 0.4) +
        (p.streakDays || 0) * 15;
    }
    if (p.uid === currentUid && typeof currentUserXP === 'number') {
      xp = Math.max(xp, currentUserXP);
    }
    const lvl = calculateXPProgress(xp).level;
    return {
      userId: p.uid,
      displayName: p.displayName || 'FocusFlow Scholar',
      level: lvl,
      totalXP: xp,
      streak: p.streakDays || 0,
      rank: 0,
    };
  });

  mapped.sort((a, b) => b.totalXP - a.totalXP);
  return mapped.map((entry, idx) => ({ ...entry, rank: idx + 1 }));
}
