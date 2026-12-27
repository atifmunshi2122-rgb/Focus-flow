import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const memStore = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => void memStore.set(k, String(v)),
      removeItem: (k: string) => void memStore.delete(k),
      clear: () => memStore.clear(),
    },
    configurable: true,
  });
}

import {
  HUNTER_MOTION_TOKENS,
  computeParallaxOffset,
  detectNewlyCompletedMissionIds,
  extractConfirmedStreakCount,
  getNotificationVisualEmphasis,
  isStreakMilestoneNotification,
  resolveParticleCount,
  shouldTriggerAchievementAnimation,
  shouldTriggerLevelUpAnimation,
  shouldTriggerXpGainAnimation,
} from '../src/features/gamification/systemPopup/hunterMotionEffectsModel.ts';
import { calculateXPProgress } from '../src/features/gamification/xp-calculator.ts';
import {
  dismissNotificationById,
  enqueueSystemNotification,
  handleVerifiedUnifiedEventNotification,
  loadSystemPopupState,
  type UnifiedNotificationProfileSnapshot,
} from '../src/features/gamification/systemPopup/systemPopupStore.ts';
import {
  DEFAULT_SYSTEM_AUDIO_PREFS,
  playBriefingNarration,
  playSystemCue,
  resetSystemAudioEngineForTests,
} from '../src/features/gamification/systemPopup/systemAudioEngine.ts';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeProfile(
  overrides: Partial<UnifiedNotificationProfileSnapshot> = {}
): UnifiedNotificationProfileSnapshot {
  return {
    ownerUid: 'uid_hunter_motion_1',
    overallXp: 1200,
    overallLevel: 2,
    rankStageId: 'E_MINUS',
    rankStageOrder: 1,
    quests: {
      q_daily_focus_1: { status: 'active', progress: 1, periodKey: '2026-12-27' },
    },
    ...overrides,
  };
}

test('1. Opening & closing popup: shared motion tokens, AnimatePresence, and daily initialization wiring', () => {
  assert.ok(HUNTER_MOTION_TOKENS.duration.frame > 0);
  assert.ok(HUNTER_MOTION_TOKENS.duration.exit > 0);
  assert.ok(HUNTER_MOTION_TOKENS.duration.dailyInit > 0);
  assert.equal(HUNTER_MOTION_TOKENS.easing.easeOut.length, 4);
  assert.equal(HUNTER_MOTION_TOKENS.transitions.exit.opacity, 0);

  const motionSrc = readProjectFile('src/features/gamification/systemPopup/hunterSystemMotion.tsx');
  const modalSrc = readProjectFile('src/features/gamification/systemPopup/DailyMissionBriefingModal.tsx');
  const popupSrc = readProjectFile('src/features/gamification/systemPopup/SystemQuestPopup.tsx');
  assert.ok(motionSrc.includes('HUNTER_MOTION_TOKENS'));
  assert.ok(modalSrc.includes('AnimatePresence'));
  assert.ok(modalSrc.includes('HUNTER_TIMING'));
  assert.ok(popupSrc.includes('AnimatePresence'));
  assert.ok(popupSrc.includes('HunterNotificationStack'));
});

test('2. Completing a mission: detects genuine incomplete -> completed transition once without delaying completion', () => {
  const initialMap = new Map<string, boolean>([
    ['m1', true], // already completed on mount -> must NOT trigger
    ['m2', false], // incomplete -> will transition to completed
    ['m3', false], // stays incomplete
  ]);

  const firstPass = detectNewlyCompletedMissionIds(initialMap, [
    { id: 'm1', status: 'completed', progress: 1, target: 1 },
    { id: 'm2', status: 'completed', progress: 2, target: 2 },
    { id: 'm3', status: 'active', progress: 1, target: 3 },
  ]);
  assert.deepEqual(firstPass, ['m2']);

  // Second render with updated completion map must NOT re-trigger m2
  const updatedMap = new Map<string, boolean>([
    ['m1', true],
    ['m2', true],
    ['m3', false],
  ]);
  const secondPass = detectNewlyCompletedMissionIds(updatedMap, [
    { id: 'm1', status: 'completed', progress: 1, target: 1 },
    { id: 'm2', status: 'completed', progress: 2, target: 2 },
    { id: 'm3', status: 'active', progress: 1, target: 3 },
  ]);
  assert.deepEqual(secondPass, []);

  // Verify modal wires mission complete badge, sweep, and floating XP without delaying click action
  const modalSrc = readProjectFile('src/features/gamification/systemPopup/DailyMissionBriefingModal.tsx');
  assert.ok(modalSrc.includes('detectNewlyCompletedMissionIds'));
  assert.ok(modalSrc.includes('ff-hunter-complete-sweep'));
  assert.ok(modalSrc.includes('MISSION COMPLETE'));
});

test('3. Receiving XP: verified event triggers once, deduplicates rerenders, and uses real XP curve', () => {
  memStore.clear();
  const uid = 'uid_hunter_motion_1';
  const prev = makeProfile({ overallXp: 1200, overallLevel: 2 });
  const next = makeProfile({ overallXp: 1245, overallLevel: 2 });

  const applied = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event: { eventId: 'ev_xp_1', sourceKey: 'task:xp_1', type: 'TASK_COMPLETED', sourceRecordId: 'xp_1' },
    result: { status: 'applied', xpAwarded: 45, coinsAwarded: 15, profile: next },
    previousProfile: prev,
  });
  assert.equal(applied.enqueuedCount, 1);
  const notif = applied.state.queue[0];
  assert.equal(notif.earnedXP, 45);

  const seenXp = new Set<string>();
  assert.equal(shouldTriggerXpGainAnimation(notif.dedupeKey, notif.earnedXP, seenXp), true);
  seenXp.add(notif.dedupeKey);
  assert.equal(shouldTriggerXpGainAnimation(notif.dedupeKey, notif.earnedXP, seenXp), false);
  assert.equal(shouldTriggerXpGainAnimation('zero_xp', 0, seenXp), false);
  assert.equal(shouldTriggerXpGainAnimation('neg_xp', -10, seenXp), false);

  // Real XP calculator sanity check (Lv 1->2 = 500, Lv 2->3 = 750 -> 1245 XP is Lv 2 at 745/750)
  const xpProgress = calculateXPProgress(1245);
  assert.equal(xpProgress.level, 2);
  assert.equal(xpProgress.levelXPRequired, 750);
  assert.equal(xpProgress.currentLevelXP, 745);
});

test('4. Reaching a new level: triggers ONLY on actual level increase and rejects equal/lower/duplicate levels', () => {
  const seenLevel = new Set<string>();

  assert.equal(shouldTriggerLevelUpAnimation(2, 3, seenLevel, 'lvl_up_3'), true);
  seenLevel.add('lvl_up_3');
  assert.equal(shouldTriggerLevelUpAnimation(2, 3, seenLevel, 'lvl_up_3'), false);

  // Never trigger on equal, lower, invalid, or level < 2
  assert.equal(shouldTriggerLevelUpAnimation(3, 3, seenLevel, 'lvl_same'), false);
  assert.equal(shouldTriggerLevelUpAnimation(4, 3, seenLevel, 'lvl_drop'), false);
  assert.equal(shouldTriggerLevelUpAnimation(0, 1, seenLevel, 'lvl_one'), false);
  assert.equal(shouldTriggerLevelUpAnimation(undefined, 3, seenLevel, 'lvl_no_prev'), false);
  assert.equal(shouldTriggerLevelUpAnimation(2, undefined, seenLevel, 'lvl_no_next'), false);

  const popupSrc = readProjectFile('src/features/gamification/systemPopup/SystemQuestPopup.tsx');
  assert.ok(popupSrc.includes('HunterLevelUpSequence'));
  assert.ok(popupSrc.includes('shouldTriggerLevelUpAnimation'));
});

test('5. Unlocking an achievement: genuine ACHIEVEMENT_UNLOCKED animates once and never repeats', () => {
  memStore.clear();
  const uid = 'uid_hunter_motion_1';
  const prev = makeProfile();
  const next = makeProfile({ overallXp: 1300 });

  const applied = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event: {
      eventId: 'ev_ach_1',
      sourceKey: 'achievement:first_focus_10h',
      type: 'ACHIEVEMENT_UNLOCKED',
      sourceRecordId: 'first_focus_10h',
    },
    result: { status: 'applied', xpAwarded: 100, coinsAwarded: 50, profile: next },
    previousProfile: prev,
  });
  assert.equal(applied.enqueuedCount, 1);
  const achNotif = applied.state.queue[0];
  assert.equal(achNotif.kind, 'ACHIEVEMENT_UNLOCKED');

  const seenAch = new Set<string>();
  assert.equal(shouldTriggerAchievementAnimation(achNotif, seenAch), true);
  seenAch.add(achNotif.dedupeKey);
  assert.equal(shouldTriggerAchievementAnimation(achNotif, seenAch), false);
  assert.equal(
    shouldTriggerAchievementAnimation({ kind: 'REWARD_UNLOCKED', dedupeKey: 'not_ach' }, seenAch),
    false
  );
});

test('6. Updating a streak: triggers only on backend-confirmed streak milestone and never fabricates counts', () => {
  const confirmedWithCount = {
    kind: 'REWARD_UNLOCKED' as const,
    sourceKey: 'streak:14',
    title: 'Streak Milestone Reached',
    description: '14-day focus streak confirmed by server.',
  };
  assert.equal(isStreakMilestoneNotification(confirmedWithCount), true);
  assert.equal(extractConfirmedStreakCount(confirmedWithCount), 14);

  const confirmedNoCount = {
    kind: 'REWARD_UNLOCKED' as const,
    sourceKey: 'streak:milestone_weekly',
    title: 'Streak Milestone Reached',
    description: 'Consistency milestone verified.',
  };
  assert.equal(isStreakMilestoneNotification(confirmedNoCount), true);
  assert.equal(extractConfirmedStreakCount(confirmedNoCount), null);

  const nonStreak = {
    kind: 'REWARD_UNLOCKED' as const,
    sourceKey: 'task:daily_1',
    title: 'Task Completed',
    description: 'Finished reading chapter 3.',
  };
  assert.equal(isStreakMilestoneNotification(nonStreak), false);
  assert.equal(extractConfirmedStreakCount(nonStreak), null);
});

test('7. Displaying & stacking notifications: distinct emphasis styles + FIFO stack dismissal', () => {
  assert.equal(
    getNotificationVisualEmphasis({
      kind: 'QUEST_COMPLETED',
      title: 'Quest Complete',
      description: 'Daily quest finished',
    }).emphasis,
    'success'
  );
  assert.equal(
    getNotificationVisualEmphasis({
      kind: 'SYSTEM_ROLLOVER',
      title: 'New Daily Briefing',
      description: 'Quests refreshed for today',
    }).emphasis,
    'warning'
  );
  assert.equal(
    getNotificationVisualEmphasis({
      kind: 'REWARD_UNLOCKED',
      title: 'Sync Failed',
      description: 'Error syncing offline event',
    }).emphasis,
    'error'
  );
  assert.equal(
    getNotificationVisualEmphasis({
      kind: 'ACHIEVEMENT_UNLOCKED',
      title: 'Achievement Unlocked',
      description: 'Milestone achieved',
    }).emphasis,
    'legendary'
  );
  assert.equal(
    getNotificationVisualEmphasis({
      kind: 'NEW_QUEST_AVAILABLE',
      title: 'Daily Quest Arrived',
      description: 'New directive ready',
    }).emphasis,
    'info'
  );

  // Verify FIFO stack order and single-item dismissal
  memStore.clear();
  const uid = 'uid_stack_test';
  enqueueSystemNotification(uid, {
    dedupeKey: 'stack_1',
    kind: 'NEW_QUEST_AVAILABLE',
    title: 'First',
    description: 'First notice',
  });
  enqueueSystemNotification(uid, {
    dedupeKey: 'stack_2',
    kind: 'QUEST_COMPLETED',
    title: 'Second',
    description: 'Second notice',
  });
  const loaded = loadSystemPopupState(uid);
  assert.equal(loaded.queue.length, 2);
  const afterDismiss = dismissNotificationById(uid, loaded.queue[0].id);
  assert.equal(afterDismiss.queue.length, 1);
  assert.equal(afterDismiss.queue[0].dedupeKey, 'stack_2');
});

test('8. Rapid repeated interactions: duplicate events are dropped and bounded queue preserves important alerts', () => {
  memStore.clear();
  const uid = 'uid_rapid_test';
  const prev = makeProfile({ ownerUid: uid });
  const next = makeProfile({ ownerUid: uid, overallXp: 1220 });

  // Rapid duplicate firing of the same event sourceKey
  let totalEnqueued = 0;
  for (let i = 0; i < 10; i++) {
    const res = handleVerifiedUnifiedEventNotification({
      expectedOwnerUid: uid,
      event: { eventId: `ev_dup_${i}`, sourceKey: 'task:rapid_1', type: 'TASK_COMPLETED', sourceRecordId: 'rapid_1' },
      result: { status: 'applied', xpAwarded: 20, coinsAwarded: 5, profile: next },
      previousProfile: prev,
    });
    totalEnqueued += res.enqueuedCount;
  }
  assert.equal(totalEnqueued, 1);

  // Burst of 30 routine notices after an important level-up must keep queue bounded and preserve important alert
  enqueueSystemNotification(uid, {
    dedupeKey: 'important_lvl_burst',
    kind: 'LEVEL_UP',
    title: 'Level 3 Reached!',
    description: 'Important promotion',
    important: true,
  });
  for (let i = 0; i < 30; i++) {
    enqueueSystemNotification(uid, {
      dedupeKey: `burst_routine_${i}`,
      kind: 'REWARD_UNLOCKED',
      title: `Routine ${i}`,
      description: 'Routine XP',
      important: false,
    });
  }
  const state = loadSystemPopupState(uid);
  assert.ok(state.queue.length <= 25);
  assert.ok(state.queue.some((item) => item.dedupeKey === 'important_lvl_burst'));
});

test('9. Mobile touch behavior: disables pointer parallax and reduces particle density', () => {
  assert.deepEqual(
    computeParallaxOffset(0.8, -0.6, { isTouchDevice: true, noAnim: false }),
    { x: 0, y: 0 }
  );
  const desktopOffset = computeParallaxOffset(0.5, -0.5, { isTouchDevice: false, noAnim: false, maxPx: 8 });
  assert.deepEqual(desktopOffset, { x: 4, y: -4 });

  assert.ok(
    resolveParticleCount('ambient', { noAnim: false, isTouchDevice: true }) <
      resolveParticleCount('ambient', { noAnim: false, isTouchDevice: false })
  );
  assert.ok(
    resolveParticleCount('levelUp', { noAnim: false, isTouchDevice: true }) <
      resolveParticleCount('levelUp', { noAnim: false, isTouchDevice: false })
  );

  const motionSrc = readProjectFile('src/features/gamification/systemPopup/hunterSystemMotion.tsx');
  assert.ok(motionSrc.includes('useIsTouchDevice'));
  assert.ok(motionSrc.includes('(pointer: coarse)'));
});

test('10. Reduced-motion preferences: zeroes particles & parallax and disables CSS motion keyframes', () => {
  assert.equal(resolveParticleCount('ambient', { noAnim: true, isTouchDevice: false }), 0);
  assert.equal(resolveParticleCount('levelUp', { noAnim: true, isTouchDevice: false }), 0);
  assert.equal(resolveParticleCount('achievement', { noAnim: true, isTouchDevice: false }), 0);
  assert.equal(resolveParticleCount('streak', { noAnim: true, isTouchDevice: false }), 0);
  assert.deepEqual(
    computeParallaxOffset(1, 1, { isTouchDevice: false, noAnim: true }),
    { x: 0, y: 0 }
  );

  const cssSrc = readProjectFile('src/index.css');
  assert.ok(cssSrc.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(cssSrc.includes('.ff-hunter-complete-sweep'));
  assert.ok(cssSrc.includes('.ff-hunter-streak-ring'));
  assert.ok(cssSrc.includes('.ff-hunter-important-flash'));
  assert.ok(cssSrc.includes('.ff-hunter-progress-pulse'));
});

test('11. Audio enabled/disabled states & no unrequested haptics: respects mute and zero navigator.vibrate', async () => {
  memStore.clear();
  resetSystemAudioEngineForTests();

  // Muted -> strictly silent
  const mutedCue = await playSystemCue('level_up', { ...DEFAULT_SYSTEM_AUDIO_PREFS, muted: true });
  assert.equal(mutedCue.sfxPlayed, false);
  assert.equal(mutedCue.voicePlayed, false);
  assert.equal(mutedCue.voiceSource, 'none');

  const mutedBriefing = await playBriefingNarration('Daily briefing ready.', {
    ...DEFAULT_SYSTEM_AUDIO_PREFS,
    muted: true,
  });
  assert.equal(mutedBriefing.sfxPlayed, false);
  assert.equal(mutedBriefing.voicePlayed, false);
  assert.equal(mutedBriefing.voiceSource, 'none');

  // Enabled without browser audio APIs -> graceful non-throwing fallback
  const enabledCue = await playSystemCue('quest_completed', {
    ...DEFAULT_SYSTEM_AUDIO_PREFS,
    muted: false,
    soundEnabled: true,
    voiceEnabled: true,
  });
  assert.equal(enabledCue.sfxPlayed, false);
  assert.equal(enabledCue.voicePlayed, false);

  // Verify zero unrequested navigator.vibrate calls in systemPopup components
  const filesToCheck = [
    'src/features/gamification/systemPopup/hunterMotionEffectsModel.ts',
    'src/features/gamification/systemPopup/hunterSystemMotion.tsx',
    'src/features/gamification/systemPopup/HunterSystemEventEffects.tsx',
    'src/features/gamification/systemPopup/HunterBriefingHudDecor.tsx',
    'src/features/gamification/systemPopup/DailyMissionBriefingModal.tsx',
    'src/features/gamification/systemPopup/SystemQuestPopup.tsx',
  ];
  for (const rel of filesToCheck) {
    const content = readProjectFile(rel);
    assert.ok(!content.includes('navigator.vibrate'), `Unexpected navigator.vibrate in ${rel}`);
  }
});
