/**
 * FocusFlow — Original Holographic System Audio & Voice Engine
 *
 * Technical Architecture (Zero paid APIs, Zero external servers, Local-only prefs):
 * 1. Synthesized Web Audio SFX: original metallic chimes, sub-bass impacts, shimmering
 *    pads, and a generated stereo convolution reverb impulse response (no clipping).
 * 2. Optional MP3 Voice Pack (`public/audio/system/*.mp3`): loaded on demand and routed
 *    through warm low-shelf EQ + synthesized cathedral reverb + compressor. Missing
 *    assets are cached as absent and gracefully fall back without crashing.
 * 3. Smart Browser Speech Fallback (`window.speechSynthesis`): selects the best
 *    available natural/English voice with voice-enumeration wait and graceful handling
 *    when unsupported.
 *
 * IMPORTANT: Browser `speechSynthesis` audio output cannot be routed through the Web
 * Audio graph reliably, so synthesized cathedral reverb applies to MP3 voice-pack clips
 * and Web Audio SFX only — NEVER claimed for direct browser TTS fallback.
 */

export type SystemAudioCue =
  | 'quest_arrived'
  | 'weekly_arrived'
  | 'quest_completed'
  | 'level_up'
  | 'rank_evolution'
  | 'system_rollover'
  | 'system_online';

export interface SystemAudioPrefs {
  soundEnabled: boolean;
  voiceEnabled: boolean;
  masterVolume: number; // 0..1
  soundVolume: number; // 0..1
  voiceVolume: number; // 0..1
  selectedVoiceURI: string | null;
  voiceRate: number; // 0.65..1.3
  voicePitch: number; // 0.5..1.5
  muted: boolean;
}

export interface SystemAudioEngineState {
  contextState: 'uninitialized' | 'running' | 'suspended' | 'unsupported';
  autoplayBlocked: boolean;
  speechSupported: boolean;
  isSpeaking: boolean;
  availableVoicePackCues: SystemAudioCue[];
  lastPlaybackSource: 'none' | 'mp3' | 'tts' | 'sfx_only' | 'muted' | 'blocked';
  lastPlaybackError: string | null;
}

export interface SystemPlaybackResult {
  sfxPlayed: boolean;
  voicePlayed: boolean;
  voiceSource: 'mp3' | 'tts' | 'none';
  blockedByAutoplay: boolean;
  reason?: string;
}

export const DEFAULT_SYSTEM_AUDIO_PREFS: SystemAudioPrefs = {
  soundEnabled: true,
  voiceEnabled: true,
  masterVolume: 0.72,
  soundVolume: 0.75,
  voiceVolume: 0.9,
  selectedVoiceURI: null,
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
  const safeUid = uid?.trim() || 'usr_guest';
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
  const safeUid = uid?.trim() || 'usr_guest';
  const current = loadSystemAudioPrefs(safeUid);
  const next: SystemAudioPrefs = {
    soundEnabled: patch.soundEnabled ?? current.soundEnabled,
    voiceEnabled: patch.voiceEnabled ?? current.voiceEnabled,
    masterVolume: clamp01(patch.masterVolume ?? current.masterVolume, DEFAULT_SYSTEM_AUDIO_PREFS.masterVolume),
    soundVolume: clamp01(patch.soundVolume ?? current.soundVolume, DEFAULT_SYSTEM_AUDIO_PREFS.soundVolume),
    voiceVolume: clamp01(patch.voiceVolume ?? current.voiceVolume, DEFAULT_SYSTEM_AUDIO_PREFS.voiceVolume),
    selectedVoiceURI:
      patch.selectedVoiceURI === undefined ? current.selectedVoiceURI : patch.selectedVoiceURI,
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
  return next;
}

export function resetSystemAudioPrefs(uid: string | null | undefined): SystemAudioPrefs {
  const safeUid = uid?.trim() || 'usr_guest';
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`${AUDIO_PREFS_PREFIX}${safeUid}`);
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_SYSTEM_AUDIO_PREFS };
}

// ── Engine Runtime State (singleton per browser tab) ─────────────────────────
let sharedCtx: AudioContext | null = null;
let reverbBuffer: AudioBuffer | null = null;
let autoplayBlocked = false;
let isSpeaking = false;
let lastPlaybackSource: SystemAudioEngineState['lastPlaybackSource'] = 'none';
let lastPlaybackError: string | null = null;
let gestureListenerInstalled = false;
let voicesPreloadInstalled = false;
const decodedVoiceCache = new Map<string, AudioBuffer>();
const missingVoiceUrls = new Set<string>();
const stateListeners = new Set<(state: SystemAudioEngineState) => void>();
const activePlaybackHandles = new Set<() => void>();

export function getActivePlaybackCountForTests(): number {
  return activePlaybackHandles.size;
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
    autoplayBlocked,
    speechSupported: isSpeechSynthesisSupported(),
    isSpeaking,
    availableVoicePackCues,
    lastPlaybackSource,
    lastPlaybackError,
  };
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

export function resetSystemAudioEngineForTests(): void {
  stopAllSystemAudio();
  sharedCtx = null;
  reverbBuffer = null;
  autoplayBlocked = false;
  isSpeaking = false;
  lastPlaybackSource = 'none';
  lastPlaybackError = null;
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
      // Slight deterministic stereo spread with smooth high-tail attenuation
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
 * Safe to call repeatedly.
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
    autoplayBlocked = !ok;
    emitAudioState();
    return ok;
  } catch {
    autoplayBlocked = true;
    emitAudioState();
    return false;
  }
}

export function installFirstGestureAudioUnlock(): void {
  if (typeof window === 'undefined') return;
  if (!voicesPreloadInstalled && isSpeechSynthesisSupported()) {
    voicesPreloadInstalled = true;
    try {
      // Preload browser voices outside click handlers so user gestures stay synchronous.
      window.speechSynthesis.getVoices();
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', () => {
          try {
            window.speechSynthesis.getVoices();
          } catch {
            // ignore
          }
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
      autoplayBlocked = true;
      lastPlaybackSource = 'blocked';
      emitAudioState();
      return { played: false, blockedByAutoplay: true };
    }
  }
  if (ctx.state !== 'running') {
    autoplayBlocked = true;
    lastPlaybackSource = 'blocked';
    emitAudioState();
    return { played: false, blockedByAutoplay: true };
  }
  autoplayBlocked = false;

  const effectiveGain = clamp01(prefs.masterVolume * prefs.soundVolume * 0.55, 0.25);
  const reverbMix = cue === 'rank_evolution' ? 0.42 : cue === 'level_up' ? 0.35 : 0.24;
  const { input, cleanup } = createOutputBus(ctx, effectiveGain, reverbMix);
  const stopList: Array<{ stop: () => void }> = [];
  const now = ctx.currentTime + 0.01;
  let cleanupMs = 1800;

  if (cue === 'quest_arrived' || cue === 'weekly_arrived') {
    // Holographic metallic chime + gentle low pulse
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 92, freqEnd: 56, startAt: now, duration: 0.48, peakGain: 0.28, stopList });
    scheduleTone({ ctx, dest: input, type: 'triangle', freqStart: 587.33, startAt: now, duration: 0.55, peakGain: 0.22, pan: -0.35, stopList });
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 880, startAt: now + 0.07, duration: 0.65, peakGain: 0.2, pan: 0.35, stopList });
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 1318.5, startAt: now + 0.14, duration: 0.72, peakGain: 0.11, pan: 0, stopList });
    cleanupMs = 1900;
  } else if (cue === 'quest_completed') {
    // Crystalline completion triad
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
    // Deep cinematic bass impact + ascending shimmer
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
    // Layered orchestral-style synthetic resonance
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
    // Short atmospheric cyan pulse
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 392, freqEnd: 523.25, startAt: now, duration: 0.42, peakGain: 0.16, pan: -0.2, stopList });
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 783.99, startAt: now + 0.09, duration: 0.5, peakGain: 0.12, pan: 0.2, stopList });
    cleanupMs = 1500;
  } else {
    // system_online
    scheduleTone({ ctx, dest: input, type: 'sine', freqStart: 523.25, startAt: now, duration: 0.3, peakGain: 0.18, pan: -0.15, stopList });
    scheduleTone({ ctx, dest: input, type: 'triangle', freqStart: 783.99, startAt: now + 0.08, duration: 0.46, peakGain: 0.16, pan: 0.15, stopList });
    cleanupMs = 1400;
  }

  let finished = false;
  let timerId = 0;
  const stopNow = () => {
    if (finished) return;
    finished = true;
    activePlaybackHandles.delete(stopNow);
    if (timerId) {
      window.clearTimeout(timerId);
      timerId = 0;
    }
    for (const s of stopList) s.stop();
    cleanup();
  };
  activePlaybackHandles.add(stopNow);
  timerId = window.setTimeout(stopNow, cleanupMs);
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
      autoplayBlocked = true;
      return { played: false, blockedByAutoplay: true };
    }
  }
  if (ctx.state !== 'running') {
    autoplayBlocked = true;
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
  autoplayBlocked = false;
  lastPlaybackSource = 'mp3';
  emitAudioState();
  return { played: true, blockedByAutoplay: false };
}

function scoreBrowserVoice(v: SpeechSynthesisVoice): number {
  const name = `${v.name} ${v.voiceURI}`.toLowerCase();
  const lang = (v.lang || '').toLowerCase();
  let score = 0;
  if (lang.startsWith('en-gb')) score += 20;
  else if (lang.startsWith('en-us')) score += 16;
  else if (lang.startsWith('en')) score += 10;
  if (name.includes('natural') || name.includes('online')) score += 30;
  if (name.includes('neural')) score += 25;
  if (name.includes('google uk english male')) score += 28;
  if (
    name.includes('ryan') ||
    name.includes('george') ||
    name.includes('daniel') ||
    name.includes('arthur') ||
    name.includes('guy') ||
    name.includes('christopher')
  ) {
    score += 18;
  }
  if (name.includes('espeak') || name.includes('compact')) score -= 40;
  return score;
}

export async function listAvailableSystemVoices(timeoutMs = 600): Promise<SpeechSynthesisVoice[]> {
  if (!isSpeechSynthesisSupported()) return [];
  const synth = window.speechSynthesis;
  const immediate = synth.getVoices();
  if (immediate && immediate.length > 0) return immediate;

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      synth.removeEventListener('voiceschanged', done);
      window.clearTimeout(timer);
      resolve(synth.getVoices() || []);
    };
    const timer = window.setTimeout(done, timeoutMs);
    synth.addEventListener('voiceschanged', done);
  });
}

let speechStartGuardTimer = 0;

function clearSpeechStartGuard(): void {
  if (speechStartGuardTimer && typeof window !== 'undefined') {
    window.clearTimeout(speechStartGuardTimer);
    speechStartGuardTimer = 0;
  }
}

function speakWithBrowserTts(
  text: string,
  prefs: SystemAudioPrefs,
  voices: SpeechSynthesisVoice[],
  options?: { isAutoplayAttempt?: boolean }
): { played: boolean; blockedByAutoplay?: boolean; reason?: string } {
  if (!isSpeechSynthesisSupported()) {
    isSpeaking = false;
    emitAudioState();
    return { played: false, reason: 'speech_unsupported' };
  }
  try {
    const synth = window.speechSynthesis;
    clearSpeechStartGuard();
    // Only cancel when actually speaking/pending (Chrome drops utterances after needless cancel)
    if (synth.speaking || synth.pending) {
      synth.cancel();
    }
    if (typeof synth.resume === 'function' && synth.paused) {
      synth.resume();
    }

    const utter = new SpeechSynthesisUtterance(text);
    const preferred =
      (prefs.selectedVoiceURI
        ? voices.find((v) => v.voiceURI === prefs.selectedVoiceURI)
        : undefined) ?? [...voices].sort((a, b) => scoreBrowserVoice(b) - scoreBrowserVoice(a))[0];
    if (preferred) utter.voice = preferred;
    utter.lang = preferred?.lang || 'en-US';
    utter.rate = clampRange(prefs.voiceRate, 0.65, 1.3, 0.9);
    utter.pitch = clampRange(prefs.voicePitch, 0.5, 1.5, 0.74);
    utter.volume = clamp01(prefs.masterVolume * prefs.voiceVolume, 0.8);

    let started = false;
    lastPlaybackError = null;
    utter.onstart = () => {
      started = true;
      clearSpeechStartGuard();
      isSpeaking = true;
      autoplayBlocked = false;
      lastPlaybackSource = 'tts';
      lastPlaybackError = null;
      emitAudioState();
    };
    utter.onend = () => {
      clearSpeechStartGuard();
      isSpeaking = false;
      emitAudioState();
    };
    utter.onerror = (ev) => {
      clearSpeechStartGuard();
      isSpeaking = false;
      const errCode = (ev as unknown as { error?: string })?.error;
      if (errCode === 'not-allowed' || (!started && options?.isAutoplayAttempt)) {
        autoplayBlocked = true;
        lastPlaybackSource = 'blocked';
        lastPlaybackError = null;
      } else if (errCode && errCode !== 'canceled' && errCode !== 'interrupted') {
        lastPlaybackError = errCode;
      }
      emitAudioState();
    };

    synth.speak(utter);

    // If browser silently suppresses autoplay without firing onstart/onerror,
    // surface the "Tap to Enable System Voice" prompt reliably within 850ms.
    // Never mark lastPlaybackSource = 'tts' until utter.onstart confirms playback.
    if (options?.isAutoplayAttempt && typeof window !== 'undefined') {
      speechStartGuardTimer = window.setTimeout(() => {
        speechStartGuardTimer = 0;
        if (!started && !synth.speaking) {
          isSpeaking = false;
          autoplayBlocked = true;
          lastPlaybackSource = 'blocked';
          emitAudioState();
        }
      }, 850);
    }

    emitAudioState();
    return { played: true };
  } catch {
    clearSpeechStartGuard();
    isSpeaking = false;
    lastPlaybackError = 'speech_error';
    emitAudioState();
    return { played: false, reason: 'speech_error' };
  }
}

/**
 * Synchronous TTS trigger designed to run DIRECTLY inside a user click/tap/keydown handler
 * so Chrome, Safari, Edge, and mobile browsers preserve transient user activation.
 */
export function speakBriefingOnUserGesture(
  text: string,
  prefs: SystemAudioPrefs
): { played: boolean; reason?: string } {
  if (prefs.muted || !prefs.voiceEnabled || prefs.masterVolume <= 0 || prefs.voiceVolume <= 0) {
    return { played: false, reason: 'muted_or_disabled' };
  }
  if (!isSpeechSynthesisSupported()) {
    return { played: false, reason: 'speech_unsupported' };
  }
  const voices = window.speechSynthesis.getVoices() || [];
  // Do NOT clear autoplayBlocked optimistically; utter.onstart confirms real playback.
  // Trigger AudioContext resume without awaiting (preserves synchronous TTS gesture!)
  void unlockSystemAudio();
  return speakWithBrowserTts(text, prefs, voices, { isAutoplayAttempt: false });
}

/** Immediately cancels browser speechSynthesis AND stops every active Web Audio SFX/MP3 source. */
export function stopAllSystemAudio(): void {
  clearSpeechStartGuard();
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  isSpeaking = false;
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
  options?: { forceTts?: boolean }
): Promise<{ played: boolean; source: 'mp3' | 'tts' | 'none'; blockedByAutoplay: boolean; reason?: string }> {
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
    customMessage?.trim() || SYSTEM_VOICE_MESSAGES[cue],
    prefs,
    voices,
    { isAutoplayAttempt: Boolean(options?.forceTts) }
  );
  if (ttsRes.played) {
    return { played: true, source: 'tts', blockedByAutoplay: false };
  }
  return {
    played: false,
    source: 'none',
    blockedByAutoplay: Boolean(ttsRes.blockedByAutoplay),
    reason: ttsRes.reason || 'voice_unavailable',
  };
}

/**
 * Dedicated dynamic narration entrypoint for the Daily Mission Briefing.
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
      reason: 'muted',
    };
  }

  let sfxPlayed = false;
  let blockedByAutoplay = false;
  if (options?.playChime !== false && prefs.soundEnabled && prefs.soundVolume > 0) {
    const sfxRes = await playSystemSoundEffect('system_online', prefs);
    sfxPlayed = sfxRes.played;
    blockedByAutoplay = sfxRes.blockedByAutoplay;
  }

  if (!prefs.voiceEnabled || prefs.voiceVolume <= 0) {
    return {
      sfxPlayed,
      voicePlayed: false,
      voiceSource: 'none',
      blockedByAutoplay,
      reason: 'voice_disabled',
    };
  }

  const vRes = await playSystemVoice('system_online', prefs, text, { forceTts: true });
  return {
    sfxPlayed,
    voicePlayed: vRes.played,
    voiceSource: vRes.source,
    blockedByAutoplay: blockedByAutoplay || vRes.blockedByAutoplay,
    reason: vRes.reason,
  };
}

/** Master trigger used by SystemQuestPopup. Mute guarantees zero SFX and zero voice. */
export async function playSystemCue(
  cue: SystemAudioCue,
  prefs: SystemAudioPrefs,
  options?: { customVoiceText?: string; sfxOnly?: boolean; voiceOnly?: boolean; forceTts?: boolean }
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
      reason: 'muted',
    };
  }

  let sfxPlayed = false;
  let blockedByAutoplay = false;
  if (!options?.voiceOnly) {
    const sfxRes = await playSystemSoundEffect(cue, prefs);
    sfxPlayed = sfxRes.played;
    blockedByAutoplay = sfxRes.blockedByAutoplay;
  }

  let voicePlayed = false;
  let voiceSource: 'mp3' | 'tts' | 'none' = 'none';
  let reason: string | undefined;

  if (!options?.sfxOnly) {
    const vRes = await playSystemVoice(cue, prefs, options?.customVoiceText, {
      forceTts: options?.forceTts,
    });
    voicePlayed = vRes.played;
    voiceSource = vRes.source;
    blockedByAutoplay = blockedByAutoplay || vRes.blockedByAutoplay;
    reason = vRes.reason;
  } else if (sfxPlayed) {
    lastPlaybackSource = 'sfx_only';
    emitAudioState();
  }

  return { sfxPlayed, voicePlayed, voiceSource, blockedByAutoplay, reason };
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
