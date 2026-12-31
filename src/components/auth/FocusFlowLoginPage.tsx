import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  ArrowRight,
  Check,
  Copy,
  ShieldCheck,
  Volume2,
  VolumeX,
  Sun,
  Moon,
} from 'lucide-react';
import { motion, useMotionValue, useSpring } from 'motion/react';
import { useApp } from '../../context/AppContext.tsx';
import { useAdaptivePerformance } from '../../lib/adaptivePerformance.ts';
import { startSoundscape, stopSoundscape } from '../../lib/ambientAudio.ts';
import { LoginBackground3D } from './LoginBackground3D.tsx';
import { NeuralOrb } from './NeuralOrb.tsx';
import { FloatingProductivityCards } from './FloatingProductivityCards.tsx';
import { LoginGlassCard } from './LoginGlassCard.tsx';
import { FOCUSFLOW_ID_LENGTH } from './FocusFlowIdLogin.tsx';

function useDesktopFinePointer(): boolean {
  const [isDesktopFine, setIsDesktopFine] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1024px)');
    const update = () => setIsDesktopFine(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return isDesktopFine;
}

function usePageVisibility(): boolean {
  const [isVisible, setIsVisible] = useState<boolean>(
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      setIsVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  return isVisible;
}

function useIsLowPowerDevice(): boolean {
  const [isLowPower] = useState(() => {
    if (typeof navigator === 'undefined') return false;
    const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 8;
    const mem = typeof (navigator as unknown as { deviceMemory?: number }).deviceMemory === 'number'
      ? (navigator as unknown as { deviceMemory: number }).deviceMemory
      : 8;
    return cores <= 4 || mem <= 4;
  });
  return isLowPower;
}

function playAuthFeedbackTone(type: 'click' | 'success'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const gain = ctx.createGain();
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    if (type === 'success') {
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.16);
      gain.gain.setValueAtTime(0.03, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } else {
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      gain.gain.setValueAtTime(0.015, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.09);
    }
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore audio context errors
  }
}

export const FocusFlowLoginPage: React.FC = () => {
  const {
    signInWithGoogle,
    signInWithFocusFlowId,
    signInWithEmail,
    enterGuestMode,
    resolvedThemeMode,
    toggleTheme,
  } = useApp();

  const {
    reduceMotion: prefersReducedMotion,
    isPageVisible,
    enableInteractive3D: enableInteractive,
  } = useAdaptivePerformance();
  const isLightMode = resolvedThemeMode === 'light';

  // Optional ambient sound (strictly OFF by default, user-controlled, zero autoplay)
  const [ambientEnabled, setAmbientEnabled] = useState(false);

  useEffect(() => {
    return () => {
      stopSoundscape();
    };
  }, []);

  const handleToggleAmbientSound = async () => {
    if (ambientEnabled) {
      stopSoundscape();
      setAmbientEnabled(false);
    } else {
      const started = await startSoundscape('drone', 0.2);
      setAmbientEnabled(started !== 'off');
    }
  };

  // Global mouse parallax motion values (zero React re-renders on pointermove)
  const rawMouseX = useMotionValue(0);
  const rawMouseY = useMotionValue(0);
  const smoothMouseX = useSpring(rawMouseX, { stiffness: 105, damping: 24, mass: 0.65 });
  const smoothMouseY = useSpring(rawMouseY, { stiffness: 105, damping: 24, mass: 0.65 });

  // Auth form state
  const [focusFlowId, setFocusFlowId] = useState('');
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isIdLoading, setIsIdLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [authSuccessMethod, setAuthSuccessMethod] = useState<'google' | 'id' | 'legacy' | null>(null);

  // Discreet legacy email/password compatibility view
  const [showLegacyEmail, setShowLegacyEmail] = useState(false);
  const [legacyEmail, setLegacyEmail] = useState('');
  const [legacyPassword, setLegacyPassword] = useState('');
  const [isLegacyLoading, setIsLegacyLoading] = useState(false);

  const isBusy = isGoogleLoading || isIdLoading || isLegacyLoading;
  const isIdValid = focusFlowId.length === FOCUSFLOW_ID_LENGTH;

  const handleContainerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enableInteractive) return;
    rawMouseX.set(e.clientX / window.innerWidth - 0.5);
    rawMouseY.set(e.clientY / window.innerHeight - 0.5);
  };

  const handleContainerPointerLeave = () => {
    if (!enableInteractive) return;
    rawMouseX.set(0);
    rawMouseY.set(0);
  };

  const handleGoogleSignIn = async () => {
    if (isBusy) return;
    if (ambientEnabled) playAuthFeedbackTone('click');
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsGoogleLoading(true);
    try {
      await signInWithGoogle();
      setAuthSuccessMethod('google');
      if (ambientEnabled) playAuthFeedbackTone('success');
      setSuccessMessage('Signed in with Google. Launching your workspace...');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to sign in with Google. Please try again.';
      setErrorMessage(msg);
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleFocusFlowIdChange = (nextValue: string) => {
    setFocusFlowId(nextValue);
    if (errorMessage) setErrorMessage(null);
  };

  const handleFocusFlowIdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    if (!isIdValid) {
      setErrorMessage('Please enter all 6 alphanumeric characters of your FocusFlow ID.');
      return;
    }
    if (ambientEnabled) playAuthFeedbackTone('click');
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsIdLoading(true);
    try {
      await signInWithFocusFlowId(focusFlowId);
      setAuthSuccessMethod('id');
      if (ambientEnabled) playAuthFeedbackTone('success');
      setSuccessMessage('FocusFlow ID verified. Opening your workspace...');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Invalid FocusFlow ID';
      setErrorMessage(msg);
    } finally {
      setIsIdLoading(false);
    }
  };

  const handleLegacyEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || !legacyEmail.trim() || !legacyPassword) return;
    if (ambientEnabled) playAuthFeedbackTone('click');
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsLegacyLoading(true);
    try {
      await signInWithEmail(legacyEmail.trim(), legacyPassword);
      setAuthSuccessMethod('legacy');
      if (ambientEnabled) playAuthFeedbackTone('success');
      setSuccessMessage('Account verified. Loading your FocusFlow workspace...');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to sign in with email and password.';
      setErrorMessage(msg);
    } finally {
      setIsLegacyLoading(false);
    }
  };

  const handleToggleLegacyEmail = (show: boolean) => {
    setShowLegacyEmail(show);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const utilityButtonClass = isLightMode
    ? 'border-slate-200/90 bg-white/75 text-slate-700 hover:bg-white hover:text-indigo-600 shadow-xs'
    : 'border-white/10 bg-[#0B1020]/70 text-[#94A3B8] hover:border-white/20 hover:text-[#F8FAFC]';

  return (
    <div
      onPointerMove={handleContainerPointerMove}
      onPointerLeave={handleContainerPointerLeave}
      className={`relative min-h-dvh w-full overflow-x-clip flex flex-col transition-colors duration-500 ${
        isLightMode ? 'bg-[#F8FAFC] text-slate-900' : 'bg-[#080A12] text-[#F8FAFC]'
      }`}
    >
      {/* Interactive 3D Atmospheric Background */}
      <LoginBackground3D
        mouseX={smoothMouseX}
        mouseY={smoothMouseY}
        enableInteractive={enableInteractive}
        reduceMotion={prefersReducedMotion}
        isPageVisible={isPageVisible}
        isLightMode={isLightMode}
        variant="login"
      />

      {/* Minimal Top Utility Bar (Ambient Sound Toggle + Theme Toggle) */}
      <header className="relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between px-4 pt-4 sm:px-6 lg:px-10 lg:pt-6">
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="flex items-center gap-2.5"
        >
          <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] shadow-[0_0_24px_-4px_rgba(139,92,246,0.75)] ring-1 ring-white/25">
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none" aria-hidden="true">
              <path
                d="M12 2.5L19 8.5L16.5 19.5L12 21.5L7.5 19.5L5 8.5L12 2.5Z"
                stroke="currentColor"
                strokeWidth="1.6"
                fill="rgba(255,255,255,0.18)"
              />
              <path d="M12 2.5V21.5M5 8.5H19" stroke="currentColor" strokeWidth="1.2" opacity="0.7" />
            </svg>
          </div>
          <span
            className={`text-base font-semibold tracking-tight ${
              isLightMode ? 'text-slate-900' : 'text-[#F8FAFC]'
            }`}
          >
            FocusFlow
          </span>
        </motion.div>

        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          className="flex items-center gap-2"
        >
          <button
            type="button"
            onClick={() => void handleToggleAmbientSound()}
            aria-pressed={ambientEnabled}
            aria-label={ambientEnabled ? 'Mute ambient sound' : 'Enable subtle ambient sound'}
            title={ambientEnabled ? 'Ambient sound: On' : 'Ambient sound: Off'}
            className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium backdrop-blur-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] cursor-pointer ${utilityButtonClass}`}
          >
            {ambientEnabled ? (
              <Volume2 className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{ambientEnabled ? 'Ambient On' : 'Sound Off'}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isLightMode ? 'Switch to Midnight Dark theme' : 'Switch to Light theme'}
            title={isLightMode ? 'Switch to Dark mode' : 'Switch to Light mode'}
            className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border backdrop-blur-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] cursor-pointer ${utilityButtonClass}`}
          >
            {isLightMode ? (
              <Moon className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Sun className="h-4 w-4 text-[#C4B5FD]" aria-hidden="true" />
            )}
          </button>
        </motion.div>
      </header>

      {/* Main Split-Screen (Desktop) / Compact Vertical (Mobile) Workspace */}
      <main className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          {/* LEFT SIDE (Desktop): Brand + Headline + Interactive 3D Neural Orb + RPG Preview Widgets */}
          <div className="hidden lg:flex lg:col-span-7 flex-col justify-center pr-2">
            {/* Editorial Headline & Supporting Text */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-xl"
            >
              <div
                className={`mb-4 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] backdrop-blur-md ${
                  isLightMode
                    ? 'border-indigo-200 bg-indigo-50/80 text-indigo-700'
                    : 'border-[#C4B5FD]/25 bg-[#17102D]/70 text-[#C4B5FD]'
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#22D3EE] shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
                Productivity &amp; Progression OS
              </div>

              <h1
                className={`text-4xl xl:text-[46px] font-semibold leading-[1.1] tracking-tight ${
                  isLightMode ? 'text-slate-900' : 'text-[#F8FAFC]'
                }`}
              >
                {['Build', 'Your', 'Focus.'].map((word, idx) => (
                  <motion.span
                    key={word}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.38, delay: 0.08 + idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
                    className="inline-block mr-2.5"
                  >
                    {word}
                  </motion.span>
                ))}
                <span className="inline-block bg-gradient-to-r from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] bg-clip-text text-transparent">
                  {['Level', 'Up', 'Your', 'Life.'].map((word, idx) => (
                    <motion.span
                      key={word}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.38, delay: 0.24 + idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
                      className="inline-block mr-2.5 last:mr-0"
                    >
                      {word}
                    </motion.span>
                  ))}
                </span>
              </h1>

              <p
                className={`mt-4 max-w-lg text-base leading-relaxed ${
                  isLightMode ? 'text-slate-600' : 'text-[#94A3B8]'
                }`}
              >
                Your productivity journey, beautifully organized.
              </p>
            </motion.div>

            {/* Interactive 3D Neural Crystal + Floating Sample Productivity/RPG Widgets */}
            <div className="relative mt-8 flex h-[340px] xl:h-[370px] w-full max-w-[580px] items-center justify-center">
              <NeuralOrb
                mouseX={smoothMouseX}
                mouseY={smoothMouseY}
                enableInteractive={enableInteractive}
                reduceMotion={prefersReducedMotion}
                isPageVisible={isPageVisible}
                isLightMode={isLightMode}
                isIlluminated={Boolean(authSuccessMethod)}
              />
              <FloatingProductivityCards
                mouseX={smoothMouseX}
                mouseY={smoothMouseY}
                enableInteractive={enableInteractive}
                reduceMotion={prefersReducedMotion}
                isPageVisible={isPageVisible}
                isLightMode={isLightMode}
              />
            </div>
          </div>

          {/* MOBILE COMPACT BRANDING (Dedicated < lg layout — prioritizes Auth Card) */}
          <div className="flex lg:hidden flex-col items-center text-center">
            <div className="mb-3">
              <NeuralOrb
                mouseX={smoothMouseX}
                mouseY={smoothMouseY}
                enableInteractive={false}
                reduceMotion={prefersReducedMotion}
                isPageVisible={isPageVisible}
                isLightMode={isLightMode}
                compact
                isIlluminated={Boolean(authSuccessMethod)}
              />
            </div>
            <h1
              className={`text-2xl sm:text-3xl font-semibold tracking-tight ${
                isLightMode ? 'text-slate-900' : 'text-[#F8FAFC]'
              }`}
            >
              Build Your Focus.{' '}
              <span className="bg-gradient-to-r from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] bg-clip-text text-transparent">
                Level Up Your Life.
              </span>
            </h1>
            <p
              className={`mt-1.5 max-w-sm text-xs sm:text-sm ${
                isLightMode ? 'text-slate-600' : 'text-[#94A3B8]'
              }`}
            >
              Your productivity journey, beautifully organized.
            </p>
          </div>

          {/* RIGHT SIDE (Desktop) / PRIMARY FOCUS (Mobile): Glass Authentication Panel */}
          <div className="lg:col-span-5 w-full">
            <LoginGlassCard
              enable3D={enableInteractive}
              reduceMotion={prefersReducedMotion}
              isLightMode={isLightMode}
              isBusy={isBusy}
              isGoogleLoading={isGoogleLoading}
              isIdLoading={isIdLoading}
              isLegacyLoading={isLegacyLoading}
              authSuccessMethod={authSuccessMethod}
              focusFlowId={focusFlowId}
              onFocusFlowIdChange={handleFocusFlowIdChange}
              onGoogleSignIn={handleGoogleSignIn}
              onFocusFlowIdSubmit={handleFocusFlowIdSubmit}
              showLegacyEmail={showLegacyEmail}
              onToggleLegacyEmail={handleToggleLegacyEmail}
              legacyEmail={legacyEmail}
              onLegacyEmailChange={setLegacyEmail}
              legacyPassword={legacyPassword}
              onLegacyPasswordChange={setLegacyPassword}
              onLegacyEmailSubmit={handleLegacyEmailSubmit}
              onEnterGuestMode={enterGuestMode}
              errorMessage={errorMessage}
              successMessage={successMessage}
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
  const { showToast, resolvedThemeMode } = useApp();
  const [copied, setCopied] = useState(false);

  const {
    reduceMotion: prefersReducedMotion,
    isPageVisible,
    enableInteractive3D: enableInteractive,
  } = useAdaptivePerformance();
  const isLightMode = resolvedThemeMode === 'light';

  const rawMouseX = useMotionValue(0);
  const rawMouseY = useMotionValue(0);
  const smoothMouseX = useSpring(rawMouseX, { stiffness: 105, damping: 24, mass: 0.65 });
  const smoothMouseY = useSpring(rawMouseY, { stiffness: 105, damping: 24, mass: 0.65 });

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
    <div
      onPointerMove={(e) => {
        if (!enableInteractive) return;
        rawMouseX.set(e.clientX / window.innerWidth - 0.5);
        rawMouseY.set(e.clientY / window.innerHeight - 0.5);
      }}
      onPointerLeave={() => {
        if (!enableInteractive) return;
        rawMouseX.set(0);
        rawMouseY.set(0);
      }}
      className={`relative min-h-dvh w-full overflow-x-clip flex flex-col items-center justify-center px-4 py-10 sm:px-6 ${
        isLightMode ? 'bg-[#F8FAFC] text-slate-900' : 'bg-[#080A12] text-[#F8FAFC]'
      }`}
    >
      <LoginBackground3D
        mouseX={smoothMouseX}
        mouseY={smoothMouseY}
        enableInteractive={enableInteractive}
        reduceMotion={prefersReducedMotion}
        isPageVisible={isPageVisible}
        isLightMode={isLightMode}
        variant="ready"
      />

      <main className="relative z-10 w-full max-w-[468px]" style={{ perspective: '1200px' }}>
        <motion.div
          initial={
            prefersReducedMotion
              ? false
              : { opacity: 0, scale: 0.94, y: 24, rotateX: 6 }
          }
          animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className={`rounded-[28px] p-[1px] ${
            isLightMode
              ? 'bg-gradient-to-b from-emerald-300 via-cyan-300 to-indigo-300 shadow-[0_28px_70px_-24px_rgba(16,185,129,0.28)]'
              : 'bg-gradient-to-b from-emerald-300/35 via-[#22D3EE]/25 to-[#8B5CF6]/20 shadow-[0_32px_90px_-20px_rgba(2,6,23,0.9),0_0_50px_-20px_rgba(16,185,129,0.35)]'
          }`}
        >
          <section
            aria-labelledby="focusflow-id-ready-heading"
            className={`relative overflow-hidden rounded-[27px] p-6 sm:p-8 backdrop-blur-2xl text-center ${
              isLightMode
                ? 'bg-white/85 text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.95)]'
                : 'bg-[#0B1020]/82 text-[#F8FAFC] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
            }`}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-emerald-300/60 to-transparent"
            />

            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 via-teal-500 to-[#22D3EE] shadow-[0_0_36px_-6px_rgba(16,185,129,0.7)] ring-1 ring-white/25">
              <ShieldCheck className="h-6 w-6 text-white" aria-hidden="true" />
            </div>

            <h1
              id="focusflow-id-ready-heading"
              className="text-2xl font-semibold tracking-tight"
            >
              Your FocusFlow ID is Ready!
            </h1>
            <p
              className={`mt-2 text-sm ${
                isLightMode ? 'text-slate-600' : 'text-[#94A3B8]'
              }`}
            >
              Use this personal 6-character ID anytime to sign straight back into your account without a password.
            </p>

            {/* Prominent ID Display */}
            <div
              className={`mt-6 rounded-2xl border p-5 ${
                isLightMode
                  ? 'border-cyan-200 bg-slate-50/90'
                  : 'border-[#22D3EE]/25 bg-[#080A12]/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
              }`}
            >
              <p
                className={`text-[11px] font-semibold uppercase tracking-[0.22em] ${
                  isLightMode ? 'text-cyan-700' : 'text-[#22D3EE]'
                }`}
              >
                Personal FocusFlow ID
              </p>
              <div
                className="mt-3 flex items-center justify-center gap-2"
                aria-label={`Your FocusFlow ID is ${focusFlowId.split('').join(' ')}`}
              >
                {focusFlowId.split('').map((char, idx) => (
                  <motion.span
                    key={idx}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 10, scale: 0.85 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{
                      duration: 0.35,
                      delay: 0.12 + idx * 0.05,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className={`flex h-12 w-10 sm:h-13 sm:w-11 items-center justify-center rounded-xl border font-mono text-xl font-bold ${
                      isLightMode
                        ? 'border-indigo-200 bg-white text-slate-900 shadow-xs'
                        : 'border-[#22D3EE]/25 bg-white/[0.05] text-white shadow-[0_0_20px_-10px_rgba(34,211,238,0.5)]'
                    }`}
                  >
                    {char}
                  </motion.span>
                ))}
              </div>

              <motion.button
                type="button"
                onClick={handleCopy}
                whileHover={prefersReducedMotion ? undefined : { scale: 1.03 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                className={`mt-4 inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] cursor-pointer ${
                  isLightMode
                    ? 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                    : 'border-white/12 bg-white/[0.07] text-slate-100 hover:bg-white/[0.14]'
                }`}
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy ID</span>
                  </>
                )}
              </motion.button>
            </div>

            <div
              className={`mt-5 rounded-2xl border px-4 py-3 text-left text-xs leading-relaxed ${
                isLightMode
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-amber-400/25 bg-amber-500/8 text-amber-100/90'
              }`}
            >
              <strong className="font-semibold">Keep this ID private.</strong>{' '}
              Anyone with your FocusFlow ID can sign into your account. Save it in a safe place—you can also view it anytime in{' '}
              <span className="font-medium">Settings → Account &amp; Profile</span>.
            </div>

            <motion.button
              type="button"
              onClick={onContinue}
              whileHover={prefersReducedMotion ? undefined : { y: -1.5, scale: 1.008 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
              className="mt-6 flex w-full min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] px-5 py-3.5 text-sm font-semibold text-white shadow-[0_14px_34px_-10px_rgba(59,130,246,0.7)] transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1020] cursor-pointer"
            >
              <span>Continue to FocusFlow</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </motion.button>
          </section>
        </motion.div>
      </main>
    </div>
  );
};
