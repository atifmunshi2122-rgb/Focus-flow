/**
 * FocusFlow — Hunter System Advanced Motion Tokens & Event-Driven Effect Guards
 *
 * Pure TypeScript model (zero DOM/React dependencies) so every animation guard,
 * token, deduplication check, and touch/reduced-motion rule is unit-testable.
 *
 * Integrity rules:
 * - Zero artificial demo triggers: every special effect requires a genuine
 *   application state transition or verified notification event.
 * - Never mutates XP, levels, quests, streaks, or persistence.
 */

import type { SystemPopupNotification } from './systemPopupStore.ts';
import type { MissionRow } from './missionListModel.ts';

export const HUNTER_MOTION_TOKENS = {
  duration: {
    backdrop: 0.42,
    centerPulse: 0.65,
    frame: 0.64,
    scanBeam: 0.78,
    title: 0.48,
    panel: 0.42,
    hover: 0.18,
    press: 0.13,
    exit: 0.29,
    levelUpBurst: 0.85,
    levelUpRing: 0.95,
    xpFloat: 1.05,
    missionSweep: 0.62,
    achievementEmblem: 0.72,
    streakRing: 1.15,
    toastSlide: 0.32,
    dailyInit: 0.48,
  },
  easing: {
    easeOut: [0.16, 1, 0.3, 1] as [number, number, number, number],
    easeInOut: [0.4, 0, 0.2, 1] as [number, number, number, number],
    snap: [0.22, 1, 0.36, 1] as [number, number, number, number],
    celebration: [0.12, 0.92, 0.24, 1] as [number, number, number, number],
  },
  stagger: {
    stat: 0.09,
    panel: 0.09,
    row: 0.055,
    particle: 0.035,
    notificationStack: 0.06,
  },
  glowIntensity: {
    subtle: '0 0 14px',
    medium: '0 0 26px',
    high: '0 0 44px',
    gold: '0 0 28px rgba(251, 191, 36, 0.42)',
    emerald: '0 0 24px rgba(52, 211, 153, 0.38)',
    amber: '0 0 22px rgba(245, 158, 11, 0.36)',
    rose: '0 0 24px rgba(251, 113, 133, 0.38)',
  },
  particleDensity: {
    ambient: { desktop: 8, touch: 3, reduced: 0 },
    levelUp: { desktop: 14, touch: 8, reduced: 0 },
    achievement: { desktop: 10, touch: 6, reduced: 0 },
    streak: { desktop: 8, touch: 4, reduced: 0 },
  },
  transitions: {
    entrance: {
      opacity: [0, 1],
      scale: [0.94, 1],
      y: [16, 0],
    },
    exit: {
      opacity: 0,
      scale: 0.94,
      y: -10,
    },
    notificationSlide: {
      initial: { opacity: 0, x: 28, scale: 0.96 },
      animate: { opacity: 1, x: 0, scale: 1 },
      exit: { opacity: 0, x: 24, scale: 0.95 },
    },
  },
} as const;

export type HunterParticleBucket = keyof typeof HUNTER_MOTION_TOKENS.particleDensity;

/**
 * Resolves safe particle count based on reduced-motion and touch-device constraints.
 */
export function resolveParticleCount(
  bucket: HunterParticleBucket,
  options: { noAnim: boolean; isTouchDevice: boolean }
): number {
  if (options.noAnim) return HUNTER_MOTION_TOKENS.particleDensity[bucket].reduced;
  if (options.isTouchDevice) return HUNTER_MOTION_TOKENS.particleDensity[bucket].touch;
  return HUNTER_MOTION_TOKENS.particleDensity[bucket].desktop;
}

/**
 * Computes subtle desktop pointer parallax offset in pixels.
 * Strictly returns { x: 0, y: 0 } on touch devices or when reduced motion is active.
 */
export function computeParallaxOffset(
  normalizedX: number,
  normalizedY: number,
  options: { isTouchDevice: boolean; noAnim: boolean; maxPx?: number }
): { x: number; y: number } {
  if (options.isTouchDevice || options.noAnim) {
    return { x: 0, y: 0 };
  }
  const maxPx = options.maxPx ?? 8;
  const clampedX = Math.max(-1, Math.min(1, Number.isFinite(normalizedX) ? normalizedX : 0));
  const clampedY = Math.max(-1, Math.min(1, Number.isFinite(normalizedY) ? normalizedY : 0));
  return {
    x: Math.round(clampedX * maxPx * 10) / 10,
    y: Math.round(clampedY * maxPx * 10) / 10,
  };
}

/**
 * Level-Up guard: returns true ONLY when an actual level increase occurred
 * and this event key has not already animated. Never simulates a level-up.
 */
export function shouldTriggerLevelUpAnimation(
  previousLevel: number | undefined,
  newLevel: number | undefined,
  seenKeys: Set<string>,
  eventKey: string
): boolean {
  if (
    typeof previousLevel !== 'number' ||
    typeof newLevel !== 'number' ||
    !Number.isFinite(previousLevel) ||
    !Number.isFinite(newLevel)
  ) {
    return false;
  }
  if (newLevel <= previousLevel || newLevel < 2) return false;
  const cleanKey = eventKey.trim();
  if (!cleanKey || seenKeys.has(cleanKey)) return false;
  return true;
}

/**
 * XP Gain guard: returns true ONLY when legitimate positive XP was awarded
 * and this event key has not already been animated (prevents duplicate animations
 * on rerenders or duplicate events).
 */
export function shouldTriggerXpGainAnimation(
  eventKey: string,
  earnedXP: number | undefined,
  seenKeys: Set<string>
): boolean {
  if (typeof earnedXP !== 'number' || !Number.isFinite(earnedXP) || earnedXP <= 0) {
    return false;
  }
  const cleanKey = eventKey.trim();
  if (!cleanKey || seenKeys.has(cleanKey)) return false;
  return true;
}

/**
 * Achievement Unlock guard: returns true ONLY for genuine ACHIEVEMENT_UNLOCKED
 * notifications that have not already animated.
 */
export function shouldTriggerAchievementAnimation(
  notification: Pick<SystemPopupNotification, 'kind' | 'dedupeKey'> | null | undefined,
  seenKeys: Set<string>
): boolean {
  if (!notification || notification.kind !== 'ACHIEVEMENT_UNLOCKED') return false;
  const key = (notification.dedupeKey || '').trim();
  if (!key || seenKeys.has(key)) return false;
  return true;
}

/**
 * Detects mission rows that genuinely transitioned from incomplete -> completed
 * between renders. Never marks already-completed rows on initial mount.
 */
export function detectNewlyCompletedMissionIds(
  previousCompletionMap: ReadonlyMap<string, boolean>,
  nextRows: ReadonlyArray<Pick<MissionRow, 'id' | 'status' | 'progress' | 'target'>>
): string[] {
  const newlyCompleted: string[] = [];
  for (const row of nextRows) {
    const isNowDone =
      row.status === 'completed' || row.status === 'claimed' || row.progress >= row.target;
    const wasDone = previousCompletionMap.get(row.id);
    if (isNowDone && wasDone === false) {
      newlyCompleted.push(row.id);
    }
  }
  return newlyCompleted;
}

/**
 * Identifies genuine backend-confirmed streak milestone notifications.
 * Never implies a streak was preserved or extended unless the verified event confirms it.
 */
export function isStreakMilestoneNotification(
  notification: Pick<SystemPopupNotification, 'sourceKey' | 'title' | 'kind'> | null | undefined
): boolean {
  if (!notification) return false;
  if (typeof notification.sourceKey === 'string' && notification.sourceKey.startsWith('streak:')) {
    return true;
  }
  return (
    notification.kind === 'REWARD_UNLOCKED' &&
    notification.title.toLowerCase().includes('streak milestone')
  );
}

/**
 * Extracts a confirmed integer streak count ONLY if explicitly encoded in the
 * verified sourceKey (e.g. "streak:7" or "streak:day_14") or title/description.
 * Returns null if no confirmed count is present (never fabricates a number).
 */
export function extractConfirmedStreakCount(
  notification: Pick<SystemPopupNotification, 'sourceKey' | 'title' | 'description'> | null | undefined
): number | null {
  if (!notification) return null;
  if (notification.sourceKey && notification.sourceKey.startsWith('streak:')) {
    const tail = notification.sourceKey.slice('streak:'.length);
    const match = tail.match(/(\d+)/);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  const textMatch = `${notification.title} ${notification.description}`.match(/\b(\d+)\s*-?\s*day\b/i);
  if (textMatch) {
    const parsed = Number(textMatch[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

export type NotificationEmphasis = 'success' | 'warning' | 'error' | 'legendary' | 'info';

export interface NotificationVisualStyle {
  emphasis: NotificationEmphasis;
  label: string;
  borderClass: string;
  bgClass: string;
  badgeClass: string;
  accentHex: string;
}

/**
 * Maps real SystemPopupNotification kinds to consistent visual emphasis
 * (success, warning, error, legendary, info) for stacked notification panels.
 */
export function getNotificationVisualEmphasis(
  notification: Pick<SystemPopupNotification, 'kind' | 'title' | 'description' | 'sourceKey'>,
  defaultAccentHex = '#22D3EE'
): NotificationVisualStyle {
  const lowerText = `${notification.title} ${notification.description}`.toLowerCase();

  if (lowerText.includes('failed') || lowerText.includes('error')) {
    return {
      emphasis: 'error',
      label: 'ALERT',
      borderClass: 'border-rose-400/50',
      bgClass: 'bg-rose-950/85',
      badgeClass: 'border-rose-400/40 bg-rose-500/20 text-rose-200',
      accentHex: '#FB7185',
    };
  }

  if (
    notification.kind === 'RANK_EVOLUTION' ||
    notification.kind === 'ACHIEVEMENT_UNLOCKED' ||
    isStreakMilestoneNotification(notification)
  ) {
    return {
      emphasis: 'legendary',
      label:
        notification.kind === 'ACHIEVEMENT_UNLOCKED'
          ? 'ACHIEVEMENT'
          : notification.kind === 'RANK_EVOLUTION'
            ? 'RANK UP'
            : 'STREAK',
      borderClass: 'border-amber-400/55',
      bgClass: 'bg-[#120F07]/92',
      badgeClass: 'border-amber-400/45 bg-amber-500/20 text-amber-200',
      accentHex: '#FBBF24',
    };
  }

  if (
    notification.kind === 'QUEST_COMPLETED' ||
    notification.kind === 'REWARD_UNLOCKED' ||
    notification.kind === 'LEVEL_UP'
  ) {
    return {
      emphasis: 'success',
      label: notification.kind === 'LEVEL_UP' ? 'LEVEL UP' : 'COMPLETE',
      borderClass: 'border-emerald-400/45',
      bgClass: 'bg-[#061816]/92',
      badgeClass: 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200',
      accentHex: '#34D399',
    };
  }

  if (notification.kind === 'SYSTEM_ROLLOVER' || lowerText.includes('warning') || lowerText.includes('blocked')) {
    return {
      emphasis: 'warning',
      label: 'NOTICE',
      borderClass: 'border-amber-300/45',
      bgClass: 'bg-[#171206]/92',
      badgeClass: 'border-amber-300/40 bg-amber-500/18 text-amber-200',
      accentHex: '#F59E0B',
    };
  }

  return {
    emphasis: 'info',
    label: 'SYSTEM',
    borderClass: 'border-cyan-400/40',
    bgClass: 'bg-[#061022]/92',
    badgeClass: 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200',
    accentHex: defaultAccentHex,
  };
}
