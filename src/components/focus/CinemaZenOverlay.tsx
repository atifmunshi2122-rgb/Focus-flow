import React, { useEffect, useState } from 'react';
import { useTimerStore } from '../../context/timerStore.ts';
import {
  Headphones,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  BUILT_IN_MIXER_PRESETS,
  getAmbientMixerState,
  setAmbientMixerLayers,
  stopAmbientMixer,
} from '../../lib/ambientAudio.ts';

type ZenClockStyle = 'flip' | 'ring';
type ZenAtmosphere = 'obsidian' | 'aurora' | 'rose';

const ATMOSPHERES: Record<
  ZenAtmosphere,
  { label: string; bg: string; glowA: string; glowB: string; ringStroke: string }
> = {
  obsidian: {
    label: 'Obsidian',
    bg: 'from-[#050814] via-[#091126] to-[#050814]',
    glowA: 'bg-indigo-500/20',
    glowB: 'bg-sky-500/15',
    ringStroke: '#818cf8',
  },
  aurora: {
    label: 'Aurora',
    bg: 'from-[#041011] via-[#071d1d] to-[#040d12]',
    glowA: 'bg-emerald-500/20',
    glowB: 'bg-teal-400/15',
    ringStroke: '#34d399',
  },
  rose: {
    label: 'Velvet',
    bg: 'from-[#130714] via-[#1c0c1b] to-[#0c0612]',
    glowA: 'bg-rose-500/20',
    glowB: 'bg-amber-400/15',
    ringStroke: '#fb7185',
  },
};

const FlipCard: React.FC<{ value: string; label: string }> = ({ value, label }) => (
  <div className="flex flex-col items-center gap-1.5 sm:gap-2">
    <div className="relative w-24 h-28 [@media(max-height:540px)]:w-20 [@media(max-height:540px)]:h-20 sm:w-40 sm:h-44 rounded-2xl sm:rounded-3xl bg-gradient-to-b from-[#162038] via-[#0f172a] to-[#0b1120] border border-white/12 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.12)] flex items-center justify-center overflow-hidden select-none">
      {/* Upper subtle sheen */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.06] to-transparent" />
      <span className="font-mono tabular-nums text-5xl [@media(max-height:540px)]:text-4xl sm:text-8xl font-black tracking-tight text-white">
        {value}
      </span>
      {/* Center split-flap hinge line */}
      <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[2px] bg-slate-950/80 shadow-[0_1px_0_rgba(255,255,255,0.08)]" />
      <div className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 w-1.5 h-3 rounded-sm bg-slate-950/90" />
      <div className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 w-1.5 h-3 rounded-sm bg-slate-950/90" />
    </div>
    <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-slate-400">{label}</span>
  </div>
);

export const CinemaZenOverlay: React.FC = () => {
  const {
    isRunning,
    timeLeft,
    totalDuration,
    stopwatchElapsed,
    timerEngine,
    timerMode,
  } = useTimerStore();
  const {
    fullScreenFocus,
    setFullScreenFocus,
    activeTask,
    activeStudySubjectCode,
    startTimer,
    pauseTimer,
    resetTimer,
    skipInterval,
    setAmbientSound,
  } = useApp();

  const [clockStyle, setClockStyle] = useState<ZenClockStyle>('flip');
  const [atmosphere, setAtmosphere] = useState<ZenAtmosphere>('obsidian');
  const [activeVibeId, setActiveVibeId] = useState<string | null>(() => {
    const m = getAmbientMixerState();
    return (Object.values(m) as number[]).some((v) => v > 0.01) ? 'custom' : null;
  });

  useEffect(() => {
    if (!fullScreenFocus) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullScreenFocus(false);
      } else if (e.key === ' ') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        if (isRunning) pauseTimer();
        else startTimer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [fullScreenFocus, setFullScreenFocus, isRunning, pauseTimer, startTimer]);

  if (!fullScreenFocus) return null;

  const secs = Math.max(0, Math.floor(timerEngine === 'stopwatch' ? stopwatchElapsed : timeLeft));
  const mm = String(Math.floor(secs / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');

  const progressPct =
    timerEngine === 'stopwatch'
      ? Math.min(100, Math.round((stopwatchElapsed / 3600) * 100))
      : totalDuration > 0
        ? Math.min(100, Math.max(0, Math.round(((totalDuration - timeLeft) / totalDuration) * 100)))
        : 0;

  const atm = ATMOSPHERES[atmosphere];
  const radius = 112;
  const circ = 2 * Math.PI * radius;
  const offset = circ - (progressPct / 100) * circ;

  const focusLabel =
    activeTask?.title ||
    (activeStudySubjectCode ? `Deep Study · ${activeStudySubjectCode}` : null) ||
    (timerMode === 'work' ? 'Deep Focus Session' : timerMode === 'short_break' ? 'Short Recharge Break' : 'Long Break');

  const handleSelectVibe = async (presetId: string) => {
    const found = BUILT_IN_MIXER_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    await setAmbientMixerLayers(found.layers);
    setActiveVibeId(presetId);
  };

  const handleMuteVibe = () => {
    stopAmbientMixer();
    void setAmbientSound('off');
    setActiveVibeId(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cinema Zen Focus Mode"
      className={`fixed inset-0 z-[80] bg-gradient-to-br ${atm.bg} text-slate-100 flex flex-col justify-between gap-3 sm:gap-4 p-3 sm:p-8 [@media(max-height:540px)]:p-3 [@media(max-height:540px)]:gap-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] overflow-y-auto overflow-x-hidden`}
    >
      {/* Subtle Breathing Ambient Orbs */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -top-28 left-1/4 w-96 h-96 rounded-full blur-3xl ${atm.glowA} ${
          isRunning ? 'animate-pulse' : ''
        }`}
        style={{ animationDuration: '6s' }}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-28 right-1/4 w-96 h-96 rounded-full blur-3xl ${atm.glowB} ${
          isRunning ? 'animate-pulse' : ''
        }`}
        style={{ animationDuration: '8s' }}
      />

      {/* Top Controls Bar */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] border border-white/12 text-xs font-bold text-slate-200">
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            Cinema Zen Mode
          </span>
          <div className="flex items-center p-0.5 rounded-full bg-white/[0.06] border border-white/10 text-[11px]">
            {(['flip', 'ring'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setClockStyle(st)}
                className={`cursor-pointer px-3 py-1 rounded-full font-bold capitalize transition ${
                  clockStyle === st ? 'bg-white text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                {st === 'flip' ? 'Flip Clock' : 'Radial Ring'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Atmosphere Switcher */}
          <div className="hidden sm:flex items-center p-0.5 rounded-full bg-white/[0.06] border border-white/10 text-[11px]">
            {(Object.keys(ATMOSPHERES) as ZenAtmosphere[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setAtmosphere(key)}
                className={`cursor-pointer px-2.5 py-1 rounded-full font-semibold transition ${
                  atmosphere === key ? 'bg-white/20 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {ATMOSPHERES[key].label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setFullScreenFocus(false)}
            className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white transition"
            title="Exit Cinema Zen Mode (Esc)"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span>Exit (Esc)</span>
          </button>
        </div>
      </div>

      {/* Center Stage: Task Pill + Flip Clock / Radial Ring + Controls */}
      <div className="relative z-10 flex flex-col items-center justify-center gap-4 sm:gap-7 [@media(max-height:540px)]:gap-2.5 my-auto py-1">
        <div className="px-4 py-1.5 rounded-full bg-white/[0.06] border border-white/12 text-xs sm:text-sm font-semibold text-slate-200 max-w-md truncate">
          {focusLabel}
        </div>

        {clockStyle === 'flip' ? (
          <div className="flex items-center gap-3 sm:gap-5">
            <FlipCard value={mm} label="Minutes" />
            <span className="text-4xl sm:text-6xl font-mono font-black text-white/40 pb-6">:</span>
            <FlipCard value={ss} label="Seconds" />
          </div>
        ) : (
          <div className="relative w-64 h-64 sm:w-72 sm:h-72 flex items-center justify-center">
            <svg viewBox="0 0 256 256" className="w-full h-full drop-shadow-[0_0_24px_rgba(99,102,241,0.28)]">
              <circle
                cx="128"
                cy="128"
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="10"
              />
              <circle
                cx="128"
                cy="128"
                r={radius}
                fill="none"
                stroke={atm.ringStroke}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={offset}
                transform="rotate(-90 128 128)"
                className="transition-all duration-700 ease-out motion-reduce:transition-none"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono tabular-nums text-5xl sm:text-6xl font-black text-white tracking-tight">
                {mm}:{ss}
              </span>
              <span className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400 mt-2">
                {isRunning ? 'In Flow' : 'Paused'} · {progressPct}%
              </span>
            </div>
          </div>
        )}

        {/* Transport Controls */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={resetTimer}
            className="cursor-pointer p-3.5 rounded-2xl bg-white/[0.08] hover:bg-white/15 border border-white/12 text-slate-200 transition"
            title="Reset Timer"
            aria-label="Reset Timer"
          >
            <RotateCcw className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={isRunning ? pauseTimer : startTimer}
            className="cursor-pointer px-8 py-3.5 min-h-[52px] rounded-2xl bg-white hover:bg-slate-100 text-slate-950 font-extrabold text-sm inline-flex items-center gap-2 shadow-xl transition"
          >
            {isRunning ? <Pause className="w-5 h-5 fill-slate-950" /> : <Play className="w-5 h-5 fill-slate-950" />}
            <span>{isRunning ? 'Pause' : 'Start Focus'}</span>
          </button>

          <button
            type="button"
            onClick={skipInterval}
            className="cursor-pointer p-3.5 rounded-2xl bg-white/[0.08] hover:bg-white/15 border border-white/12 text-slate-200 transition"
            title="Skip Interval"
            aria-label="Skip Interval"
          >
            <SkipForward className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Bottom Ambient Soundscape Quick-Vibe Dock */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-400 mr-1">
          <Headphones className="w-3.5 h-3.5" /> Soundscape:
        </span>
        {BUILT_IN_MIXER_PRESETS.map((p) => {
          const active = activeVibeId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => void handleSelectVibe(p.id)}
              className={`cursor-pointer px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                active
                  ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-200'
                  : 'bg-white/[0.05] hover:bg-white/10 border-white/10 text-slate-300'
              }`}
            >
              {p.name}
            </button>
          );
        })}
        {activeVibeId && (
          <button
            type="button"
            onClick={handleMuteVibe}
            className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 text-xs font-bold transition"
          >
            <VolumeX className="w-3.5 h-3.5" /> Mute
          </button>
        )}
      </div>
    </div>
  );
};

export default CinemaZenOverlay;
