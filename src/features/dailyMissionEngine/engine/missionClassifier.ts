import {
  LIFE_OS_SECTOR_META,
  LIFE_OS_SECTOR_ORDER,
  resolveMissionSector,
  type DailyMission,
  type MissionCategoryId,
  type MissionFilterMode,
  type MissionSectorId,
} from '../types/mission.types.ts';
import type { SectorProgressSummary } from '../types/scheduling.types.ts';

/**
 * Pure classification & filtering utilities for the Full Mission Board and compact popup.
 */
export function filterMissions(
  missions: readonly DailyMission[],
  options: {
    mode?: MissionFilterMode;
    category?: MissionCategoryId | 'all';
    sector?: MissionSectorId | 'all';
    search?: string;
    todayStr?: string;
  } = {}
): DailyMission[] {
  const mode = options.mode ?? 'all';
  const category = options.category ?? 'all';
  const sector = options.sector ?? 'all';
  const q = (options.search || '').trim().toLowerCase();
  const todayStr = options.todayStr;

  return missions.filter((m) => {
    if (category !== 'all' && m.category !== category) return false;
    if (sector !== 'all' && (m.sector ?? resolveMissionSector(m.category)) !== sector) return false;
    if (mode === 'pending' && m.status === 'completed') return false;
    if (mode === 'completed' && m.status !== 'completed') return false;
    if (mode === 'overdue' && !(m.isOverdue && m.status !== 'completed')) return false;
    if (mode === 'today' && !m.isDueToday && !(todayStr && m.scheduledDate === todayStr)) return false;
    if (mode === 'upcoming' && !(todayStr && m.scheduledDate && m.scheduledDate > todayStr)) return false;

    if (q) {
      const hay = `${m.title} ${m.description} ${(m.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function groupMissionsByCategory(
  missions: readonly DailyMission[]
): Record<MissionCategoryId, DailyMission[]> {
  const grouped: Record<MissionCategoryId, DailyMission[]> = {
    tasks: [],
    study: [],
    hunter: [],
    habits: [],
    health: [],
    maintenance: [],
  };
  for (const m of missions) {
    grouped[m.category].push(m);
  }
  return grouped;
}

export function groupMissionsBySector(
  missions: readonly DailyMission[]
): Record<MissionSectorId, DailyMission[]> {
  const grouped: Record<MissionSectorId, DailyMission[]> = {
    tasks: [],
    study: [],
    life_os: [],
  };
  for (const m of missions) {
    const sector = m.sector ?? resolveMissionSector(m.category);
    grouped[sector].push(m);
  }
  return grouped;
}

export function computeSectorProgressSummaries(
  missions: readonly DailyMission[]
): SectorProgressSummary[] {
  const grouped = groupMissionsBySector(missions);
  return LIFE_OS_SECTOR_ORDER.map((sector) => {
    const items = grouped[sector];
    const total = items.length;
    const completed = items.filter((m) => m.status === 'completed').length;
    const overdue = items.filter((m) => m.status !== 'completed' && m.isOverdue).length;
    const pending = Math.max(0, total - completed);
    const estimatedMinutesRemaining = items
      .filter((m) => m.status !== 'completed')
      .reduce((acc, m) => acc + (m.estimatedMinutes && m.estimatedMinutes > 0 ? m.estimatedMinutes : 0), 0);

    return {
      sector,
      label: LIFE_OS_SECTOR_META[sector].label,
      total,
      completed,
      pending,
      overdue,
      percent: total > 0 ? Math.round((completed / total) * 100) : 0,
      estimatedMinutesRemaining,
    };
  });
}

export function classifyCriticalDirectives(
  sortedMissions: readonly DailyMission[],
  limit = 3
): DailyMission[] {
  const safeLimit = Math.max(1, Math.min(limit, 3));
  return sortedMissions
    .filter((m) => m.status !== 'completed' && m.dependencyStatus !== 'locked')
    .slice(0, safeLimit);
}
