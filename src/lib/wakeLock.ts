/**
 * Safe Screen Wake Lock API Controller
 * Keeps the device screen awake during active Focus/Pomodoro sessions
 * and automatically re-acquires the lock when returning to the tab.
 */

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

let activeSentinel: WakeLockSentinelLike | null = null;

export async function acquireScreenWakeLock(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const wl = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } })
    .wakeLock;
  if (!wl || typeof wl.request !== 'function') return false;
  try {
    if (activeSentinel && !activeSentinel.released) return true;
    activeSentinel = await wl.request('screen');
    return true;
  } catch {
    return false;
  }
}

export async function releaseScreenWakeLock(): Promise<void> {
  if (!activeSentinel) return;
  try {
    await activeSentinel.release();
  } catch {
    // ignore release errors
  } finally {
    activeSentinel = null;
  }
}
