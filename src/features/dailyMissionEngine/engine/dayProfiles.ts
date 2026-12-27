import type {
  DayProfileConfig,
  DayProfileId,
} from '../types/contextIntelligence.types.ts';

/**
 * Pure, user-selectable Day Profile presets.
 * Profile selection NEVER modifies or removes existing task deadlines.
 */
export const DEFAULT_DAY_PROFILES: Readonly<Record<DayProfileId, DayProfileConfig>> = {
  college_day: {
    id: 'college_day',
    label: 'School / College Day',
    description: 'Balanced evening study window with realistic focus limit.',
    availableMinutes: 180,
    preferredStudyStartHour: 16,
    preferredStudyEndHour: 22,
    maxWorkloadLimit: 10,
    breakMinutes: 10,
    workloadBufferPercent: 15,
    isRestProtected: false,
    enabledCategories: {
      tasks: true,
      study: true,
      hunter: true,
      habits: true,
      health: true,
      maintenance: false,
    },
  },
  holiday: {
    id: 'holiday',
    label: 'Holiday',
    description: 'Flexible full-day window with balanced recovery breaks.',
    availableMinutes: 300,
    preferredStudyStartHour: 9,
    preferredStudyEndHour: 21,
    maxWorkloadLimit: 14,
    breakMinutes: 15,
    workloadBufferPercent: 20,
    isRestProtected: false,
    enabledCategories: {
      tasks: true,
      study: true,
      hunter: true,
      habits: true,
      health: true,
      maintenance: true,
    },
  },
  weekend: {
    id: 'weekend',
    label: 'Weekend',
    description: 'Moderate pace ideal for weekly reviews, habits & upkeep.',
    availableMinutes: 240,
    preferredStudyStartHour: 10,
    preferredStudyEndHour: 20,
    maxWorkloadLimit: 12,
    breakMinutes: 15,
    workloadBufferPercent: 20,
    isRestProtected: false,
    enabledCategories: {
      tasks: true,
      study: true,
      hunter: true,
      habits: true,
      health: true,
      maintenance: true,
    },
  },
  exam_prep_day: {
    id: 'exam_prep_day',
    label: 'Exam Preparation Day',
    description: 'Deep academic focus with protected recovery breaks & zero maintenance clutter.',
    availableMinutes: 360,
    preferredStudyStartHour: 8,
    preferredStudyEndHour: 21,
    maxWorkloadLimit: 12,
    breakMinutes: 15,
    workloadBufferPercent: 15,
    isRestProtected: false,
    enabledCategories: {
      tasks: true,
      study: true,
      hunter: true,
      habits: true,
      health: true,
      maintenance: false,
    },
  },
  busy_day: {
    id: 'busy_day',
    label: 'Busy Day',
    description: 'Short high-impact window protecting critical deadlines only.',
    availableMinutes: 90,
    preferredStudyStartHour: 18,
    preferredStudyEndHour: 22,
    maxWorkloadLimit: 6,
    breakMinutes: 10,
    workloadBufferPercent: 10,
    isRestProtected: false,
    enabledCategories: {
      tasks: true,
      study: true,
      hunter: true,
      habits: true,
      health: false,
      maintenance: false,
    },
  },
  rest_day: {
    id: 'rest_day',
    label: 'Rest Day',
    description: 'Protected recovery day. No overdue guilt or forced task pushing.',
    availableMinutes: 45,
    preferredStudyStartHour: 10,
    preferredStudyEndHour: 18,
    maxWorkloadLimit: 4,
    breakMinutes: 20,
    workloadBufferPercent: 30,
    isRestProtected: true,
    enabledCategories: {
      tasks: true,
      study: false,
      hunter: false,
      habits: true,
      health: true,
      maintenance: false,
    },
  },
};

export const DAY_PROFILE_ORDER: readonly DayProfileId[] = [
  'college_day',
  'holiday',
  'weekend',
  'exam_prep_day',
  'busy_day',
  'rest_day',
];

export function resolveDayProfile(profileId: DayProfileId | undefined): DayProfileConfig {
  return DEFAULT_DAY_PROFILES[profileId ?? 'college_day'] ?? DEFAULT_DAY_PROFILES.college_day;
}
