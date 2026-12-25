import React, { useEffect, useState } from 'react';
import { useApp } from '../../../context/AppContext.tsx';
import { useTimerStore } from '../../../context/timerStore.ts';
import {
  GAME_MODE_EVENT,
  getThemeSkin,
  loadGameModeSettings,
  resolveOwnerUid,
  type GameModeSettings,
} from './gameModeStore.ts';

export const FocusAuraOverlay: React.FC = () => {
  const { user, firebaseUser } = useApp();
  const { isRunning, timeLeft, totalDuration } = useTimerStore();
  const uid = resolveOwnerUid(firebaseUser?.uid, user?.id);
  const [settings, setSettings] = useState<GameModeSettings>(() => loadGameModeSettings(uid));

  useEffect(() => {
    setSettings(loadGameModeSettings(uid));
  }, [uid]);

  useEffect(() => {
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<GameModeSettings>).detail;
      if (detail) setSettings(detail);
    };
    window.addEventListener(GAME_MODE_EVENT, onChange);
    return () => window.removeEventListener(GAME_MODE_EVENT, onChange);
  }, []);

  if (!settings.gameModeEnabled || settings.immersionLevel !== 'full' || !isRunning) {
    return null;
  }

  const ratio = totalDuration > 0 ? timeLeft / totalDuration : 1;
  const lowTime = ratio < 0.3;
  const skin = getThemeSkin(settings.activeTheme);
  const opacity = lowTime ? 0.28 : 0.14;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-30 transition-opacity duration-500"
      style={{
        boxShadow: `inset 0 0 ${lowTime ? '64px' : '36px'} ${skin.accentHex}`,
        opacity,
      }}
    />
  );
};
