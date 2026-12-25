/**
 * External High-Frequency Timer Store (useSyncExternalStore)
 * Prevents 1-second timer ticks from re-rendering AppProvider and unrelated consumers.
 */

import { useRef, useSyncExternalStore } from 'react';
import type { TimerEngineMode, TimerMode } from '../lib/timerEngine.ts';

export interface TimerStoreSnapshot {
  timerEngine: TimerEngineMode;
  timerMode: TimerMode;
  timeLeft: number;
  totalDuration: number;
  stopwatchElapsed: number;
  isRunning: boolean;
}

const DEFAULT_TIMER_SNAPSHOT: TimerStoreSnapshot = {
  timerEngine: 'pomodoro',
  timerMode: 'work',
  timeLeft: 25 * 60,
  totalDuration: 25 * 60,
  stopwatchElapsed: 0,
  isRunning: false,
};

let currentSnapshot: TimerStoreSnapshot = { ...DEFAULT_TIMER_SNAPSHOT };
const listeners = new Set<() => void>();

export const timerStore = {
  getSnapshot(): TimerStoreSnapshot {
    return currentSnapshot;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  setState(patch: Partial<TimerStoreSnapshot>): void {
    let changed = false;
    for (const key of Object.keys(patch) as Array<keyof TimerStoreSnapshot>) {
      if (patch[key] !== undefined && currentSnapshot[key] !== patch[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    currentSnapshot = { ...currentSnapshot, ...patch };
    for (const listener of listeners) {
      listener();
    }
  },
  resetForTests(): void {
    currentSnapshot = { ...DEFAULT_TIMER_SNAPSHOT };
    listeners.clear();
  },
};

/**
 * Subscribe to the full timer snapshot (only re-renders when timer state changes).
 */
export function useTimerStore(): TimerStoreSnapshot;
/**
 * Subscribe to a derived slice of the timer state to minimize re-renders further.
 */
export function useTimerStore<T>(selector: (state: TimerStoreSnapshot) => T): T;
export function useTimerStore<T>(
  selector?: (state: TimerStoreSnapshot) => T
): TimerStoreSnapshot | T {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;

  const lastSelectedRef = useRef<{ hasValue: boolean; value: T }>({
    hasValue: false,
    value: undefined as T,
  });

  return useSyncExternalStore(
    timerStore.subscribe,
    () => {
      const snap = timerStore.getSnapshot();
      if (!selectorRef.current) return snap;
      const nextVal = selectorRef.current(snap);
      if (lastSelectedRef.current.hasValue && Object.is(lastSelectedRef.current.value, nextVal)) {
        return lastSelectedRef.current.value;
      }
      lastSelectedRef.current = { hasValue: true, value: nextVal };
      return nextVal;
    },
    () => {
      const snap = timerStore.getSnapshot();
      return selectorRef.current ? selectorRef.current(snap) : snap;
    }
  );
}
