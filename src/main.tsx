import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const CHUNK_RELOAD_KEY = 'chunk-reload-at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name =
    typeof error === 'object' && 'name' in error ? String((error as { name?: unknown }).name || '') : '';
  const message =
    typeof error === 'string'
      ? error
      : typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message || '')
        : '';
  return (
    name === 'ChunkLoadError' ||
    message.includes('Failed to fetch dynamically imported module') ||
    message.includes('Importing a module script failed') ||
    message.includes('Loading chunk') ||
    message.includes('ChunkLoadError')
  );
}

function reloadOnceForChunkError(): boolean {
  try {
    const lastReloadAt = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
    const now = Date.now();
    if (lastReloadAt > 0 && now - lastReloadAt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

// Recover automatically (once per 15s) when an open tab hits stale hashed Vite chunks after a deployment.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  reloadOnceForChunkError();
});

window.addEventListener('unhandledrejection', (event) => {
  if (isChunkLoadError(event.reason)) {
    event.preventDefault();
    reloadOnceForChunkError();
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (import.meta.env.DEV) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const r of regs) void r.unregister();
      }).catch(() => {});
    } else {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('[SW] ServiceWorker registration failed:', err);
      });
    }
  });
}

createRoot(document.getElementById('root')!).render(<App />);

// Smoothly dismiss branded boot splash once React mounts
requestAnimationFrame(() => {
  const splash = document.getElementById('ff-boot-splash');
  if (splash) {
    splash.style.opacity = '0';
    splash.style.visibility = 'hidden';
    setTimeout(() => splash.remove(), 260);
  }
});
