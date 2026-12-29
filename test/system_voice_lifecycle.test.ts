import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SYSTEM_AUDIO_PREFS,
  describeSystemVoiceFailure,
  getSystemAudioEngineState,
  getSystemVoiceCueMessage,
  loadSystemAudioPrefs,
  playBriefingNarration,
  playSystemCue,
  resetSystemAudioEngineForTests,
  resetSystemAudioPrefs,
  saveSystemAudioPrefs,
  setSpeechStartTimeoutsForTests,
  speakBriefingOnUserGesture,
  speakSystemVoiceFromUserGesture,
  stopAllSystemVoice,
  subscribeSystemAudioPrefsChanged,
  unlockSystemAudio,
  type SystemAudioPrefs,
} from '../src/features/gamification/systemPopup/systemAudioEngine.ts';
import {
  createDefaultSystemPopupState,
  loadSystemPopupState,
  saveSystemPopupState,
} from '../src/features/gamification/systemPopup/systemPopupStore.ts';
import { buildBriefingNarrationScript } from '../src/features/gamification/systemPopup/dailyMissionBriefing.ts';

interface MockUtterance {
  text: string;
  voice: SpeechSynthesisVoice | null;
  lang: string;
  rate: number;
  pitch: number;
  volume: number;
  onstart: ((ev?: unknown) => void) | null;
  onend: ((ev?: unknown) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
}

function installMockBrowserEnv(options?: {
  withSpeech?: boolean;
  withAudioContext?: boolean;
  voices?: Array<{ voiceURI: string; name: string; lang: string }>;
  cancelEmitsErrorOnLast?: boolean;
}) {
  const withSpeech = options?.withSpeech !== false;
  const withAudioContext = options?.withAudioContext !== false;
  const voices = options?.voices ?? [
    { voiceURI: 'en-gb-natural', name: 'Google UK English Male', lang: 'en-GB' },
    { voiceURI: 'en-us-std', name: 'US English', lang: 'en-US' },
  ];

  const origWindow = globalThis.window;
  const origLocalStorage = globalThis.localStorage;
  const origUtterance = (globalThis as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;
  const origCustomEvent = globalThis.CustomEvent;

  const memStore = new Map<string, string>();
  const eventTarget = new EventTarget();
  const utterances: MockUtterance[] = [];
  let cancelCount = 0;
  let resumeCalls = 0;
  const synthState = { speaking: false, pending: false, paused: false };

  class FakeUtterance implements MockUtterance {
    text: string;
    voice: SpeechSynthesisVoice | null = null;
    lang = '';
    rate = 1;
    pitch = 1;
    volume = 1;
    onstart: ((ev?: unknown) => void) | null = null;
    onend: ((ev?: unknown) => void) | null = null;
    onerror: ((ev: { error?: string }) => void) | null = null;
    constructor(text: string) {
      this.text = text;
    }
  }

  class FakeAudioContext {
    state: AudioContextState = 'suspended';
    sampleRate = 44100;
    currentTime = 0;
    destination = {};
    async resume() {
      resumeCalls += 1;
      this.state = 'running';
    }
  }

  const fakeSynth = {
    get speaking() {
      return synthState.speaking;
    },
    get pending() {
      return synthState.pending;
    },
    get paused() {
      return synthState.paused;
    },
    getVoices: () => voices as unknown as SpeechSynthesisVoice[],
    speak: (u: MockUtterance) => {
      utterances.push(u);
      synthState.pending = true;
    },
    cancel: () => {
      cancelCount += 1;
      const last = utterances[utterances.length - 1];
      synthState.speaking = false;
      synthState.pending = false;
      if (options?.cancelEmitsErrorOnLast && last?.onerror) {
        last.onerror({ error: 'canceled' });
      }
    },
    resume: () => {
      synthState.paused = false;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const fakeWindow: Record<string, unknown> = {
    addEventListener: eventTarget.addEventListener.bind(eventTarget),
    removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
    dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget),
    setTimeout,
    clearTimeout,
  };
  if (withSpeech) {
    fakeWindow.speechSynthesis = fakeSynth;
  }
  if (withAudioContext) {
    fakeWindow.AudioContext = FakeAudioContext;
  }

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: fakeWindow,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => memStore.set(k, String(v)),
      removeItem: (k: string) => memStore.delete(k),
      clear: () => memStore.clear(),
    },
  });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
    configurable: true,
    value: withSpeech ? FakeUtterance : undefined,
  });
  if (typeof globalThis.CustomEvent === 'undefined') {
    Object.defineProperty(globalThis, 'CustomEvent', {
      configurable: true,
      value: class CustomEvent<T = unknown> extends Event {
        detail: T;
        constructor(type: string, init?: { detail: T }) {
          super(type);
          this.detail = init?.detail as T;
        }
      },
    });
  }

  resetSystemAudioEngineForTests();

  const restore = () => {
    resetSystemAudioEngineForTests();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origLocalStorage });
    Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
      configurable: true,
      value: origUtterance,
    });
    Object.defineProperty(globalThis, 'CustomEvent', { configurable: true, value: origCustomEvent });
  };

  return {
    utterances,
    synthState,
    getCancelCount: () => cancelCount,
    getResumeCalls: () => resumeCalls,
    restore,
  };
}

const activePrefs: SystemAudioPrefs = {
  ...DEFAULT_SYSTEM_AUDIO_PREFS,
  muted: false,
  voiceEnabled: true,
  soundEnabled: false,
  masterVolume: 0.8,
  voiceVolume: 0.9,
};

test('1-2. onstart confirms speaking & source=tts; onend marks completed; onend without onstart marks failed', () => {
  const env = installMockBrowserEnv();
  try {
    const attempt = speakSystemVoiceFromUserGesture('System online.', activePrefs);
    assert.equal(attempt.accepted, true);
    assert.equal(env.utterances.length, 1);

    // Before onstart: MUST be queued and NEVER claim tts playback yet
    let s = getSystemAudioEngineState();
    assert.equal(s.speechStatus, 'queued');
    assert.equal(s.isSpeaking, false);
    assert.equal(s.lastPlaybackSource, 'none');

    // Browser fires onstart -> speaking & confirmed tts
    env.utterances[0].onstart?.();
    s = getSystemAudioEngineState();
    assert.equal(s.speechStatus, 'speaking');
    assert.equal(s.isSpeaking, true);
    assert.equal(s.lastPlaybackSource, 'tts');
    assert.equal(s.speechAutoplayBlocked, false);

    // Browser fires onend -> completed
    env.utterances[0].onend?.();
    s = getSystemAudioEngineState();
    assert.equal(s.speechStatus, 'completed');
    assert.equal(s.isSpeaking, false);

    // Second attempt: browser fires onend WITHOUT onstart -> failed (ended_without_start)
    speakSystemVoiceFromUserGesture('Second phrase.', activePrefs);
    env.utterances[1].onend?.();
    s = getSystemAudioEngineState();
    assert.equal(s.speechStatus, 'failed');
    assert.equal(s.lastPlaybackError, 'ended_without_start');
    assert.equal(s.lastPlaybackSource, 'none');
  } finally {
    env.restore();
  }
});

test('3-4. not-allowed sets speechAutoplayBlocked; other synthesis errors map cleanly', () => {
  const env = installMockBrowserEnv();
  try {
    speakSystemVoiceFromUserGesture('Blocked phrase.', activePrefs);
    env.utterances[0].onerror?.({ error: 'not-allowed' });
    let s = getSystemAudioEngineState();
    assert.equal(s.speechStatus, 'blocked');
    assert.equal(s.speechAutoplayBlocked, true);
    assert.equal(s.audioContextBlocked, false);
    assert.equal(s.lastPlaybackSource, 'blocked');
    assert.equal(s.lastPlaybackError, 'not-allowed');
    assert.ok(describeSystemVoiceFailure(s.lastPlaybackError).includes('blocked'));

    // Non-autoplay synthesis error -> failed (NOT speechAutoplayBlocked)
    speakSystemVoiceFromUserGesture('Network failure phrase.', activePrefs);
    env.utterances[1].onerror?.({ error: 'voice-unavailable' });
    s = getSystemAudioEngineState();
    assert.equal(s.speechStatus, 'failed');
    assert.equal(s.lastPlaybackError, 'voice-unavailable');
    assert.equal(s.isSpeaking, false);
  } finally {
    env.restore();
  }
});

test('5-6. Silent browser suppression triggers bounded watchdog on BOTH automatic and user-gesture speech', async () => {
  const env = installMockBrowserEnv();
  try {
    setSpeechStartTimeoutsForTests({ userGestureMs: 35, autoplayMs: 30 });

    // (a) Automatic briefing narration silently suppressed -> blocked + speech_start_timeout
    await playBriefingNarration('Auto briefing.', activePrefs, { playChime: false });
    assert.equal(getSystemAudioEngineState().speechStatus, 'queued');
    await new Promise((r) => setTimeout(r, 60));
    let s = getSystemAudioEngineState();
    assert.equal(s.speechStatus, 'blocked');
    assert.equal(s.speechAutoplayBlocked, true);
    assert.equal(s.lastPlaybackError, 'speech_start_timeout');

    // (b) Explicit user-gesture speech silently suppressed -> failed + speech_start_timeout
    const res = speakBriefingOnUserGesture('User click test.', activePrefs);
    assert.equal(res.accepted, true);
    assert.equal(getSystemAudioEngineState().speechStatus, 'queued');
    await new Promise((r) => setTimeout(r, 70));
    s = getSystemAudioEngineState();
    assert.equal(s.speechStatus, 'failed');
    assert.equal(s.speechAutoplayBlocked, false);
    assert.equal(s.lastPlaybackError, 'speech_start_timeout');
  } finally {
    env.restore();
  }
});

test('7. AudioContext unlockSystemAudio() NEVER clears speechAutoplayBlocked or speech errors', async () => {
  const env = installMockBrowserEnv({ withAudioContext: true });
  try {
    speakSystemVoiceFromUserGesture('Will be denied.', activePrefs);
    env.utterances[0].onerror?.({ error: 'not-allowed' });
    assert.equal(getSystemAudioEngineState().speechAutoplayBlocked, true);
    assert.equal(getSystemAudioEngineState().lastPlaybackError, 'not-allowed');

    // Unlocking Web Audio succeeds, but MUST NOT clear speechAutoplayBlocked or lastPlaybackError
    const unlocked = await unlockSystemAudio();
    assert.equal(unlocked, true);
    const s = getSystemAudioEngineState();
    assert.equal(s.contextState, 'running');
    assert.equal(s.audioContextBlocked, false);
    assert.equal(s.speechAutoplayBlocked, true);
    assert.equal(s.lastPlaybackError, 'not-allowed');
    assert.equal(s.speechStatus, 'blocked');
  } finally {
    env.restore();
  }
});

test('8-9. Repeated clicks & cancel: stale callbacks from older utterances cannot corrupt newer state', () => {
  const env = installMockBrowserEnv({ cancelEmitsErrorOnLast: true });
  try {
    const first = speakSystemVoiceFromUserGesture('First attempt.', activePrefs);
    const second = speakSystemVoiceFromUserGesture('Second attempt.', activePrefs);
    assert.ok(second.attemptId > first.attemptId);
    assert.equal(getSystemAudioEngineState().speechStatus, 'queued');

    // Stale onstart & onerror from first utterance MUST be ignored
    env.utterances[0].onstart?.();
    assert.equal(getSystemAudioEngineState().speechStatus, 'queued');
    assert.equal(getSystemAudioEngineState().lastPlaybackSource, 'none');

    env.utterances[0].onerror?.({ error: 'synthesis-failed' });
    assert.equal(getSystemAudioEngineState().speechStatus, 'queued');
    assert.equal(getSystemAudioEngineState().lastPlaybackError, null);

    // Active second utterance starts cleanly
    env.utterances[1].onstart?.();
    assert.equal(getSystemAudioEngineState().speechStatus, 'speaking');
    assert.equal(getSystemAudioEngineState().lastPlaybackSource, 'tts');

    // Stop invalidates callbacks from second utterance
    stopAllSystemVoice();
    assert.equal(getSystemAudioEngineState().speechStatus, 'cancelled');
    assert.equal(getSystemAudioEngineState().isSpeaking, false);

    // Late onstart/onend from cancelled utterance cannot revert cancelled state
    env.utterances[1].onstart?.();
    env.utterances[1].onend?.();
    assert.equal(getSystemAudioEngineState().speechStatus, 'cancelled');
    assert.equal(getSystemAudioEngineState().isSpeaking, false);
  } finally {
    env.restore();
  }
});

test('10 & 13. Same-tab preference bus syncs Settings & Command Center and isolates by UID', () => {
  const env = installMockBrowserEnv();
  try {
    const uidASeen: Array<{ voiceEnabled: boolean; muted: boolean; reason: string }> = [];
    const uidBSeen: Array<{ voiceEnabled: boolean; muted: boolean; reason: string }> = [];

    const unsubA1 = subscribeSystemAudioPrefsChanged('uid_alpha', (p, reason) => {
      uidASeen.push({ voiceEnabled: p.voiceEnabled, muted: p.muted, reason });
    });
    const unsubA2 = subscribeSystemAudioPrefsChanged('uid_alpha', (p, reason) => {
      uidASeen.push({ voiceEnabled: p.voiceEnabled, muted: p.muted, reason });
    });
    const unsubB = subscribeSystemAudioPrefsChanged('uid_beta', (p, reason) => {
      uidBSeen.push({ voiceEnabled: p.voiceEnabled, muted: p.muted, reason });
    });

    // Save for uid_alpha notifies both uid_alpha consumers (Settings + Command Center) and NOT uid_beta
    saveSystemAudioPrefs('uid_alpha', { voiceEnabled: false, voiceVolume: 0.45 });
    assert.equal(uidASeen.length, 2);
    assert.equal(uidASeen[0].voiceEnabled, false);
    assert.equal(uidASeen[0].reason, 'save');
    assert.equal(uidBSeen.length, 0);
    assert.equal(loadSystemAudioPrefs('uid_beta').voiceEnabled, true);

    // Reset broadcasts defaults with reason='reset'
    resetSystemAudioPrefs('uid_alpha');
    assert.equal(uidASeen.length, 4);
    assert.equal(uidASeen[2].voiceEnabled, true);
    assert.equal(uidASeen[2].reason, 'reset');
    assert.equal(uidBSeen.length, 0);

    unsubA1();
    unsubA2();
    unsubB();
  } finally {
    env.restore();
  }
});

test('11-12. Mute/disabled never invokes speak(); missing SpeechSynthesis returns speech_unsupported', () => {
  const env = installMockBrowserEnv({ withSpeech: true });
  try {
    const muted = speakSystemVoiceFromUserGesture('Should not speak.', { ...activePrefs, muted: true });
    assert.equal(muted.accepted, false);
    assert.equal(muted.reason, 'muted_or_disabled');
    assert.equal(env.utterances.length, 0);

    const disabled = speakSystemVoiceFromUserGesture('Should not speak.', {
      ...activePrefs,
      voiceEnabled: false,
    });
    assert.equal(disabled.accepted, false);
    assert.equal(disabled.reason, 'muted_or_disabled');
    assert.equal(env.utterances.length, 0);
  } finally {
    env.restore();
  }

  const noSpeechEnv = installMockBrowserEnv({ withSpeech: false });
  try {
    const unsupported = speakSystemVoiceFromUserGesture('No speech API.', activePrefs);
    assert.equal(unsupported.accepted, false);
    assert.equal(unsupported.reason, 'speech_unsupported');
    assert.equal(getSystemAudioEngineState().speechSupported, false);
    assert.equal(getSystemAudioEngineState().speechStatus, 'failed');
  } finally {
    noSpeechEnv.restore();
  }
});

test('14. Voice playback & preference updates have zero XP/Coin side effects and ignore HTML SPA fallbacks', async () => {
  const env = installMockBrowserEnv({ withSpeech: true, withAudioContext: true });
  const origFetch = globalThis.fetch;
  try {
    const uid = 'uid_xp_guard';
    const baseState = createDefaultSystemPopupState(uid, '2026-12-27T06:00:00.000Z', 'Asia/Kolkata');
    saveSystemPopupState(baseState);
    const beforeXp = loadSystemPopupState(uid).totalXP;

    // Mock fetch returning HTTP 200 text/html SPA fallback for MP3 URL
    globalThis.fetch = (async () =>
      new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })) as typeof fetch;

    const cueRes = await playSystemCue('system_online', activePrefs, { voiceOnly: true });
    assert.equal(cueRes.voiceSource, 'tts', 'HTML SPA fallback must never be treated as MP3');
    assert.equal(env.utterances.length, 1);

    env.utterances[0].onstart?.();
    env.utterances[0].onend?.();

    const afterXp = loadSystemPopupState(uid).totalXP;
    assert.equal(afterXp, beforeXp, 'Voice playback must never mutate XP');
  } finally {
    globalThis.fetch = origFetch;
    env.restore();
  }
});

test('12. Hindi (hi) and Bangla (bn) voiceLanguage selects matching voice/lang and localizes scripts', () => {
  const env = installMockBrowserEnv();
  try {
    const uid = 'uid_lang_test';
    const hiSaved = saveSystemAudioPrefs(uid, { voiceLanguage: 'hi', muted: false, voiceEnabled: true });
    assert.equal(hiSaved.voiceLanguage, 'hi');
    assert.equal(loadSystemAudioPrefs(uid).voiceLanguage, 'hi');

    const hiCue = getSystemVoiceCueMessage('system_online', 'hi');
    assert.ok(hiCue.includes('सिस्टम ऑनलाइन'));
    const bnCue = getSystemVoiceCueMessage('system_online', 'bn');
    assert.ok(bnCue.includes('সিস্টেম অনলাইন'));

    const hiRes = speakSystemVoiceFromUserGesture(hiCue, hiSaved);
    assert.equal(hiRes.accepted, true);
    assert.equal(env.utterances[0].lang, 'hi-IN');

    const bnSaved = saveSystemAudioPrefs(uid, { voiceLanguage: 'bn' });
    const bnRes = speakSystemVoiceFromUserGesture(bnCue, bnSaved);
    assert.equal(bnRes.accepted, true);
    assert.equal(env.utterances[1].lang, 'bn-IN');

    const bnScript = buildBriefingNarrationScript({
      quests: { activeDaily: [], availableDaily: [], completedDaily: [], weeklyQuests: [] },
      tasksSummary: {
        totalUnfinished: 0,
        overdueCount: 0,
        dueTodayCount: 0,
        highPriorityCount: 0,
        completedTodayCount: null,
        priorityTasks: [],
        remainingTasks: [],
        upcomingTasks: [],
      },
      mode: 'priority',
      language: 'bn',
    });
    assert.ok(bnScript.includes('সিস্টেম অনলাইন'));
    assert.ok(bnScript.includes('মিশন ব্রিফিং'));
  } finally {
    env.restore();
  }
});
