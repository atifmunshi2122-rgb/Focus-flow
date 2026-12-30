import React, { useEffect, useRef, useState } from 'react';
import { FastForward, Play, Volume2, VolumeX } from 'lucide-react';
import type { SystemAnimationIntensity } from '../../../lib/fitness/systemAnimationEngine.ts';

interface CinematicVideoOverlayProps {
  videoSrc: string;
  posterSrc: string;
  badge: string;
  title: string;
  subtitle?: string;
  detail?: string;
  codename?: string;
  isAwakeningSequence?: boolean;
  accentColor: string;
  effectiveIntensity: SystemAnimationIntensity;
  soundEnabled: boolean;
  pendingCount: number;
  onComplete: () => void;
  onSkipAll: () => void;
}

export const CinematicVideoOverlay: React.FC<CinematicVideoOverlayProps> = ({
  videoSrc,
  posterSrc,
  badge,
  title,
  subtitle,
  detail,
  codename,
  isAwakeningSequence = false,
  accentColor,
  effectiveIntensity,
  soundEnabled,
  pendingCount,
  onComplete,
  onSkipAll,
}) => {
  const accent = accentColor || '#6988f2';
  const isReduced = effectiveIntensity === 'reduced';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const finishedRef = useRef(false);

  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [localMuted, setLocalMuted] = useState(!soundEnabled);
  const [awakeningBeat, setAwakeningBeat] = useState<1 | 2 | 3>(isReduced ? 3 : 1);

  const finishOnce = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const vid = videoRef.current;
    if (vid) {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    }
    onComplete();
  };

  // Awakening 3-beat React text progression
  useEffect(() => {
    if (!isAwakeningSequence || isReduced) {
      setAwakeningBeat(3);
      return;
    }
    const t1 = window.setTimeout(() => setAwakeningBeat(2), 2200);
    const t2 = window.setTimeout(() => setAwakeningBeat(3), 4600);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isAwakeningSequence, isReduced]);

  // Autoplay + visibilitychange + cleanup
  useEffect(() => {
    if (isReduced || videoFailed) return;
    const vid = videoRef.current;
    if (!vid) return;

    vid.muted = localMuted;
    const playPromise = vid.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setAutoplayBlocked(true);
      });
    }

    const onVisChange = () => {
      if (!videoRef.current) return;
      if (document.hidden) {
        videoRef.current.pause();
      } else if (!finishedRef.current && !autoplayBlocked) {
        void videoRef.current.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    };
  }, [videoSrc, isReduced, videoFailed]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = localMuted;
    }
  }, [localMuted]);

  // Escape key to skip
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finishOnce();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Fallback timer if video fails or is in reduced mode? In reduced mode user clicks Continue/Skip; if video errors, show Continue + auto-close after 4.5s
  useEffect(() => {
    if (!videoFailed) return;
    const id = window.setTimeout(() => finishOnce(), 4500);
    return () => window.clearTimeout(id);
  }, [videoFailed]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isAwakeningSequence ? 'Health System Awakening' : title}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        background: `radial-gradient(circle at 50% 45%, ${accent}22 0%, rgba(5, 8, 18, 0.96) 65%, rgba(2, 4, 10, 0.99) 100%)`,
      }}
    >
      <div
        className="relative w-full max-w-3xl overflow-hidden rounded-2xl border bg-[#060913] shadow-2xl"
        style={{
          borderColor: `${accent}88`,
          boxShadow: `0 0 42px ${accent}38`,
        }}
      >
        {/* Top Controls */}
        <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
          {!isReduced && !videoFailed && (
            <button
              type="button"
              onClick={() => setLocalMuted((m) => !m)}
              aria-label={localMuted ? 'Unmute cinematic video' : 'Mute cinematic video'}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-black/55 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-black/80"
            >
              {localMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          )}
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={onSkipAll}
              className="rounded-lg border border-white/15 bg-black/55 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-black/80"
            >
              Skip All ({pendingCount + 1})
            </button>
          )}
          <button
            type="button"
            onClick={finishOnce}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110"
            style={{
              borderColor: `${accent}99`,
              backgroundColor: `${accent}33`,
            }}
          >
            <span>Skip Animation</span>
            <FastForward className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 16:9 Video + Poster Stage */}
        <div className="relative aspect-video w-full overflow-hidden bg-[#060913]">
          <img
            src={posterSrc}
            alt=""
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${
              videoReady && !isReduced && !videoFailed ? 'opacity-30' : 'opacity-80'
            }`}
          />

          {!isReduced && !videoFailed && (
            <video
              ref={videoRef}
              src={videoSrc}
              poster={posterSrc}
              muted={localMuted}
              playsInline
              preload="metadata"
              onCanPlay={() => setVideoReady(true)}
              onEnded={finishOnce}
              onError={() => setVideoFailed(true)}
              className="relative z-0 h-full w-full object-cover"
            />
          )}

          {/* Subtle holographic vignette for text legibility */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10"
            style={{
              background:
                'linear-gradient(180deg, rgba(6,9,19,0.45) 0%, rgba(6,9,19,0.25) 45%, rgba(6,9,19,0.88) 100%)',
            }}
          />

          {/* React Holographic Overlay */}
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-end p-5 sm:p-8 text-center">
            {isAwakeningSequence ? (
              <div className="space-y-2.5 max-w-lg">
                {(awakeningBeat === 1 || isReduced) && (
                  <div className="rounded-xl border border-sky-400/50 bg-[#070b18]/80 px-5 py-3 backdrop-blur-sm">
                    <div className="text-[10px] font-mono uppercase tracking-[0.26em]" style={{ color: accent }}>
                      System Notification
                    </div>
                    <div className="text-base sm:text-lg font-extrabold tracking-[0.14em] text-white">
                      YOU HAVE BEEN CHOSEN
                    </div>
                    {codename && (
                      <div className="text-[11px] font-mono text-slate-300 mt-0.5">
                        PLAYER: {codename}
                      </div>
                    )}
                  </div>
                )}
                {(awakeningBeat >= 2 || isReduced) && (
                  <div
                    className="text-3xl sm:text-5xl font-black tracking-[0.24em] text-white"
                    style={{ textShadow: `0 0 22px ${accent}` }}
                  >
                    AWAKEN
                  </div>
                )}
                {(awakeningBeat === 3 || isReduced) && (
                  <p className="text-xs sm:text-sm font-mono uppercase tracking-[0.28em] text-sky-100">
                    YOUR JOURNEY BEGINS NOW
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1.5 max-w-lg">
                <div
                  className="text-[10px] font-mono uppercase tracking-[0.25em]"
                  style={{ color: accent }}
                >
                  {badge}
                </div>
                <h3
                  className="text-2xl sm:text-4xl font-black tracking-[0.14em] text-white"
                  style={{ textShadow: `0 0 20px ${accent}aa` }}
                >
                  {title}
                </h3>
                {subtitle && <p className="text-xs sm:text-sm font-semibold text-indigo-100">{subtitle}</p>}
                {detail && <p className="text-[11px] font-mono text-slate-300">{detail}</p>}
              </div>
            )}

            {(isReduced || autoplayBlocked || videoFailed) && (
              <div className="mt-4 flex gap-2">
                {autoplayBlocked && !isReduced && !videoFailed && (
                  <button
                    type="button"
                    onClick={() => {
                      setAutoplayBlocked(false);
                      void videoRef.current?.play().catch(() => {});
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Play Clip</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={finishOnce}
                  className="rounded-xl px-5 py-2 text-xs font-bold uppercase tracking-wider text-white hover:brightness-110"
                  style={{
                    backgroundColor: accent,
                    boxShadow: `0 0 18px ${accent}66`,
                  }}
                >
                  {isAwakeningSequence ? 'Enter Health Dashboard' : 'Continue'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
