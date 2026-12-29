import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}
if (typeof globalThis.window === 'undefined') {
  (globalThis as unknown as { window: { localStorage: Storage } }).window = {
    localStorage: globalThis.localStorage,
  };
}

import {
  getModuleContextualActions,
  searchUniversalWorkspace,
  type UniversalSearchDataSources,
} from '../src/lib/searchEngine.tsx';
import fs from 'node:fs';
import path from 'node:path';
import {
  loadOpportunityStore,
  saveOpportunityStore,
} from '../src/lib/opportunity/opportunityEngine.ts';
import {
  loadDiaryStore,
  saveDiaryStore,
} from '../src/lib/diary/diaryEngine.ts';
import { saveLearningHubSnapshot } from '../src/features/learningHub/learningHubStore.ts';
import { loadPersonalMemoryStore, savePersonalMemoryStore } from '../src/features/personal-memory/engine/personalMemoryEngine.ts';
import {
  saveCollegeScheduleConfig,
  createDefaultCollegeScheduleConfig,
} from '../src/features/dailyMissionEngine/engine/collegeScheduleEngine.ts';
import {
  savePersonalRoutineConfig,
  createDefaultPersonalRoutineConfig,
} from '../src/features/dailyMissionEngine/engine/personalRoutineEngine.ts';

function createBaseSources(
  overrides: Partial<UniversalSearchDataSources> = {},
  navLog: string[] = []
): UniversalSearchDataSources {
  return {
    tasks: [],
    bills: [],
    incomes: [],
    expenses: [],
    habits: [],
    envelopes: [],
    savingsGoals: [],
    timeBlocks: [],
    subscriptions: [],
    studySubjects: [],
    studyTopics: [],
    flashcards: [],
    settings: null,
    onNavigate: (tab) => {
      navLog.push(tab);
    },
    onOpenQuickAction: () => {},
    ...overrides,
  };
}
if (typeof globalThis.window === 'undefined') {
  (globalThis as unknown as { window: { localStorage: Storage } }).window = {
    localStorage: globalThis.localStorage,
  };
}

describe('Global Search Completeness', () => {
  it('indexes all non-AI workspace navigation tabs and excludes locked AI routes', () => {
    const navLog: string[] = [];
    const hits = searchUniversalWorkspace('', 'navigation', createBaseSources({}, navLog));
    const hitIds = new Set(hits.map((h) => h.id));

    const expectedTabs = [
      'daily_missions',
      'wellbeing',
      'fitness',
      'diary',
      'environment_studio',
      'opportunity_os',
      'mistake_memory',
      'personal_memory',
      'gamification',
      'hunter_system',
      'achievement_passport',
      'social',
      'planner',
      'allowance',
    ];

    for (const tab of expectedTabs) {
      assert.ok(
        hits.some((h) => h.id.startsWith(`nav_${tab}_`)),
        `Expected navigation hit for tab "${tab}"`
      );
    }

    assert.ok(!hitIds.has('nav_ai_command'), 'Locked AI Command should not appear in navigation hits');
    assert.ok(!hitIds.has('nav_son_gemini'), 'Locked Son Gemini should not appear in navigation hits');

    const learningHubHit = hits.find((h) => h.title === 'YouTube Learning Hub');
    assert.ok(learningHubHit, 'Expected YouTube Learning Hub navigation hit');
    learningHubHit.run();
    assert.deepEqual(navLog, ['study']);
  });

  it('indexes timeBlocks under schedule filter and navigates to timeblocks', () => {
    const navLog: string[] = [];
    const hits = searchUniversalWorkspace(
      'Algorithms',
      'schedule',
      createBaseSources(
        {
          timeBlocks: [
            {
              id: 'tb_1',
              userId: 'usr_test',
              title: 'Algorithms Deep Work',
              date: '2026-12-29',
              startMinute: 540,
              endMinute: 660,
              category: 'study',
              completed: false,
              createdAt: '2026-12-29T00:00:00.000Z',
              updatedAt: '2026-12-29T00:00:00.000Z',
            },
          ],
        },
        navLog
      )
    );

    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, 'tb_tb_1');
    assert.equal(hits[0].filterGroup, 'schedule');
    hits[0].run();
    assert.deepEqual(navLog, ['timeblocks']);
  });

  it('indexes Learning Hub, Personal Memory, College Schedule, and Personal Routine from local stores by uid', () => {
    const uid = 'usr_search_completeness_test';
    const navLog: string[] = [];

    saveLearningHubSnapshot({
      schemaVersion: 1,
      uid,
      updatedAt: '2026-12-29T00:00:00.000Z',
      playlists: [
        {
          id: 'pl_1',
          kind: 'playlist',
          playlistId: 'PL1234567890',
          sourceUrl: 'https://youtube.com/playlist?list=PL1234567890',
          title: 'Operating Systems Full Course',
          isCustomTitle: false,
          channelTitle: 'Gate Smashers',
          thumbnailUrl: null,
          videoCount: 1,
          totalDurationSeconds: 1800,
          discoveredVideoIds: ['vid12345678'],
          metadataFetchedAt: null,
          metadataSource: 'iframe_v1',
          createdAt: '2026-12-29T00:00:00.000Z',
          updatedAt: '2026-12-29T00:00:00.000Z',
          lectures: [
            {
              videoId: 'vid12345678',
              title: 'Deadlock Prevention & Banker Algorithm',
              position: 0,
              thumbnailUrl: null,
              durationSeconds: 1800,
              embedRestricted: false,
              actualPlaybackSeconds: 0,
              contentCoveredSeconds: 0,
              watchedSegments: [],
              lastPositionSeconds: 0,
              completionStatus: 'not_started',
            },
          ],
        },
      ],
    });

    const pmStore = loadPersonalMemoryStore(uid);
    pmStore.memories.push({
      id: 'mem_1',
      ownerUid: uid,
      title: 'Morning Study Peak Focus',
      content: 'Best retention between 6 AM and 9 AM.',
      category: 'routine',
      tags: ['focus'],
      importance: 'high',
      pinned: false,
      archived: false,
      reminderEnabled: false,
      source: 'user_created',
      confidence: 1.0,
      version: 1,
      versionHistory: [],
      reviewIntervalDays: 7,
      nextReviewAt: null,
      reviewCount: 0,
      status: 'active',
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
      schemaVersion: 1,
    });
    pmStore.lessons.push({
      id: 'les_1',
      ownerUid: uid,
      title: 'Always verify edge cases in DP',
      whatHappened: 'Missed base case n=0',
      whatIWasTryingToDo: 'Solve knapsack',
      whatIShouldRemember: 'Check empty array and zero capacity first',
      nextAction: 'Write base cases before transitions',
      tags: ['dsa'],
      important: true,
      archived: false,
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    });
    savePersonalMemoryStore(uid, pmStore);

    const college = createDefaultCollegeScheduleConfig('Asia/Kolkata');
    college.enabled = true;
    college.weekdaySchedules[1] = {
      enabled: true,
      startTime: '09:00',
      endTime: '16:00',
      commuteBeforeMinutes: 30,
      commuteAfterMinutes: 30,
      blocks: [
        {
          id: 'cls_1',
          title: 'Compiler Design Lab',
          subjectName: 'Compiler Design Lab',
          kind: 'college_class',
          startTime: '10:00',
          endTime: '12:00',
          room: 'Lab-3',
        },
      ],
    };
    saveCollegeScheduleConfig(uid, college);

    const routine = createDefaultPersonalRoutineConfig('Asia/Kolkata');
    routine.enabled = true;
    routine.blocks = [
      {
        id: 'rt_1',
        title: 'Evening Gym Session',
        category: 'exercise',
        protectionType: 'hard_block',
        recurrence: 'daily',
        startTime: '18:00',
        endTime: '19:00',
        enabled: true,
      },
    ];
    savePersonalRoutineConfig(uid, routine);

    const sources = createBaseSources({ uid }, navLog);

    const lhHits = searchUniversalWorkspace('Banker Algorithm', 'study', sources);
    assert.ok(lhHits.some((h) => h.id === 'lh_lec_pl_1_vid12345678'));

    const memHits = searchUniversalWorkspace('Morning Study Peak', 'memory', sources);
    assert.ok(memHits.some((h) => h.id === 'pm_mem_mem_1'));

    const lessonHits = searchUniversalWorkspace('edge cases in DP', 'memory', sources);
    assert.ok(lessonHits.some((h) => h.id === 'pm_lesson_les_1'));

    const collegeHits = searchUniversalWorkspace('Compiler Design', 'schedule', sources);
    assert.ok(collegeHits.some((h) => h.id === 'college_1_cls_1'));

    const routineHits = searchUniversalWorkspace('Evening Gym', 'schedule', sources);
    assert.ok(routineHits.some((h) => h.id === 'routine_rt_1'));

    const oppStore = loadOpportunityStore(uid);
    oppStore.opportunities.push({
      id: 'opp_search_1',
      userId: uid,
      title: 'Summer Research Fellowship',
      category: 'academic',
      subcategory: 'Fellowship',
      organization: 'IIT Bombay',
      description: 'Research fellowship',
      mode: 'offline',
      cost: 'free',
      applicationDeadline: '2026-12-31',
      status: 'saved',
      verificationStatus: 'official_source',
      tags: [],
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    } as never);
    saveOpportunityStore(uid, oppStore);

    const diaryStore = loadDiaryStore(uid);
    diaryStore.entries.push({
      id: 'diary_search_1',
      userId: uid,
      title: 'Year-End Reflection',
      content: 'Reviewed semester goals.',
      entryDate: '2026-12-29',
      timezone: 'Asia/Kolkata',
      tags: ['reflection'],
      category: 'Personal',
      templateId: null,
      attachments: [],
      isPinned: false,
      isArchived: false,
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    } as never);
    saveDiaryStore(uid, diaryStore);

    const oppHits = searchUniversalWorkspace('Research Fellowship', 'career', sources);
    assert.ok(oppHits.some((h) => h.id === 'opp_opp_search_1'));

    const diaryHits = searchUniversalWorkspace('Year-End Reflection', 'memory', sources);
    assert.ok(diaryHits.some((h) => h.id === 'diary_diary_search_1'));
  });

  it('returns module-aware contextual actions and enforces debounce/stale-guard in CommandCenter', () => {
    const studyActions = getModuleContextualActions('study', {
      onNavigate: () => {},
      onOpenQuickAction: () => {},
    });
    assert.ok(studyActions.some((a) => a.id === 'ctx_study_rev'));

    const financeActions = getModuleContextualActions('finance', {
      onNavigate: () => {},
      onOpenQuickAction: () => {},
    });
    assert.ok(financeActions.some((a) => a.id === 'ctx_fin_expense'));

    const cmdSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/common/CommandCenter.tsx'),
      'utf8'
    );
    assert.match(cmdSrc, /debouncedQuery/);
    assert.match(cmdSrc, /let cancelled = false/);
    assert.match(cmdSrc, /e\.key === 'Escape'/);
    assert.match(cmdSrc, /HighlightMatch/);

    const qaSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/common/QuickActionModal.tsx'),
      'utf8'
    );
    assert.match(qaSrc, /disabled=\{loading\}/);
  });
});
