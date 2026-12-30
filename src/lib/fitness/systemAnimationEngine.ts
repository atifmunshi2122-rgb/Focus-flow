/**
 * SystemAnimationEngine
 * Pure, deterministic event queue & deduplication engine for FocusFlow Health System
 * Solo Leveling-inspired cinematic notifications and overlays.
 *
 * Guarantees:
 * - Zero progression side-effects (never awards XP, tokens, tickets, or achievements).
 * - Deduplicates repeated event keys so re-renders or duplicate triggers never replay.
 * - Supports Full, Reduced, and Off intensity modes + prefers-reduced-motion.
 */

export type SystemAnimationEventType =
  | 'AWAKENING'
  | 'DUNGEON_ENTRY'
  | 'SYSTEM_NOTIFICATION'
  | 'LEVEL_UP'
  | 'RANK_AWAKENING'
  | 'DAILY_QUEST'
  | 'BOSS_DEFEATED'
  | 'STAT_INCREASE'
  | 'SYSTEM_BOOT'
  | 'WORKOUT_COMPLETE'
  | 'PERSONAL_RECORD'
  | 'ACHIEVEMENT_UNLOCKED'
  | 'REST_COMPLETE';

export interface CinematicVideoAsset {
  videoSrc: string;
  posterSrc: string;
  defaultOverlayTitle: string;
}

export const HEALTH_CINEMATIC_VIDEOS: Partial<Record<SystemAnimationEventType, CinematicVideoAsset>> = {
  AWAKENING: {
    videoSrc: '/media/health-system/cinematic/system-awakening.mp4',
    posterSrc: '/media/health-system/cinematic/system-awakening-poster.webp',
    defaultOverlayTitle: 'AWAKEN',
  },
  DUNGEON_ENTRY: {
    videoSrc: '/media/health-system/cinematic/dungeon-entry.mp4',
    posterSrc: '/media/health-system/cinematic/dungeon-entry-poster.webp',
    defaultOverlayTitle: 'ENTERING DUNGEON',
  },
  BOSS_DEFEATED: {
    videoSrc: '/media/health-system/cinematic/boss-defeat.mp4',
    posterSrc: '/media/health-system/cinematic/boss-defeat-poster.webp',
    defaultOverlayTitle: 'BOSS DEFEATED',
  },
  RANK_AWAKENING: {
    videoSrc: '/media/health-system/cinematic/rank-evolution.mp4',
    posterSrc: '/media/health-system/cinematic/rank-evolution-poster.webp',
    defaultOverlayTitle: 'RANK AWAKENING',
  },
  WORKOUT_COMPLETE: {
    videoSrc: '/media/health-system/cinematic/workout-completion.mp4',
    posterSrc: '/media/health-system/cinematic/workout-completion-poster.webp',
    defaultOverlayTitle: 'WORKOUT COMPLETE',
  },
};

export function getCinematicVideoForEvent(
  type: SystemAnimationEventType
): CinematicVideoAsset | null {
  return HEALTH_CINEMATIC_VIDEOS[type] || null;
}

export type SystemAnimationIntensity = 'full' | 'reduced' | 'off';

export interface SystemAnimationEvent {
  id: string;
  type: SystemAnimationEventType;
  dedupeKey: string;
  title: string;
  subtitle?: string;
  badge?: string;
  detail?: string;
  createdAt: number;
}

export interface SystemAnimationQueueState {
  active: SystemAnimationEvent | null;
  pending: SystemAnimationEvent[];
  seenKeys: string[];
}

const MAX_PENDING_QUEUE = 6;
const MAX_SEEN_KEYS = 200;

export function createSystemAnimationQueueState(): SystemAnimationQueueState {
  return {
    active: null,
    pending: [],
    seenKeys: [],
  };
}

export function resolveEffectiveAnimationIntensity(
  setting: SystemAnimationIntensity | undefined,
  prefersReducedMotion: boolean
): SystemAnimationIntensity {
  if (setting === 'off') return 'off';
  if (prefersReducedMotion) return 'reduced';
  return setting || 'full';
}

export function isOverlayAnimationType(type: SystemAnimationEventType): boolean {
  return (
    type === 'AWAKENING' ||
    type === 'DUNGEON_ENTRY' ||
    type === 'LEVEL_UP' ||
    type === 'RANK_AWAKENING' ||
    type === 'BOSS_DEFEATED' ||
    type === 'WORKOUT_COMPLETE' ||
    type === 'PERSONAL_RECORD' ||
    type === 'ACHIEVEMENT_UNLOCKED'
  );
}

export function enqueueSystemAnimation(
  state: SystemAnimationQueueState,
  input: Omit<SystemAnimationEvent, 'id' | 'createdAt'> & { bypassDedupe?: boolean },
  effectiveIntensity: SystemAnimationIntensity
): SystemAnimationQueueState {
  if (effectiveIntensity === 'off') {
    return state;
  }
  if (!input.bypassDedupe && state.seenKeys.includes(input.dedupeKey)) {
    return state;
  }

  const event: SystemAnimationEvent = {
    id: `sysanim_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: input.type,
    dedupeKey: input.dedupeKey,
    title: input.title,
    subtitle: input.subtitle,
    badge: input.badge,
    detail: input.detail,
    createdAt: Date.now(),
  };

  const nextSeen = input.bypassDedupe
    ? state.seenKeys
    : [...state.seenKeys, input.dedupeKey].slice(-MAX_SEEN_KEYS);

  if (!state.active) {
    return {
      active: event,
      pending: state.pending,
      seenKeys: nextSeen,
    };
  }

  // User/milestone overlays preempt non-blocking HUD banners immediately
  if (isOverlayAnimationType(event.type) && !isOverlayAnimationType(state.active.type)) {
    return {
      active: event,
      pending: [state.active, ...state.pending].slice(0, MAX_PENDING_QUEUE),
      seenKeys: nextSeen,
    };
  }

  if (state.pending.length >= MAX_PENDING_QUEUE) {
    // Drop oldest non-overlay pending item if queue is full
    const dropIdx = state.pending.findIndex((p) => !isOverlayAnimationType(p.type));
    const trimmed =
      dropIdx >= 0
        ? [...state.pending.slice(0, dropIdx), ...state.pending.slice(dropIdx + 1)]
        : state.pending.slice(1);
    return {
      active: state.active,
      pending: [...trimmed, event],
      seenKeys: nextSeen,
    };
  }

  return {
    active: state.active,
    pending: [...state.pending, event],
    seenKeys: nextSeen,
  };
}

export function advanceSystemAnimationQueue(
  state: SystemAnimationQueueState
): SystemAnimationQueueState {
  if (state.pending.length === 0) {
    return {
      ...state,
      active: null,
    };
  }
  const [next, ...rest] = state.pending;
  return {
    ...state,
    active: next,
    pending: rest,
  };
}

export function clearSystemAnimationQueue(
  state: SystemAnimationQueueState
): SystemAnimationQueueState {
  return {
    ...state,
    active: null,
    pending: [],
  };
}
