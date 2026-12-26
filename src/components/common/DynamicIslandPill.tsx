import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Headphones,
  Maximize2,
  Pause,
  Play,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { useTimerStore } from '../../context/timerStore.ts';
import {
  getAmbientMixerState,
  stopAmbientMixer,
} from '../../lib/ambientAudio.ts';
import { DocumentPipTriggerButton } from '../focus/DocumentPipMiniTimer.tsx';

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Apple Dynamic Island–style Floating Live Activity Pill.
 * Appears automatically when Focus Timer is running/paused on another tab
 * or when Ambient Audio is active, giving 1-click Pause/Resume & Cinema Zen entry.
 */
export const DynamicIslandPill: React.FC = () => {
  const {
    isRunning,
    timeLeft,
    totalDuration,
    stopwatchElapsed,
    timerEngine,
    timerMode,
  } = useTimerStore();
  const {
    currentTab,
    setCurrentTab,
    activeTask,
    activeStudySubjectCode,
    startTimer,
    pauseTimer,
    ambientPreset,
    setAmbientSound,
    fullScreenFocus,
    setFullScreenFocus,
    isFullAppPreview,
  } = useApp();

  const [mixerActive, setMixerActive] = useState(false);

  // Poll lightweight local mixer state every 1.2s so pill reflects multi-layer ambient playback
  useEffect(() => {
    const check = () => {
      const m = getAmbientMixerState();
      setMixerActive((Object.values(m) as number[]).some((v) => v > 0.01));
    };
    check();
    const id = window.setInterval(check, 1200);
    return () => window.clearInterval(id);
  }, []);

  const isPaused =
    !isRunning &&
    (timerEngine === 'stopwatch'
      ? stopwatchElapsed > 0
      : timeLeft > 0 && timeLeft < totalDuration);

  const timerActive = isRunning || isPaused;
  const audioActive = ambientPreset !== 'off' || mixerActive;

  // Hide when in Cinema Zen Mode, or when nothing is active, or when already on Focus tab with only timer active
  if (fullScreenFocus) return null;
  if (!timerActive && !audioActive) return null;
  if (currentTab === 'focus' && !audioActive) return null;

  const displayTime = formatClock(timerEngine === 'stopwatch' ? stopwatchElapsed : timeLeft);
  const progressPct =
    timerEngine === 'stopwatch'
      ? Math.min(100, Math.round((stopwatchElapsed / 3600) * 100))
      : totalDuration > 0
        ? Math.min(100, Math.max(0, Math.round(((totalDuration - timeLeft) / totalDuration) * 100)))
        : 0;

  const label =
    activeTask?.title ||
    (activeStudySubjectCode ? `Studying ${activeStudySubjectCode}` : null) ||
    (timerMode === 'work' ? 'Deep Focus' : timerMode === 'short_break' ? 'Short Break' : 'Long Break');

  return (
    <div
      role="region"
      aria-label="Live Activity Pill"
      className={`fixed z-40 pointer-events-auto max-w-[calc(100vw-4.75rem)] sm:max-w-[calc(100vw-2rem)] transition-all duration-200 ${
        isFullAppPreview
          ? 'left-3 sm:left-1/2 sm:-translate-x-1/2 bottom-[calc(8.75rem+env(safe-area-inset-bottom))] sm:bottom-[calc(10rem+env(safe-area-inset-bottom))] lg:bottom-[5.25rem]'
          : 'left-3 sm:left-1/2 sm:-translate-x-1/2 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-5'
      }`}
    >
      <style>{`
        @keyframes ffEqBar {
          0%, 100% { transform: scaleY(0.35); }
          50% { transform: scaleY(1); }
        }
      `}</style>

      <div className="relative overflow-hidden rounded-full bg-[#090f1f]/92 text-slate-100 border border-white/15 backdrop-blur-xl shadow-[0_12px_40px_-8px_rgba(2,6,23,0.75)] px-2.5 sm:px-3.5 py-1.5 sm:py-2 flex items-center gap-2 sm:gap-3">
        {/* Progress hairline along bottom edge */}
        {timerActive && (
          <div className="absolute bottom-0 inset-x-4 h-[2px] bg-white/10 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${
                timerMode === 'work' ? 'bg-emerald-400' : 'bg-sky-400'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}

        {/* Live Animated Equalizer Bars */}
        <div className="flex items-end gap-[2.5px] h-3.5 w-3.5 shrink-0" aria-hidden="true">
          {[0, 0.2, 0.4].map((delay, idx) => (
            <span
              key={idx}
              className={`w-[3px] h-full rounded-full origin-bottom ${
                isRunning || audioActive ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
              style={
                isRunning || audioActive
                  ? { animation: `ffEqBar 0.9s ease-in-out ${delay}s infinite` }
                  : { transform: 'scaleY(0.45)' }
              }
            />
          ))}
        </div>

        {/* Live Timer / Audio Info */}
        {timerActive ? (
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-mono tabular-nums text-sm font-black tracking-tight text-white">
              {displayTime}
            </span>
            <span className="hidden sm:inline text-xs font-medium text-slate-300 truncate max-w-[150px]">
              {label}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
            <Headphones className="w-3.5 h-3.5" />
            <span>Ambient Playing</span>
          </div>
        )}

        {/* Quick Action Buttons */}
        <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-white/10">
          {timerActive && (
            <button
              type="button"
              onClick={isRunning ? pauseTimer : startTimer}
              className="cursor-pointer p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
              title={isRunning ? 'Pause Focus Timer' : 'Resume Focus Timer'}
              aria-label={isRunning ? 'Pause Focus Timer' : 'Resume Focus Timer'}
            >
              {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-white" />}
            </button>
          )}

          {timerActive && (
            <DocumentPipTriggerButton compact className="hidden sm:inline-flex" />
          )}

          {timerActive && (
            <button
              type="button"
              onClick={() => setFullScreenFocus(true)}
              className="cursor-pointer p-1.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 transition"
              title="Open Cinema Zen Focus Mode"
              aria-label="Open Cinema Zen Focus Mode"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}

          {audioActive && !timerActive && (
            <button
              type="button"
              onClick={() => {
                stopAmbientMixer();
                void setAmbientSound('off');
                setMixerActive(false);
              }}
              className="cursor-pointer p-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 transition"
              title="Mute Ambient Sound"
              aria-label="Mute Ambient Sound"
            >
              <VolumeX className="w-3.5 h-3.5" />
            </button>
          )}

          {currentTab !== 'focus' && (
            <button
              type="button"
              onClick={() => setCurrentTab('focus')}
              className="cursor-pointer p-1.5 rounded-full hover:bg-white/15 text-slate-300 hover:text-white transition"
              title="Jump to Focus Lab"
              aria-label="Jump to Focus Lab"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default DynamicIslandPill;
