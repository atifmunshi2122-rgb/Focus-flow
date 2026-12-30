/**
 * FocusFlow Health System — Procedural Web Audio Sound Engine
 *
 * Original procedural synthesis inspired by futuristic RPG interfaces:
 * - Zero external audio files, zero CDNs, works offline.
 * - Lazy AudioContext creation + DynamicsCompressorNode + master GainNode.
 * - Priority system prevents low-priority UI clicks from interrupting major/cinematic events.
 * - Event-ID deduplication prevents duplicate playback across re-renders.
 */

export type SystemSoundPriority = 'ui' | 'normal' | 'important' | 'cinematic';

export const SYSTEM_SOUND_PRIORITY: Record<SystemSoundPriority, number> = {
  ui: 0,
  normal: 1,
  important: 2,
  cinematic: 3,
};

export type SystemSoundEvent =
  | 'click'
  | 'toggle-on'
  | 'toggle-off'
  | 'panel-open'
  | 'panel-close'
  | 'boot'
  | 'awaken'
  | 'quest-accepted'
  | 'quest-completed'
  | 'objective-completed'
  | 'xp-gained'
  | 'level-up'
  | 'rank-up'
  | 'rank-down'
  | 'boss-start'
  | 'boss-defeat'
  | 'achievement'
  | 'purchase'
  | 'workout-logged'
  | 'workout-completed'
  | 'timer-tick'
  | 'countdown-beep'
  | 'timer-completed'
  | 'break-completed';

export interface SystemSoundSettings {
  enabled: boolean;
  uiSounds: boolean;
  eventSounds: boolean;
  timerTicking: boolean;
  countdownBeeps: boolean;
  volume: number; // 0 - 100
}

export const DEFAULT_SYSTEM_SOUND_SETTINGS: SystemSoundSettings = {
  enabled: true,
  uiSounds: true,
  eventSounds: true,
  timerTicking: false,
  countdownBeeps: true,
  volume: 65,
};

export function normalizeSoundVolume(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_SYSTEM_SOUND_SETTINGS.volume;
  return Math.min(100, Math.max(0, Math.round(numeric)));
}

export interface SystemSoundEngine {
  unlock(): Promise<void>;
  play(event: SystemSoundEvent, eventId?: string): boolean;
  setEnabled(enabled: boolean): void;
  updateSettings(settings: Partial<SystemSoundSettings>): void;
  getSettings(): SystemSoundSettings;
  preview(): boolean;
  dispose(): void;
}

const EVENT_PRIORITY_MAP: Record<SystemSoundEvent, SystemSoundPriority> = {
  click: 'ui',
  'toggle-on': 'ui',
  'toggle-off': 'ui',
  'panel-open': 'ui',
  'panel-close': 'ui',
  'timer-tick': 'ui',
  'countdown-beep': 'normal',
  'quest-accepted': 'normal',
  'objective-completed': 'normal',
  'xp-gained': 'normal',
  purchase: 'normal',
  'workout-logged': 'normal',
  'timer-completed': 'important',
  'break-completed': 'important',
  'quest-completed': 'important',
  'workout-completed': 'important',
  achievement: 'important',
  'rank-down': 'important',
  boot: 'important',
  'level-up': 'cinematic',
  'rank-up': 'cinematic',
  'boss-start': 'cinematic',
  'boss-defeat': 'cinematic',
  awaken: 'cinematic',
};

const EVENT_DURATION_MS: Record<SystemSoundPriority, number> = {
  ui: 70,
  normal: 220,
  important: 480,
  cinematic: 850,
};

export function isSoundAllowedBySettings(
  event: SystemSoundEvent,
  settings: SystemSoundSettings
): boolean {
  if (!settings.enabled || settings.volume <= 0) return false;
  if (event === 'timer-tick') return settings.timerTicking;
  if (event === 'countdown-beep') return settings.countdownBeeps;
  const prio = EVENT_PRIORITY_MAP[event];
  if (prio === 'ui') return settings.uiSounds;
  return settings.eventSounds;
}

export function createSystemSoundEngine(
  initialSettings?: Partial<SystemSoundSettings>
): SystemSoundEngine {
  let settings: SystemSoundSettings = {
    ...DEFAULT_SYSTEM_SOUND_SETTINGS,
    ...(initialSettings || {}),
    volume: Math.max(0, Math.min(100, initialSettings?.volume ?? DEFAULT_SYSTEM_SOUND_SETTINGS.volume)),
  };

  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let activePriority = -1;
  let activeUntilMs = 0;
  const seenEventIds = new Set<string>();

  const ensureGraph = (): boolean => {
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
        compressor = ctx.createDynamicsCompressor();
        masterGain = ctx.createGain();
        masterGain.gain.value = (settings.enabled ? settings.volume : 0) / 100;
        compressor.connect(masterGain);
        masterGain.connect(ctx.destination);
      } catch {
        return false;
      }
    }
    return true;
  };

  const playTone = (
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    gainPeak: number = 0.16,
    delaySec: number = 0
  ) => {
    if (!ctx || !compressor) return;
    try {
      const now = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, freqStart), now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      osc.connect(gain);
      gain.connect(compressor);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // swallow audio node errors cleanly
    }
  };

  const synthesize = (event: SystemSoundEvent) => {
    switch (event) {
      case 'click':
        playTone(720, 520, 0.04, 'triangle', 0.08);
        break;
      case 'toggle-on':
        playTone(520, 780, 0.08, 'sine', 0.1);
        break;
      case 'toggle-off':
        playTone(620, 380, 0.08, 'sine', 0.09);
        break;
      case 'panel-open':
        playTone(320, 640, 0.14, 'sine', 0.1);
        break;
      case 'panel-close':
        playTone(520, 260, 0.12, 'sine', 0.08);
        break;
      case 'timer-tick':
        playTone(980, 880, 0.025, 'sine', 0.04);
        break;
      case 'countdown-beep':
        playTone(880, 880, 0.09, 'sine', 0.12);
        break;
      case 'quest-accepted':
      case 'objective-completed':
        playTone(540, 720, 0.12, 'sine', 0.12);
        break;
      case 'quest-completed':
      case 'achievement':
        playTone(523.25, 523.25, 0.12, 'triangle', 0.13, 0);
        playTone(659.25, 659.25, 0.12, 'triangle', 0.13, 0.08);
        playTone(783.99, 1046.5, 0.24, 'sine', 0.14, 0.16);
        break;
      case 'xp-gained':
      case 'purchase':
        playTone(660, 880, 0.1, 'sine', 0.11, 0);
        playTone(880, 1174, 0.14, 'sine', 0.1, 0.07);
        break;
      case 'workout-logged':
      case 'workout-completed':
        playTone(180, 90, 0.16, 'triangle', 0.16, 0);
        playTone(440, 660, 0.22, 'sine', 0.14, 0.1);
        break;
      case 'timer-completed':
      case 'break-completed':
        playTone(587.33, 587.33, 0.14, 'sine', 0.14, 0);
        playTone(880, 880, 0.26, 'sine', 0.14, 0.12);
        break;
      case 'boot':
        playTone(160, 320, 0.35, 'sine', 0.14, 0);
        playTone(480, 720, 0.28, 'triangle', 0.09, 0.14);
        break;
      case 'level-up':
        playTone(392, 523.25, 0.16, 'triangle', 0.14, 0);
        playTone(523.25, 659.25, 0.16, 'triangle', 0.14, 0.12);
        playTone(659.25, 1046.5, 0.34, 'sine', 0.16, 0.24);
        break;
      case 'rank-up':
      case 'awaken':
        playTone(220, 440, 0.35, 'sawtooth', 0.08, 0);
        playTone(440, 880, 0.45, 'sine', 0.16, 0.2);
        break;
      case 'rank-down':
        playTone(360, 180, 0.28, 'triangle', 0.13);
        break;
      case 'boss-start':
        playTone(110, 65, 0.42, 'sawtooth', 0.12);
        break;
      case 'boss-defeat':
        playTone(330, 440, 0.18, 'triangle', 0.15, 0);
        playTone(440, 659.25, 0.2, 'triangle', 0.15, 0.14);
        playTone(659.25, 987.77, 0.4, 'sine', 0.17, 0.28);
        break;
    }
  };

  return {
    async unlock() {
      if (!ensureGraph() || !ctx) return;
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // ignore autoplay restriction
        }
      }
    },

    play(event: SystemSoundEvent, eventId?: string): boolean {
      if (!isSoundAllowedBySettings(event, settings)) return false;
      if (eventId) {
        if (seenEventIds.has(eventId)) return false;
        seenEventIds.add(eventId);
        if (seenEventIds.size > 300) {
          const first = seenEventIds.values().next().value;
          if (first) seenEventIds.delete(first);
        }
      }

      const prioStr = EVENT_PRIORITY_MAP[event];
      const prio = SYSTEM_SOUND_PRIORITY[prioStr];
      const nowMs = Date.now();
      if (nowMs < activeUntilMs && prio < activePriority) {
        return false; // lower-priority UI sound suppressed during major sound
      }
      activePriority = prio;
      activeUntilMs = nowMs + EVENT_DURATION_MS[prioStr];

      if (!ensureGraph() || !ctx) return false;
      if (ctx.state === 'suspended') return false; // never force resume outside user gesture
      synthesize(event);
      return true;
    },

    setEnabled(enabled: boolean) {
      settings = { ...settings, enabled };
      if (masterGain && ctx) {
        masterGain.gain.setValueAtTime(
          (settings.enabled ? settings.volume : 0) / 100,
          ctx.currentTime
        );
      }
    },

    updateSettings(partial: Partial<SystemSoundSettings>) {
      settings = {
        ...settings,
        ...partial,
        volume:
          partial.volume !== undefined
            ? Math.max(0, Math.min(100, partial.volume))
            : settings.volume,
      };
      if (masterGain && ctx) {
        masterGain.gain.setValueAtTime(
          (settings.enabled ? settings.volume : 0) / 100,
          ctx.currentTime
        );
      }
    },

    getSettings(): SystemSoundSettings {
      return { ...settings };
    },

    preview(): boolean {
      if (!ensureGraph() || !ctx) return false;
      if (ctx.state === 'suspended') {
        void ctx.resume().then(() => synthesize('quest-completed')).catch(() => {});
        return true;
      }
      synthesize('quest-completed');
      return true;
    },

    dispose() {
      seenEventIds.clear();
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
      }
      masterGain = null;
      compressor = null;
    },
  };
}
