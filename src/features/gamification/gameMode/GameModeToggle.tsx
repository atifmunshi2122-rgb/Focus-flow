import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crown, GraduationCap, Sparkles, Swords, X } from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import {
  emitSystemToast,
  GAME_MODE_EVENT,
  GAME_THEME_SKINS,
  getThemeSkin,
  loadGameModeSettings,
  resolveOwnerUid,
  resolveThemeRank,
  saveGameModeSettings,
  type GameImmersionLevel,
  type GameModeSettings,
  type GameThemeId,
} from './gameModeStore.ts';
import { loadHunterState } from '../hunterSystemEngine.ts';
import { PROGRESSION_UPDATED_EVENT } from '../progressionDispatcher.ts';
import { ThemeBadge, ThemeButton } from '../../../components/ui/ThemePrimitives.tsx';

interface GameModeToggleProps {
  fullWidth?: boolean;
  onActionComplete?: () => void;
}

export const GameModeToggle: React.FC<GameModeToggleProps> = ({
  fullWidth = false,
  onActionComplete,
}) => {
  const { user, firebaseUser, setCurrentTab } = useApp();
  const uid = resolveOwnerUid(firebaseUser?.uid, user?.id);

  const [settings, setSettings] = useState<GameModeSettings>(() => loadGameModeSettings(uid));
  const [progressionTick, setProgressionTick] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedTheme, setSelectedTheme] = useState<GameThemeId>(settings.activeTheme);
  const [selectedImmersion, setSelectedImmersion] = useState<GameImmersionLevel>(
    settings.immersionLevel
  );

  useEffect(() => {
    const loaded = loadGameModeSettings(uid);
    setSettings(loaded);
    setSelectedTheme(loaded.activeTheme);
    setSelectedImmersion(loaded.immersionLevel);
  }, [uid]);

  useEffect(() => {
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<GameModeSettings>).detail;
      if (detail) setSettings(detail);
    };
    const onProgression = () => setProgressionTick((n) => n + 1);
    window.addEventListener(GAME_MODE_EVENT, onChange);
    window.addEventListener(PROGRESSION_UPDATED_EVENT, onProgression);
    return () => {
      window.removeEventListener(GAME_MODE_EVENT, onChange);
      window.removeEventListener(PROGRESSION_UPDATED_EVENT, onProgression);
    };
  }, []);

  const activeSkin = getThemeSkin(settings.activeTheme);
  const selectedSkin = getThemeSkin(selectedTheme);
  const hunter =
    settings.gameModeEnabled || settings.academicTrackingEnabled || settings.trackXpWhileOff
      ? loadHunterState(uid)
      : null;
  // Touch progressionTick so the top-bar Combat & Academic badges refresh immediately
  void progressionTick;
  const rank = hunter ? resolveThemeRank(hunter.totalPomodoros, activeSkin.ranks).current : null;

  const handleToggleClick = () => {
    if (settings.gameModeEnabled) {
      setCurrentTab('hunter_system');
      onActionComplete?.();
      return;
    }
    setSelectedTheme(settings.activeTheme);
    setSelectedImmersion(settings.immersionLevel);
    setModalOpen(true);
  };

  const handleAwaken = () => {
    const next: GameModeSettings = {
      ...settings,
      gameModeEnabled: true,
      hasCompletedSetup: true,
      activeTheme: selectedTheme,
      immersionLevel: selectedImmersion,
      soundEnabled: selectedImmersion === 'full',
      updatedAt: new Date().toISOString(),
    };
    saveGameModeSettings(uid, next);
    setSettings(next);
    setModalOpen(false);
    const currentHunter = loadHunterState(uid);
    const currentRank = resolveThemeRank(currentHunter.totalPomodoros, selectedSkin.ranks).current;
    emitSystemToast({
      themeId: selectedTheme,
      headline: `Awakened: ${currentRank.rank} (${currentRank.title})`,
      rewards: [selectedSkin.name, selectedImmersion === 'full' ? 'Full Immersion' : 'Lite Mode'],
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={handleToggleClick}
        className={`cursor-pointer ${fullWidth ? 'inline-flex w-full justify-center' : 'hidden md:inline-flex'} items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] rounded-lg border text-xs font-semibold transition-all shrink-0 whitespace-nowrap ${
          settings.gameModeEnabled
            ? ''
            : 'border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]'
        }`}
        style={
          settings.gameModeEnabled
            ? {
                borderRadius: 'var(--ff-radius-button)',
                borderColor: activeSkin.borderHex,
                backgroundColor: `${activeSkin.accentHex}1F`,
                color: activeSkin.accentHex,
              }
            : { borderRadius: 'var(--ff-radius-button)' }
        }
        title={
          settings.gameModeEnabled
            ? `Open ${activeSkin.osTitle} (Game Mode ON)`
            : 'Activate Opt-In Game Mode (Default OFF)'
        }
      >
        {settings.gameModeEnabled && rank && hunter ? (
          <>
            <Crown className="h-3.5 w-3.5" />
            <span>
              {rank.rank} • Lv.{hunter.level}
            </span>
            <span className="hidden lg:inline-flex items-center gap-1 border-l border-current/25 pl-1.5 text-[11px] opacity-90">
              <GraduationCap className="h-3 w-3" aria-hidden="true" />
              Acad Lv.{hunter.academic?.academicLevel ?? 1}
            </span>
          </>
        ) : (settings.academicTrackingEnabled || settings.trackXpWhileOff) && hunter ? (
          <>
            <GraduationCap className="h-3.5 w-3.5 text-sky-400" />
            <span>Acad Lv.{hunter.academic?.academicLevel ?? 1}</span>
          </>
        ) : (
          <>
            <Swords className="h-3.5 w-3.5 opacity-75" />
            <span>Game Mode: OFF</span>
          </>
        )}
      </button>

      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-ff-portal-overlay="game-mode-modal"
            className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label="Awaken Game Mode"
            onClick={() => setModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border bg-slate-900/95 p-5 text-slate-100 shadow-2xl my-auto"
              style={{ borderColor: selectedSkin.borderHex }}
            >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div
                  className="font-mono text-xs tracking-widest"
                  style={{ color: selectedSkin.accentHex }}
                >
                  {selectedSkin.systemTag}
                </div>
                <h3 className="mt-1 text-lg font-bold">Activate Opt-In Game Mode?</h3>
                <p className="text-xs text-slate-300">
                  Turn it OFF anytime without losing earned XP, ranks, or collectibles.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                1. Choose Theme Pack
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {GAME_THEME_SKINS.map((skin, idx) => {
                  const active = selectedTheme === skin.id;
                  const isOrphanLast =
                    idx === GAME_THEME_SKINS.length - 1 && GAME_THEME_SKINS.length % 2 === 1;
                  return (
                    <button
                      key={skin.id}
                      type="button"
                      onClick={() => setSelectedTheme(skin.id)}
                      className={`rounded-xl border p-3 text-left transition-all ${
                        isOrphanLast ? 'sm:col-span-2' : ''
                      } ${
                        active ? '' : 'border-white/15 bg-white/5 hover:bg-white/10'
                      }`}
                      style={
                        active
                          ? { borderColor: skin.accentHex, backgroundColor: `${skin.accentHex}26` }
                          : undefined
                      }
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold">{skin.name}</span>
                        {skin.recommended && <ThemeBadge tone="info">Recommended</ThemeBadge>}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300">{skin.vibe}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                2. Immersion Level
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedImmersion('lite')}
                  className={`rounded-xl border p-2.5 text-left ${
                    selectedImmersion === 'lite' ? '' : 'border-white/15 bg-white/5'
                  }`}
                  style={
                    selectedImmersion === 'lite'
                      ? {
                          borderColor: selectedSkin.accentHex,
                          backgroundColor: `${selectedSkin.accentHex}26`,
                        }
                      : undefined
                  }
                >
                  <div className="font-bold">Lite Mode</div>
                  <div className="text-[11px] text-slate-300">
                    Ranks, Quests & clean System toasts
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedImmersion('full')}
                  className={`rounded-xl border p-2.5 text-left ${
                    selectedImmersion === 'full' ? '' : 'border-white/15 bg-white/5'
                  }`}
                  style={
                    selectedImmersion === 'full'
                      ? {
                          borderColor: selectedSkin.accentHex,
                          backgroundColor: `${selectedSkin.accentHex}26`,
                        }
                      : undefined
                  }
                >
                  <div className="font-bold">Full Immersion</div>
                  <div className="text-[11px] text-slate-300">
                    Adds Focus Aura, Loot & Boss Raids
                  </div>
                </button>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-sky-300">
                    <GraduationCap className="h-3.5 w-3.5" />
                    ACADEMIC TRACKING
                  </div>
                  <p className="mt-1 text-[11px] text-slate-300">
                    Track your academic progress inside Hunter System while keeping Game Mode OFF.
                    Awards Hunter Academic XP and milestones only — Combat XP, Coins, and Rank upgrades stay OFF.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.academicTrackingEnabled === true}
                  aria-label="Academic Tracking"
                  onClick={() => {
                    const next: GameModeSettings = {
                      ...settings,
                      academicTrackingEnabled: !settings.academicTrackingEnabled,
                      updatedAt: new Date().toISOString(),
                    };
                    saveGameModeSettings(uid, next);
                    setSettings(next);
                  }}
                  className={`cursor-pointer shrink-0 rounded-full border px-3 py-1 text-[11px] font-bold transition-colors ${
                    settings.academicTrackingEnabled
                      ? 'border-sky-400 bg-sky-500/25 text-sky-200'
                      : 'border-white/20 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {settings.academicTrackingEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              {settings.academicTrackingEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setCurrentTab('hunter_system');
                  }}
                  className="mt-2 cursor-pointer text-[11px] font-semibold text-sky-300 hover:underline"
                >
                  Open Hunter Academic Progress →
                </button>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <ThemeButton variant="secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </ThemeButton>
              <ThemeButton variant="primary" onClick={() => { handleAwaken(); onActionComplete?.(); }}>
                <Sparkles className="h-4 w-4" /> Awaken Game Mode
              </ThemeButton>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
