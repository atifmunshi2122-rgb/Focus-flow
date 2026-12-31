import React, { useEffect } from 'react';
import {
  Activity,
  Award,
  FastForward,
  Shield,
  Sparkles,
  Swords,
  Timer,
  TrendingUp,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import {
  getCinematicVideoForEvent,
  isOverlayAnimationType,
  type SystemAnimationEvent,
  type SystemAnimationIntensity,
} from '../../../lib/fitness/systemAnimationEngine.ts';
import { CinematicVideoOverlay } from './CinematicVideoOverlay.tsx';
import { HealthAwakeningOverlay } from './HealthAwakeningOverlay.tsx';

interface SystemAnimationLayerProps {
  activeEvent: SystemAnimationEvent | null;
  pendingCount: number;
  effectiveIntensity: SystemAnimationIntensity;
  allowCinematicVideo?: boolean;
  codename: string;
  accentColor: string;
  soundEnabled: boolean;
  onDismiss: () => void;
  onSkipAll: () => void;
}

function playRestrainedSystemChime(type: SystemAnimationEvent['type']) {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const baseFreq =
      type === 'LEVEL_UP' || type === 'RANK_AWAKENING' || type === 'BOSS_DEFEATED'
        ? 440
        : 560;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.45, ctx.currentTime + 0.22);
    gain.gain.setValueAtTime(0.035, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.32);
    window.setTimeout(() => void ctx.close().catch(() => {}), 400);
  } catch {
    // ignore audio restrictions
  }
}

function eventIcon(type: SystemAnimationEvent['type']) {
  switch (type) {
    case 'LEVEL_UP':
      return Sparkles;
    case 'RANK_AWAKENING':
      return Award;
    case 'BOSS_DEFEATED':
      return Swords;
    case 'STAT_INCREASE':
      return TrendingUp;
    case 'DAILY_QUEST':
      return Zap;
    case 'WORKOUT_COMPLETE':
      return Activity;
    case 'PERSONAL_RECORD':
      return Trophy;
    case 'ACHIEVEMENT_UNLOCKED':
      return Award;
    case 'REST_COMPLETE':
      return Timer;
    case 'SYSTEM_BOOT':
      return Shield;
    default:
      return Sparkles;
  }
}

export const SystemAnimationLayer: React.FC<SystemAnimationLayerProps> = ({
  activeEvent,
  pendingCount,
  effectiveIntensity,
  allowCinematicVideo = true,
  codename,
  accentColor,
  soundEnabled,
  onDismiss,
  onSkipAll,
}) => {
  const accent = accentColor || '#6988f2';
  const isReduced = effectiveIntensity === 'reduced';

  useEffect(() => {
    if (!activeEvent || effectiveIntensity === 'off') return;
    if (soundEnabled && !isReduced && activeEvent.type !== 'AWAKENING') {
      playRestrainedSystemChime(activeEvent.type);
    }
  }, [activeEvent?.id, effectiveIntensity, soundEnabled, isReduced]);

  // Auto-dismiss timers for non-awakening events
  useEffect(() => {
    if (!activeEvent || activeEvent.type === 'AWAKENING') return;
    const isOverlay = isOverlayAnimationType(activeEvent.type);
    const delayMs = isOverlay
      ? isReduced
        ? 2600
        : 4000
      : activeEvent.type === 'SYSTEM_BOOT'
      ? 2200
      : 3000;
    const id = window.setTimeout(() => onDismiss(), delayMs);
    return () => window.clearTimeout(id);
  }, [activeEvent?.id, isReduced, onDismiss]);

  // Escape key dismisses active overlay
  useEffect(() => {
    if (!activeEvent || activeEvent.type === 'AWAKENING') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeEvent?.id, onDismiss]);

  if (!activeEvent || effectiveIntensity === 'off') {
    return null;
  }

  const cinematicVideo = allowCinematicVideo
    ? getCinematicVideoForEvent(activeEvent.type)
    : null;
  if (cinematicVideo) {
    return (
      <CinematicVideoOverlay
        videoSrc={cinematicVideo.videoSrc}
        posterSrc={cinematicVideo.posterSrc}
        badge={activeEvent.badge || 'SYSTEM EVENT'}
        title={activeEvent.title || cinematicVideo.defaultOverlayTitle}
        subtitle={activeEvent.subtitle}
        detail={activeEvent.detail}
        codename={codename}
        isAwakeningSequence={activeEvent.type === 'AWAKENING'}
        accentColor={accent}
        effectiveIntensity={effectiveIntensity}
        soundEnabled={soundEnabled}
        pendingCount={pendingCount}
        onComplete={onDismiss}
        onSkipAll={onSkipAll}
      />
    );
  }

  if (activeEvent.type === 'AWAKENING') {
    return (
      <HealthAwakeningOverlay
        codename={codename}
        accentColor={accent}
        onComplete={onDismiss}
      />
    );
  }

  const Icon = eventIcon(activeEvent.type);
  const isOverlay = isOverlayAnimationType(activeEvent.type);

  if (isOverlay) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={activeEvent.title}
        className="fixed inset-0 z-50 flex items-center justify-center px-4"
        style={{
          background: `radial-gradient(circle at 50% 45%, ${accent}26 0%, rgba(7, 10, 22, 0.94) 60%, rgba(3, 5, 12, 0.97) 100%)`,
        }}
      >
        {!isReduced && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-15"
            style={{
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 1px, transparent 4px)',
            }}
          />
        )}

        <div
          className="relative w-full max-w-md rounded-2xl border p-6 text-center space-y-4 backdrop-blur-md"
          style={{
            borderColor: `${accent}aa`,
            backgroundColor: 'rgba(10, 16, 32, 0.92)',
            boxShadow: `0 0 40px ${accent}44, 0 0 80px rgba(139, 92, 246, 0.18), inset 0 0 24px ${accent}1a`,
          }}
        >
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.22em]">
            <span style={{ color: accent }}>{activeEvent.badge || 'SYSTEM EVENT'}</span>
            <div className="flex items-center gap-2">
              {pendingCount > 0 && (
                <button
                  type="button"
                  onClick={onSkipAll}
                  className="text-slate-300 hover:text-white underline"
                >
                  Skip All ({pendingCount + 1})
                </button>
              )}
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Skip notification"
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
              >
                <span>Skip</span>
                <FastForward className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div
            className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border"
            style={{
              borderColor: `${accent}88`,
              backgroundColor: `${accent}1f`,
              boxShadow: `0 0 24px ${accent}44`,
            }}
          >
            <Icon className="h-7 w-7" style={{ color: accent }} />
          </div>

          <div className="space-y-1.5">
            <h3
              className="text-2xl sm:text-3xl font-black tracking-[0.16em] text-white"
              style={{ textShadow: `0 0 22px ${accent}99` }}
            >
              {activeEvent.title}
            </h3>
            {activeEvent.subtitle && (
              <p className="text-sm font-semibold text-indigo-200">{activeEvent.subtitle}</p>
            )}
            {activeEvent.detail && (
              <p className="text-xs font-mono text-slate-300">{activeEvent.detail}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onDismiss}
            className="rounded-xl px-5 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:brightness-110"
            style={{
              background: `linear-gradient(135deg, ${accent}, #7c3aed)`,
              boxShadow: `0 0 18px ${accent}55`,
            }}
          >
            Continue
          </button>
        </div>
      </div>
    );
  }

  // Non-blocking HUD Banner (SYSTEM_NOTIFICATION, DAILY_QUEST, STAT_INCREASE, SYSTEM_BOOT)
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(9.25rem+env(safe-area-inset-bottom))] left-3 right-3 sm:bottom-auto sm:left-auto sm:top-4 sm:right-4 z-[65] sm:w-[calc(100vw-2rem)] sm:max-w-sm rounded-xl border p-3.5 backdrop-blur-md"
      style={{
        borderColor: `${accent}99`,
        backgroundColor: 'rgba(9, 14, 28, 0.92)',
        boxShadow: `0 0 26px ${accent}38, inset 0 0 16px ${accent}14`,
      }}
    >
      <div className="flex items-start gap-3">
        <div
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
          style={{
            borderColor: `${accent}77`,
            backgroundColor: `${accent}1f`,
          }}
        >
          <Icon className="h-4 w-4" style={{ color: accent }} />
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[10px] font-mono uppercase tracking-[0.2em]"
              style={{ color: accent }}
            >
              {activeEvent.badge || 'SYSTEM'}
            </span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss system notification"
              className="text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="text-xs font-extrabold tracking-wide text-white">
            {activeEvent.title}
          </div>
          {activeEvent.subtitle && (
            <div className="text-[11px] text-slate-200">{activeEvent.subtitle}</div>
          )}
          {activeEvent.detail && (
            <div className="text-[10px] font-mono text-indigo-300">{activeEvent.detail}</div>
          )}
        </div>
      </div>
    </div>
  );
};
