/**
 * FocusFlow — Original Holographic System Audio & Voice Engine
 *
 * Technical Architecture (Zero paid APIs, Zero external servers, Local-only prefs):
 * 1. Synthesized Web Audio SFX: original metallic chimes, sub-bass impacts, shimmering
 *    pads, and a generated stereo convolution reverb impulse response (no clipping).
 * 2. Optional MP3 Voice Pack (`public/audio/system/*.mp3`): loaded on demand and routed
 *    through warm low-shelf EQ + synthesized cathedral reverb + compressor. Missing
 *    assets (including HTML SPA fallback responses) are cached as absent and gracefully
 *    fall back without crashing.
 * 3. Reliable Browser SpeechSynthesis Lifecycle (`window.speechSynthesis`):
 *    - Synchronous user-gesture invocation (`speakSystemVoiceFromUserGesture` /
 *      `speakBriefingOnUserGesture`) that calls `speechSynthesis.speak()` immediately
 *      inside the click stack without awaiting AudioContext or voice enumeration.
 *    - Independent state tracking for Web Audio (`audioContextBlocked`) vs. browser
 *      SpeechSynthesis (`speechAutoplayBlocked`, `speechStatus`, `lastSpeechAttemptId`).
 *    - Monotonic attempt IDs so stale callbacks or timers from older utterances can
 *      never corrupt the status of a newer attempt.
 *    - Bounded start watchdog for BOTH automatic and explicit user-triggered speech.
 *    - Playback is confirmed ONLY when `utterance.onstart` fires for the active attempt.
 *
 * IMPORTANT: Browser `speechSynthesis` audio output cannot be routed through the Web
 * Audio graph reliably, so synthesized cathedral reverb applies to MP3 voice-pack clips
 * and Web Audio SFX only — NEVER claimed for direct browser TTS fallback.
 */

import {
  normalizeAudioPrefsUid,
  publishSystemAudioPrefsChanged,
  subscribeSystemAudioPrefsChanged,
  SYSTEM_AUDIO_PREFS_EVENT,
  type SystemAudioPreferenceEventDetail,
  type SystemVoiceLanguage,
} from './systemAudioPreferenceBus.ts';

export type { SystemVoiceLanguage };

export {
  publishSystemAudioPrefsChanged,
  subscribeSystemAudioPrefsChanged,
  SYSTEM_AUDIO_PREFS_EVENT,
  type SystemAudioPreferenceEventDetail,
};

export type SystemAudioCue =
  | 'quest_arrived'
  | 'weekly_arrived'
  | 'quest_completed'
  | 'level_up'
  | 'rank_evolution'
  | 'system_rollover'
  | 'system_online';

export type VoiceAttemptStatus =
  | 'idle'
  | 'queued'
  | 'speaking'
  | 'completed'
  | 'blocked'
  | 'failed'
  | 'cancelled';

export type VoiceFailureCode =
  | 'speech_unsupported'
  | 'muted_or_disabled'
  | 'speech_start_timeout'
  | 'not-allowed'
  | 'network'
  | 'language-unavailable'
  | 'voice-unavailable'
  | 'synthesis-failed'
  | 'audio-busy'
  | 'invalid-argument'
  | 'speech_error'
  | 'ended_without_start';

export interface SystemAudioPrefs {
  soundEnabled: boolean;
  voiceEnabled: boolean;
  masterVolume: number; // 0..1
  soundVolume: number; // 0..1
  voiceVolume: number; // 0..1
  selectedVoiceURI: string | null;
  voiceLanguage: SystemVoiceLanguage;
  voiceRate: number; // 0.65..1.3
  voicePitch: number; // 0.5..1.5
  muted: boolean;
}

export interface VoiceStartupDiagnostics {
  attemptId: number;
  voicesCount: number;
  selectedVoiceName: string | null;
  selectedVoiceLang: string | null;
  synthPausedBefore: boolean;
  synthPendingBefore: boolean;
  synthSpeakingBefore: boolean;
  onstartLatencyMs: number | null;
  errorCode: string | null;
  timedOut: boolean;
  isAutoplayAttempt: boolean;
  recordedAt: string;
}

export interface SystemAudioEngineState {
  contextState: 'uninitialized' | 'running' | 'suspended' | 'unsupported';
  /** Web Audio / AudioContext autoplay block state ONLY (never mutated by TTS). */
  audioContextBlocked: boolean;
  /** Browser SpeechSynthesis autoplay / permission block state ONLY (never cleared by AudioContext unlock). */
  speechAutoplayBlocked: boolean;
  /** Derived backward-compatible flag (`audioContextBlocked || speechAutoplayBlocked`). */
  autoplayBlocked: boolean;
  speechSupported: boolean;
  isSpeaking: boolean;
  /** Current SpeechSynthesis lifecycle status for the latest attempt. */
  speechStatus: VoiceAttemptStatus;
  /** Monotonic identifier for the active/latest SpeechSynthesis attempt. */
  lastSpeechAttemptId: number;
  availableVoicePackCues: SystemAudioCue[];
  lastPlaybackSource: 'none' | 'mp3' | 'tts' | 'sfx_only' | 'muted' | 'blocked';
  lastPlaybackError: VoiceFailureCode | null;
  lastVoiceDiagnostics?: VoiceStartupDiagnostics | null;
}

export interface VoiceAttemptResult {
  accepted: boolean;
  /** Backward-compatible alias for `accepted` (means queued with browser, NOT confirmed audible). */
  played: boolean;
  attemptId: number;
  blockedByAutoplay?: boolean;
  reason?: VoiceFailureCode;
}

export interface SystemPlaybackResult {
  sfxPlayed: boolean;
  voicePlayed: boolean;
  voiceSource: 'mp3' | 'tts' | 'none';
  blockedByAutoplay: boolean;
  audioContextBlocked?: boolean;
  speechAutoplayBlocked?: boolean;
  attemptId?: number;
  reason?: string;
}

export const DEFAULT_SYSTEM_AUDIO_PREFS: SystemAudioPrefs = {
  soundEnabled: true,
  voiceEnabled: true,
  masterVolume: 0.72,
  soundVolume: 0.75,
  voiceVolume: 0.9,
  selectedVoiceURI: null,
  voiceLanguage: 'en',
  voiceRate: 0.9,
  voicePitch: 0.74,
  muted: false,
};

export const SYSTEM_VOICE_PACK_PATHS: Record<SystemAudioCue, string> = {
  quest_arrived: '/audio/system/quest-arrived.mp3',
  weekly_arrived: '/audio/system/quest-arrived.mp3',
  quest_completed: '/audio/system/quest-completed.mp3',
  level_up: '/audio/system/level-up.mp3',
  rank_evolution: '/audio/system/rank-evolution.mp3',
  system_rollover: '/audio/system/system-rollover.mp3',
  system_online: '/audio/system/system-online.mp3',
};

export const SYSTEM_VOICE_MESSAGES: Record<SystemAudioCue, string> = {
  quest_arrived: 'Notice. A new daily quest has arrived.',
  weekly_arrived: 'Notice. A weekly mission has been issued.',
  quest_completed: 'Quest completed. Your verified rewards have been issued.',
  level_up: 'Congratulations, Player. You have leveled up.',
  rank_evolution: 'System alert. Your rank has evolved.',
  system_rollover: 'Daily cycle refreshed. New quests are available.',
  system_online: 'System online. Your progress is synchronized.',
};

export const LOCALIZED_SYSTEM_VOICE_MESSAGES: Record<
  SystemVoiceLanguage,
  Record<SystemAudioCue, string>
> = {
  en: SYSTEM_VOICE_MESSAGES,
  hi: {
    quest_arrived: 'सूचना। एक नया दैनिक क्वेस्ट आया है।',
    weekly_arrived: 'सूचना। एक साप्ताहिक मिशन जारी किया गया है।',
    quest_completed: 'क्वेस्ट पूरा हुआ। आपके सत्यापित पुरस्कार जारी कर दिए गए हैं।',
    level_up: 'बधाई हो, प्लेयर। आपका लेवल बढ़ गया है।',
    rank_evolution: 'सिस्टम अलर्ट। आपकी रैंक उन्नत हो गई है।',
    system_rollover: 'दैनिक चक्र रीफ़्रेश हो गया है। नए क्वेस्ट उपलब्ध हैं।',
    system_online: 'सिस्टम ऑनलाइन है। आपकी प्रगति सिंक हो चुकी है।',
  },
  bn: {
    quest_arrived: 'বিজ্ঞপ্তি। একটি নতুন দৈনিক কোয়েস্ট এসেছে।',
    weekly_arrived: 'বিজ্ঞপ্তি। একটি সাপ্তাহিক মিশন জারি করা হয়েছে।',
    quest_completed: 'কোয়েস্ট সম্পূর্ণ হয়েছে। আপনার যাচাইকৃত পুরস্কার প্রদান করা হয়েছে।',
    level_up: 'অভিনন্দন, প্লেয়ার। আপনার লেভেল বেড়েছে।',
    rank_evolution: 'সিস্টেম অ্যালার্ট। আপনার র‍্যাঙ্ক উন্নত হয়েছে।',
    system_rollover: 'দৈনিক চক্র রিফ্রেশ হয়েছে। নতুন কোয়েস্ট উপলব্ধ।',
    system_online: 'সিস্টেম অনলাইন। আপনার অগ্রগতি সিঙ্ক করা হয়েছে।',
  },
};

export function normalizeSystemVoiceLanguage(value: unknown): SystemVoiceLanguage {
  return value === 'hi' || value === 'bn' ? value : 'en';
}

export function getSystemVoiceLangTag(language: SystemVoiceLanguage | undefined): string {
  switch (normalizeSystemVoiceLanguage(language)) {
    case 'hi':
      return 'hi-IN';
    case 'bn':
      return 'bn-IN';
    default:
      return 'en-US';
  }
}

export function getSystemVoiceCueMessage(
  cue: SystemAudioCue,
  language: SystemVoiceLanguage | undefined
): string {
  const lang = normalizeSystemVoiceLanguage(language);
  return LOCALIZED_SYSTEM_VOICE_MESSAGES[lang][cue];
}

const AUDIO_PREFS_PREFIX = 'ff_system_audio_prefs_v1_';

function clamp01(v: unknown, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(0, Math.min(1, n));
}

function clampRange(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(min, Math.min(max, n));
}

export function loadSystemAudioPrefs(uid: string | null | undefined): SystemAudioPrefs {
  const safeUid = normalizeAudioPrefsUid(uid);
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_SYSTEM_AUDIO_PREFS };
    const raw = localStorage.getItem(`${AUDIO_PREFS_PREFIX}${safeUid}`);
    if (!raw) return { ...DEFAULT_SYSTEM_AUDIO_PREFS };
    const parsed = JSON.parse(raw) as Partial<SystemAudioPrefs>;
    return {
      soundEnabled: parsed.soundEnabled !== false,
      voiceEnabled: parsed.voiceEnabled !== false,
      masterVolume: clamp01(parsed.masterVolume, DEFAULT_SYSTEM_AUDIO_PREFS.masterVolume),
      soundVolume: clamp01(parsed.soundVolume, DEFAULT_SYSTEM_AUDIO_PREFS.soundVolume),
      voiceVolume: clamp01(parsed.voiceVolume, DEFAULT_SYSTEM_AUDIO_PREFS.voiceVolume),
      selectedVoiceURI:
        typeof parsed.selectedVoiceURI === 'string' && parsed.selectedVoiceURI.trim()
          ? parsed.selectedVoiceURI
          : null,
      voiceLanguage: normalizeSystemVoiceLanguage(parsed.voiceLanguage),
      voiceRate: clampRange(parsed.voiceRate, 0.65, 1.3, DEFAULT_SYSTEM_AUDIO_PREFS.voiceRate),
      voicePitch: clampRange(parsed.voicePitch, 0.5, 1.5, DEFAULT_SYSTEM_AUDIO_PREFS.voicePitch),
      muted: parsed.muted === true,
    };
  } catch {
    return { ...DEFAULT_SYSTEM_AUDIO_PREFS };
  }
}

export function saveSystemAudioPrefs(
  uid: string | null | undefined,
  patch: Partial<SystemAudioPrefs>
): SystemAudioPrefs {
  const safeUid = normalizeAudioPrefsUid(uid);
  const current = loadSystemAudioPrefs(safeUid);
  const next: SystemAudioPrefs = {
    soundEnabled: patch.soundEnabled ?? current.soundEnabled,
    voiceEnabled: patch.voiceEnabled ?? current.voiceEnabled,
    masterVolume: clamp01(patch.masterVolume ?? current.masterVolume, DEFAULT_SYSTEM_AUDIO_PREFS.masterVolume),
    soundVolume: clamp01(patch.soundVolume ?? current.soundVolume, DEFAULT_SYSTEM_AUDIO_PREFS.soundVolume),
    voiceVolume: clamp01(patch.voiceVolume ?? current.voiceVolume, DEFAULT_SYSTEM_AUDIO_PREFS.voiceVolume),
    selectedVoiceURI:
      patch.selectedVoiceURI === undefined ? current.selectedVoiceURI : patch.selectedVoiceURI,
    voiceLanguage: normalizeSystemVoiceLanguage(patch.voiceLanguage ?? current.voiceLanguage),
    voiceRate: clampRange(patch.voiceRate ?? current.voiceRate, 0.65, 1.3, DEFAULT_SYSTEM_AUDIO_PREFS.voiceRate),
    voicePitch: clampRange(patch.voicePitch ?? current.voicePitch, 0.5, 1.5, DEFAULT_SYSTEM_AUDIO_PREFS.voicePitch),
    muted: patch.muted ?? current.muted,
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${AUDIO_PREFS_PREFIX}${safeUid}`, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  publishSystemAudioPrefsChanged(safeUid, next, 'save');
  return next;
}

export function resetSystemAudioPrefs(uid: string | null | undefined): SystemAudioPrefs {
  const safeUid = normalizeAudioPrefsUid(uid);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`${AUDIO_PREFS_PREFIX}${safeUid}`);
    }
  } catch {
    // ignore
  }
  const defaults = { ...DEFAULT_SYSTEM_AUDIO_PREFS };
  publishSystemAudioPrefsChanged(safeUid, defaults, 'reset');
  return defaults;
}

export function describeSystemVoiceFailure(code: VoiceFailureCode | string | null | undefined): string {
  switch (code) {
    case 'muted_or_disabled':
      return 'Unmute and enable System Voice to hear narration.';
    case 'speech_unsupported':
      return 'This browser does not support built-in speech synthesis.';
    case 'not-allowed':
      return 'Browser blocked speech playback. Click Enable Voice or Test System Voice again.';
    case 'speech_start_timeout': {
      const diag = lastVoiceDiagnostics
        ? ` (${formatVoiceStartupDiagnostics(lastVoiceDiagnostics)})`
        : '';
      return `The browser did not start speech. Check tab audio/OS voice settings and try Test Voice again.${diag}`;
    }
    case 'audio-busy':
      return 'Speech engine is currently busy. Please try again in a moment.';
    case 'voice-unavailable':
      return 'Selected browser voice is unavailable. Switch to Auto or choose another voice.';
    case 'language-unavailable':
      return 'Speech language is unavailable in this browser.';
    case 'network':
      return 'Browser voice encountered a network error. Try a local system voice.';
    case 'synthesis-failed':
      return 'Browser speech synthesis failed. Try another voice or reload the tab.';
    case 'ended_without_start':
      return 'Browser ended the speech request before playback started. Check audio settings and retry.';
    case 'invalid-argument':
      return 'Speech request parameters were rejected by the browser.';
    default:
      return 'Voice synthesis could not start in this browser.';
  }
}

// ── Engine Runtime State (singleton per browser tab) ─────────────────────────
let sharedCtx: AudioContext | null = null;
let reverbBuffer: AudioBuffer | null = null;
let audioContextBlocked = false;
let speechAutoplayBlocked = false;
let isSpeaking = false;
let speechStatus: VoiceAttemptStatus = 'idle';
let lastSpeechAttemptId = 0;
let lastPlaybackSource: SystemAudioEngineState['lastPlaybackSource'] = 'none';
let lastPlaybackError: VoiceFailureCode | null = null;
let lastVoiceDiagnostics: VoiceStartupDiagnostics | null = null;
let gestureListenerInstalled = false;
let voicesPreloadInstalled = false;
let cachedVoices: SpeechSynthesisVoice[] = [];
/** Strong reference prevents Chrome/Safari from garbage-collecting active utterances before onstart/onend. */
let activeUtterance: SpeechSynthesisUtterance | null = null;
let userGestureStartTimeoutMs = 1800;
let autoplayStartTimeoutMs = 850;
let speechStartGuardTimer: ReturnType<typeof setTimeout> | null = null;

const decodedVoiceCache = new Map<string, AudioBuffer>();
const missingVoiceUrls = new Set<string>();
const stateListeners = new Set<(state: SystemAudioEngineState) => void>();
const activePlaybackHandles = new Set<() => void>();

export function getActivePlaybackCountForTests(): number {
  return activePlaybackHandles.size;
}

export function setSpeechStartTimeoutsForTests(opts: {
  userGestureMs?: number;
  autoplayMs?: number;
}): void {
  if (typeof opts.userGestureMs === 'number' && opts.userGestureMs > 0) {
    userGestureStartTimeoutMs = opts.userGestureMs;
  }
  if (typeof opts.autoplayMs === 'number' && opts.autoplayMs > 0) {
    autoplayStartTimeoutMs = opts.autoplayMs;
  }
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

export function getSystemAudioEngineState(): SystemAudioEngineState {
  const hasAudioCtor = Boolean(getAudioContextCtor());
  const contextState: SystemAudioEngineState['contextState'] = !hasAudioCtor
    ? 'unsupported'
    : !sharedCtx
      ? 'uninitialized'
      : sharedCtx.state === 'running'
        ? 'running'
        : 'suspended';

  const availableVoicePackCues: SystemAudioCue[] = [];
  for (const [cue, url] of Object.entries(SYSTEM_VOICE_PACK_PATHS) as Array<[SystemAudioCue, string]>) {
    if (decodedVoiceCache.has(url)) availableVoicePackCues.push(cue);
  }

  return {
    contextState,
    audioContextBlocked,
    speechAutoplayBlocked,
    autoplayBlocked: audioContextBlocked || speechAutoplayBlocked,
    speechSupported: isSpeechSynthesisSupported(),
    isSpeaking,
    speechStatus,
    lastSpeechAttemptId,
    availableVoicePackCues,
    lastPlaybackSource,
    lastPlaybackError,
    lastVoiceDiagnostics,
  };
}

export function getLastVoiceStartupDiagnostics(): VoiceStartupDiagnostics | null {
  return lastVoiceDiagnostics ? { ...lastVoiceDiagnostics } : null;
}

export function formatVoiceStartupDiagnostics(diag: VoiceStartupDiagnostics): string {
  const parts = [
    `voices=${diag.voicesCount}`,
    `voice=${diag.selectedVoiceName || 'default'}`,
    `paused=${diag.synthPausedBefore}`,
    `pending=${diag.synthPendingBefore}`,
  ];
  if (diag.onstartLatencyMs !== null) parts.push(`start=${diag.onstartLatencyMs}ms`);
  if (diag.errorCode) parts.push(`err=${diag.errorCode}`);
  if (diag.timedOut) parts.push('timedOut=true');
  return parts.join(', ');
}

function emitAudioState(): void {
  const snap = getSystemAudioEngineState();
  for (const cb of stateListeners) {
    try {
      cb(snap);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeSystemAudioState(cb: (state: SystemAudioEngineState) => void): () => void {
  stateListeners.add(cb);
  return () => {
    stateListeners.delete(cb);
  };
}

function clearSpeechStartGuard(): void {
  if (speechStartGuardTimer !== null) {
    clearTimeout(speechStartGuardTimer);
    speechStartGuardTimer = null;
  }
}

export function resetSystemAudioEngineForTests(): void {
  clearSpeechStartGuard();
  stopAllSystemAudio();
  sharedCtx = null;
  reverbBuffer = null;
  audioContextBlocked = false;
  speechAutoplayBlocked = false;
  lastVoiceDiagnostics = null;
  isSpeaking = false;
  speechStatus = 'idle';
  lastSpeechAttemptId = 0;
  lastPlaybackSource = 'none';
  lastPlaybackError = null;
  cachedVoices = [];
  activeUtterance = null;
  userGestureStartTimeoutMs = 1800;
  autoplayStartTimeoutMs = 850;
  decodedVoiceCache.clear();
  missingVoiceUrls.clear();
  stateListeners.clear();
  activePlaybackHandles.clear();
}

function ensureAudioContext(): AudioContext | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedCtx;
}

/** Generates a smooth stereo cathedral-like impulse response without external assets. */
function getOrCreateReverbBuffer(ctx: AudioContext): AudioBuffer {
  if (reverbBuffer && reverbBuffer.sampleRate === ctx.sampleRate) {
    return reverbBuffer;
  }
  const durationSec = 1.9;
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const decay = Math.pow(1 - i / length, 2.8);
      const noise = Math.sin(i * (ch === 0 ? 12.9898 : 78.233)) * 43758.5453;
      const pseudoRandom = (noise - Math.floor(noise)) * 2 - 1;
      data[i] = pseudoRandom * decay * 0.45;
    }
  }
  reverbBuffer = buffer;
  return buffer;
}

function createOutputBus(
  ctx: AudioContext,
  gainLevel: number,
  reverbAmount = 0.24
): { input: GainNode; cleanup: () => void } {
  const input = ctx.createGain();
  input.gain.value = 1;

  const dryGain = ctx.createGain();
  dryGain.gain.value = Math.max(0, 1 - reverbAmount * 0.45);

  const wetGain = ctx.createGain();
  wetGain.gain.value = Math.max(0, Math.min(0.65, reverbAmount));

  const convolver = ctx.createConvolver();
  convolver.buffer = getOrCreateReverbBuffer(ctx);

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 18;
  compressor.ratio.value = 6;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.2;

  const master = ctx.createGain();
  master.gain.value = Math.max(0, Math.min(1, gainLevel));

  input.connect(dryGain);
  input.connect(convolver);
  convolver.connect(wetGain);
  dryGain.connect(compressor);
  wetGain.connect(compressor);
  compressor.connect(master);
  master.connect(ctx.destination);

  return {
    input,
    cleanup: () => {
      try {
        input.disconnect();
        dryGain.disconnect();
        wetGain.disconnect();
        convolver.disconnect();
        compressor.disconnect();
        master.disconnect();
      } catch {
        // ignore
      }
    },
  };
}

/**
 * Initializes/resumes AudioContext from a genuine user interaction.
 * Updates `audioContextBlocked` ONLY — NEVER clears `speechAutoplayBlocked`
 * or `lastPlaybackError` from SpeechSynthesis.
 */
export async function unlockSystemAudio(): Promise<boolean> {
  const ctx = ensureAudioContext();
  if (!ctx) {
    emitAudioState();
    return false;
  }
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const ok = ctx.state === 'running';
    audioContextBlocked = !ok;
    emitAudioState();
    return ok;
  } catch {
    audioContextBlocked = true;
    emitAudioState();
    return false;
  }
}

function refreshCachedVoicesSync(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) return cachedVoices;
  try {
    const live = window.speechSynthesis.getVoices();
    if (Array.isArray(live) && live.length > 0) {
      cachedVoices = live;
    }
  } catch {
    // ignore
  }
  return cachedVoices;
}

export function installFirstGestureAudioUnlock(): void {
  if (typeof window === 'undefined') return;
  if (!voicesPreloadInstalled && isSpeechSynthesisSupported()) {
    voicesPreloadInstalled = true;
    try {
      // Preload browser voices outside click handlers so user gestures stay synchronous.
      refreshCachedVoicesSync();
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', () => {
          refreshCachedVoicesSync();
        });
      }
    } catch {
      // ignore
    }
  }
  if (gestureListenerInstalled) return;
  gestureListenerInstalled = true;
  const onFirstGesture = () => {
    window.removeEventListener('pointerdown', onFirstGesture);
    window.removeEventListener('keydown', onFirstGesture);
    void unlockSystemAudio();
  };
  window.addEventListener('pointerdown', onFirstGesture, { passive: true });
  window.addEventListener('keydown', onFirstGesture, { passive: true });
}

function scheduleTone(params: {
  ctx: AudioContext;
  dest: AudioNode;
  type: OscillatorType;
  freqStart: number;
  freqEnd?: number;
  startAt: number;
  duration: number;
  peakGain: number;
  pan?: number;
  stopList?: Array<{ stop: () => void }>;
}): void {
  const { ctx, dest, type, freqStart, freqEnd, startAt, duration, peakGain, pan = 0, stopList } = params;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, freqStart), startAt);
  if (freqEnd && freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startAt + duration);
  }
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(Math.max(0.0001, peakGain), startAt + Math.min(0.035, duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  if (typeof ctx.createStereoPanner === 'function' && pan !== 0) {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), startAt);
    osc.connect(gain);
    gain.connect(panner);
    panner.connect(dest);
  } else {
    osc.connect(gain);
    gain.connect(dest);
  }
  osc.start(startAt);
  osc.stop(startAt + duration + 0.03);
  if (stopList) {
    stopList.push({
      stop: () => {
        try {
          osc.stop();
        } catch {
          // ignore if already stopped
        }
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // ignore
        }
      },
    });
  }
}

/** Plays original synthesized holographic sound cue. Never clips or throws. */
export async function playSystemSoundEffect(
  cue: SystemAudioCue,
  prefs: SystemAudioPrefs
): Promise<{ played: boolean; blockedByAutoplay: boolean }> {
  if (prefs.muted || !prefs.soundEnabled || prefs.masterVolume <= 0 || prefs.soundVolume <= 0) {
    return { played: false, blockedByAutoplay: false };
  }
  const ctx = ensureAudioContext();
  if (!ctx) return { played: false, blockedByAutoplay: false };

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      audioContextBlocked = true;
      emitAudioState();
      return { played: false, blockedByAutoplay: true };
    }
  }
  if (ctx.state !== 'running') {
    audioContextBlocked = true;
    emitAudioState();
    return { played: false, blockedByAutoplay: true };
  }
  audioContextBlocked = false;

  const effectiveGain = clamp01(prefs.masterVolume * prefs.soundVolume * 0.55, 0.25);
  const reverbMix = cue === 'rank_evolution' ? 0.42 : cue === 'level_up' ? 0.35 : 0.24;
  const { input, cleanup } = createOutputBus(ctx, effectiveGain, reverbMix);
  const stopList: Array<{ stop: () => void }> = [];
  const now = ctx.currentTime + 0.01;
  let cleanupMs = 1800;

  if (cue === 'quest_arrived' || cue === 'weekly_arrived') {
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 92, freqEnd: 56, startAt: now, duration: 0.48, peakGain: 0.28, stopList });
    scheduleTone({ ctx, dest: input, type: 'triangle', freqStart: 587.33, startAt: now, duration: 0.55, peakGain: 0.22, pan: -0.35, stopList });
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 880, startAt: now + 0.07, duration: 0.65, peakGain: 0.2, pan: 0.35, stopList });
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 1318.5, startAt: now + 0.14, duration: 0.72, peakGain: 0.11, pan: 0, stopList });
    cleanupMs = 1900;
  } else if (cue === 'quest_completed') {
    const notes = [587.33, 739.99, 880, 1174.66];
    notes.forEach((n, idx) => {
      scheduleTone({
        ctx,
        dest: input,
        type: idx === notes.length - 1 ? 'triangle' : 'sine',
        freqStart: n,
        startAt: now + idx * 0.08,
        duration: 0.68,
        peakGain: 0.2,
        pan: (idx - 1.5) * 0.25,
        stopList,
      });
    });
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 146.83, startAt: now, duration: 0.75, peakGain: 0.2, stopList });
    cleanupMs = 2100;
  } else if (cue === 'level_up') {
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 98, freqEnd: 38, startAt: now, duration: 0.85, peakGain: 0.42, stopList });
    scheduleTone({ ctx, dest: input, type: 'triangle', freqStart: 196, freqEnd: 293.66, startAt: now + 0.04, duration: 0.75, peakGain: 0.16, stopList });
    [440, 554.37, 659.25, 880, 1318.51].forEach((f, idx) => {
      scheduleTone({
        ctx,
        dest: input,
        type: 'sine',
        freqStart: f,
        startAt: now + 0.12 + idx * 0.085,
        duration: 0.95,
        peakGain: idx >= 3 ? 0.16 : 0.14,
        pan: Math.sin(idx) * 0.45,
        stopList,
      });
    });
    cleanupMs = 2600;
  } else if (cue === 'rank_evolution') {
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 73.42, freqEnd: 41.2, startAt: now, duration: 1.35, peakGain: 0.4, stopList });
    [146.83, 220, 293.66, 369.99].forEach((f, idx) => {
      scheduleTone({
        ctx,
        dest: input,
        type: 'sawtooth',
        freqStart: f * 0.996,
        freqEnd: f,
        startAt: now + 0.06,
        duration: 1.25,
        peakGain: 0.045,
        pan: (idx - 1.5) * 0.3,
        stopList,
      });
    });
    [587.33, 880, 1174.66, 1760].forEach((f, idx) => {
      scheduleTone({
        ctx,
        dest: input,
        type: 'triangle',
        freqStart: f,
        startAt: now + 0.25 + idx * 0.1,
        duration: 1.15,
        peakGain: 0.13,
        pan: idx % 2 === 0 ? -0.4 : 0.4,
        stopList,
      });
    });
    cleanupMs = 3100;
  } else if (cue === 'system_rollover') {
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 392, freqEnd: 523.25, startAt: now, duration: 0.42, peakGain: 0.16, pan: -0.2, stopList });
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 783.99, startAt: now + 0.09, duration: 0.5, peakGain: 0.12, pan: 0.2, stopList });
    cleanupMs = 1500;
  } else {
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 523.25, startAt: now, duration: 0.3, peakGain: 0.18, pan: -0.15, stopList });
    scheduleTone({ ctx, dest: input, type: 'triangle', freqStart: 783.99, startAt: now + 0.08, duration: 0.46, peakGain: 0.16, pan: 0.15, stopList });
    cleanupMs = 1400;
  }

  let finished = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const stopNow = () => {
    if (finished) return;
    finished = true;
    activePlaybackHandles.delete(stopNow);
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    for (const s of stopList) s.stop();
    cleanup();
  };
  activePlaybackHandles.add(stopNow);
  timerId = setTimeout(stopNow, cleanupMs);
  emitAudioState();
  return { played: true, blockedByAutoplay: false };
}

async function loadMp3VoiceBuffer(ctx: AudioContext, cue: SystemAudioCue): Promise<AudioBuffer | null> {
  const url = SYSTEM_VOICE_PACK_PATHS[cue];
  if (decodedVoiceCache.has(url)) return decodedVoiceCache.get(url)!;
  if (missingVoiceUrls.has(url)) return null;
  if (typeof fetch !== 'function') return null;

  try {
    const res = await fetch(url, { method: 'GET' });
    if (!res.ok) {
      missingVoiceUrls.add(url);
      return null;
    }
    const contentType = res.headers.get('content-type') || '';
    // Guard against SPA fallback returning index.html with HTTP 200 on Vercel rewrites!
    if (contentType.includes('text/html')) {
      missingVoiceUrls.add(url);
      return null;
    }
    const arr = await res.arrayBuffer();
    if (!arr || arr.byteLength < 128) {
      missingVoiceUrls.add(url);
      return null;
    }
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    decodedVoiceCache.set(url, decoded);
    emitAudioState();
    return decoded;
  } catch {
    missingVoiceUrls.add(url);
    return null;
  }
}

async function playMp3VoiceClip(
  cue: SystemAudioCue,
  prefs: SystemAudioPrefs
): Promise<{ played: boolean; blockedByAutoplay: boolean }> {
  const ctx = ensureAudioContext();
  if (!ctx) return { played: false, blockedByAutoplay: false };
  const buffer = await loadMp3VoiceBuffer(ctx, cue);
  if (!buffer) return { played: false, blockedByAutoplay: false };

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      audioContextBlocked = true;
      emitAudioState();
      return { played: false, blockedByAutoplay: true };
    }
  }
  if (ctx.state !== 'running') {
    audioContextBlocked = true;
    emitAudioState();
    return { played: false, blockedByAutoplay: true };
  }

  const effectiveGain = clamp01(prefs.masterVolume * prefs.voiceVolume, 0.7);
  const { input, cleanup } = createOutputBus(ctx, effectiveGain, 0.28);
  const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = 'lowshelf';
  lowShelf.frequency.value = 120;
  lowShelf.gain.value = 2.5;

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(lowShelf);
  lowShelf.connect(input);
  let finished = false;
  const stopNow = () => {
    if (finished) return;
    finished = true;
    activePlaybackHandles.delete(stopNow);
    try {
      src.stop();
    } catch {
      // ignore if already ended
    }
    try {
      src.disconnect();
      lowShelf.disconnect();
    } catch {
      // ignore
    }
    cleanup();
  };
  activePlaybackHandles.add(stopNow);
  src.onended = stopNow;
  src.start();
  audioContextBlocked = false;
  lastPlaybackSource = 'mp3';
  emitAudioState();
  return { played: true, blockedByAutoplay: false };
}

function scoreBrowserVoice(
  v: SpeechSynthesisVoice,
  targetLanguage: SystemVoiceLanguage = 'en'
): number {
  const name = `${v.name} ${v.voiceURI}`.toLowerCase();
  const lang = (v.lang || '').toLowerCase();
  let score = 0;
  // Strongly prefer local OS voices (macOS Daniel/Samantha, Windows/Linux local voices)
  // because remote Chrome/Edge cloud voices frequently hang or fail silently without firing onstart.
  if (v.localService === true) score += 45;
  else if (v.localService === false) score -= 15;
  if (targetLanguage === 'hi') {
    if (lang.startsWith('hi-in') || lang === 'hi') score += 70;
    else if (lang.startsWith('hi')) score += 60;
    else if (lang.startsWith('en-in')) score += 15;
    else if (lang.startsWith('en')) score += 4;
  } else if (targetLanguage === 'bn') {
    if (lang.startsWith('bn-in') || lang.startsWith('bn-bd') || lang === 'bn') score += 70;
    else if (lang.startsWith('bn')) score += 60;
    else if (lang.startsWith('hi')) score += 15;
    else if (lang.startsWith('en-in')) score += 10;
    else if (lang.startsWith('en')) score += 4;
  } else {
    if (lang.startsWith('en-gb')) score += 20;
    else if (lang.startsWith('en-us')) score += 18;
    else if (lang.startsWith('en')) score += 12;
  }
  if (name.includes('natural') || name.includes('enhanced') || name.includes('premium')) score += 20;
  if (name.includes('neural')) score += 15;
  if (
    name.includes('daniel') ||
    name.includes('samantha') ||
    name.includes('karen') ||
    name.includes('ryan') ||
    name.includes('george') ||
    name.includes('arthur') ||
    name.includes('guy') ||
    name.includes('christopher') ||
    name.includes('aaron')
  ) {
    score += 18;
  }
  if (name.includes('espeak') || name.includes('compact')) score -= 40;
  return score;
}

export async function listAvailableSystemVoices(timeoutMs = 600): Promise<SpeechSynthesisVoice[]> {
  if (!isSpeechSynthesisSupported()) return [];
  const synth = window.speechSynthesis;
  const immediate = refreshCachedVoicesSync();
  if (immediate.length > 0) return immediate;

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', done);
      }
      clearTimeout(timer);
      resolve(refreshCachedVoicesSync());
    };
    const timer = setTimeout(done, timeoutMs);
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', done);
    } else {
      done();
    }
  });
}

function normalizeSpeechErrorCode(code: string | undefined): VoiceFailureCode {
  switch (code) {
    case 'not-allowed':
    case 'network':
    case 'language-unavailable':
    case 'voice-unavailable':
    case 'synthesis-failed':
    case 'audio-busy':
    case 'invalid-argument':
      return code;
    default:
      return 'speech_error';
  }
}

function speakWithBrowserTts(
  text: string,
  prefs: SystemAudioPrefs,
  voices: SpeechSynthesisVoice[],
  options?: { isAutoplayAttempt?: boolean }
): VoiceAttemptResult {
  const attemptId = ++lastSpeechAttemptId;
  clearSpeechStartGuard();

  if (prefs.muted || !prefs.voiceEnabled || prefs.masterVolume <= 0 || prefs.voiceVolume <= 0) {
    isSpeaking = false;
    speechStatus = 'idle';
    lastPlaybackSource = prefs.muted ? 'muted' : 'none';
    lastPlaybackError = 'muted_or_disabled';
    emitAudioState();
    return { accepted: false, played: false, attemptId, reason: 'muted_or_disabled' };
  }

  if (!isSpeechSynthesisSupported()) {
    isSpeaking = false;
    speechStatus = 'failed';
    lastPlaybackSource = 'none';
    lastPlaybackError = 'speech_unsupported';
    emitAudioState();
    return { accepted: false, played: false, attemptId, reason: 'speech_unsupported' };
  }

  const isAutoplayAttempt = Boolean(options?.isAutoplayAttempt);
  const isCurrentAttempt = () => lastSpeechAttemptId === attemptId;

  try {
    const synth = window.speechSynthesis;
    const synthPausedBefore = Boolean((synth as unknown as { paused?: boolean }).paused);
    const synthPendingBefore = Boolean(synth.pending);
    const synthSpeakingBefore = Boolean(synth.speaking);

    // Make this attempt current BEFORE cancel(), since native cancel() can synchronously
    // dispatch an onerror('canceled') or onend callback on the previous utterance.
    isSpeaking = false;
    speechStatus = 'queued';
    lastPlaybackSource = 'none';
    lastPlaybackError = null;
    // Do NOT clear autoplayBlocked optimistically; utter.onstart confirms real playback.

    if (synthSpeakingBefore || synthPendingBefore) {
      try {
        synth.cancel();
      } catch {
        // Continue; a failed cancellation must not crash the UI.
      }
    }
    // Unconditionally call resume() when available — Chrome/macOS can silently stay paused
    // even when synth.paused reports false.
    if (typeof synth.resume === 'function') {
      try {
        synth.resume();
      } catch {
        // ignore
      }
    }

    const utter = new SpeechSynthesisUtterance(text);
    activeUtterance = utter;
    const targetLang = normalizeSystemVoiceLanguage(prefs.voiceLanguage);
    const autoVoicePool =
      targetLang === 'en'
        ? voices
        : voices.filter((v) => (v.lang || '').toLowerCase().startsWith(targetLang));
    const autoBest = [...autoVoicePool].sort(
      (a, b) => scoreBrowserVoice(b, targetLang) - scoreBrowserVoice(a, targetLang)
    )[0];
    const preferred =
      (prefs.selectedVoiceURI
        ? voices.find((v) => v.voiceURI === prefs.selectedVoiceURI)
        : undefined) ?? autoBest;
    if (preferred) utter.voice = preferred;
    utter.lang = preferred?.lang || getSystemVoiceLangTag(targetLang);
    utter.rate = clampRange(prefs.voiceRate, 0.65, 1.3, 0.9);
    utter.pitch = clampRange(prefs.voicePitch, 0.5, 1.5, 0.74);
    utter.volume = clamp01(prefs.masterVolume * prefs.voiceVolume, 0.8);

    const speakIssuedAtMs = Date.now();
    lastVoiceDiagnostics = {
      attemptId,
      voicesCount: voices.length,
      selectedVoiceName: preferred?.name ?? null,
      selectedVoiceLang: utter.lang ?? null,
      synthPausedBefore,
      synthPendingBefore,
      synthSpeakingBefore,
      onstartLatencyMs: null,
      errorCode: null,
      timedOut: false,
      isAutoplayAttempt,
      recordedAt: new Date(speakIssuedAtMs).toISOString(),
    };

    let started = false;

    utter.onstart = () => {
      if (!isCurrentAttempt()) return;
      started = true;
      if (lastVoiceDiagnostics && lastVoiceDiagnostics.attemptId === attemptId) {
        lastVoiceDiagnostics = {
          ...lastVoiceDiagnostics,
          onstartLatencyMs: Math.max(0, Date.now() - speakIssuedAtMs),
        };
      }
      clearSpeechStartGuard();
      isSpeaking = true;
      speechStatus = 'speaking';
      speechAutoplayBlocked = false;
      lastPlaybackSource = 'tts';
      lastPlaybackError = null;
      emitAudioState();
    };

    utter.onend = () => {
      if (activeUtterance === utter) activeUtterance = null;
      if (!isCurrentAttempt()) return;
      clearSpeechStartGuard();
      isSpeaking = false;
      if (!started) {
        speechStatus = 'failed';
        lastPlaybackSource = 'none';
        lastPlaybackError = 'ended_without_start';
      } else {
        speechStatus = 'completed';
      }
      emitAudioState();
    };

    utter.onerror = (ev) => {
      if (activeUtterance === utter) activeUtterance = null;
      if (!isCurrentAttempt()) return;
      clearSpeechStartGuard();
      isSpeaking = false;
      const errCode = (ev as unknown as { error?: string })?.error;
      if (lastVoiceDiagnostics && lastVoiceDiagnostics.attemptId === attemptId) {
        lastVoiceDiagnostics = {
          ...lastVoiceDiagnostics,
          errorCode: errCode ?? 'unknown',
        };
      }
      if (errCode === 'canceled' || errCode === 'interrupted') {
        speechStatus = 'cancelled';
        lastPlaybackSource = 'none';
        lastPlaybackError = null;
      } else if (errCode === 'not-allowed' || (!started && isAutoplayAttempt)) {
        speechStatus = 'blocked';
        speechAutoplayBlocked = true;
        lastPlaybackSource = 'blocked';
        lastPlaybackError = errCode === 'not-allowed' ? 'not-allowed' : normalizeSpeechErrorCode(errCode);
      } else {
        speechStatus = 'failed';
        lastPlaybackSource = 'none';
        lastPlaybackError = normalizeSpeechErrorCode(errCode);
      }
      emitAudioState();
    };

    emitAudioState();

    // Critical browser user-activation-sensitive call: always invoked synchronously.
    synth.speak(utter);

    // Bounded start watchdog for BOTH automatic AND explicit user-triggered speech.
    // Never marks playback as successful; only detects silent browser suppression.
    const timeoutMs = isAutoplayAttempt ? autoplayStartTimeoutMs : userGestureStartTimeoutMs;
    speechStartGuardTimer = setTimeout(() => {
      speechStartGuardTimer = null;
      if (!isCurrentAttempt() || started) return;
      if (lastVoiceDiagnostics && lastVoiceDiagnostics.attemptId === attemptId) {
        lastVoiceDiagnostics = {
          ...lastVoiceDiagnostics,
          timedOut: true,
        };
      }
      isSpeaking = false;
      if (isAutoplayAttempt) {
        speechStatus = 'blocked';
        speechAutoplayBlocked = true;
        lastPlaybackSource = 'blocked';
        lastPlaybackError = 'speech_start_timeout';
      } else {
        speechStatus = 'failed';
        speechAutoplayBlocked = false;
        lastPlaybackSource = 'none';
        lastPlaybackError = 'speech_start_timeout';
      }
      emitAudioState();
    }, timeoutMs);

    return { accepted: true, played: true, attemptId };
  } catch {
    clearSpeechStartGuard();
    isSpeaking = false;
    speechStatus = 'failed';
    lastPlaybackSource = 'none';
    lastPlaybackError = 'speech_error';
    emitAudioState();
    return { accepted: false, played: false, attemptId, reason: 'speech_error' };
  }
}

/**
 * Synchronous TTS trigger designed to run DIRECTLY inside a user click/tap/keydown handler
 * so Chrome, Safari, Edge, and mobile browsers preserve transient user activation.
 *
 * - Calls `speechSynthesis.speak()` synchronously BEFORE any async work.
 * - Uses synchronous `getVoices()` with module-level cached voices fallback.
 * - Starts `unlockSystemAudio()` independently afterwards (never awaited, never clears speech errors).
 */
export function speakSystemVoiceFromUserGesture(
  text: string,
  prefs: SystemAudioPrefs
): VoiceAttemptResult {
  if (prefs.muted || !prefs.voiceEnabled || prefs.masterVolume <= 0 || prefs.voiceVolume <= 0) {
    const attemptId = ++lastSpeechAttemptId;
    clearSpeechStartGuard();
    isSpeaking = false;
    speechStatus = 'idle';
    lastPlaybackSource = prefs.muted ? 'muted' : 'none';
    lastPlaybackError = 'muted_or_disabled';
    emitAudioState();
    return { accepted: false, played: false, attemptId, reason: 'muted_or_disabled' };
  }
  if (!isSpeechSynthesisSupported()) {
    const attemptId = ++lastSpeechAttemptId;
    clearSpeechStartGuard();
    isSpeaking = false;
    speechStatus = 'failed';
    lastPlaybackSource = 'none';
    lastPlaybackError = 'speech_unsupported';
    emitAudioState();
    return { accepted: false, played: false, attemptId, reason: 'speech_unsupported' };
  }

  const voices = refreshCachedVoicesSync();
  const result = speakWithBrowserTts(text, prefs, voices, { isAutoplayAttempt: false });
  // Optional Web Audio unlock runs independently after synchronous synth.speak().
  // It NEVER gates speech and NEVER clears speechAutoplayBlocked or lastPlaybackError.
  void unlockSystemAudio();
  return result;
}

/**
 * Backward-compatible alias for synchronous user-gesture briefing/test narration.
 */
export function speakBriefingOnUserGesture(
  text: string,
  prefs: SystemAudioPrefs
): VoiceAttemptResult {
  return speakSystemVoiceFromUserGesture(text, prefs);
}

/** Immediately cancels browser speechSynthesis AND stops every active Web Audio SFX/MP3 source. */
export function stopAllSystemAudio(): void {
  clearSpeechStartGuard();
  activeUtterance = null;
  const wasActive = speechStatus === 'queued' || speechStatus === 'speaking';
  // Invalidate any in-flight utterance callbacks BEFORE native cancel() fires onerror/onend.
  lastSpeechAttemptId += 1;
  isSpeaking = false;
  if (wasActive) {
    speechStatus = 'cancelled';
    lastPlaybackError = null;
  }
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  const handles = Array.from(activePlaybackHandles);
  activePlaybackHandles.clear();
  for (const stop of handles) {
    try {
      stop();
    } catch {
      // ignore
    }
  }
  emitAudioState();
}

export function stopAllSystemVoice(): void {
  stopAllSystemAudio();
}

/**
 * Plays voice cue only (MP3 voice pack with Web Audio reverb if available,
 * otherwise direct browser speechSynthesis fallback). Zero XP/Coin side effects.
 */
export async function playSystemVoice(
  cue: SystemAudioCue,
  prefs: SystemAudioPrefs,
  customMessage?: string,
  options?: { forceTts?: boolean; isAutoplayAttempt?: boolean }
): Promise<{
  played: boolean;
  source: 'mp3' | 'tts' | 'none';
  blockedByAutoplay: boolean;
  attemptId?: number;
  reason?: string;
}> {
  if (prefs.muted || !prefs.voiceEnabled || prefs.masterVolume <= 0 || prefs.voiceVolume <= 0) {
    return { played: false, source: 'none', blockedByAutoplay: false, reason: 'muted_or_disabled' };
  }
  // When dynamic narration text is supplied with forceTts, NEVER let a static MP3 suppress it.
  if (!options?.forceTts) {
    const mp3Res = await playMp3VoiceClip(cue, prefs);
    if (mp3Res.played) {
      return { played: true, source: 'mp3', blockedByAutoplay: false };
    }
    if (mp3Res.blockedByAutoplay) {
      return { played: false, source: 'none', blockedByAutoplay: true, reason: 'autoplay_blocked' };
    }
  }
  const voices = await listAvailableSystemVoices(600);
  const ttsRes = speakWithBrowserTts(
    customMessage?.trim() || getSystemVoiceCueMessage(cue, prefs.voiceLanguage),
    prefs,
    voices,
    { isAutoplayAttempt: options?.isAutoplayAttempt ?? true }
  );
  if (ttsRes.accepted) {
    return { played: true, source: 'tts', blockedByAutoplay: false, attemptId: ttsRes.attemptId };
  }
  return {
    played: false,
    source: 'none',
    blockedByAutoplay: Boolean(ttsRes.blockedByAutoplay),
    attemptId: ttsRes.attemptId,
    reason: ttsRes.reason || 'voice_unavailable',
  };
}

/**
 * Dedicated dynamic narration entrypoint for the Daily Mission Briefing (automatic effect path).
 * Always prioritizes real dynamically generated task/quest text via browser TTS
 * (never replaced by a generic static MP3 voice clip).
 */
export async function playBriefingNarration(
  text: string,
  prefs: SystemAudioPrefs,
  options?: { playChime?: boolean }
): Promise<SystemPlaybackResult> {
  if (prefs.muted || !prefs.masterVolume || prefs.masterVolume <= 0) {
    stopAllSystemVoice();
    lastPlaybackSource = 'muted';
    emitAudioState();
    return {
      sfxPlayed: false,
      voicePlayed: false,
      voiceSource: 'none',
      blockedByAutoplay: false,
      audioContextBlocked: false,
      speechAutoplayBlocked: false,
      reason: 'muted',
    };
  }

  // When browser voices are already cached, trigger speech immediately before
  // starting the optional Web Audio chime so async SFX setup never delays or drops TTS.
  const hasCachedVoices = refreshCachedVoicesSync().length > 0;
  let vRes: Awaited<ReturnType<typeof playSystemVoice>> | null = null;

  if (prefs.voiceEnabled && prefs.voiceVolume > 0 && hasCachedVoices) {
    vRes = await playSystemVoice('system_online', prefs, text, {
      forceTts: true,
      isAutoplayAttempt: true,
    });
  }

  let sfxPlayed = false;
  let sfxBlocked = false;
  if (options?.playChime !== false && prefs.soundEnabled && prefs.soundVolume > 0) {
    const sfxRes = await playSystemSoundEffect('system_online', prefs);
    sfxPlayed = sfxRes.played;
    sfxBlocked = sfxRes.blockedByAutoplay;
  }

  if (!prefs.voiceEnabled || prefs.voiceVolume <= 0) {
    return {
      sfxPlayed,
      voicePlayed: false,
      voiceSource: 'none',
      blockedByAutoplay: sfxBlocked,
      audioContextBlocked: sfxBlocked,
      speechAutoplayBlocked: false,
      reason: 'voice_disabled',
    };
  }

  if (!vRes) {
    vRes = await playSystemVoice('system_online', prefs, text, {
      forceTts: true,
      isAutoplayAttempt: true,
    });
  }
  return {
    sfxPlayed,
    voicePlayed: vRes.played,
    voiceSource: vRes.source,
    blockedByAutoplay: sfxBlocked || vRes.blockedByAutoplay,
    audioContextBlocked: sfxBlocked,
    speechAutoplayBlocked: vRes.blockedByAutoplay,
    attemptId: vRes.attemptId,
    reason: vRes.reason,
  };
}

/** Master trigger used by SystemQuestPopup. Mute guarantees zero SFX and zero voice. */
export async function playSystemCue(
  cue: SystemAudioCue,
  prefs: SystemAudioPrefs,
  options?: {
    customVoiceText?: string;
    sfxOnly?: boolean;
    voiceOnly?: boolean;
    forceTts?: boolean;
    isAutoplayAttempt?: boolean;
  }
): Promise<SystemPlaybackResult> {
  if (prefs.muted || prefs.masterVolume <= 0) {
    stopAllSystemVoice();
    lastPlaybackSource = 'muted';
    emitAudioState();
    return {
      sfxPlayed: false,
      voicePlayed: false,
      voiceSource: 'none',
      blockedByAutoplay: false,
      audioContextBlocked: false,
      speechAutoplayBlocked: false,
      reason: 'muted',
    };
  }

  let sfxPlayed = false;
  let sfxBlocked = false;
  if (!options?.voiceOnly) {
    const sfxRes = await playSystemSoundEffect(cue, prefs);
    sfxPlayed = sfxRes.played;
    sfxBlocked = sfxRes.blockedByAutoplay;
  }

  let voicePlayed = false;
  let voiceSource: 'mp3' | 'tts' | 'none' = 'none';
  let voiceBlocked = false;
  let attemptId: number | undefined;
  let reason: string | undefined;

  if (!options?.sfxOnly) {
    const vRes = await playSystemVoice(cue, prefs, options?.customVoiceText, {
      forceTts: options?.forceTts,
      isAutoplayAttempt: options?.isAutoplayAttempt ?? true,
    });
    voicePlayed = vRes.played;
    voiceSource = vRes.source;
    voiceBlocked = vRes.blockedByAutoplay;
    attemptId = vRes.attemptId;
    reason = vRes.reason;
  } else if (sfxPlayed) {
    lastPlaybackSource = 'sfx_only';
    emitAudioState();
  }

  return {
    sfxPlayed,
    voicePlayed,
    voiceSource,
    blockedByAutoplay: sfxBlocked || voiceBlocked,
    audioContextBlocked: sfxBlocked,
    speechAutoplayBlocked: voiceBlocked,
    attemptId,
    reason,
  };
}

export function mapNotificationKindToCue(kind: string): SystemAudioCue {
  switch (kind) {
    case 'LEVEL_UP':
      return 'level_up';
    case 'RANK_EVOLUTION':
      return 'rank_evolution';
    case 'QUEST_COMPLETED':
    case 'ACHIEVEMENT_UNLOCKED':
    case 'REWARD_UNLOCKED':
      return 'quest_completed';
    case 'WEEKLY_MISSION_AVAILABLE':
      return 'weekly_arrived';
    case 'SYSTEM_ROLLOVER':
      return 'system_rollover';
    default:
      return 'quest_arrived';
  }
}
