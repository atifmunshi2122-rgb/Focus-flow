import { useEffect, useRef, useState } from 'react';

/**
 * UID-scoped localStorage state hook that safely reloads when `uid` changes
 * (e.g., guest -> signed-in user or account switch) WITHOUT overwriting the
 * new user's storage key with the previous user's stale state.
 */
export function useUidScopedState<T>(
  keyPrefix: string,
  uid: string,
  getDefault: () => T
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const storageKey = `${keyPrefix}${uid}`;

  const readKey = (key: string): T => {
    if (typeof window === 'undefined') return getDefault();
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null) return getDefault();
      return JSON.parse(raw) as T;
    } catch {
      return getDefault();
    }
  };

  const [state, setState] = useState<T>(() => readKey(storageKey));
  const loadedKeyRef = useRef<string>(storageKey);
  const instanceIdRef = useRef<string>(
    `uid_state_${Math.random().toString(36).slice(2, 10)}`
  );

  // Reload whenever storageKey (uid) changes before any write can happen
  useEffect(() => {
    if (loadedKeyRef.current === storageKey) return;
    loadedKeyRef.current = storageKey;
    setState(readKey(storageKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Stay in sync with writes from other components (e.g., QuickActionModal -> Split Ledger)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onExternalUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ key?: string; sourceId?: string }>).detail;
      if (!detail || detail.key !== storageKey || detail.sourceId === instanceIdRef.current) {
        return;
      }
      setState(readKey(storageKey));
    };
    window.addEventListener('ff:uid-scoped-storage-updated', onExternalUpdate);
    return () => {
      window.removeEventListener('ff:uid-scoped-storage-updated', onExternalUpdate);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Persist only when state belongs to the currently loaded storageKey
  useEffect(() => {
    if (loadedKeyRef.current !== storageKey || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
      window.dispatchEvent(
        new CustomEvent('ff:uid-scoped-storage-updated', {
          detail: { key: storageKey, sourceId: instanceIdRef.current },
        })
      );
    } catch {
      // ignore quota errors
    }
  }, [storageKey, state]);

  return [state, setState];
}

