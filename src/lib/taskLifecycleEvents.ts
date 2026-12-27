/**
 * Lightweight, zero-dependency Task Lifecycle Event Bus.
 * Avoids circular imports between `src/lib/api.ts` and UI notification stores.
 */

export interface TaskCreatedLifecycleEvent {
  taskId: string;
  title: string;
  userId?: string;
  isOfflinePending?: boolean;
  createdAt: string;
}

export const TASK_CREATED_EVENT = 'ff:task-created';

const listeners = new Set<(event: TaskCreatedLifecycleEvent) => void>();

export function emitTaskCreatedEvent(event: TaskCreatedLifecycleEvent): void {
  if (!event.taskId || !event.title) return;
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Isolate subscriber errors so task creation never fails
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent<TaskCreatedLifecycleEvent>(TASK_CREATED_EVENT, { detail: event }));
    } catch {
      // ignore
    }
  }
}

export function subscribeTaskCreatedEvents(
  listener: (event: TaskCreatedLifecycleEvent) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearTaskCreatedListenersForTests(): void {
  listeners.clear();
}
