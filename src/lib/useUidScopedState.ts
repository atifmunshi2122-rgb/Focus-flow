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

  // Reload whenever storageKey (uid) changes before any write can happen
  useEffect(() => {
    if (loadedKeyRef.current === storageKey) return;
    loadedKeyRef.current = storageKey;
    setState(readKey(storageKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Persist only when state belongs to the currently loaded storageKey
  useEffect(() => {
    if (loadedKeyRef.current !== storageKey || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [storageKey, state]);

  return [state, setState];
}

