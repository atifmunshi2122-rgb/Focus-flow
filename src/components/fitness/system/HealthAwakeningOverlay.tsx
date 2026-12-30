import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, FastForward } from 'lucide-react';

interface HealthAwakeningOverlayProps {
  codename: string;
  accentColor: string;
  onComplete: () => void;
}

type AwakeningStage = 'fade' | 'chosen' | 'awaken' | 'journey' | 'exit';

const PARTICLES = [
  { left: '14%', top: '76%', delay: '0s', size: 4 },
  { left: '24%', top: '62%', delay: '0.35s', size: 3 },
  { left: '36%', top: '80%', delay: '0.7s', size: 5 },
  { left: '48%', top: '72%', delay: '0.2s', size: 3 },
  { left: '61%', top: '78%', delay: '0.55s', size: 4 },
  { left: '72%', top: '65%', delay: '0.15s', size: 3 },
  { left: '84%', top: '74%', delay: '0.8s', size: 5 },
  { left: '30%', top: '34%', delay: '0.45s', size: 3 },
  { left: '68%', top: '30%', delay: '0.6s', size: 4 },
  { left: '52%', top: '24%', delay: '0.9s', size: 3 },
];

export const HealthAwakeningOverlay: React.FC<HealthAwakeningOverlayProps> = ({
  codename,
  accentColor,
  onComplete,
}) => {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const [stage, setStage] = useState<AwakeningStage>(() =>
    reducedMotion ? 'journey' : 'fade'
  );
  const [soundEnabled, setSoundEnabled] = useState(false); // Muted by default
  const finishedRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const finishOnce = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onComplete();
  };

  // Optional restrained Web Audio chime (only when user explicitly unmutes)
  useEffect(() => {
    if (!soundEnabled || reducedMotion || typeof window === 'undefined') return;
    if (stage !== 'chosen' && stage !== 'awaken') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(stage === 'chosen' ? 520 : 220, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(stage === 'chosen' ? 780 : 440, ctx.currentTime + 0.35);
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.46);
      window.setTimeout(() => void ctx.close().catch(() => {}), 550);
    } catch {
      // ignore audio context restrictions
    }
  }, [stage, soundEnabled, reducedMotion]);

  // Sequence timeline
  useEffect(() => {
    if (reducedMotion) {
      setStage('journey');
      return;
    }
    const timers: number[] = [];
    timers.push(window.setTimeout(() => setStage('chosen'), 350));
    timers.push(window.setTimeout(() => setStage('awaken'), 2200));
    timers.push(window.setTimeout(() => setStage('journey'), 4100));
    timers.push(window.setTimeout(() => setStage('exit'), 5600));
    timers.push(window.setTimeout(() => finishOnce(), 6150));
    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [reducedMotion]);

  // Escape key to skip
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        finishOnce();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const accent = accentColor || '#6988f2';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Health System Awakening"
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden px-4 transition-opacity duration-500 ${
        stage === 'exit' ? 'opacity-0' : 'opacity-100'
      }`}
      style={{
        background: `radial-gradient(circle at 50% 45%, ${accent}22 0%, #060913 55%, #020308 100%)`,
      }}
    >
      <style>{`
        @keyframes ff-awaken-scanline {
          0% { transform: translateY(-100%); }
          100% { transform: translateY(100%); }
        }
        @keyframes ff-awaken-glitch {
          0%, 100% { transform: translate(0, 0); }
          20% { transform: translate(-1px, 1px); }
          40% { transform: translate(1px, -1px); }
          60% { transform: translate(-1px, 0); }
          80% { transform: translate(1px, 1px); }
        }
        @keyframes ff-awaken-ring {
          0% { transform: scale(0.55); opacity: 0.75; }
          100% { transform: scale(1.9); opacity: 0; }
        }
        @keyframes ff-awaken-float {
          0% { transform: translateY(0) scale(0.9); opacity: 0; }
          30% { opacity: 0.85; }
          100% { transform: translateY(-90px) scale(1.1); opacity: 0; }
        }
      `}</style>

      {/* Subtle holographic scanlines */}
      {!reducedMotion && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 1px, transparent 4px)',
          }}
        />
      )}

      {/* Controlled energy particles */}
      {!reducedMotion &&
        (stage === 'awaken' || stage === 'journey') &&
        PARTICLES.map((p, idx) => (
          <span
            key={idx}
            aria-hidden="true"
            className="pointer-events-none absolute rounded-full"
            style={{
              left: p.left,
              top: p.top,
              width: p.size,
              height: p.size,
              backgroundColor: accent,
              boxShadow: `0 0 10px ${accent}`,
              animation: `ff-awaken-float 2.6s ease-out ${p.delay} infinite`,
            }}
          />
        ))}

      {/* Expanding energy rings */}
      {!reducedMotion && (stage === 'awaken' || stage === 'journey') && (
        <div aria-hidden="true" className="pointer-events-none absolute flex items-center justify-center">
          <div
            className="h-56 w-56 sm:h-72 sm:w-72 rounded-full border"
            style={{
              borderColor: `${accent}88`,
              boxShadow: `0 0 36px ${accent}44`,
              animation: 'ff-awaken-ring 2s cubic-bezier(0.16, 1, 0.3, 1) infinite',
            }}
          />
          <div
            className="absolute h-56 w-56 sm:h-72 sm:w-72 rounded-full border"
            style={{
              borderColor: `${accent}55`,
              animation: 'ff-awaken-ring 2s cubic-bezier(0.16, 1, 0.3, 1) 0.7s infinite',
            }}
          />
        </div>
      )}

      {/* Top-right controls: Mute/Unmute + Skip Animation */}
      <div className="absolute top-4 right-4 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSoundEnabled((s) => !s)}
          aria-label={soundEnabled ? 'Mute awakening sound' : 'Enable awakening sound'}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 transition"
        >
          {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">{soundEnabled ? 'Sound On' : 'Muted'}</span>
        </button>
        <button
          type="button"
          onClick={finishOnce}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110"
          style={{
            borderColor: `${accent}88`,
            backgroundColor: `${accent}26`,
          }}
        >
          <span>Skip Animation</span>
          <FastForward className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Center Stage */}
      <div className="relative z-10 w-full max-w-xl text-center space-y-6">
        {/* Stage 2: Holographic System Notification */}
        {(stage === 'chosen' || reducedMotion) && (
          <div
            className="mx-auto max-w-md rounded-xl border px-6 py-5 text-center backdrop-blur-md"
            style={{
              borderColor: `${accent}99`,
              backgroundColor: 'rgba(10, 16, 32, 0.86)',
              boxShadow: `0 0 32px ${accent}40, inset 0 0 20px ${accent}1a`,
              animation: reducedMotion ? undefined : 'ff-awaken-glitch 2.4s ease-in-out infinite',
            }}
          >
            <div
              className="text-[10px] font-mono uppercase tracking-[0.28em] mb-2"
              style={{ color: accent }}
            >
              System Notification
            </div>
            <div className="text-lg sm:text-xl font-extrabold tracking-[0.14em] text-white">
              YOU HAVE BEEN CHOSEN
            </div>
            <div className="mt-2 text-xs font-mono text-slate-300">
              PLAYER: {codename}
            </div>
          </div>
        )}

        {/* Stage 4-6: AWAKEN + YOUR JOURNEY BEGINS NOW */}
        {(stage === 'awaken' || stage === 'journey' || stage === 'exit' || reducedMotion) && (
          <div className="space-y-4">
            <div
              className="text-4xl sm:text-6xl font-black tracking-[0.24em] text-white select-none"
              style={{
                textShadow: `0 0 24px ${accent}, 0 0 56px ${accent}88`,
              }}
            >
              AWAKEN
            </div>
            {(stage === 'journey' || stage === 'exit' || reducedMotion) && (
              <div className="space-y-4">
                <p
                  className="text-xs sm:text-sm font-mono uppercase tracking-[0.3em]"
                  style={{ color: '#dbeafe' }}
                >
                  YOUR JOURNEY BEGINS NOW
                </p>
                {reducedMotion && (
                  <div>
                    <button
                      type="button"
                      onClick={finishOnce}
                      className="rounded-xl px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:brightness-110"
                      style={{
                        backgroundColor: accent,
                        boxShadow: `0 0 20px ${accent}66`,
                      }}
                    >
                      Enter Health Dashboard
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
