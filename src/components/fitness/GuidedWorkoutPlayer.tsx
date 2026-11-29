import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Flame,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Swords,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  inferExerciseAnimKind,
  playWorkoutBeep,
  speakWorkoutCue,
  stopWorkoutVoice,
  type HomeWorkoutRoutine,
} from '../../lib/homeWorkoutEngine.ts';
import ExerciseVisualSvg from './ExerciseVisualSvg.tsx';

interface GuidedWorkoutPlayerProps {
  routine: HomeWorkoutRoutine;
  soundMuted: boolean;
  voiceCoachEnabled: boolean;
  onToggleMute: () => void;
  onToggleVoice: () => void;
  onComplete: (routine: HomeWorkoutRoutine) => void;
  onClose: () => void;
}

export const GuidedWorkoutPlayer: React.FC<GuidedWorkoutPlayerProps> = ({
  routine,
  soundMuted,
  voiceCoachEnabled,
  onToggleMute,
  onToggleVoice,
  onComplete,
  onClose,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [phase, setPhase] = useState<'work' | 'rest' | 'done'>('work');
  const [secLeft, setSecLeft] = useState(routine.steps[0]?.workSec || 40);
  const [phaseTotal, setPhaseTotal] = useState(routine.steps[0]?.workSec || 40);
  const [paused, setPaused] = useState(false);
  const completedRef = useRef(false);

  const currentStep = routine.steps[stepIdx];
  const nextStep = routine.steps[stepIdx + 1];
  const pct = Math.max(0, Math.min(100, Math.round(((phaseTotal - secLeft) / Math.max(1, phaseTotal)) * 100)));

  useEffect(() => {
    if (routine.steps[0]) {
      speakWorkoutCue(`Starting ${routine.title}. First up: ${routine.steps[0].name}. Go!`, voiceCoachEnabled);
    }
    return () => stopWorkoutVoice();
  }, []);

  useEffect(() => {
    if (paused || phase === 'done') return;
    const id = window.setInterval(() => {
      setSecLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [paused, phase]);

  useEffect(() => {
    if (paused || phase === 'done') return;

    if (phase === 'work' && secLeft === Math.floor(phaseTotal / 2) && phaseTotal >= 20 && secLeft > 0) {
      speakWorkoutCue('Halfway there! Keep strong form.', voiceCoachEnabled);
    }
    if (secLeft <= 3 && secLeft >= 1) {
      playWorkoutBeep('tick', soundMuted);
      if (secLeft === 3) {
        speakWorkoutCue('3, 2, 1', voiceCoachEnabled);
      }
    }
    if (secLeft > 0) return;

    if (phase === 'work') {
      if (stepIdx >= routine.steps.length - 1) {
        playWorkoutBeep('done', soundMuted);
        speakWorkoutCue('Workout complete! Great job!', voiceCoachEnabled);
        setPhase('done');
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete(routine);
        }
        return;
      }
      playWorkoutBeep('rest', soundMuted);
      const upNext = routine.steps[stepIdx + 1]?.name || 'next move';
      speakWorkoutCue(`Rest for ${currentStep.restSec} seconds. Next up: ${upNext}.`, voiceCoachEnabled);
      setPhase('rest');
      setPhaseTotal(currentStep.restSec);
      setSecLeft(currentStep.restSec);
    } else {
      const nextIdx = stepIdx + 1;
      const nextMove = routine.steps[nextIdx];
      const nextSec = nextMove?.workSec || 40;
      setStepIdx(nextIdx);
      setPhase('work');
      playWorkoutBeep('go', soundMuted);
      setPhaseTotal(nextSec);
      setSecLeft(nextSec);
      if (nextMove) {
        speakWorkoutCue(`${nextMove.name}, ${nextSec} seconds. Go!`, voiceCoachEnabled);
      }
    }
  }, [secLeft, paused, phase, phaseTotal, stepIdx, routine, currentStep, soundMuted, voiceCoachEnabled, onComplete]);

  const handleSkip = () => {
    if (phase === 'done') return;
    if (stepIdx >= routine.steps.length - 1) {
      playWorkoutBeep('done', soundMuted);
      speakWorkoutCue('Workout complete!', voiceCoachEnabled);
      setPhase('done');
      if (!completedRef.current) {
        completedRef.current = true;
        onComplete(routine);
      }
      return;
    }
    const nextIdx = stepIdx + 1;
    const nextMove = routine.steps[nextIdx];
    setStepIdx(nextIdx);
    setPhase('work');
    setPhaseTotal(nextMove.workSec);
    setSecLeft(nextMove.workSec);
    playWorkoutBeep('go', soundMuted);
    speakWorkoutCue(`${nextMove.name}. Go!`, voiceCoachEnabled);
  };

  const handleRestart = () => {
    completedRef.current = false;
    const firstSec = routine.steps[0]?.workSec || 40;
    setStepIdx(0);
    setPhase('work');
    setPhaseTotal(firstSec);
    setSecLeft(firstSec);
    setPaused(false);
    playWorkoutBeep('go', soundMuted);
    if (routine.steps[0]) {
      speakWorkoutCue(`Restarting. ${routine.steps[0].name}. Go!`, voiceCoachEnabled);
    }
  };

  const handleAdd15Sec = () => {
    setSecLeft((s) => s + 15);
    setPhaseTotal((t) => t + 15);
  };

  const animKind = inferExerciseAnimKind(
    phase === 'work' ? currentStep?.name || '' : nextStep?.name || currentStep?.name || ''
  );

  const ringRadius = 56;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - ((100 - pct) / 100) * ringCircumference;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Guided Workout Player: ${routine.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-4"
    >
      <div className="w-full max-w-md rounded-3xl border border-emerald-400/30 bg-gradient-to-b from-[#0a162b] to-[#060d1c] text-slate-100 shadow-2xl overflow-hidden">
        {/* Step Progress Segments */}
        <div className="px-5 pt-4 flex gap-1.5" aria-label="Routine step progress">
          {routine.steps.map((st, idx) => (
            <div
              key={st.id}
              className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${
                phase === 'done' || idx < stepIdx
                  ? 'bg-emerald-400'
                  : idx === stepIdx
                    ? phase === 'work'
                      ? 'bg-teal-300 shadow-[0_0_8px_rgba(45,212,191,0.8)]'
                      : 'bg-sky-400'
                    : 'bg-white/15'
              }`}
            />
          ))}
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div>
            <div className="text-xs font-extrabold text-emerald-300 uppercase tracking-wider">
              {routine.title}
            </div>
            <div className="text-[11px] text-slate-400">
              Move {Math.min(stepIdx + 1, routine.steps.length)} of {routine.steps.length} · Zero Equipment
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleVoice}
              className="cursor-pointer p-2 rounded-xl hover:bg-white/10 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              title={voiceCoachEnabled ? 'Mute Offline Voice Coach' : 'Enable Offline Voice Coach'}
              aria-label={voiceCoachEnabled ? 'Mute Offline Voice Coach' : 'Enable Offline Voice Coach'}
            >
              {voiceCoachEnabled ? (
                <Mic className="w-4 h-4 text-sky-300" />
              ) : (
                <MicOff className="w-4 h-4 text-slate-500" />
              )}
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="cursor-pointer p-2 rounded-xl hover:bg-white/10 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              title={soundMuted ? 'Unmute Timer Beeps' : 'Mute Timer Beeps'}
              aria-label={soundMuted ? 'Unmute Timer Beeps' : 'Mute Timer Beeps'}
            >
              {soundMuted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-300" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                stopWorkoutVoice();
                onClose();
              }}
              className="cursor-pointer p-2 rounded-xl hover:bg-white/10 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              aria-label="Close workout player"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 text-center space-y-4">
          {phase === 'done' ? (
            <div className="py-3 space-y-5">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center shadow-[0_0_24px_rgba(16,185,129,0.3)]">
                <CheckCircle2 className="w-9 h-9 text-emerald-300" />
              </div>
              <div>
                <h3 className="text-xl font-extrabold text-white">Session Crushed!</h3>
                <p className="text-xs text-slate-300 mt-1">
                  {routine.title} · {routine.durationMin} minutes logged
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="p-3 rounded-2xl bg-white/[0.05] border border-white/10">
                  <Flame className="w-4 h-4 text-amber-400 mx-auto mb-1" />
                  <div className="font-mono font-extrabold text-white">~{routine.estCalories}</div>
                  <div className="text-[10px] text-slate-400">kcal burned</div>
                </div>
                <div className="p-3 rounded-2xl bg-white/[0.05] border border-white/10">
                  <Award className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
                  <div className="font-mono font-extrabold text-emerald-300">+{routine.tokenReward}</div>
                  <div className="text-[10px] text-slate-400">Arcade Token</div>
                </div>
                <div className="p-3 rounded-2xl bg-white/[0.05] border border-white/10">
                  <Swords className="w-4 h-4 text-pink-400 mx-auto mb-1" />
                  <div className="font-mono font-extrabold text-pink-300">+{routine.bossDmgTickets}</div>
                  <div className="text-[10px] text-slate-400">Boss Tickets</div>
                </div>
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleRestart}
                  className="cursor-pointer px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold"
                >
                  Another Round
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="cursor-pointer px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-300 hover:brightness-110 text-slate-950 text-xs font-extrabold"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <span
                  className={`inline-block px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider border ${
                    phase === 'work'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                  }`}
                >
                  {phase === 'work' ? 'WORK INTERVAL' : 'REST & RECOVER'}
                </span>
                <h3 className="text-lg font-extrabold text-white mt-2">
                  {phase === 'work' ? (currentStep?.name || routine.title) : `Up Next: ${nextStep?.name || 'Finish'}`}
                </h3>
                <p className="text-xs text-slate-300 mt-1 min-h-[30px]">
                  {phase === 'work' ? (currentStep?.cue || 'Maintain steady breathing and form.') : 'Shake out arms, slow nasal inhale, prepare your stance.'}
                </p>
              </div>

              {/* Side-by-side Circular Countdown Ring + Animated Posture SVG */}
              <div className="flex items-center justify-center gap-4">
                <div className="relative w-32 h-32 shrink-0">
                  <svg viewBox="0 0 132 132" className="w-full h-full">
                    <circle
                      cx="66"
                      cy="66"
                      r={ringRadius}
                      fill="none"
                      stroke="rgba(255,255,255,0.1)"
                      strokeWidth="9"
                    />
                    <circle
                      cx="66"
                      cy="66"
                      r={ringRadius}
                      fill="none"
                      stroke={phase === 'work' ? '#34d399' : '#38bdf8'}
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                      transform="rotate(-90 66 66)"
                      className="transition-all duration-500 ease-linear motion-reduce:transition-none"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-3xl font-mono font-black text-white leading-none">
                      {String(Math.floor(secLeft / 60)).padStart(2, '0')}:{String(secLeft % 60).padStart(2, '0')}
                    </span>
                    <span className="text-[10px] text-slate-400 mt-1 font-semibold">
                      {paused ? 'PAUSED' : phase === 'work' ? 'ACTIVE' : 'REST'}
                    </span>
                  </div>
                </div>

                <ExerciseVisualSvg kind={animKind} active={!paused && phase === 'work'} />
              </div>

              {/* Action Controls */}
              <div className="flex items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleRestart}
                  className="cursor-pointer p-3 rounded-xl bg-white/10 hover:bg-white/15 transition"
                  title="Restart routine"
                  aria-label="Restart routine"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  className="cursor-pointer px-6 py-3 min-h-[44px] rounded-xl bg-gradient-to-r from-emerald-400 to-teal-300 hover:brightness-110 text-slate-950 font-extrabold text-xs inline-flex items-center gap-1.5 shadow-lg shadow-emerald-500/20 transition"
                >
                  {paused ? <Play className="w-4 h-4 fill-slate-950" /> : <Pause className="w-4 h-4 fill-slate-950" />}
                  {paused ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  onClick={handleAdd15Sec}
                  className="cursor-pointer px-3 py-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-mono font-bold inline-flex items-center gap-0.5 transition"
                  title="Add 15 seconds"
                >
                  <Plus className="w-3.5 h-3.5" />15s
                </button>
                <button
                  type="button"
                  onClick={handleSkip}
                  className="cursor-pointer p-3 rounded-xl bg-white/10 hover:bg-white/15 transition"
                  title="Skip to next move"
                  aria-label="Skip to next move"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default GuidedWorkoutPlayer;
