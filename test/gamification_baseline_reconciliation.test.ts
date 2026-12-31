import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { computeGamificationFromRealData as coreCompute } from '../src/features/gamification/realDataGamificationCore.ts';
import { computeGamificationFromRealData as clientCompute } from '../src/features/gamification/firestoreGamification.ts';
import { applyUnifiedActivityOnce } from '../src/features/gamification/unified/unifiedRpgEngine.ts';
import {
  buildSeededBaselineBundle,
  computeServerBaselinePreview,
  type BaselineSourceRecords,
} from '../server/gamificationBaselineService.ts';

function makeSampleRecords(): BaselineSourceRecords {
  const fixedDate = '2026-12-20T10:00:00.000Z';
  return {
    timezone: 'Asia/Kolkata',
    tasks: [
      {
        id: 't1',
        userId: 'uid_secret_alpha',
        title: 'Finish OS notes',
        description: '',
        priority: 'high',
        status: 'completed',
        category: 'Study',
        dueDate: '2026-12-20',
        estimatedPomodoros: 1,
        completedPomodoros: 1,
        completedAt: fixedDate,
        createdAt: fixedDate,
        updatedAt: fixedDate,
      },
    ],
    focusSessions: [
      {
        id: 'f1',
        userId: 'uid_secret_alpha',
        taskId: null,
        mode: 'work',
        durationMinutes: 50,
        durationSeconds: 3000,
        actualDurationSeconds: 3000,
        completed: true,
        status: 'completed',
        startedAt: fixedDate,
        endedAt: '2026-12-20T10:50:00.000Z',
      },
    ],
    subjects: [],
    topics: [
      {
        id: 'top_active',
        userId: 'uid_secret_alpha',
        subjectCode: 'CS101',
        unit: 'Unit 1',
        topic: 'Scheduling',
        subtopic: 'CPU Scheduling',
        priority: 'High',
        theory: true,
        practice: true,
        pyq: false,
        revisionCount: 1,
        createdAt: fixedDate,
        updatedAt: fixedDate,
      },
      {
        id: 'top_archived',
        userId: 'uid_secret_alpha',
        subjectCode: 'CS100',
        unit: 'Unit 1',
        topic: 'Old',
        subtopic: 'Archived Topic',
        priority: 'Medium',
        theory: true,
        practice: true,
        pyq: false,
        revisionCount: 0,
        deletedAt: '2026-12-21T10:00:00.000Z',
        createdAt: fixedDate,
        updatedAt: fixedDate,
      },
    ],
    studyPlanTasks: [
      {
        id: 'pt1',
        userId: 'uid_secret_alpha',
        planId: 'plan1',
        title: 'Revise Unit 1',
        scheduledDate: '2026-12-20',
        estimatedMinutes: 30,
        completed: true,
        createdAt: fixedDate,
        updatedAt: fixedDate,
      } as unknown as BaselineSourceRecords['studyPlanTasks'][number],
    ],
    studyRevisions: [
      {
        id: 'rev1',
        userId: 'uid_secret_alpha',
        topicId: 'top_active',
        subjectCode: 'CS101',
        topicTitle: 'CPU Scheduling',
        status: 'completed',
        repetition: 2,
        lastReviewedAt: fixedDate,
        createdAt: fixedDate,
        updatedAt: fixedDate,
      } as unknown as BaselineSourceRecords['studyRevisions'][number],
    ],
    studyGoals: [
      {
        id: 'sg1',
        userId: 'uid_secret_alpha',
        title: 'Complete Unit 1',
        type: 'weekly',
        priority: 'high',
        status: 'completed',
        targetValue: 5,
        currentValue: 5,
        unit: 'topics',
        createdAt: fixedDate,
        updatedAt: fixedDate,
      } as unknown as BaselineSourceRecords['studyGoals'][number],
    ],
    habits: [
      {
        id: 'h1',
        userId: 'uid_secret_alpha',
        title: 'Daily Reading',
        frequency: 'daily',
        completedDates: ['2026-12-20', '2026-12-21'],
        createdAt: fixedDate,
        updatedAt: fixedDate,
      } as unknown as BaselineSourceRecords['habits'][number],
    ],
    bills: [
      {
        id: 'b1',
        userId: 'uid_secret_alpha',
        name: 'Internet',
        amountPaise: 70000,
        dueDate: '2026-12-20',
        status: 'PAID',
        paymentDate: fixedDate,
        createdAt: fixedDate,
        updatedAt: fixedDate,
      } as unknown as BaselineSourceRecords['bills'][number],
    ],
    savingsGoals: [
      {
        id: 'svg1',
        userId: 'uid_secret_alpha',
        title: 'Emergency Fund',
        targetPaise: 100000,
        savedPaise: 50000,
        createdAt: fixedDate,
        updatedAt: fixedDate,
      } as unknown as BaselineSourceRecords['savingsGoals'][number],
    ],
  };
}

test('Part B — shared core has zero Firebase client imports and matches server baseline preview exactly', () => {
  const coreSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/gamification/realDataGamificationCore.ts'),
    'utf8'
  );
  assert.ok(!coreSrc.includes('firebase/'), 'Shared core must never import client Firebase SDK');
  assert.ok(!coreSrc.includes('window.'), 'Shared core must remain DOM-free');

  const now = new Date('2026-12-26T16:00:00.000Z');
  const records = makeSampleRecords();
  const c1 = coreCompute({ userId: 'uid_secret_alpha', ...records, now });
  const c2 = clientCompute({ userId: 'uid_secret_alpha', ...records, now });
  assert.equal(c1.profile.totalXP, c2.profile.totalXP);
  assert.equal(c1.progress.level, c2.progress.level);

  const preview = computeServerBaselinePreview({
    userId: 'uid_secret_alpha',
    records,
    existingRawDoc: null,
    now,
  });
  assert.equal(preview.computedTotalXP, c1.profile.totalXP);
  assert.ok(preview.computedLevel >= c1.progress.level);
  assert.equal(preview.computedAchievementsUnlocked, (c1.profile.unlockedAchievementIds || []).length);
  assert.equal(preview.hasPersistedStateDoc, false);
  assert.equal(preview.canSeedBaseline, true);
  assert.equal(preview.xpDeltaVsServerProfile, c1.profile.totalXP);
  assert.equal(preview.sourceCounts.archivedXpTopics, 1);
  assert.equal(preview.sourceCounts.masteredTopics, 2);
  assert.equal(preview.sourceCounts.completedTasks, 1);
  assert.equal(preview.sourceCounts.completedPlanTasks, 1);
  assert.equal(preview.sourceCounts.completedFocusSessions, 1);
  assert.equal(preview.sourceCounts.verifiedFocusMinutes, 50);
  assert.equal(preview.sourceCounts.completedRevisions, 1);
  assert.equal(preview.sourceCounts.completedStudyGoals, 1);
  assert.equal(preview.sourceCounts.habitCheckins, 2);
  assert.equal(preview.sourceCounts.paidBills, 1);
  assert.equal(preview.sourceCounts.savingsGoalsFunded, 1);
  assert.equal(preview.excludesLocalMissions, true);
  assert.equal(preview.fabricatesCoins, false);
  assert.equal(preview.readOnly, true);
  assert.ok(!JSON.stringify(preview).includes('uid_secret_alpha'), 'Preview must never leak UID');
});

test('Part B — existing persisted state doc blocks re-seeding (never overwrites)', () => {
  const now = new Date('2026-12-26T16:00:00.000Z');
  const records = makeSampleRecords();
  const preview = computeServerBaselinePreview({
    userId: 'uid_secret_alpha',
    records,
    existingRawDoc: {
      profile: { userId: 'uid_secret_alpha', totalXP: 0, level: 1 },
    },
    now,
  });
  assert.equal(preview.hasPersistedStateDoc, true);
  assert.equal(preview.hasPersistedProfile, true);
  assert.equal(preview.canSeedBaseline, false);
  assert.equal(preview.existingProfileTotalXP, 0);
});

test('Part B — seeded bundle prevents duplicate XP/branch replay and mints zero fake coins', () => {
  const now = new Date('2026-12-26T16:00:00.000Z');
  const records = makeSampleRecords();
  const { bundle } = buildSeededBaselineBundle('uid_secret_alpha', records, now);

  assert.equal(bundle.unifiedState.wallet.balance, 0, 'Must never fabricate coins');
  assert.equal(bundle.unifiedState.character.overallXp, bundle.profile.totalXP);
  assert.ok(bundle.unifiedState.character.lifetimeUniqueSourceKeys.includes('topic:top_active'));
  assert.ok(bundle.unifiedState.character.lifetimeUniqueSourceKeys.includes('focus:f1'));
  assert.ok(bundle.unifiedState.character.lifetimeUniqueSourceKeys.includes('task:t1'));
  assert.ok(bundle.unifiedState.character.lifetimeUniqueSourceKeys.includes('habit:h1:2026-12-20'));

  const replayTask = applyUnifiedActivityOnce(bundle.unifiedState.character, {
    eventId: 'replay_task_t1',
    sourceKey: 'task:t1',
    ownerUid: 'uid_secret_alpha',
    type: 'TASK_COMPLETED',
    sourceRecordId: 't1',
    occurredAt: '2026-12-26T16:00:00.000Z',
    verified: true,
  });
  assert.equal(replayTask.status, 'duplicate');
  assert.equal(replayTask.state.overallXp, bundle.unifiedState.character.overallXp);
});

test('Part B — routes, client API, UI & dashboard bar level-span denominator wiring', () => {
  const routeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'server/routes/gamification.routes.ts'),
    'utf8'
  );
  assert.ok(routeSrc.includes("'/gamification/baseline-preview'"));
  assert.ok(routeSrc.includes("'/gamification/seed-baseline'"));
  assert.ok(routeSrc.includes('req.body?.confirm === true'));
  assert.ok(routeSrc.includes("res.status(409).json(result)"));
  assert.ok(!routeSrc.includes('req.body?.totalXP') && !routeSrc.includes('req.body?.overallXp'));

  const apiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/api.ts'), 'utf8');
  assert.ok(apiSrc.includes('getGamificationBaselinePreview: async'));
  assert.ok(apiSrc.includes('seedGamificationBaseline: async'));
  assert.ok(apiSrc.includes("retry: 'never'"));

  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/UnifiedRpgOverviewPanel.tsx'),
    'utf8'
  );
  assert.ok(panelSrc.includes('data-testid="preview-server-baseline-btn"'));
  assert.ok(panelSrc.includes('data-testid="confirm-seed-baseline-btn"'));
  assert.ok(panelSrc.includes('baselinePreview.canSeedBaseline'));

  const dashSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/dashboard/UnifiedDashboard.tsx'),
    'utf8'
  );
  assert.ok(
    dashSrc.includes('nextLevelXP: computed.progress.levelXPRequired'),
    'Dashboard progress bar must use level span (levelXPRequired), not cumulative nextLevelXP'
  );
});

test('Follow-up fixes — local mission parity separation, server Academic branch stats & Analytics CSP', () => {
  const hubSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/GamificationHubView.tsx'),
    'utf8'
  );
  assert.ok(hubSrc.includes('serverComparableXp'));
  assert.ok(hubSrc.includes('localMissionBonusXp'));
  assert.ok(hubSrc.includes('saveCachedAuthoritativeStudyXp(currentUserId, serverComparableXp,'));
  assert.ok(hubSrc.includes('allowLowerServerCorrection: true'));

  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/UnifiedRpgOverviewPanel.tsx'),
    'utf8'
  );
  assert.ok(panelSrc.includes('data-testid="local-mission-bonus-note"'));

  const acadSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterAcademicProgressPanel.tsx'),
    'utf8'
  );
  assert.ok(acadSrc.includes('unifiedAcademicStats'));
  assert.ok(acadSrc.includes('Server-synced branch stats'));

  const hunterSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  assert.equal(
    (hunterSrc.match(/unifiedAcademicStats=\{unifiedVm\.sourceAuthority === 'server_unified_rpg' \? unifiedVm\.academic : null\}/g) || []).length,
    2,
    'Both HunterAcademicProgressPanel mounts must receive server-authoritative academic branch stats'
  );
  assert.equal(
    (hunterSrc.match(/localMissionBonusXp=\{localMissionBonusXp\}/g) || []).length,
    3,
    'All 3 UnifiedRpgOverviewPanel mounts in HunterSystemView must receive localMissionBonusXp'
  );

  const vercelCfg = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8');
  assert.ok(vercelCfg.includes('https://www.googletagmanager.com'));
});

test('Audit P1 fixes — soft-deleted Focus Sessions excluded, post-commit cache updates, existing-doc read-only preview', () => {
  const now = new Date('2026-12-26T16:00:00.000Z');
  const records = makeSampleRecords();
  const basePreview = computeServerBaselinePreview({
    userId: 'uid_secret_alpha',
    records,
    existingRawDoc: null,
    now,
  });
  records.focusSessions.push({
    id: 'f_deleted',
    userId: 'uid_secret_alpha',
    taskId: null,
    mode: 'work',
    durationMinutes: 60,
    durationSeconds: 3600,
    actualDurationSeconds: 3600,
    completed: true,
    status: 'completed',
    deletedAt: '2026-12-22T10:00:00.000Z',
    startedAt: '2026-12-21T10:00:00.000Z',
    endedAt: '2026-12-21T11:00:00.000Z',
  } as unknown as BaselineSourceRecords['focusSessions'][number]);
  const afterDeleted = computeServerBaselinePreview({
    userId: 'uid_secret_alpha',
    records,
    existingRawDoc: null,
    now,
  });
  assert.equal(afterDeleted.computedTotalXP, basePreview.computedTotalXP, 'Soft-deleted Focus Session must not add XP');
  assert.equal(
    afterDeleted.sourceCounts.completedFocusSessions,
    basePreview.sourceCounts.completedFocusSessions
  );

  // Verify transaction callbacks do NOT mutate memory caches before commit
  const unifiedSrv = fs.readFileSync(
    path.resolve(process.cwd(), 'server/unifiedRpgServerService.ts'),
    'utf8'
  );
  const txBlock = unifiedSrv.slice(
    unifiedSrv.indexOf('const result = await adminDb.runTransaction('),
    unifiedSrv.indexOf('function advanceQuestsForActivity')
  );
  assert.ok(
    txBlock.indexOf('MEMORY_UNIFIED_STATES.set') > txBlock.indexOf('return txResult;\n    });'),
    'MEMORY_UNIFIED_STATES.set must execute strictly after runTransaction commits'
  );

  const baselineSrv = fs.readFileSync(
    path.resolve(process.cwd(), 'server/gamificationBaselineService.ts'),
    'utf8'
  );
  const seedTxBlock = baselineSrv.slice(baselineSrv.indexOf('const txResult = await adminDb.runTransaction('));
  assert.ok(
    seedTxBlock.indexOf('cacheMemoryUnifiedState') > seedTxBlock.indexOf('unifiedState: bundle.unifiedState,\n      };\n    });'),
    'cacheMemoryUnifiedState must execute strictly after runTransaction commits'
  );

  // Existing persisted doc still exposes read-only Preview Server Baseline (seed button stays gated)
  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/UnifiedRpgOverviewPanel.tsx'),
    'utf8'
  );
  assert.ok(!panelSrc.includes('{!diagResult.hasPersistedStateDoc && Boolean(firebaseUser?.uid) && ('));
  assert.ok(panelSrc.includes('Read-only server reconciliation preview'));
  assert.ok(panelSrc.includes('{baselinePreview.canSeedBaseline && ('));
});
