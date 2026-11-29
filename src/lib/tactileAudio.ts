/**
 * Subtle Tactile UI Sound Pack (Pure Web Audio API, zero external audio files).
 * Respects user mute preference stored in localStorage (`ff_tactile_sfx_enabled`).
 */

export type TactileSoundKind = 'tap' | 'toggle_on' | 'toggle_off' | 'pop' | 'chime';

const STORAGE_KEY = 'ff_tactile_sfx_enabled';

let tactileCtx: AudioContext | null = null;

export function isTactileSfxEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    return val === null ? true : val === '1';
  } catch {
    return true;
  }
}

export function setTactileSfxEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function playTactileSfx(kind: TactileSoundKind = 'tap'): void {
  if (!isTactileSfxEnabled() || typeof window === 'undefined') return;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;

  if (!tactileCtx) {
    try {
      tactileCtx = new Ctx();
    } catch {
      return;
    }
  }
  if (tactileCtx.state === 'suspended') {
    void tactileCtx.resume().catch(() => {});
  }

  const now = tactileCtx.currentTime;
  const osc = tactileCtx.createOscillator();
  const gain = tactileCtx.createGain();
  osc.connect(gain);
  gain.connect(tactileCtx.destination);

  if (kind === 'tap') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.028);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    osc.start(now);
    osc.stop(now + 0.036);
  } else if (kind === 'toggle_on') {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.045);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.04, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);
    osc.start(now);
    osc.stop(now + 0.056);
  } else if (kind === 'toggle_off') {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(380, now + 0.045);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.035, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.start(now);
    osc.stop(now + 0.055);
  } else if (kind === 'pop') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.055);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.048, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.start(now);
    osc.stop(now + 0.07);
  } else if (kind === 'chime') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.start(now);
    osc.stop(now + 0.17);
  }
}
