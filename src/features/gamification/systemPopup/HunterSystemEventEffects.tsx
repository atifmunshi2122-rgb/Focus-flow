import React, { useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Coins,
  Flame,
  Info,
  Sparkles,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { calculateXPProgress } from '../xp-calculator.ts';
import { getC2XpForLevelGap } from '../unified/unifiedRpgEngine.ts';
import type { SystemPopupNotification } from './systemPopupStore.ts';
import {
  extractConfirmedStreakCount,
  getNotificationVisualEmphasis,
  HUNTER_MOTION_TOKENS,
  resolveParticleCount,
} from './hunterMotionEffectsModel.ts';
import {
  HUNTER_EASE_OUT,
  HunterCountUpNumber,
  HunterProgressBar,
  HunterWordReveal,
} from './hunterSystemMotion.tsx';

/**
 * Deterministic radial particle directions for Level-Up / Achievement / Streak bursts.
 */
function buildRadialParticles(count: number, radiusPx: number) {
  return Array.from({ length: count }, (_, idx) => {
    const angle = (Math.PI * 2 * idx) / Math.max(1, count);
    const dist = radiusPx * (0.72 + ((idx * 37) % 10) * 0.045);
    return {
      id: idx,
      x: Math.round(Math.cos(angle) * dist),
      y: Math.round(Math.sin(angle) * dist),
      size: idx % 3 === 0 ? 5 : 3.5,
      delay: (idx % 5) * HUNTER_MOTION_TOKENS.stagger.particle,
    };
  });
}

/**
 * Section 1 — Level-Up Cinematic Sequence
 * Triggered ONLY when an actual level increase is verified (`newLevel > previousLevel`).
 */
export const HunterLevelUpSequence: React.FC<{
  previousLevel: number;
  newLevel: number;
  totalXP: number;
  earnedXP?: number;
  accentHex: string;
  noAnim: boolean;
  isTouchDevice: boolean;
}> = ({ previousLevel, newLevel, totalXP, earnedXP, accentHex, noAnim, isTouchDevice }) => {
  const xpProgress = useMemo(() => {
    const legacy = calculateXPProgress(totalXP);
    const c2Gap = getC2XpForLevelGap(newLevel);
    if (newLevel >= 1 && c2Gap > 0) {
      return {
        ...legacy,
        level: newLevel,
        levelXPRequired: c2Gap,
      };
    }
    return legacy;
  }, [totalXP, newLevel]);
  const particleCount = resolveParticleCount('levelUp', { noAnim, isTouchDevice });
  const particles = useMemo(() => buildRadialParticles(particleCount, 96), [particleCount]);

  return (
    <div
      className="relative overflow-hidden rounded-xl border border-cyan-300/40 bg-gradient-to-b from-[#071834]/95 via-[#050E22]/95 to-[#040915]/95 px-4 py-5 text-center"
      data-testid="hunter-level-up-sequence"
    >
      {/* Surrounding dim-and-cyan burst atmosphere */}
      {!noAnim && (
        <>
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.3 }}
            animate={{ opacity: [0, 0.72, 0.18], scale: [0.3, 1.5, 1.85] }}
            transition={{
              duration: HUNTER_MOTION_TOKENS.duration.levelUpBurst,
              ease: HUNTER_MOTION_TOKENS.easing.celebration,
            }}
            className="pointer-events-none absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full blur-2xl"
            style={{
              background: `radial-gradient(circle, ${accentHex} 0%, rgba(56,189,248,0.35) 52%, transparent 74%)`,
            }}
          />

          {/* Expanding circular energy ring */}
          <motion.div
            aria-hidden="true"
            initial={{ scale: 0.35, opacity: 0.92 }}
            animate={{ scale: 2.45, opacity: 0 }}
            transition={{
              duration: HUNTER_MOTION_TOKENS.duration.levelUpRing,
              ease: HUNTER_EASE_OUT,
            }}
            className="pointer-events-none absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
            style={{
              borderColor: accentHex,
              boxShadow: `0 0 24px ${accentHex}`,
            }}
          />

          {/* Controlled particle explosion */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 h-0 w-0"
          >
            {particles.map((p) => (
              <motion.span
                key={p.id}
                initial={{ x: 0, y: 0, scale: 0.4, opacity: 0.95 }}
                animate={{ x: p.x, y: p.y, scale: [0.4, 1.15, 0], opacity: [0.95, 0.8, 0] }}
                transition={{
                  duration: 0.78,
                  delay: p.delay,
                  ease: HUNTER_EASE_OUT,
                }}
                className="absolute rounded-full"
                style={{
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  marginLeft: `-${p.size / 2}px`,
                  marginTop: `-${p.size / 2}px`,
                  backgroundColor: p.id % 4 === 0 ? '#E0F2FE' : accentHex,
                  boxShadow: `0 0 10px ${accentHex}`,
                }}
              />
            ))}
          </div>
        </>
      )}

      <div className="relative space-y-3">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan-300/40 bg-cyan-400/15 px-3 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.26em] text-cyan-200">
          <Zap className="h-3 w-3" aria-hidden="true" />
          <HunterWordReveal text="LEVEL UP" noAnim={noAnim} delay={0.08} />
        </div>

        {/* Large animated level number */}
        <motion.div
          initial={noAnim ? false : { scale: 0.62, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{
            duration: noAnim ? 0 : 0.52,
            delay: noAnim ? 0 : 0.14,
            ease: HUNTER_MOTION_TOKENS.easing.celebration,
          }}
          className="flex flex-col items-center"
        >
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-400">
            LV.{previousLevel} → LV.{newLevel}
          </span>
          <div
            className="mt-0.5 font-mono text-5xl font-black leading-none tracking-tight text-white tabular-nums"
            style={{ textShadow: `0 0 28px ${accentHex}AA, 0 0 8px rgba(255,255,255,0.45)` }}
          >
            <HunterCountUpNumber
              value={newLevel}
              noAnim={noAnim}
              accentHex={accentHex}
              delay={0.12}
              padTwoDigits={false}
            />
          </div>
        </motion.div>

        {/* Smooth transition into real updated XP progress */}
        <div className="mx-auto max-w-xs space-y-1.5 pt-1 text-left">
          <div className="flex items-center justify-between font-mono text-[10px] text-slate-300 tabular-nums">
            <span>
              {xpProgress.currentLevelXP} / {xpProgress.levelXPRequired} XP
            </span>
            <span className="font-bold text-cyan-200">{Math.round(xpProgress.progressPercent)}%</span>
          </div>
          <div className="flex items-center">
            <HunterProgressBar
              percent={xpProgress.progressPercent}
              accentHex={accentHex}
              noAnim={noAnim}
              delay={0.32}
            />
          </div>
          {earnedXP && earnedXP > 0 ? (
            <div className="text-center font-mono text-[10px] font-bold text-emerald-300 tabular-nums">
              +{earnedXP} XP Verified
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

/**
 * Section 2 — Floating +XP Gain Indicator
 * Animates upward with a fade near the relevant mission/event.
 * Callers pass a unique deduplicated `eventKey` so repeated renders never replay it.
 */
export const HunterFloatingXpBadge: React.FC<{
  eventKey: string;
  xp: number;
  noAnim: boolean;
  className?: string;
}> = ({ eventKey, xp, noAnim, className = '' }) => {
  if (!xp || xp <= 0) return null;

  if (noAnim) {
    return (
      <span
        data-testid="hunter-floating-xp"
        className={`inline-flex items-center gap-1 rounded-full border border-emerald-400/45 bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-extrabold text-emerald-200 tabular-nums ${className}`}
      >
        <Sparkles className="h-3 w-3" aria-hidden="true" />+{xp} XP
      </span>
    );
  }

  return (
    <motion.span
      key={eventKey}
      data-testid="hunter-floating-xp"
      initial={{ opacity: 0, y: 6, scale: 0.88 }}
      animate={{ opacity: [0, 1, 1, 0], y: [6, -14, -22, -28], scale: [0.88, 1.06, 1, 0.96] }}
      transition={{
        duration: HUNTER_MOTION_TOKENS.duration.xpFloat,
        ease: HUNTER_EASE_OUT,
      }}
      className={`pointer-events-none inline-flex items-center gap-1 rounded-full border border-emerald-300/60 bg-emerald-500/25 px-2 py-0.5 font-mono text-[10px] font-black text-emerald-100 shadow-[0_0_16px_rgba(52,211,153,0.45)] tabular-nums will-change-transform ${className}`}
    >
      <Sparkles className="h-3 w-3 text-emerald-200" aria-hidden="true" />+{xp} XP
    </motion.span>
  );
};

/**
 * Section 4 — Achievement Unlock Holographic Emblem & Reveal
 * Triggered ONLY on verified `ACHIEVEMENT_UNLOCKED` notifications.
 */
export const HunterAchievementUnlockEffect: React.FC<{
  title: string;
  description: string;
  earnedXP?: number;
  coinsAwarded?: number;
  noAnim: boolean;
  isTouchDevice: boolean;
}> = ({ title, description, earnedXP, coinsAwarded, noAnim, isTouchDevice }) => {
  const particleCount = resolveParticleCount('achievement', { noAnim, isTouchDevice });
  const particles = useMemo(() => buildRadialParticles(particleCount, 68), [particleCount]);

  return (
    <div
      className="relative overflow-hidden rounded-xl border border-amber-400/45 bg-gradient-to-b from-[#1A1406]/95 via-[#0E0E1A]/95 to-[#060B18]/95 px-4 py-4 text-center"
      style={{ boxShadow: HUNTER_MOTION_TOKENS.glowIntensity.gold }}
      data-testid="hunter-achievement-unlock"
    >
      {/* Animated border light sweep */}
      {!noAnim && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden"
        >
          <div
            className="ff-hunter-edge-sweep h-full w-1/2"
            style={{
              background: 'linear-gradient(90deg, transparent 0%, #FBBF24 50%, transparent 100%)',
            }}
          />
        </div>
      )}

      {/* Centered holographic achievement emblem */}
      <div className="relative mx-auto mb-2.5 flex h-16 w-16 items-center justify-center">
        {!noAnim && (
          <>
            <motion.span
              aria-hidden="true"
              initial={{ scale: 0.55, opacity: 0.8 }}
              animate={{ scale: 1.75, opacity: 0 }}
              transition={{ duration: 0.85, ease: HUNTER_EASE_OUT }}
              className="pointer-events-none absolute inset-0 rounded-full border border-amber-300/70"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 h-0 w-0"
            >
              {particles.map((p) => (
                <motion.span
                  key={p.id}
                  initial={{ x: 0, y: 0, opacity: 0.9, scale: 0.5 }}
                  animate={{ x: p.x, y: p.y, opacity: 0, scale: 1 }}
                  transition={{ duration: 0.72, delay: p.delay, ease: HUNTER_EASE_OUT }}
                  className="absolute rounded-full bg-amber-300"
                  style={{
                    width: `${p.size}px`,
                    height: `${p.size}px`,
                    marginLeft: `-${p.size / 2}px`,
                    marginTop: `-${p.size / 2}px`,
                    boxShadow: '0 0 8px rgba(251,191,36,0.85)',
                  }}
                />
              ))}
            </div>
          </>
        )}

        <motion.div
          initial={noAnim ? false : { scale: 0.65, opacity: 0, rotate: -10 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{
            duration: noAnim ? 0 : HUNTER_MOTION_TOKENS.duration.achievementEmblem,
            ease: HUNTER_MOTION_TOKENS.easing.celebration,
          }}
          className="relative grid h-14 w-14 place-items-center rounded-2xl border border-amber-300/65 bg-amber-500/18 text-amber-200 shadow-[0_0_24px_rgba(251,191,36,0.35)]"
        >
          <Trophy className="h-7 w-7 text-amber-300" aria-hidden="true" />
        </motion.div>
      </div>

      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.24em] text-amber-300">
        ACHIEVEMENT UNLOCKED
      </div>
      <h4 className="mt-1 text-base font-extrabold tracking-tight text-white">
        <HunterWordReveal text={title} noAnim={noAnim} delay={0.14} />
      </h4>
      <p className="mt-1 text-xs leading-relaxed text-slate-300">{description}</p>

      {(earnedXP || coinsAwarded) && (
        <div className="mt-2.5 inline-flex flex-wrap items-center justify-center gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1 font-mono text-[11px] font-bold tabular-nums">
          {earnedXP ? (
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <Sparkles className="h-3 w-3" aria-hidden="true" />+{earnedXP} XP
            </span>
          ) : null}
          {coinsAwarded ? (
            <span className="inline-flex items-center gap-1 text-amber-200">
              <Coins className="h-3 w-3" aria-hidden="true" />+{coinsAwarded} Coins
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
};

/**
 * Section 5 — Backend-Confirmed Streak Milestone Effect
 * Displays a restrained golden radiant ring around the streak icon and animates
 * a confirmed streak count ONLY when present in the verified event payload.
 */
export const HunterStreakMilestoneEffect: React.FC<{
  notification: SystemPopupNotification;
  noAnim: boolean;
}> = ({ notification, noAnim }) => {
  const confirmedCount = useMemo(
    () => extractConfirmedStreakCount(notification),
    [notification]
  );

  return (
    <div
      className="relative overflow-hidden rounded-xl border border-amber-400/45 bg-gradient-to-r from-[#1A1305]/95 via-[#120E09]/92 to-[#090D1A]/95 px-4 py-3.5"
      style={{ boxShadow: HUNTER_MOTION_TOKENS.glowIntensity.gold }}
      data-testid="hunter-streak-milestone"
    >
      <div className="relative flex items-center gap-3.5">
        <div className="relative grid h-12 w-12 shrink-0 place-items-center rounded-full border border-amber-300/60 bg-amber-500/15 text-amber-300">
          {!noAnim && (
            <span
              aria-hidden="true"
              className="ff-hunter-streak-ring pointer-events-none absolute -inset-1.5 rounded-full border border-amber-300/55"
            />
          )}
          <Flame className="h-6 w-6 text-amber-300" aria-hidden="true" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-amber-300">
            STREAK MILESTONE CONFIRMED
          </div>
          <div className="mt-0.5 flex items-baseline gap-2">
            {confirmedCount !== null && (
              <span className="font-mono text-2xl font-black text-amber-200 tabular-nums">
                <HunterCountUpNumber
                  value={confirmedCount}
                  noAnim={noAnim}
                  accentHex="#FBBF24"
                  delay={0.1}
                  padTwoDigits={false}
                />
                <span className="ml-1 text-xs font-bold uppercase text-amber-300/85">DAYS</span>
              </span>
            )}
            <span className="text-sm font-bold text-white truncate">{notification.title}</span>
          </div>
          <p className="mt-0.5 text-xs text-slate-300">{notification.description}</p>
        </div>
      </div>
    </div>
  );
};

/**
 * Section 7 — Non-Overlapping Stacked System Notification Preview Rail
 * Displays queued notifications (beyond the active primary popup) as compact,
 * stacked slide-in cards with distinct success/warning/error/legendary/info styling.
 */
export const HunterNotificationStack: React.FC<{
  notifications: SystemPopupNotification[];
  accentHex: string;
  noAnim: boolean;
  onDismissItem: (id: string) => void;
}> = ({ notifications, accentHex, noAnim, onDismissItem }) => {
  const visibleItems = notifications.slice(0, 3);
  if (visibleItems.length === 0) return null;

  return (
    <div
      aria-label="Queued System Notifications"
      data-testid="hunter-notification-stack"
      className="pointer-events-none fixed bottom-4 right-4 z-[91] hidden sm:flex w-80 flex-col gap-2"
    >
      <AnimatePresence initial={false}>
        {visibleItems.map((item, idx) => {
          const style = getNotificationVisualEmphasis(item, accentHex);
          const StatusIcon =
            style.emphasis === 'error'
              ? AlertTriangle
              : style.emphasis === 'warning'
                ? AlertTriangle
                : style.emphasis === 'legendary'
                  ? Award
                  : style.emphasis === 'success'
                    ? CheckCircle2
                    : Info;

          return (
            <motion.div
              key={item.id}
              layout={!noAnim}
              initial={noAnim ? false : HUNTER_MOTION_TOKENS.transitions.notificationSlide.initial}
              animate={HUNTER_MOTION_TOKENS.transitions.notificationSlide.animate}
              exit={
                noAnim
                  ? { opacity: 0 }
                  : {
                      ...HUNTER_MOTION_TOKENS.transitions.notificationSlide.exit,
                      transition: {
                        duration: HUNTER_MOTION_TOKENS.duration.exit,
                        ease: HUNTER_EASE_OUT,
                      },
                    }
              }
              transition={{
                duration: noAnim ? 0 : HUNTER_MOTION_TOKENS.duration.toastSlide,
                delay: noAnim ? 0 : idx * HUNTER_MOTION_TOKENS.stagger.notificationStack,
                ease: HUNTER_EASE_OUT,
              }}
              className={`pointer-events-auto relative overflow-hidden rounded-xl border ${style.borderClass} ${style.bgClass} px-3.5 py-2.5 text-slate-100 shadow-xl backdrop-blur-md`}
            >
              {/* Brief border highlight for important notices */}
              {!noAnim && item.important && (
                <div
                  aria-hidden="true"
                  className="ff-hunter-important-flash pointer-events-none absolute inset-0 rounded-xl border-2"
                  style={{ borderColor: style.accentHex }}
                />
              )}

              <div className="relative flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <StatusIcon
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    style={{ color: style.accentHex }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.25 font-mono text-[9px] font-bold uppercase tracking-wider ${style.badgeClass}`}
                      >
                        {style.label}
                      </span>
                      {item.earnedXP ? (
                        <span className="font-mono text-[10px] font-bold text-emerald-300 tabular-nums">
                          +{item.earnedXP} XP
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs font-bold text-white truncate">{item.title}</p>
                    <p className="text-[11px] text-slate-300 line-clamp-1">{item.description}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onDismissItem(item.id)}
                  aria-label={`Dismiss ${item.title}`}
                  className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
