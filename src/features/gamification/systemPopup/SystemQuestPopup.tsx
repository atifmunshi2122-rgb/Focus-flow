import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import {
  acceptQuest,
  dismissTopNotification,
  isUserCurrentlyTyping,
  loadSystemPopupState,
  SYSTEM_POPUP_EVENT,
  updateSystemPopupPrefs,
  type SystemPopupState,
} from './systemPopupStore.ts';
import {
  getThemeSkin,
  loadGameModeSettings,
  resolveOwnerUid,
} from '../gameMode/gameModeStore.ts';
import { useMotionPreferences } from '../../../components/ui/MotionPrimitives.tsx';

export const SystemQuestPopup: React.FC = () => {
  const { user, firebaseUser } = useApp();
  const uid = resolveOwnerUid(firebaseUser?.uid, user?.id);
  const { isDisabled: reducedMotion } = useMotionPreferences();

  const [state, setState] = useState<SystemPopupState>(() => loadSystemPopupState(uid));
  const [typingDeferred, setTypingDeferred] = useState(false);
  const [animatedXp, setAnimatedXp] = useState(0);

  useEffect(() => {
    setState(loadSystemPopupState(uid));
    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<SystemPopupState>).detail;
      if (detail && detail.uid === (uid?.trim() || 'usr_guest')) {
        setState(detail);
      }
    };
    window.addEventListener(SYSTEM_POPUP_EVENT, onUpdate);
    return () => window.removeEventListener(SYSTEM_POPUP_EVENT, onUpdate);
  }, [uid]);

  const current = state.queue[0] ?? null;

  // Defer showing popup while the user is actively typing in any input/textarea
  useEffect(() => {
    if (!current) {
      setTypingDeferred(false);
      return;
    }
    const check = () => setTypingDeferred(isUserCurrentlyTyping());
    check();
    window.addEventListener('focusin', check);
    window.addEventListener('focusout', check);
    return () => {
      window.removeEventListener('focusin', check);
      window.removeEventListener('focusout', check);
    };
  }, [current?.id]);

  // Animated XP counter when QUEST_COMPLETED or LEVEL_UP appears
  useEffect(() => {
    const targetXp = current?.earnedXP ?? 0;
    if (!current || targetXp <= 0) {
      setAnimatedXp(0);
      return;
    }
    if (reducedMotion || state.prefs.animationsDisabled) {
      setAnimatedXp(targetXp);
      return;
    }
    let frame = 0;
    const totalFrames = 20;
    const timer = window.setInterval(() => {
      frame += 1;
      setAnimatedXp(Math.round((targetXp * frame) / totalFrames));
      if (frame >= totalFrames) window.clearInterval(timer);
    }, 22);
    return () => window.clearInterval(timer);
  }, [current?.id, current?.earnedXP, reducedMotion, state.prefs.animationsDisabled]);

  if (!current || typingDeferred) return null;

  const gm = loadGameModeSettings(uid);
  const accentHex = gm.gameModeEnabled ? getThemeSkin(gm.activeTheme).accentHex : '#22D3EE';
  const noAnim = reducedMotion || state.prefs.animationsDisabled;
  const isNewQuest = current.kind === 'NEW_QUEST_AVAILABLE' && Boolean(current.questId);

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={current.header}
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={current.id}
          initial={noAnim ? false : { opacity: 0, scale: 0.92, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -8 }}
          transition={{ duration: noAnim ? 0 : 0.22 }}
          className="relative my-auto w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border bg-[#060C1A]/95 p-5 text-slate-100 shadow-2xl"
          style={{
            borderColor: accentHex,
            boxShadow: `0 0 32px ${accentHex}33, inset 0 0 24px rgba(59, 130, 246, 0.14)`,
          }}
        >
          {/* Subtle futuristic scanline texture */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-15"
            style={{
              backgroundImage:
                'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(34, 211, 238, 0.12) 2px, rgba(34, 211, 238, 0.12) 4px)',
            }}
          />

          <div className="relative space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-cyan-400/20 pb-2.5">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4" style={{ color: accentHex }} />
                <span
                  className="font-mono text-xs font-bold tracking-[0.2em]"
                  style={{ color: accentHex }}
                >
                  {current.header}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setState(
                      updateSystemPopupPrefs(uid, { soundMuted: !state.prefs.soundMuted })
                    )
                  }
                  className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
                  title={state.prefs.soundMuted ? 'Unmute System Sound' : 'Mute System Sound'}
                  aria-label="Toggle System Sound"
                >
                  {state.prefs.soundMuted ? (
                    <VolumeX className="h-3.5 w-3.5" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setState(dismissTopNotification(uid))}
                  className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
                  aria-label="Dismiss Notification"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-cyan-200">
                {current.kind.replace(/_/g, ' ')}
              </div>
              <h3 className="text-lg font-bold tracking-tight text-white">{current.title}</h3>
              <p className="text-xs leading-relaxed text-slate-300">{current.description}</p>
            </div>

            {current.objectives && current.objectives.length > 0 && (
              <div className="space-y-2 rounded-xl border border-blue-400/20 bg-slate-900/70 p-3 text-xs">
                <div className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
                  Objectives
                </div>
                {current.objectives.map((obj) => {
                  const pct = Math.min(100, Math.round((obj.current / Math.max(1, obj.target)) * 100));
                  const done = obj.current >= obj.target;
                  return (
                    <div key={obj.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-slate-200">
                          <CheckCircle2
                            className={`h-3.5 w-3.5 ${
                              done ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          />
                          {obj.label}
                        </span>
                        <span className="font-mono text-[11px] text-cyan-200">
                          {obj.current}/{obj.target}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: accentHex }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {(current.rewardXP || current.earnedXP || current.newLevel) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-3 py-2 text-xs">
                {current.earnedXP ? (
                  <span className="flex items-center gap-1.5 font-mono font-bold text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5" />+{animatedXp} XP EARNED
                  </span>
                ) : (
                  <span className="font-mono font-semibold text-cyan-200">
                    REWARD: +{current.rewardXP} XP
                  </span>
                )}
                {current.newLevel && (
                  <span className="font-mono font-bold text-amber-300">
                    LV.{current.previousLevel} → LV.{current.newLevel}
                  </span>
                )}
                {state.queue.length > 1 && (
                  <span className="font-mono text-[10px] text-slate-300">
                    +{state.queue.length - 1} queued
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  setState(
                    updateSystemPopupPrefs(uid, {
                      animationsDisabled: !state.prefs.animationsDisabled,
                    })
                  )
                }
                className="text-[11px] text-slate-400 underline hover:text-slate-200"
              >
                {state.prefs.animationsDisabled ? 'Enable Animations' : 'Disable Animations'}
              </button>

              <div className="flex items-center gap-2">
                {isNewQuest && current.questId ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setState(dismissTopNotification(uid))}
                      className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
                    >
                      LATER
                    </button>
                    <button
                      type="button"
                      onClick={() => setState(acceptQuest(uid, current.questId!).state)}
                      className="rounded-lg px-3.5 py-1.5 text-xs font-bold text-slate-950 shadow-lg"
                      style={{ backgroundColor: accentHex }}
                    >
                      ACCEPT QUEST
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setState(dismissTopNotification(uid))}
                    className="rounded-lg px-4 py-1.5 text-xs font-bold text-slate-950"
                    style={{ backgroundColor: accentHex }}
                  >
                    DISMISS
                  </button>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
