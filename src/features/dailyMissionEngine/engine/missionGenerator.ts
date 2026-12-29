import type { FocusSession, TimeBlock } from '../../../types/index.ts';
import type { GoogleCalendarEntry } from '../../../types/calendar.ts';
import type { MissionSourceSnapshot } from '../types/missionSource.types.ts';
import type {
  DailyMission,
  DailyMissionBoardSnapshot,
  DailyMissionScheduleConfig,
} from '../types/mission.types.ts';
import type {
  CalendarInteroperabilityStatus,
  DailyLifecycleSnapshot,
  MissionUserOverride,
  SmartCarryForwardPlan,
} from '../types/addendum.types.ts';
import type {
  ContextIntelligencePreferences,
  DayProfileConfig,
  EnergyAdaptationSummary,
  ExamModeReport,
  RestProtectionSummary,
  RolloutFlags,
  ShadowDiscrepancyReport,
} from '../types/contextIntelligence.types.ts';
import type {
  DailySchedulePlan,
  LifeOSPreferences,
  MissedMissionRecoveryItem,
  SectorProgressSummary,
  WorkloadBalanceReport,
} from '../types/scheduling.types.ts';
import { collectAllDailyMissions } from './missionCollector.ts';
import { deduplicateMissions } from './missionDeduplicator.ts';
import { resolveMissionDependencies } from './dependencyResolver.ts';
import { prioritizeAndSortMissions } from './missionPriority.ts';
import { applyMissionUserOverrides } from './userOverrides.ts';
import { classifyCriticalDirectives, computeSectorProgressSummaries } from './missionClassifier.ts';
import { applyDailyWorkloadLimit, scheduleMissionsIntoTimeBlocks } from './missionScheduler.ts';
import { computeDailyProgressSummary } from './missionProgress.ts';
import { balanceDailyWorkload } from './workloadBalancer.ts';
import { buildMissedMissionRecoveryPlan } from './missionRecovery.ts';
import {
  normalizeGoogleCalendarEventsForDate,
  toReadOnlyTimeBlockSlots,
} from './calendarInterop.ts';
import { buildSmartCarryForwardPlan } from './smartCarryForward.ts';
import { buildDailyLifecycleSnapshot } from './dailyLifecycleEngine.ts';
import { evaluateExamMode, findMatchingActiveExam } from './examMode.ts';
import { resolveDayProfile } from './dayProfiles.ts';
import { evaluateEnergyAndRestProtection, sortMissionsForEnergyLevel } from './energyAndRest.ts';
import { buildMissionExplainability } from './missionExplainability.ts';
import { compareShadowBoardWithSources, SAFE_SHADOW_DEFAULTS } from './rolloutControl.ts';
import { deriveMissionLifecycleState, isHistoricalMission } from './missionStateMachine.ts';
import {
  buildMissionGenerationDiagnostics,
  type MissionGenerationDiagnostic,
} from './generationHistory.ts';

export interface LifeOSMissionBoardSnapshot extends DailyMissionBoardSnapshot {
  sectorProgress: SectorProgressSummary[];
  workloadBalance: WorkloadBalanceReport;
  schedulePlan: DailySchedulePlan;
  recoveryItems: MissedMissionRecoveryItem[];
  suppressedMissions: DailyMission[];
  calendarStatus: CalendarInteroperabilityStatus;
  carryForwardPlan: SmartCarryForwardPlan;
  lifecycle: DailyLifecycleSnapshot;
  examMode: ExamModeReport;
  dayProfile: DayProfileConfig;
  energyAdaptation: EnergyAdaptationSummary;
  restProtection: RestProtectionSummary;
  rolloutFlags: RolloutFlags;
  shadowDiagnostics: ShadowDiscrepancyReport;
  generationDiagnostics: MissionGenerationDiagnostic[];
}

export interface GenerateBoardOptions {
  config?: Partial<DailyMissionScheduleConfig>;
  preferences?: Partial<LifeOSPreferences>;
  contextPrefs?: Partial<ContextIntelligencePreferences>;
  rolloutFlags?: RolloutFlags;
  existingTimeBlocks?: readonly TimeBlock[];
  googleCalendarEvents?: readonly GoogleCalendarEntry[];
  googleCalendarConnected?: boolean;
  googleCalendarLastSyncAt?: string | null;
  googleCalendarError?: string | null;
  userOverrides?: Record<string, MissionUserOverride>;
  focusSessions?: readonly FocusSession[];
  previousMorningOverdueIds?: readonly string[];
  tomorrowScheduledMinutes?: number;
}

/**
 * Pure end-to-end Life OS Daily Mission Engine generator:
 * Collect -> Category Gate -> Deduplicate -> Resolve Dependencies ->
 * Prioritize (P0–P7) -> Apply Derived User Controls -> Normalize Read-Only Calendar ->
 * Balance Workload -> Smart Time-Block Schedule -> Recovery + Carry-Forward ->
 * Daily Lifecycle (Morning / Midday / Evening) -> Sector & Category Progress.
 */
export function generateDailyMissionBoard(
  snapshot: MissionSourceSnapshot,
  configOrOpts?: Partial<DailyMissionScheduleConfig> | GenerateBoardOptions
): LifeOSMissionBoardSnapshot {
  const isOpts = Boolean(
    configOrOpts &&
      ('preferences' in configOrOpts ||
        'existingTimeBlocks' in configOrOpts ||
        'config' in configOrOpts ||
        'userOverrides' in configOrOpts ||
        'googleCalendarEvents' in configOrOpts ||
        'focusSessions' in configOrOpts ||
        'contextPrefs' in configOrOpts ||
        'rolloutFlags' in configOrOpts)
  );
  const opts: GenerateBoardOptions = isOpts
    ? (configOrOpts as GenerateBoardOptions)
    : { config: configOrOpts as Partial<DailyMissionScheduleConfig> | undefined };

  const prefs = opts.preferences ?? {};
  const ctxPrefs = opts.contextPrefs ?? {};
  const rolloutFlags: RolloutFlags = opts.rolloutFlags ?? { ...SAFE_SHADOW_DEFAULTS };
  const dayProfile = resolveDayProfile(ctxPrefs.activeDayProfile);
  const hasExplicitProfile = Boolean(ctxPrefs.activeDayProfile);

  // Real Study OS Exam Mode evaluation (never invents dates or syllabus priorities)
  const examMode = evaluateExamMode({
    exams: snapshot.studyExams,
    subjects: snapshot.studySubjects,
    topics: snapshot.studyTopics,
    revisions: snapshot.studyRevisions,
    todayStr: snapshot.todayStr,
    windowDays: ctxPrefs.examWindowDays ?? 21,
  });

  const mergedConfig: Partial<DailyMissionScheduleConfig> = {
    dailyWorkloadLimit:
      prefs.dailyWorkloadLimit ??
      opts.config?.dailyWorkloadLimit ??
      (hasExplicitProfile ? dayProfile.maxWorkloadLimit : undefined),
    includeUnscheduledHighPriorityTopics: opts.config?.includeUnscheduledHighPriorityTopics,
  };

  const collected = collectAllDailyMissions(snapshot, mergedConfig).filter((m) => {
    // Explicit per-category preference always wins; otherwise respect selected Day Profile categories
    if (prefs.enabledCategories && prefs.enabledCategories[m.category] === false) return false;
    if (hasExplicitProfile && dayProfile.enabledCategories[m.category] === false) {
      // Never hide P0 overdue or user-explicit critical exam items silently
      if (!(m.isOverdue || (examMode.active && m.category === 'study' && ctxPrefs.activeDayProfile === 'exam_prep_day'))) {
        return false;
      }
    }
    return true;
  });

  const { unique, duplicatesRemoved } = deduplicateMissions(collected);
  const withDeps = resolveMissionDependencies(unique, prefs.customDependencies);

  // Exam Mode deterministic boost (never overrides P0 overdue)
  const examAdjusted = withDeps.map((m) => {
    const matchedExam = findMatchingActiveExam(m, examMode);
    if (!matchedExam) return m;
    return {
      ...m,
      examLinkedId: matchedExam.examId,
      importanceScore: m.importanceScore + (matchedExam.daysRemaining <= 7 ? 20 : 10),
    };
  });

  const prioritized = prioritizeAndSortMissions(examAdjusted, prefs.categoryPriorityBoost);
  const { activeMissions: overrideApplied, suppressedMissions } = applyMissionUserOverrides({
    missions: prioritized,
    overrides: opts.userOverrides ?? {},
    todayStr: snapshot.todayStr,
  });

  const energyLevel = ctxPrefs.energyLevel ?? 'normal';
  const sorted = sortMissionsForEnergyLevel(overrideApplied, energyLevel);

  const { focused, overflow, completed, resolvedConfig } = applyDailyWorkloadLimit(sorted, mergedConfig);

  // Strictly READ-ONLY Google Calendar normalization (kept distinct from tasks & TimeBlocks)
  const externalCalendarBlocks = normalizeGoogleCalendarEventsForDate({
    events: opts.googleCalendarEvents ?? [],
    existingTimeBlocks: opts.existingTimeBlocks,
    dateStr: snapshot.todayStr,
    timezone: snapshot.timezone,
  });
  const combinedOccupiedBlocks: TimeBlock[] = [
    ...(opts.existingTimeBlocks ?? []),
    ...toReadOnlyTimeBlockSlots(externalCalendarBlocks),
  ];

  const existingCalMinutes = combinedOccupiedBlocks
    .filter((b) => b && !b.deletedAt && b.date === snapshot.todayStr && b.endMinute > b.startMinute)
    .reduce((sum, b) => sum + (b.endMinute - b.startMinute), 0);

  const baseCapacityMinutes =
    prefs.dailyCapacityMinutes ?? (hasExplicitProfile ? dayProfile.availableMinutes : 240);

  const rawTotalMinutes = sorted
    .filter((m) => m.status !== 'completed')
    .reduce((sum, m) => sum + (m.estimatedMinutes ?? 25), 0);

  const { energy: energyAdaptation, rest: restProtection } = evaluateEnergyAndRestProtection({
    baseCapacityMinutes,
    profile: dayProfile,
    energyLevel,
    sleepStartHour: ctxPrefs.sleepStartHour ?? 23,
    sleepEndHour: ctxPrefs.sleepEndHour ?? 7,
    workloadBufferPercent: ctxPrefs.workloadBufferPercent ?? (hasExplicitProfile ? dayProfile.workloadBufferPercent : 0),
    totalEstimatedMinutes: rawTotalMinutes,
  });

  const effectiveCapacityMinutes =
    ctxPrefs.energyLevel || hasExplicitProfile || ctxPrefs.workloadBufferPercent !== undefined
      ? restProtection.bufferedCapacityMinutes
      : baseCapacityMinutes;

  const workloadBalance = balanceDailyWorkload({
    sortedMissions: sorted,
    todayStr: snapshot.todayStr,
    capacityMinutes: effectiveCapacityMinutes,
    existingCalendarMinutes: existingCalMinutes,
    dailyWorkloadLimit: resolvedConfig.dailyWorkloadLimit,
  });

  const schedulePlan = scheduleMissionsIntoTimeBlocks({
    missions: workloadBalance.committedMissions,
    existingBlocks: combinedOccupiedBlocks,
    dateStr: snapshot.todayStr,
    preferredStartHour:
      prefs.preferredStudyStartHour ?? (hasExplicitProfile ? restProtection.clampedWindowStartHour : 8),
    preferredEndHour:
      prefs.preferredStudyEndHour ?? (hasExplicitProfile ? restProtection.clampedWindowEndHour : 22),
    breakMinutes: prefs.breakMinutes ?? (hasExplicitProfile ? dayProfile.breakMinutes : 10),
  });

  const placedMap = new Map(schedulePlan.scheduledBlocks.map((b) => [b.missionId, b]));
  const deferredMap = new Map(workloadBalance.deferredMissions.map((d) => [d.mission.missionId, d.reason]));
  const examById = new Map(examMode.exams.map((ex) => [ex.examId, ex]));

  const enrichedSorted = sorted.map((m) => {
    const slot = placedMap.get(m.missionId);
    const defReason = deferredMap.get(m.missionId) ?? null;
    const isRestDayProtected = Boolean(
      restProtection.isRestDay && m.priorityRank >= 2 && m.status !== 'completed'
    );
    const basePatched: DailyMission = {
      ...m,
      scheduledStartMinute: slot ? slot.startMinute : m.scheduledStartMinute ?? null,
      scheduledEndMinute: slot ? slot.endMinute : m.scheduledEndMinute ?? null,
      deferredReason: defReason,
      isRestDayProtected,
    };
    const matchedExam = basePatched.examLinkedId ? examById.get(basePatched.examLinkedId) ?? null : null;
    const withExplain: DailyMission = {
      ...basePatched,
      explainability: buildMissionExplainability(basePatched, {
        matchedExam,
        isRestDay: restProtection.isRestDay,
      }),
    };
    return {
      ...withExplain,
      lifecycleState: deriveMissionLifecycleState(withExplain, { todayStr: snapshot.todayStr }),
      isHistorical: isHistoricalMission(withExplain, snapshot.todayStr),
    };
  });

  const recoveryItems = buildMissedMissionRecoveryPlan({
    missions: restProtection.isRestDay
      ? enrichedSorted.filter((m) => !m.isRestDayProtected)
      : enrichedSorted,
    todayStr: snapshot.todayStr,
    capacityMinutes: effectiveCapacityMinutes,
    tomorrowScheduledMinutes: opts.tomorrowScheduledMinutes ?? 0,
  });

  const carryForwardPlan = buildSmartCarryForwardPlan({
    missions: restProtection.isRestDay
      ? enrichedSorted.filter((m) => !m.isRestDayProtected)
      : enrichedSorted,
    fromDate: snapshot.todayStr,
    tomorrowCapacityMinutes: baseCapacityMinutes,
    tomorrowExistingMinutes: opts.tomorrowScheduledMinutes ?? 0,
  });

  const criticalDirectives = classifyCriticalDirectives(
    enrichedSorted,
    prefs.missionDisplayLimit ?? 3
  );
  const progress = computeDailyProgressSummary({
    missions: enrichedSorted,
    dateStr: snapshot.todayStr,
    timezone: snapshot.timezone,
  });
  const sectorProgress = computeSectorProgressSummaries(enrichedSorted);

  const calendarStatus: CalendarInteroperabilityStatus = {
    connected: Boolean(opts.googleCalendarConnected),
    readOnly: true,
    status: opts.googleCalendarError
      ? 'error'
      : opts.googleCalendarConnected
        ? 'synced'
        : 'disconnected',
    lastSyncAt: opts.googleCalendarLastSyncAt ?? null,
    eventsCount: externalCalendarBlocks.length,
    externalEvents: externalCalendarBlocks,
    conflicts: schedulePlan.conflicts.filter((c) => c.conflictingBlockId.startsWith('gcal:')),
    errorMessage: opts.googleCalendarError ?? null,
  };

  const parsedNow = new Date(snapshot.nowIso);
  const safeNow = Number.isFinite(parsedNow.getTime()) ? parsedNow : new Date();

  const lifecycle = buildDailyLifecycleSnapshot({
    now: safeNow,
    dateStr: snapshot.todayStr,
    timezone: snapshot.timezone,
    missions: enrichedSorted,
    criticalDirectives,
    workloadBalance,
    carryForwardPlan,
    scheduledCount: schedulePlan.scheduledBlocks.length,
    notificationsAllowed: Boolean(prefs.notificationsEnabled),
    focusSessions: opts.focusSessions,
    previousMorningOverdueIds: opts.previousMorningOverdueIds,
  });

  const shadowDiagnostics = compareShadowBoardWithSources({
    missions: [...enrichedSorted, ...suppressedMissions],
    tasks: snapshot.tasks,
    studyRevisions: snapshot.studyRevisions,
    dateStr: snapshot.todayStr,
    nowIso: snapshot.nowIso,
  });

  const generationDiagnostics = buildMissionGenerationDiagnostics({
    dateStr: snapshot.todayStr,
    missions: enrichedSorted,
    suppressedMissions,
  });

  return {
    userId: snapshot.userId,
    dateStr: snapshot.todayStr,
    timezone: snapshot.timezone,
    generatedAt: snapshot.nowIso,
    missions: enrichedSorted,
    criticalDirectives,
    focusedMissions: focused,
    overflowMissions: overflow,
    completedMissions: completed,
    progress,
    duplicatesRemoved,
    config: resolvedConfig,
    sectorProgress,
    workloadBalance,
    schedulePlan,
    recoveryItems,
    suppressedMissions,
    calendarStatus,
    carryForwardPlan,
    lifecycle,
    examMode,
    dayProfile,
    energyAdaptation,
    restProtection,
    rolloutFlags,
    shadowDiagnostics,
    generationDiagnostics,
  };
}

/**
 * Concise, calm System Voice narration summarizing real top directives (never reads the whole board).
 */
export function buildEngineVoiceSummary(
  board: DailyMissionBoardSnapshot,
  language: 'en' | 'hi' | 'bn' = 'en'
): string {
  const top = board.criticalDirectives;
  if (top.length === 0) {
    if (language === 'hi') {
      return 'सिस्टम सूचना। आज के सभी योग्य दैनिक मिशन पूरे हो चुके हैं। जब आप चाहें, फ़ोकस सत्र शुरू कर सकते हैं।';
    }
    if (language === 'bn') {
      return 'সিস্টেম বিজ্ঞপ্তি। আজকের সমস্ত যোগ্য দৈনিক মিশন সম্পূর্ণ হয়েছে। আপনি যখন চাইবেন ফোকাস সেশন শুরু করতে পারেন।';
    }
    return 'System notification. All eligible daily missions are complete. Ready for a focus session whenever you choose.';
  }

  if (language === 'hi') {
    const parts: string[] = [
      'सिस्टम सूचना।',
      `आज आपके पास ${board.progress.remaining} उद्देश्य बाकी हैं।`,
    ];
    if (board.progress.overdue > 0) {
      parts.push(`${board.progress.overdue} आइटम ओवरड्यू हैं।`);
    }
    top.forEach((m) => {
      const cleanTitle = m.title.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
      parts.push(m.isOverdue ? `${cleanTitle} ओवरड्यू है।` : `${cleanTitle} लंबित है।`);
    });
    return parts.join(' ');
  }

  if (language === 'bn') {
    const parts: string[] = [
      'সিস্টেম বিজ্ঞপ্তি।',
      `আজ আপনার ${board.progress.remaining}টি লক্ষ্য বাকি রয়েছে।`,
    ];
    if (board.progress.overdue > 0) {
      parts.push(`${board.progress.overdue}টি আইটেম সময় পার হয়েছে।`);
    }
    top.forEach((m) => {
      const cleanTitle = m.title.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
      parts.push(m.isOverdue ? `${cleanTitle} সময় পার হয়েছে।` : `${cleanTitle} বাকি আছে।`);
    });
    return parts.join(' ');
  }

  const parts: string[] = [
    'System notification.',
    `You have ${board.progress.remaining} ${board.progress.remaining === 1 ? 'objective' : 'objectives'} today.`,
  ];

  if (board.progress.overdue > 0) {
    parts.push(`${board.progress.overdue} ${board.progress.overdue === 1 ? 'item is' : 'items are'} overdue.`);
  }

  top.forEach((m) => {
    const cleanTitle = m.title.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (m.isOverdue) parts.push(`${cleanTitle} is overdue.`);
    else parts.push(`${cleanTitle} is pending.`);
  });

  return parts.join(' ');
}
