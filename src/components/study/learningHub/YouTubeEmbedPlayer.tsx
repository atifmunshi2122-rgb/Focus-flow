import React, { useEffect, useRef } from 'react';
import { ExternalLink, ShieldAlert } from 'lucide-react';
import type { PlaybackSample, YouTubePlayerStateCode } from '../../../features/learningHub/playbackTracker.ts';

interface YTPlayerInstance {
  getCurrentTime?: () => number;
  getDuration?: () => number;
  getPlayerState?: () => number;
  getVideoData?: () => { video_id?: string };
  destroy?: () => void;
}

interface YTGlobal {
  Player: new (
    element: HTMLElement,
    options: {
      videoId?: string;
      host?: string;
      playerVars?: Record<string, unknown>;
      events?: {
        onReady?: (e: { target: YTPlayerInstance }) => void;
        onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
        onError?: (e: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTGlobal | null> | null = null;

function loadYouTubeIframeApi(): Promise<YTGlobal | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTGlobal | null>((resolve) => {
    let settled = false;
    const finish = (yt: YTGlobal | null) => {
      if (settled) return;
      settled = true;
      if (!yt) {
        ytApiPromise = null;
      }
      resolve(yt);
    };

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      finish(window.YT ?? null);
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        tag.remove();
        ytApiPromise = null;
        finish(null);
      };
      document.head.appendChild(tag);
    }

    window.setTimeout(() => {
      if (window.YT && typeof window.YT.Player === 'function') {
        finish(window.YT);
      } else {
        ytApiPromise = null;
        finish(null);
      }
    }, 3000);
  });

  return ytApiPromise;
}

function normalizeStateCode(raw: number): YouTubePlayerStateCode {
  if (raw === 0 || raw === 1 || raw === 2 || raw === 3 || raw === 5) return raw;
  return -1;
}

interface YouTubeEmbedPlayerProps {
  videoId?: string | null;
  playlistId?: string | null;
  title?: string;
  embedRestricted?: boolean;
  onPlaybackProgress?: (sample: PlaybackSample) => void;
  onPlayerError?: (errorCode: number) => void;
}

export const YouTubeEmbedPlayer: React.FC<YouTubeEmbedPlayerProps> = ({
  videoId,
  playlistId,
  title = 'YouTube Lecture Player',
  embedRestricted = false,
  onPlaybackProgress,
  onPlayerError,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const progressCbRef = useRef(onPlaybackProgress);
  const errorCbRef = useRef(onPlayerError);
  progressCbRef.current = onPlaybackProgress;
  errorCbRef.current = onPlayerError;
  const [playerStatus, setPlayerStatus] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [retryNonce, setRetryNonce] = React.useState(0);

  useEffect(() => {
    if (embedRestricted || !videoId || typeof window === 'undefined' || !containerRef.current) {
      return;
    }
    setPlayerStatus('loading');

    let disposed = false;
    let player: YTPlayerInstance | null = null;
    let pollTimer: number | null = null;
    let currentState: YouTubePlayerStateCode = -1;

    const clearPoll = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const emitSample = (stateOverride?: YouTubePlayerStateCode) => {
      if (disposed || !player) return;
      const loadedVideoId = player.getVideoData?.()?.video_id;
      if (loadedVideoId && loadedVideoId !== videoId) return;

      const playerState =
        stateOverride ??
        normalizeStateCode(typeof player.getPlayerState === 'function' ? player.getPlayerState() : currentState);
      const currentTimeSeconds =
        typeof player.getCurrentTime === 'function' ? Number(player.getCurrentTime() || 0) : 0;
      const durationSeconds =
        typeof player.getDuration === 'function' ? Number(player.getDuration() || 0) : 0;

      progressCbRef.current?.({
        videoId,
        playerState,
        currentTimeSeconds: Number.isFinite(currentTimeSeconds) ? Math.max(0, currentTimeSeconds) : 0,
        durationSeconds: Number.isFinite(durationSeconds) ? Math.max(0, durationSeconds) : 0,
        wallTimeMs: Date.now(),
        isDocumentVisible: typeof document === 'undefined' ? true : document.visibilityState === 'visible',
      });
    };

    const syncPolling = (state: YouTubePlayerStateCode) => {
      clearPoll();
      if (
        !disposed &&
        state === 1 &&
        (typeof document === 'undefined' || document.visibilityState === 'visible')
      ) {
        pollTimer = window.setInterval(() => emitSample(1), 1000);
      }
    };

    const handleVisibilityChange = () => {
      if (disposed) return;
      if (document.visibilityState !== 'visible') {
        clearPoll();
        emitSample(2);
      } else {
        emitSample();
        syncPolling(currentState);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    void loadYouTubeIframeApi().then((YT) => {
      if (disposed) return;
      if (!YT || !containerRef.current) {
        setPlayerStatus('error');
        return;
      }
      const mountEl = document.createElement('div');
      mountEl.className = 'h-full w-full';
      containerRef.current.replaceChildren(mountEl);

      player = new YT.Player(mountEl, {
        videoId,
        host: 'https://www.youtube-nocookie.com',
        playerVars: {
          rel: 0,
          enablejsapi: 1,
          origin: window.location.origin,
          ...(playlistId ? { listType: 'playlist', list: playlistId } : {}),
        },
        events: {
          onReady: () => {
            if (!disposed) {
              setPlayerStatus('ready');
              emitSample(-1);
            }
          },
          onStateChange: (event) => {
            if (disposed) return;
            currentState = normalizeStateCode(event.data);
            emitSample(currentState);
            syncPolling(currentState);
          },
          onError: (event) => {
            if (disposed) return;
            clearPoll();
            currentState = -1;
            emitSample(-1);
            errorCbRef.current?.(event.data);
          },
        },
      });
    });

    return () => {
      disposed = true;
      clearPoll();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      try {
        player?.destroy?.();
      } catch {
        // ignore YT destroy errors during unmount
      }
      if (containerRef.current) {
        containerRef.current.replaceChildren();
      }
    };
  }, [videoId, playlistId, embedRestricted, retryNonce]);

  const watchUrl = videoId
    ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}${
        playlistId ? `&list=${encodeURIComponent(playlistId)}` : ''
      }`
    : playlistId
    ? `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`
    : null;

  if (!videoId && !playlistId) {
    return (
      <div className="aspect-video w-full rounded-xl border border-[var(--ff-border-color)] bg-black/40 flex items-center justify-center text-xs text-[var(--ff-text-muted)]">
        Select a lecture or add a YouTube URL to begin.
      </div>
    );
  }

  if (embedRestricted) {
    return (
      <div className="aspect-video w-full rounded-xl border border-amber-500/35 bg-amber-500/10 flex flex-col items-center justify-center gap-3 p-4 text-center">
        <ShieldAlert className="w-7 h-7 text-amber-400" />
        <div className="space-y-1">
          <div className="text-sm font-semibold text-[var(--ff-text-primary)]">
            Embedding Disabled by Video Owner
          </div>
          <p className="text-xs text-[var(--ff-text-muted)] max-w-md">
            This video cannot be embedded inside external apps. Open it directly on YouTube without marking it watched automatically.
          </p>
        </div>
        {watchUrl && (
          <a
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:opacity-90"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open in YouTube
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[var(--ff-border-color)] bg-black">
        <div ref={containerRef} aria-label={title} className="h-full w-full" />
        {playerStatus === 'loading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 text-xs text-[var(--ff-text-muted)]">
            <div className="w-7 h-7 rounded-full border-2 border-[var(--ff-accent)] border-t-transparent animate-spin" />
            <span>Loading YouTube player…</span>
          </div>
        )}
        {playerStatus === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/95 p-4 text-center">
            <ShieldAlert className="w-7 h-7 text-rose-400" />
            <div className="space-y-1">
              <div className="text-sm font-semibold text-[var(--ff-text-primary)]">
                YouTube Player Unavailable
              </div>
              <p className="text-xs text-[var(--ff-text-muted)] max-w-md">
                Could not load the YouTube player within 3 seconds. Check your connection or open the video directly.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="rounded-lg bg-[var(--ff-accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
              >
                Retry
              </button>
              {watchUrl && (
                <a
                  href={watchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ff-border-color)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open on YouTube
                </a>
              )}
            </div>
          </div>
        )}
      </div>
      {watchUrl && (
        <div className="flex justify-end">
          <a
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
          >
            <ExternalLink className="w-3 h-3" />
            Open in YouTube
          </a>
        </div>
      )}
    </div>
  );
};
