/**
 * Live Browser Tab Title & Dynamic SVG Progress-Ring Favicon Engine
 * Updates document.title and swaps the browser favicon to a crisp circular
 * progress indicator while a Focus/Break timer is running or paused.
 */

const DEFAULT_TITLE = 'FocusFlow & Finance';
const DEFAULT_FAVICON = '/icon-192.png';

function buildProgressFaviconDataUrl(progressRatio: number, accentColor: string, isPaused: boolean): string {
  const clamped = Math.max(0, Math.min(1, progressRatio));
  const r = 24;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped);
  const stroke = isPaused ? '#f59e0b' : accentColor;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect width="64" height="64" rx="16" fill="#09090b"/>
    <circle cx="32" cy="32" r="${r}" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="7"/>
    <circle cx="32" cy="32" r="${r}" fill="none" stroke="${stroke}" stroke-width="7" stroke-linecap="round"
      stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
      transform="rotate(-90 32 32)"/>
    <circle cx="32" cy="32" r="7" fill="${stroke}"/>
  </svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function setFaviconHref(href: string): void {
  if (typeof document === 'undefined') return;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  if (link.href !== href) {
    link.href = href;
  }
}

export function syncLiveTabTimerChrome(params: {
  isRunning: boolean;
  isPaused: boolean;
  secondsDisplay: number;
  totalDuration: number;
  modeLabel: string;
  isBreak: boolean;
  isStopwatch?: boolean;
}): void {
  if (typeof document === 'undefined') return;
  const { isRunning, isPaused, secondsDisplay, totalDuration, modeLabel, isBreak, isStopwatch } = params;

  if (!isRunning && !isPaused) {
    if (document.title !== DEFAULT_TITLE) {
      document.title = DEFAULT_TITLE;
    }
    setFaviconHref(DEFAULT_FAVICON);
    return;
  }

  const safeSecs = Math.max(0, Math.floor(Number.isFinite(secondsDisplay) ? secondsDisplay : 0));
  const mins = Math.floor(safeSecs / 60);
  const secs = safeSecs % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const prefix = isPaused ? '⏸ ' : '';
  document.title = `${prefix}${formatted} · ${modeLabel} — FocusFlow`;

  const ratio = isStopwatch
    ? Math.max(0.08, (safeSecs % 3600) / 3600)
    : totalDuration > 0
      ? Math.max(0, Math.min(1, (totalDuration - safeSecs) / totalDuration))
      : 0.65;
  const accent = isBreak ? '#10b981' : '#6366f1';
  setFaviconHref(buildProgressFaviconDataUrl(ratio, accent, isPaused));
}
