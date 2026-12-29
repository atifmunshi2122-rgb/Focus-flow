/**
 * Lightweight same-tab preference synchronization bus for FocusFlow System Audio.
 * localStorage remains the single source of truth; this event bus adds zero Firestore traffic.
 */

export const SYSTEM_AUDIO_PREFS_EVENT = 'ff:system-audio-prefs-changed';

export type SystemVoiceLanguage = 'en' | 'hi' | 'bn';

export interface SystemAudioPreferenceSnapshot {
  soundEnabled: boolean;
  voiceEnabled: boolean;
  masterVolume: number;
  soundVolume: number;
  voiceVolume: number;
  selectedVoiceURI: string | null;
  voiceLanguage?: SystemVoiceLanguage;
  voiceRate: number;
  voicePitch: number;
  muted: boolean;
}

export interface SystemAudioPreferenceEventDetail {
  uid: string;
  prefs: SystemAudioPreferenceSnapshot;
  reason: 'save' | 'reset';
}

export function normalizeAudioPrefsUid(uid: string | null | undefined): string {
  return uid?.trim() || 'usr_guest';
}

export function publishSystemAudioPrefsChanged(
  uid: string | null | undefined,
  prefs: SystemAudioPreferenceSnapshot,
  reason: SystemAudioPreferenceEventDetail['reason'] = 'save'
): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  const detail: SystemAudioPreferenceEventDetail = {
    uid: normalizeAudioPrefsUid(uid),
    prefs: { ...prefs },
    reason,
  };
  try {
    window.dispatchEvent(
      new CustomEvent<SystemAudioPreferenceEventDetail>(SYSTEM_AUDIO_PREFS_EVENT, { detail })
    );
  } catch {
    // Ignore environments where CustomEvent dispatch is unavailable
  }
}

export function subscribeSystemAudioPrefsChanged(
  uid: string | null | undefined,
  onChange: (
    prefs: SystemAudioPreferenceSnapshot,
    reason: SystemAudioPreferenceEventDetail['reason']
  ) => void
): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => undefined;
  }
  const expectedUid = normalizeAudioPrefsUid(uid);
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<SystemAudioPreferenceEventDetail>).detail;
    if (!detail || detail.uid !== expectedUid || !detail.prefs) return;
    onChange({ ...detail.prefs }, detail.reason);
  };
  window.addEventListener(SYSTEM_AUDIO_PREFS_EVENT, listener);
  return () => window.removeEventListener(SYSTEM_AUDIO_PREFS_EVENT, listener);
}
