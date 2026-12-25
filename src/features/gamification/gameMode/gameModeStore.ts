/**
 * FocusFlow Opt-In Game Mode Store & Theme Skin Registry
 * Default status is ALWAYS OFF (gameModeEnabled: false) for zero-overhead boot.
 */

export type GameThemeId =
  | 'solo_leveling'
  | 'jujutsu_kaisen'
  | 'soulsborne'
  | 'cyberpunk'
  | 'minimal_rpg';

export type GameImmersionLevel = 'lite' | 'full';

export interface GameModeSettings {
  gameModeEnabled: boolean;
  hasCompletedSetup: boolean;
  activeTheme: GameThemeId;
  immersionLevel: GameImmersionLevel;
  trackXpWhileOff: boolean;
  soundEnabled: boolean;
  updatedAt: string;
}

export interface GameThemeSkin {
  id: GameThemeId;
  name: string;
  vibe: string;
  systemTag: string;
  recommended?: boolean;
  accentHex: string;
  borderHex: string;
}

export const GAME_THEME_SKINS: readonly GameThemeSkin[] = [
  {
    id: 'solo_leveling',
    name: 'Solo Leveling',
    vibe: 'System Windows, Hunter Ranks & Shadow Legion',
    systemTag: '[ SYSTEM ]',
    recommended: true,
    accentHex: '#38BDF8',
    borderHex: 'rgba(56, 189, 248, 0.55)',
  },
  {
    id: 'jujutsu_kaisen',
    name: 'Jujutsu Kaisen',
    vibe: 'Cursed Energy, Binding Vows & Grade Promotions',
    systemTag: '[ BINDING VOW ]',
    accentHex: '#A855F7',
    borderHex: 'rgba(168, 85, 247, 0.55)',
  },
  {
    id: 'soulsborne',
    name: 'Soulsborne',
    vibe: 'Fog Gates, Bonfire Rests & Boss Subjugation',
    systemTag: '[ BONFIRE LIT ]',
    accentHex: '#F59E0B',
    borderHex: 'rgba(245, 158, 11, 0.55)',
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk Netrunner',
    vibe: 'Breach Protocols, RAM Overclock & Eddies',
    systemTag: '[ BREACH PROTOCOL ]',
    accentHex: '#EC4899',
    borderHex: 'rgba(236, 72, 153, 0.55)',
  },
  {
    id: 'minimal_rpg',
    name: 'Minimal RPG',
    vibe: 'Clean Focus XP, Quests & Subtle Rank Badges',
    systemTag: '[ RPG ]',
    accentHex: '#10B981',
    borderHex: 'rgba(16, 185, 129, 0.55)',
  },
] as const;

export interface SystemToastPayload {
  id: string;
  systemTag: string;
  headline: string;
  rewards: string[];
  accentHex: string;
}

export const GAME_MODE_EVENT = 'ff-game-mode-change';
export const SYSTEM_TOAST_EVENT = 'ff-system-toast';

const STORAGE_PREFIX = 'ff_game_mode_v1_';

export function createDefaultGameModeSettings(): GameModeSettings {
  return {
    gameModeEnabled: false,
    hasCompletedSetup: false,
    activeTheme: 'solo_leveling',
    immersionLevel: 'lite',
    trackXpWhileOff: false,
    soundEnabled: false,
    updatedAt: new Date(0).toISOString(),
  };
}

export function loadGameModeSettings(uid: string | null | undefined): GameModeSettings {
  const defaults = createDefaultGameModeSettings();
  const key = `${STORAGE_PREFIX}${uid?.trim() || 'usr_guest'}`;
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(key);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameModeSettings>;
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      gameModeEnabled: parsed.gameModeEnabled === true,
      hasCompletedSetup: parsed.hasCompletedSetup === true,
      activeTheme:
        GAME_THEME_SKINS.some((s) => s.id === parsed.activeTheme)
          ? (parsed.activeTheme as GameThemeId)
          : 'solo_leveling',
      immersionLevel: parsed.immersionLevel === 'full' ? 'full' : 'lite',
      trackXpWhileOff: parsed.trackXpWhileOff === true,
      soundEnabled: parsed.soundEnabled === true,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : defaults.updatedAt,
    };
  } catch {
    return defaults;
  }
}

export function saveGameModeSettings(
  uid: string | null | undefined,
  next: GameModeSettings
): void {
  const key = `${STORAGE_PREFIX}${uid?.trim() || 'usr_guest'}`;
  const updated: GameModeSettings = {
    ...next,
    updatedAt: new Date().toISOString(),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(updated));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(GAME_MODE_EVENT, { detail: updated }));
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function getThemeSkin(themeId: GameThemeId): GameThemeSkin {
  return GAME_THEME_SKINS.find((t) => t.id === themeId) ?? GAME_THEME_SKINS[0];
}

export function shouldAwardGameEvent(settings: GameModeSettings): {
  recordState: boolean;
  showUiToast: boolean;
} {
  if (settings.gameModeEnabled) {
    return { recordState: true, showUiToast: true };
  }
  if (settings.trackXpWhileOff) {
    return { recordState: true, showUiToast: false };
  }
  return { recordState: false, showUiToast: false };
}

export function emitSystemToast(params: {
  themeId: GameThemeId;
  headline: string;
  rewards?: string[];
}): void {
  if (typeof window === 'undefined') return;
  const skin = getThemeSkin(params.themeId);
  const payload: SystemToastPayload = {
    id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    systemTag: skin.systemTag,
    headline: params.headline,
    rewards: params.rewards ?? [],
    accentHex: skin.accentHex,
  };
  window.dispatchEvent(new CustomEvent(SYSTEM_TOAST_EVENT, { detail: payload }));
}
