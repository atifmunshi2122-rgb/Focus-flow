import type { MissionTemplate } from '../types/addendum.types.ts';
import type { UserObjectiveSchedule } from '../types/missionSource.types.ts';

/**
 * Pure Reusable Mission Template blueprints & validation helpers.
 *
 * Starter blueprints are NEVER automatically seeded as tasks or objectives;
 * users explicitly choose to create/save templates and explicitly apply them.
 */
export const STARTER_MISSION_TEMPLATES: ReadonlyArray<
  Omit<MissionTemplate, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
> = [
  {
    title: 'Morning Study Routine',
    description: 'Focused recall + core concept session before noon.',
    category: 'study',
    objectiveStructure: ['10m recall review', '45m theory block', '5m summary note'],
    schedule: 'weekdays',
    estimatedMinutes: 60,
    priority: 'P2',
    targetProgress: 60,
    progressUnit: 'min',
  },
  {
    title: 'Exam Preparation Block',
    description: 'Timed practice questions and error-log review.',
    category: 'study',
    objectiveStructure: ['15m formula check', '40m PYQ drill', '20m mistake analysis'],
    schedule: 'daily',
    estimatedMinutes: 75,
    priority: 'P2',
    targetProgress: 75,
    progressUnit: 'min',
  },
  {
    title: 'Workout Routine',
    description: 'Personal non-medical movement or exercise session.',
    category: 'health',
    objectiveStructure: ['5m warm-up', '20m main session', '5m cooldown'],
    schedule: 'daily',
    estimatedMinutes: 30,
    priority: 'P4',
    targetProgress: 30,
    progressUnit: 'min',
  },
  {
    title: 'Weekly Maintenance Routine',
    description: 'Desk reset, downloads cleanup, and file backup check.',
    category: 'maintenance',
    objectiveStructure: ['Clear desk', 'Tidy notes & tabs', 'Check backup status'],
    schedule: 'weekends',
    estimatedMinutes: 25,
    priority: 'P7',
  },
  {
    title: 'Project Review Routine',
    description: 'Review milestones, unblock tasks, and set next sprint.',
    category: 'tasks',
    objectiveStructure: ['Check open blockers', 'Verify deadlines', 'Pick next 3 priorities'],
    schedule: 'weekly',
    daysOfWeek: [5],
    estimatedMinutes: 30,
    priority: 'P5',
  },
  {
    title: 'Weekly Planning Routine',
    description: 'Map next week capacity, deadlines, and revision slots.',
    category: 'maintenance',
    objectiveStructure: ['Review past 7 days', 'Scan calendar conflicts', 'Confirm capacity'],
    schedule: 'weekly',
    daysOfWeek: [0],
    estimatedMinutes: 25,
    priority: 'P7',
  },
];

export function validateMissionTemplateInput(input: {
  title: string;
  estimatedMinutes?: number;
  targetProgress?: number;
  schedule: UserObjectiveSchedule;
}): { ok: boolean; error?: string } {
  const cleanTitle = input.title.trim();
  if (!cleanTitle) return { ok: false, error: 'Template title is required.' };
  if (cleanTitle.length > 120) return { ok: false, error: 'Template title is too long (max 120 chars).' };
  const mins = Number(input.estimatedMinutes ?? 20);
  if (!Number.isFinite(mins) || mins < 1 || mins > 480) {
    return { ok: false, error: 'Estimated minutes must be between 1 and 480.' };
  }
  if (input.targetProgress !== undefined) {
    const tp = Number(input.targetProgress);
    if (!Number.isFinite(tp) || tp < 1 || tp > 10_000) {
      return { ok: false, error: 'Target progress must be between 1 and 10,000.' };
    }
  }
  return { ok: true };
}

export function buildMissionTemplateRecord(
  userId: string,
  input: Omit<MissionTemplate, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  nowIso: string = new Date().toISOString()
): MissionTemplate {
  const check = validateMissionTemplateInput({
    title: input.title,
    estimatedMinutes: input.estimatedMinutes,
    targetProgress: input.targetProgress,
    schedule: input.schedule,
  });
  if (!check.ok) throw new Error(check.error);

  return {
    ...input,
    id: `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    userId,
    title: input.title.trim().slice(0, 120),
    description: (input.description || '').trim().slice(0, 240),
    objectiveStructure: input.objectiveStructure.map((s) => s.trim()).filter(Boolean).slice(0, 10),
    estimatedMinutes: Math.round(input.estimatedMinutes),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
