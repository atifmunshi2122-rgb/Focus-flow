/**
 * FocusFlow Unified RPG — Focus-Safe Animation Queue (v0.2)
 *
 * Presentation-only queue that NEVER affects reward persistence and NEVER interrupts
 * an active Focus Session with cinematic overlays. Supports Reduced Motion,
 * sound/animation toggles, skip, and replay.
 */

export type UnifiedAnimationCategory =
  | 'achievement_unlock'
  | 'badge_reveal'
  | 'title_unlock'
  | 'level_up'
  | 'rank_promotion'
  | 'character_evolution'
  | 'boss_intro'
  | 'boss_phase_change'
  | 'boss_victory'
  | 'dungeon_discovery'
  | 'legendary_reward'
  | 'divine_reward';

export type UnifiedRarity =
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'mythic'
  | 'divine';

export type AnimationPresentationMode = 'toast' | 'reveal' | 'cinematic' | 'fullscreen';

export interface UnifiedAnimationEvent {
  id: string;
  category: UnifiedAnimationCategory;
  rarity: UnifiedRarity;
  title: string;
  subtitle?: string;
  themeId?: string;
  createdAt: string;
}

export interface UnifiedAnimationPreferences {
  animationsEnabled: boolean;
  soundEnabled: boolean;
  reducedMotion: boolean;
  preferCompact: boolean;
}

export interface UnifiedAnimationQueueState {
  pending: UnifiedAnimationEvent[];
  active: UnifiedAnimationEvent | null;
  history: UnifiedAnimationEvent[];
  seenIds: string[];
}

export function resolveAnimationPresentation(
  rarity: UnifiedRarity,
  prefs: UnifiedAnimationPreferences
): AnimationPresentationMode {
  if (!prefs.animationsEnabled || prefs.reducedMotion || prefs.preferCompact) {
    return 'toast';
  }
  switch (rarity) {
    case 'divine':
      return 'fullscreen';
    case 'legendary':
    case 'mythic':
      return 'cinematic';
    case 'rare':
    case 'epic':
      return 'reveal';
    default:
      return 'toast';
  }
}

export function createEmptyAnimationQueue(): UnifiedAnimationQueueState {
  return {
    pending: [],
    active: null,
    history: [],
    seenIds: [],
  };
}

export function enqueueUnifiedAnimation(
  queue: UnifiedAnimationQueueState,
  event: UnifiedAnimationEvent
): UnifiedAnimationQueueState {
  if (!event.id.trim() || queue.seenIds.includes(event.id)) {
    return queue;
  }
  return {
    ...queue,
    pending: [...queue.pending, event],
    seenIds: [event.id, ...queue.seenIds].slice(0, 300),
  };
}

/**
 * Dequeues the next animation for playback.
 * Focus-safe guarantee: during an active Focus Session, cinematic/fullscreen reveals
 * remain safely queued until the session ends.
 */
export function dequeueNextAnimation(
  queue: UnifiedAnimationQueueState,
  context: {
    isFocusSessionActive: boolean;
    prefs: UnifiedAnimationPreferences;
  }
): {
  queue: UnifiedAnimationQueueState;
  played: UnifiedAnimationEvent | null;
  mode: AnimationPresentationMode | null;
  deferredForFocus: boolean;
} {
  if (queue.active || queue.pending.length === 0) {
    return { queue, played: null, mode: null, deferredForFocus: false };
  }

  const next = queue.pending[0];
  const mode = resolveAnimationPresentation(next.rarity, context.prefs);

  if (context.isFocusSessionActive && (mode === 'cinematic' || mode === 'fullscreen' || mode === 'reveal')) {
    return { queue, played: null, mode, deferredForFocus: true };
  }

  return {
    played: next,
    mode,
    deferredForFocus: false,
    queue: {
      ...queue,
      active: next,
      pending: queue.pending.slice(1),
    },
  };
}

export function completeOrSkipActiveAnimation(
  queue: UnifiedAnimationQueueState
): UnifiedAnimationQueueState {
  if (!queue.active) return queue;
  return {
    ...queue,
    active: null,
    history: [queue.active, ...queue.history].slice(0, 50),
  };
}

export function replayAnimationFromHistory(
  queue: UnifiedAnimationQueueState,
  eventId: string
): UnifiedAnimationQueueState {
  const found = queue.history.find((e) => e.id === eventId);
  if (!found) return queue;
  return {
    ...queue,
    pending: [found, ...queue.pending],
  };
}
