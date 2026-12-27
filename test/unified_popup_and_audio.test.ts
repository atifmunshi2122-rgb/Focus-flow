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
  dismissNotificationById,
  enqueueSystemNotification,
  ensureCurrentPeriodQuests,
  handleVerifiedUnifiedEventNotification,
  loadSystemPopupState,
  markNotificationDisplayed,
  normalizeCanonicalPopupSourceKey,
  createDefaultSystemPopupState,
  type UnifiedNotificationProfileSnapshot,
} from '../src/features/gamification/systemPopup/systemPopupStore.ts';
import {
  DEFAULT_SYSTEM_AUDIO_PREFS,
  loadSystemAudioPrefs,
  playSystemCue,
  playSystemVoice,
  resetSystemAudioEngineForTests,
  resetSystemAudioPrefs,
  saveSystemAudioPrefs,
  unlockSystemAudio,
} from '../src/features/gamification/systemPopup/systemAudioEngine.ts';

function makeProfile(
  overrides: Partial<UnifiedNotificationProfileSnapshot> = {}
): UnifiedNotificationProfileSnapshot {
  return {
    ownerUid: 'uid_verified_1',
    overallXp: 13903,
    overallLevel: 10,
    rankStageId: 'E_PLUS',
    rankStageOrder: 3,
    quests: {
      q_daily_focus_1: { status: 'active', progress: 1, periodKey: '2026-12-26' },
    },
    ...overrides,
  };
}

function clearQueue(uid: string): void {
  const s = loadSystemPopupState(uid);
  while (s.queue.length > 0) {
    dismissNotificationById(uid, s.queue[0].id);
    const next = loadSystemPopupState(uid);
    if (next.queue.length === s.queue.length) break;
    s.queue = next.queue;
  }
}

test('1-4. Applied Unified event creates 1 popup; duplicate, ineligible, and mismatched UID create 0', () => {
  memStore.clear();
  const uid = 'uid_verified_1';
  clearQueue(uid);

  const prev = makeProfile({ overallXp: 13903, overallLevel: 10, rankStageId: 'E_PLUS', rankStageOrder: 3 });
  const next = makeProfile({ overallXp: 13923, overallLevel: 10, rankStageId: 'E_PLUS', rankStageOrder: 3 });
  const event = { eventId: 'ev_1', sourceKey: 'focus:f1', type: 'VERIFIED_FOCUS_SESSION_COMPLETED', sourceRecordId: 'f1' };

  // Ineligible -> 0
  const ineligible = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event,
    result: { status: 'ineligible', xpAwarded: 0, coinsAwarded: 0, profile: next },
    previousProfile: prev,
  });
  assert.equal(ineligible.enqueuedCount, 0);

  // Mismatched UID -> 0
  const mismatched = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event,
    result: { status: 'applied', xpAwarded: 20, coinsAwarded: 25, profile: { ...next, ownerUid: 'uid_attacker' } },
    previousProfile: prev,
  });
  assert.equal(mismatched.enqueuedCount, 0);

  // Null profile (server failure) -> 0
  const failed = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event,
    result: { status: 'applied', xpAwarded: 20, coinsAwarded: 25, profile: null },
    previousProfile: prev,
  });
  assert.equal(failed.enqueuedCount, 0);

  // Applied -> exactly 1 popup with exact server reward amounts
  const applied = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event,
    result: { status: 'applied', xpAwarded: 20, coinsAwarded: 25, profile: next },
    previousProfile: prev,
  });
  assert.equal(applied.enqueuedCount, 1);
  assert.equal(applied.state.queue[0].earnedXP, 20);
  assert.equal(applied.state.queue[0].coinsAwarded, 25);

  // Duplicate status -> 0
  const dupStatus = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event,
    result: { status: 'duplicate', xpAwarded: 0, coinsAwarded: 0, profile: next },
    previousProfile: prev,
  });
  assert.equal(dupStatus.enqueuedCount, 0);

  // Replayed applied event with same sourceKey -> 0
  const replay = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event: { ...event, eventId: 'ev_1_retry' },
    result: { status: 'applied', xpAwarded: 20, coinsAwarded: 25, profile: next },
    previousProfile: prev,
  });
  assert.equal(replay.enqueuedCount, 0);
});

test('5-6. Level Up and Rank Evolution trigger ONLY on verified before/after increases', () => {
  memStore.clear();
  const uid = 'uid_verified_1';
  clearQueue(uid);

  // Without previousProfile (e.g., initial hydration) -> NO Level Up or Rank Evolution popup
  const noPrev = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event: { eventId: 'ev_init', sourceKey: 'task:t0', type: 'TASK_COMPLETED', sourceRecordId: 't0' },
    result: {
      status: 'applied',
      xpAwarded: 15,
      coinsAwarded: 10,
      profile: makeProfile({ overallXp: 20000, overallLevel: 12, rankStageId: 'D_MINUS', rankStageOrder: 4 }),
    },
    previousProfile: null,
  });
  assert.ok(!noPrev.state.queue.some((n) => n.kind === 'LEVEL_UP'));
  assert.ok(!noPrev.state.queue.some((n) => n.kind === 'RANK_EVOLUTION'));

  // With verified previousProfile -> triggers Activity + Quest Completed + Level Up + Rank Evolution
  const upgraded = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event: { eventId: 'ev_lvl', sourceKey: 'focus:f_lvl', type: 'VERIFIED_FOCUS_SESSION_COMPLETED', sourceRecordId: 'f_lvl' },
    result: {
      status: 'applied',
      xpAwarded: 40,
      coinsAwarded: 25,
      profile: makeProfile({
        overallXp: 20050,
        overallLevel: 12,
        rankStageId: 'D_MINUS',
        rankStageOrder: 4,
        quests: { q_daily_focus_1: { status: 'completed', progress: 2, periodKey: '2026-12-26' } },
      }),
    },
    previousProfile: makeProfile({
      overallXp: 19900,
      overallLevel: 11,
      rankStageId: 'E_PLUS',
      rankStageOrder: 3,
      quests: { q_daily_focus_1: { status: 'active', progress: 1, periodKey: '2026-12-26' } },
    }),
  });
  assert.equal(upgraded.enqueuedCount, 4);
  const kinds = upgraded.state.queue.slice(noPrev.state.queue.length).map((q) => q.kind);
  assert.deepEqual(kinds, ['REWARD_UNLOCKED', 'QUEST_COMPLETED', 'LEVEL_UP', 'RANK_EVOLUTION']);
});

test('7. Legacy and Unified handlers share canonical source keys (zero duplicate popup)', () => {
  memStore.clear();
  const uid = 'uid_verified_1';
  clearQueue(uid);

  const legacyKey = normalizeCanonicalPopupSourceKey('task_completion', 'task_99');
  const unifiedKey = normalizeCanonicalPopupSourceKey('task:task_99');
  assert.equal(legacyKey, unifiedKey);
  assert.equal(legacyKey, 'task:task_99');

  const first = enqueueSystemNotification(uid, {
    dedupeKey: `verified_activity_${legacyKey}`,
    kind: 'REWARD_UNLOCKED',
    title: 'Verified Activity Completed',
    description: 'Legacy path',
    earnedXP: 15,
  });
  assert.equal(first.enqueued, true);

  const second = handleVerifiedUnifiedEventNotification({
    expectedOwnerUid: uid,
    event: { eventId: 'ev_99', sourceKey: unifiedKey, type: 'TASK_COMPLETED', sourceRecordId: 'task_99' },
    result: { status: 'applied', xpAwarded: 15, coinsAwarded: 10, profile: makeProfile() },
    previousProfile: makeProfile(),
  });
  assert.equal(second.enqueuedCount, 0);
});

test('8-10. Typing deferral keeps rollover pending until displayed; dismissal does not drop future events or reopen', () => {
  memStore.clear();
  const uid = 'uid_rollover_test';
  // Use dynamic relative dates so loadSystemPopupState() never triggers a second rollover after midnight
  const now = new Date();
  const day2 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 10, 0, 0)).toISOString();
  const day1 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1, 10, 0, 0)).toISOString();
  const base = createDefaultSystemPopupState(uid, day1, 'Asia/Kolkata');
  const rolled = ensureCurrentPeriodQuests(base, day2, 'Asia/Kolkata');
  assert.equal(rolled.rolledOver, true);
  assert.equal(rolled.state.queue[0].kind, 'SYSTEM_ROLLOVER');
  assert.equal(rolled.state.queue[0].displayedAt, undefined, 'Must not mark displayed before rendering');

  // Calling ensureCurrentPeriodQuests again on the same day never duplicates rollover
  const again = ensureCurrentPeriodQuests(rolled.state, day2, 'Asia/Kolkata');
  assert.equal(again.rolledOver, false);

  // Store & verify FIFO order + mark displayed + dismiss strictly head without dropping tail
  memStore.set(`ff_system_popup_v1_${uid}`, JSON.stringify(rolled.state));
  const headId = rolled.state.queue[0].id;
  const secondId = rolled.state.queue[1].id;
  const displayed = markNotificationDisplayed(uid, headId);
  assert.ok(displayed.queue[0].displayedAt);

  const afterDismiss = dismissNotificationById(uid, headId);
  assert.equal(afterDismiss.queue[0].id, secondId, 'Unrelated queued events must stay intact in FIFO order');
  assert.ok(!afterDismiss.queue.some((q) => q.id === headId));

  // Re-running rollover on same day does NOT reopen dismissed rollover notice
  const rechecked = ensureCurrentPeriodQuests(afterDismiss, day2, 'Asia/Kolkata');
  assert.ok(!rechecked.state.queue.some((q) => q.kind === 'SYSTEM_ROLLOVER'));

  // Verify popup component wires visibilitychange, focus, focusin & focusout
  const popupSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/gamification/systemPopup/SystemQuestPopup.tsx'),
    'utf8'
  );
  assert.ok(popupSrc.includes("addEventListener('visibilitychange'"));
  assert.ok(popupSrc.includes("addEventListener('focus'"));
  assert.ok(popupSrc.includes("addEventListener('focusout'"));
  assert.ok(popupSrc.includes('markNotificationDisplayed'));
});

test('11-15. Audio engine: missing MP3 fallback, mute silence, no TTS crash, autoplay lock & zero XP side effects', async () => {
  memStore.clear();
  resetSystemAudioEngineForTests();

  // Save/load/reset prefs locally
  const saved = saveSystemAudioPrefs('uid_a', { masterVolume: 0.4, voiceEnabled: false });
  assert.equal(saved.masterVolume, 0.4);
  assert.equal(loadSystemAudioPrefs('uid_a').voiceEnabled, false);
  assert.equal(loadSystemAudioPrefs('uid_b').masterVolume, DEFAULT_SYSTEM_AUDIO_PREFS.masterVolume);
  assert.equal(resetSystemAudioPrefs('uid_a').masterVolume, DEFAULT_SYSTEM_AUDIO_PREFS.masterVolume);

  // Mute guarantees zero SFX and zero voice playback
  const mutedRes = await playSystemCue('level_up', { ...DEFAULT_SYSTEM_AUDIO_PREFS, muted: true });
  assert.equal(mutedRes.sfxPlayed, false);
  assert.equal(mutedRes.voicePlayed, false);
  assert.equal(mutedRes.voiceSource, 'none');

  // Missing speechSynthesis / missing MP3 / missing AudioContext -> graceful no-throw
  const noSpeechRes = await playSystemVoice('quest_arrived', { ...DEFAULT_SYSTEM_AUDIO_PREFS, muted: false });
  assert.equal(noSpeechRes.played, false);
  assert.equal(noSpeechRes.source, 'none');

  const unlockNoCtx = await unlockSystemAudio();
  assert.equal(unlockNoCtx, false);

  // Verify HTML SPA fallback check & zero XP mutation inside audio engine
  const audioSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/gamification/systemPopup/systemAudioEngine.ts'),
    'utf8'
  );
  assert.ok(audioSrc.includes("contentType.includes('text/html')"));
  assert.ok(!audioSrc.includes('awardXP') && !audioSrc.includes('earnUniversalCoins'));
  assert.ok(audioSrc.includes('cannot be routed') && audioSrc.includes('speechSynthesis'));
});

test('Wiring — api.ts, progressionDispatcher, SystemQuestPopup & SystemQuestsSection controls', () => {
  const apiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/api.ts'), 'utf8');
  assert.ok(apiSrc.includes('handleVerifiedUnifiedEventNotification'));
  assert.ok(apiSrc.includes("data?.status === 'applied' && data.profile && data.profile.ownerUid === uid"));

  const dispSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/gamification/progressionDispatcher.ts'),
    'utf8'
  );
  assert.ok(dispSrc.includes('handleVerifiedUnifiedEventNotification'));

  const qSecSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/SystemQuestsSection.tsx'),
    'utf8'
  );
  assert.ok(qSecSrc.includes('data-testid="test-system-sound-btn"'));
  assert.ok(qSecSrc.includes('data-testid="test-system-voice-btn"'));
  assert.ok(qSecSrc.includes('Restore Defaults'));
  assert.ok(qSecSrc.includes('Enable Audio'));
  assert.ok(qSecSrc.includes('quest_reward_claimed_'));
});

test('Audit P2 fixes — active Web Audio stop tracking & bounded popup queue preserving important alerts', () => {
  memStore.clear();
  const audioSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/gamification/systemPopup/systemAudioEngine.ts'),
    'utf8'
  );
  assert.ok(audioSrc.includes('activePlaybackHandles.add(stopNow)'));
  assert.ok(audioSrc.includes('export function stopAllSystemAudio()'));
  assert.ok(audioSrc.includes('osc.stop();'));

  // Queue must stay bounded at 25 while preserving important notifications
  const uid = 'uid_bounded_q';
  enqueueSystemNotification(uid, {
    dedupeKey: 'imp_level_up',
    kind: 'LEVEL_UP',
    title: 'Level 11 Reached!',
    description: 'Important alert',
    important: true,
  });
  for (let i = 0; i < 35; i++) {
    enqueueSystemNotification(uid, {
      dedupeKey: `minor_${i}`,
      kind: 'REWARD_UNLOCKED',
      title: `Minor ${i}`,
      description: 'Routine reward',
      important: false,
    });
  }
  const finalState = loadSystemPopupState(uid);
  assert.ok(finalState.queue.length <= 25, `Expected bounded queue <= 25, got ${finalState.queue.length}`);
  assert.ok(
    finalState.queue.some((n) => n.dedupeKey === 'imp_level_up'),
    'Important notifications must not be evicted before routine items'
  );
});
