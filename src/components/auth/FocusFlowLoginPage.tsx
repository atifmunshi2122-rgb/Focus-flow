import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  Copy,
  Palette,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { LoginBackground3D } from './LoginBackground3D.tsx';
import { FloatingProductivityCards } from './FloatingProductivityCards.tsx';
import { LoginGlassCard } from './LoginGlassCard.tsx';

const NeuralOrbCanvas = lazy(() => import('./NeuralOrbCanvas.tsx'));

function useLoginEnvironment() {
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [isTouchDevice, setIsTouchDevice] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false
  );
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const rmQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const touchQuery = window.matchMedia('(pointer: coarse)');

    const onRmChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    const onTouchChange = (e: MediaQueryListEvent) => setIsTouchDevice(e.matches);
    const onResize = () => setIsMobile(window.innerWidth < 768);

    rmQuery.addEventListener('change', onRmChange);
    touchQuery.addEventListener('change', onTouchChange);
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      rmQuery.removeEventListener('change', onRmChange);
      touchQuery.removeEventListener('change', onTouchChange);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return { reducedMotion, isTouchDevice, isMobile };
}

export const FocusFlowLoginPage: React.FC = () => {
  const {
    signInWithGoogle,
    signInWithFocusFlowId,
    signInWithEmail,
    enterGuestMode,
  } = useApp();

  const { reducedMotion, isTouchDevice, isMobile } = useLoginEnvironment();

  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isIdLoading, setIsIdLoading] = useState(false);
  const [isLegacyLoading, setIsLegacyLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Optional ambient sound (strictly OFF by default, Web Audio API, zero autoplay)
  const [ambientSoundOn, setAmbientSoundOn] = useState(false);
  const [surfaceMode, setSurfaceMode] = useState<'obsidian' | 'aurora'>('obsidian');
  const audioCtxRef = useRef<AudioContext | null>(null);

  const isBusy = isGoogleLoading || isIdLoading || isLegacyLoading;

  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const toggleAmbientSound = () => {
    if (ambientSoundOn) {
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      setAmbientSoundOn(false);
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      masterGain.gain.exponentialRampToValueAtTime(0.035, ctx.currentTime + 0.8);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, ctx.currentTime);

      const freqs = [110, 164.81, 220];
      for (const freq of freqs) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        osc.connect(filter);
        osc.start();
      }
      filter.connect(masterGain);
      masterGain.connect(ctx.destination);
      audioCtxRef.current = ctx;
      setAmbientSoundOn(true);
    } catch {
      setAmbientSoundOn(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isBusy) return;
    setErrorMessage(null);
    setIsGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to sign in with Google. Please try again.'
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleFocusFlowIdSubmit = async (focusFlowId: string) => {
    if (isBusy) return;
    setErrorMessage(null);
    setIsIdLoading(true);
    try {
      await signInWithFocusFlowId(focusFlowId);
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message ? err.message : 'Invalid FocusFlow ID'
      );
    } finally {
      setIsIdLoading(false);
    }
  };

  const handleLegacyEmailSubmit = async (email: string, password: string) => {
    if (isBusy) return;
    setErrorMessage(null);
    setIsLegacyLoading(true);
    try {
      await signInWithEmail(email, password);
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to sign in with email and password.'
      );
    } finally {
      setIsLegacyLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#080A12] text-[#F8FAFC] flex flex-col">
      <LoginBackground3D
        reducedMotion={reducedMotion}
        isTouchDevice={isTouchDevice}
        surfaceMode={surfaceMode}
      />

      {/* Top utility bar: Ambient sound (default OFF) + surface accent toggle */}
      <div className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-between px-4 pt-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 lg:opacity-0 lg:pointer-events-none" aria-hidden="true">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#8B5CF6] to-[#3B82F6]">
            <Sparkles className="h-3.5 w-3.5 text-white" />
          </div>
          <span className="text-xs font-semibold tracking-wide text-[#F8FAFC]">FocusFlow</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSurfaceMode((m) => (m === 'obsidian' ? 'aurora' : 'obsidian'))}
            aria-label={`Switch login atmosphere (current: ${surfaceMode})`}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0B1020]/70 px-3 py-1.5 text-[11px] font-medium text-[#94A3B8] backdrop-blur-md transition hover:border-white/20 hover:text-[#F8FAFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
          >
            <Palette className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
            <span className="capitalize">{surfaceMode}</span>
          </button>

          <button
            type="button"
            onClick={toggleAmbientSound}
            aria-pressed={ambientSoundOn}
            aria-label={ambientSoundOn ? 'Mute ambient sound' : 'Enable ambient sound'}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0B1020]/70 px-3 py-1.5 text-[11px] font-medium text-[#94A3B8] backdrop-blur-md transition hover:border-white/20 hover:text-[#F8FAFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
          >
            {ambientSoundOn ? (
              <Volume2 className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
            )}
            <span>{ambientSoundOn ? 'Sound On' : 'Sound Off'}</span>
          </button>
        </div>
      </div>

      {/* Main Split-Screen (Desktop) / Compact Vertical (Mobile) */}
      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
        {/* Dedicated Mobile Compact Branding + Mini Orb */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="mb-5 flex flex-col items-center text-center lg:hidden"
        >
          <div className="mb-2 flex items-center justify-center">
            <Suspense
              fallback={
                <div className="h-24 w-24 rounded-full bg-gradient-to-br from-[#8B5CF6]/35 to-[#22D3EE]/30 blur-sm" />
              }
            >
              <NeuralOrbCanvas
                reducedMotion={reducedMotion}
                isMobile={true}
                size={112}
              />
            </Suspense>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F8FAFC]">
            Your Focus. Your Progress.{' '}
            <span className="bg-gradient-to-r from-[#C4B5FD] to-[#22D3EE] bg-clip-text text-transparent">
              Your Flow.
            </span>
          </h1>
          <p className="mt-1.5 max-w-sm text-xs sm:text-sm text-[#94A3B8]">
            One space to organize your goals, build consistency and unlock your potential.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left Side: Brand + 3D Neural Orb + Decorative Preview Widgets (Desktop) */}
          <div className="lg:col-span-7">
            <FloatingProductivityCards
              reducedMotion={reducedMotion}
              isMobile={isMobile}
            />
          </div>

          {/* Right Side: Luxury Glass Auth Panel */}
          <div className="lg:col-span-5">
            <LoginGlassCard
              reducedMotion={reducedMotion}
              isTouchDevice={isTouchDevice}
              onGoogleSignIn={handleGoogleSignIn}
              onFocusFlowIdSubmit={handleFocusFlowIdSubmit}
              onLegacyEmailSubmit={handleLegacyEmailSubmit}
              onEnterGuestMode={enterGuestMode}
              isGoogleLoading={isGoogleLoading}
              isIdLoading={isIdLoading}
              isLegacyLoading={isLegacyLoading}
              errorMessage={errorMessage}
              onClearError={() => setErrorMessage(null)}
            />
          </div>
        </div>
      </main>
    </div>
  );
};

interface FocusFlowIdReadyScreenProps {
  focusFlowId: string;
  onContinue: () => void;
}

export const FocusFlowIdReadyScreen: React.FC<FocusFlowIdReadyScreenProps> = ({
  focusFlowId,
  onContinue,
}) => {
  const { showToast } = useApp();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(focusFlowId);
      setCopied(true);
      showToast('FocusFlow ID copied to clipboard', 'success');
      setTimeout(() => setCopied(false), 2200);
    } catch {
      showToast('Could not copy automatically. Please copy your ID manually.', 'error');
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#080A12] text-[#F8FAFC] flex flex-col items-center justify-center px-4 py-10 sm:px-6">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
        style={{
          background: 'linear-gradient(145deg, #080A12 0%, #0B1020 55%, #17102D 100%)',
        }}
      >
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 h-[420px] w-[720px] rounded-full bg-emerald-500/12 blur-[130px]" />
        <div className="absolute -bottom-48 left-1/4 h-[360px] w-[520px] rounded-full bg-[#8B5CF6]/14 blur-[130px]" />
      </div>

      <main className="relative z-10 w-full max-w-[460px]">
        <section
          aria-labelledby="focusflow-id-ready-heading"
          className="rounded-3xl border border-white/12 bg-[#0B1020]/85 p-6 sm:p-8 shadow-[0_28px_90px_-24px_rgba(0,0,0,0.85)] backdrop-blur-2xl text-center"
        >
          <div className="mx-auto mb-5 flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-500 shadow-[0_0_36px_-8px_rgba(16,185,129,0.6)] ring-1 ring-white/20">
            <ShieldCheck className="h-6 w-6 text-white" aria-hidden="true" />
          </div>

          <h1
            id="focusflow-id-ready-heading"
            className="text-2xl font-semibold tracking-tight text-[#F8FAFC]"
          >
            Your FocusFlow ID is Ready!
          </h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Use this personal 6-character ID anytime to sign straight back into your account without a password.
          </p>

          {/* Prominent ID Display */}
          <div className="mt-6 rounded-2xl border border-[#8B5CF6]/35 bg-[#080A12]/85 p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#C4B5FD]">
              Personal FocusFlow ID
            </p>
            <div
              className="mt-3 flex items-center justify-center gap-2"
              aria-label={`Your FocusFlow ID is ${focusFlowId.split('').join(' ')}`}
            >
              {focusFlowId.split('').map((char, idx) => (
                <span
                  key={idx}
                  className="flex h-12 w-10 sm:h-13 sm:w-11 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] font-mono text-xl font-bold text-[#F8FAFC]"
                >
                  {char}
                </span>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-[#F8FAFC] transition hover:bg-white/[0.12] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  <span className="text-emerald-300">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy ID</span>
                </>
              )}
            </button>
          </div>

          <div className="mt-5 rounded-2xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-left text-xs leading-relaxed text-amber-200/90">
            <strong className="font-semibold text-amber-200">Keep this ID private.</strong>{' '}
            Anyone with your FocusFlow ID can sign into your account. Save it in a safe place—you can also view it anytime in{' '}
            <span className="font-medium text-white">Settings → Account &amp; Profile</span>.
          </div>

          <button
            type="button"
            onClick={onContinue}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#8B5CF6] via-[#3B82F6] to-[#8B5CF6] px-5 py-3.5 text-sm font-semibold text-white shadow-[0_12px_32px_-10px_rgba(59,130,246,0.65)] transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1020]"
          >
            <span>Continue to FocusFlow</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </section>
      </main>
    </div>
  );
};
