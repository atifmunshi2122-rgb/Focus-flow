import React, { useState, useEffect } from 'react';
import {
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
import { auth } from '../../lib/firebase.ts';
import { useAdaptivePerformance } from '../../lib/adaptivePerformance.ts';
import { startSoundscape, stopSoundscape } from '../../lib/ambientAudio.ts';
import { LoginBackground3D } from './LoginBackground3D.tsx';
import { NeuralOrb } from './NeuralOrb.tsx';
import { FloatingProductivityCards } from './FloatingProductivityCards.tsx';
import { LoginGlassCard } from './LoginGlassCard.tsx';
import { AUTH_DESIGN_TOKENS } from './authDesignTokens.ts';
import { PublicLegalFooter } from '../legal/PublicLegalFooter.tsx';
import {
  mapAuthErrorMessage,
  validateFocusFlowIdInput,
} from './focusFlowIdValidation.ts';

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
      gain.gain.setValueAtTime(0.025, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } else {
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      gain.gain.setValueAtTime(0.012, ctx.currentTime);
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

interface FocusFlowBrandMarkProps {
  reduceMotion: boolean;
  isLightMode: boolean;
}

const FocusFlowBrandMark: React.FC<FocusFlowBrandMarkProps> = ({
  reduceMotion,
  isLightMode,
}) => (
  <div className="flex items-center gap-3">
    <div
      className={`relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border ${
        isLightMode
          ? 'border-slate-300/90 bg-gradient-to-br from-slate-900 via-slate-800 to-[#1E3A8A] shadow-[0_8px_20px_-8px_rgba(15,23,42,0.45)]'
          : 'border-slate-200/20 bg-gradient-to-br from-[#162033] via-[#0C1322] to-[#060910] shadow-[0_10px_26px_-10px_rgba(2,6,16,0.9),inset_0_1px_0_rgba(226,232,240,0.22)]'
      }`}
    >
      {!reduceMotion && (
        <span
          aria-hidden="true"
          className="ff-login-logo-sheen pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/25 to-transparent"
        />
      )}
      <svg viewBox="0 0 28 28" className="relative z-10 h-5 w-5" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="ff-brand-silver-cyan" x1="4" y1="3" x2="24" y2="25">
            <stop offset="0%" stopColor="#F8FAFC" />
            <stop offset="55%" stopColor="#67E8F9" />
            <stop offset="100%" stopColor="#3B82F6" />
          </linearGradient>
        </defs>
        <path
          d="M14 2.5L23 8.8L20 22L14 25.5L8 22L5 8.8L14 2.5Z"
          stroke="url(#ff-brand-silver-cyan)"
          strokeWidth="1.6"
          fill="rgba(56, 189, 248, 0.12)"
        />
        <path
          d="M14 2.5V25.5M5 8.8H23"
          stroke="rgba(226, 232, 240, 0.52)"
          strokeWidth="1.1"
        />
        <circle cx="14" cy="13.5" r="2.1" fill="#67E8F9" />
      </svg>
    </div>

    <div className="leading-tight">
      <div
        className={`text-[15px] font-semibold tracking-[-0.02em] ${
          isLightMode ? 'text-slate-950' : 'text-[#F8FAFC]'
        }`}
      >
        FocusFlow
      </div>
      <div
        className={`font-mono text-[10px] uppercase tracking-[0.2em] ${
          isLightMode ? 'text-slate-500' : 'text-slate-400'
        }`}
      >
        Identity Portal
      </div>
    </div>
  </div>
);

export const FocusFlowLoginPage: React.FC = () => {
  const {
    signInWithGoogle,
    signInWithFocusFlowId,
    signInWithEmail,
    enterGuestMode,
    resolvedThemeMode,
    toggleTheme,
    authError,
    clearAuthError,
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
  const [idLockoutUntilMs, setIdLockoutUntilMs] = useState<number>(() => {
    try {
      const saved = Number(window.sessionStorage.getItem('ff_id_lockout_until_ms') || '0');
      return Number.isFinite(saved) && saved > Date.now() ? saved : 0;
    } catch {
      return 0;
    }
  });
  const [lockoutNowMs, setLockoutNowMs] = useState<number>(() => Date.now());

  React.useEffect(() => {
    if (!idLockoutUntilMs || idLockoutUntilMs <= Date.now()) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setLockoutNowMs(now);
      if (now >= idLockoutUntilMs) {
        setIdLockoutUntilMs(0);
        try {
          window.sessionStorage.removeItem('ff_id_lockout_until_ms');
        } catch {
          // ignore
        }
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [idLockoutUntilMs]);

  const idLockoutRemainingSec =
    idLockoutUntilMs > lockoutNowMs ? Math.max(1, Math.ceil((idLockoutUntilMs - lockoutNowMs) / 1000)) : 0;
  const formatLockoutRemaining = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const isBusy = isGoogleLoading || isIdLoading || isLegacyLoading;
  const effectiveErrorMessage =
    idLockoutRemainingSec > 0
      ? `Too many attempts. FocusFlow ID login is locked for ${formatLockoutRemaining(idLockoutRemainingSec)}. Google sign-in remains available.`
      : errorMessage ||
        (authError
          ? authError.summary || authError.title || 'Authentication failed. Please try again.'
          : null);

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
    clearAuthError();
    setIsGoogleLoading(true);
    try {
      await signInWithGoogle();
      if (auth.currentUser) {
        setAuthSuccessMethod('google');
        if (ambientEnabled) playAuthFeedbackTone('success');
        setSuccessMessage('Signed in with Google. Launching your workspace...');
      }
    } catch (err) {
      setErrorMessage(mapAuthErrorMessage(err, 'google'));
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleFocusFlowIdChange = (nextValue: string) => {
    setFocusFlowId(nextValue);
    if (errorMessage) setErrorMessage(null);
    if (authError) clearAuthError();
  };

  const handleFocusFlowIdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    if (idLockoutRemainingSec > 0) {
      setErrorMessage(
        `Too many attempts. FocusFlow ID login is locked for ${formatLockoutRemaining(idLockoutRemainingSec)}. Google sign-in remains available.`
      );
      return;
    }
    const validation = validateFocusFlowIdInput(focusFlowId);
    if (!validation.valid) {
      setErrorMessage(validation.error);
      return;
    }
    if (ambientEnabled) playAuthFeedbackTone('click');
    setErrorMessage(null);
    setSuccessMessage(null);
    clearAuthError();
    setIsIdLoading(true);
    try {
      await signInWithFocusFlowId(validation.normalized);
      setIdLockoutUntilMs(0);
      try {
        window.sessionStorage.removeItem('ff_id_lockout_until_ms');
      } catch {
        // ignore
      }
      setAuthSuccessMethod('id');
      if (ambientEnabled) playAuthFeedbackTone('success');
      setSuccessMessage('FocusFlow ID verified. Opening your workspace...');
    } catch (err) {
      const lockErr = err as { retryAfterSeconds?: number; lockedUntil?: string; remainingAttemptsBeforeLock?: number };
      const parsedUntil = lockErr?.lockedUntil ? Date.parse(lockErr.lockedUntil) : NaN;
      const retrySec = typeof lockErr?.retryAfterSeconds === 'number' && lockErr.retryAfterSeconds > 0 ? lockErr.retryAfterSeconds : 0;
      const nextUntil =
        Number.isFinite(parsedUntil) && parsedUntil > Date.now()
          ? parsedUntil
          : retrySec > 0
            ? Date.now() + retrySec * 1000
            : 0;
      if (nextUntil > Date.now()) {
        setLockoutNowMs(Date.now());
        setIdLockoutUntilMs(nextUntil);
        try {
          window.sessionStorage.setItem('ff_id_lockout_until_ms', String(nextUntil));
        } catch {
          // ignore
        }
        const remSec = Math.max(1, Math.ceil((nextUntil - Date.now()) / 1000));
        setErrorMessage(
          `Too many attempts. FocusFlow ID login is locked for ${formatLockoutRemaining(remSec)}. Google sign-in remains available.`
        );
      } else {
        setErrorMessage(mapAuthErrorMessage(err, 'id'));
      }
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
    clearAuthError();
    setIsLegacyLoading(true);
    try {
      await signInWithEmail(legacyEmail.trim(), legacyPassword);
      setAuthSuccessMethod('legacy');
      if (ambientEnabled) playAuthFeedbackTone('success');
      setSuccessMessage('Account verified. Loading your FocusFlow workspace...');
    } catch (err) {
      setErrorMessage(mapAuthErrorMessage(err, 'legacy'));
    } finally {
      setIsLegacyLoading(false);
    }
  };

  const handleToggleLegacyEmail = (show: boolean) => {
    setShowLegacyEmail(show);
    setErrorMessage(null);
    setSuccessMessage(null);
    clearAuthError();
  };

  const utilityButtonClass = isLightMode
    ? 'border-slate-200/90 bg-white/80 text-slate-700 hover:bg-white hover:text-[#2563EB] shadow-xs'
    : 'border-slate-300/14 bg-[#0B111E]/75 text-slate-300 hover:border-slate-200/28 hover:text-[#F8FAFC]';

  return (
    <div
      onPointerMove={handleContainerPointerMove}
      onPointerLeave={handleContainerPointerLeave}
      className={`relative min-h-dvh w-full overflow-x-clip flex flex-col transition-colors duration-500 ${
        isLightMode ? 'bg-[#F8FAFC] text-slate-900' : 'bg-[#05070B] text-[#F8FAFC]'
      }`}
    >
      {/* Architectural Obsidian 3D Backdrop */}
      <LoginBackground3D
        mouseX={smoothMouseX}
        mouseY={smoothMouseY}
        enableInteractive={enableInteractive}
        reduceMotion={prefersReducedMotion}
        isPageVisible={isPageVisible}
        isLightMode={isLightMode}
        variant="login"
      />

      {/* Top Portal Header */}
      <header className="relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between px-4 pt-4 sm:px-6 lg:px-10 lg:pt-6">
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
        >
          <FocusFlowBrandMark reduceMotion={prefersReducedMotion} isLightMode={isLightMode} />
        </motion.div>

        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.05, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
          className="flex items-center gap-2"
        >
          <button
            type="button"
            onClick={() => void handleToggleAmbientSound()}
            aria-pressed={ambientEnabled}
            aria-label={ambientEnabled ? 'Mute ambient sound' : 'Enable subtle ambient sound'}
            title={ambientEnabled ? 'Ambient sound: On' : 'Ambient sound: Off'}
            className={`inline-flex h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium backdrop-blur-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] cursor-pointer ${utilityButtonClass}`}
          >
            {ambientEnabled ? (
              <Volume2 className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{ambientEnabled ? 'Ambient On' : 'Sound Off'}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isLightMode ? 'Switch to Obsidian Dark theme' : 'Switch to Light theme'}
            title={isLightMode ? 'Switch to Dark mode' : 'Switch to Light mode'}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border backdrop-blur-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] cursor-pointer ${utilityButtonClass}`}
          >
            {isLightMode ? (
              <Moon className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Sun className="h-4 w-4 text-slate-200" aria-hidden="true" />
            )}
          </button>
        </motion.div>
      </header>

      {/* Main Split-Screen (Desktop) / Compact Vertical (Mobile) Workspace */}
      <main className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          {/* LEFT SIDE (Desktop): Editorial Positioning + 3D Identity Core + Telemetry Showcase */}
          <div className="hidden lg:flex lg:col-span-7 flex-col justify-center pr-4">
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: AUTH_DESIGN_TOKENS.motion.entranceDuration,
                delay: 0.06,
                ease: AUTH_DESIGN_TOKENS.motion.easeLuxury,
              }}
              className="max-w-xl"
            >
              <div
                className={`mb-4 inline-flex items-center gap-2 rounded-full border px-3 py-1 ${AUTH_DESIGN_TOKENS.typography.eyebrow} backdrop-blur-md ${
                  isLightMode
                    ? 'border-slate-200 bg-white/85 text-slate-700'
                    : 'border-slate-300/15 bg-[#0D1322]/75 text-slate-300'
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8]" />
                Productivity &amp; RPG Progression OS
              </div>

              <h1
                className={`${AUTH_DESIGN_TOKENS.typography.heroHeadline} ${
                  isLightMode ? 'text-slate-950' : 'text-[#F8FAFC]'
                }`}
              >
                <span className="block">Master Your Focus.</span>
                <span
                  className={
                    isLightMode
                      ? AUTH_DESIGN_TOKENS.gradients.brandTextLight
                      : AUTH_DESIGN_TOKENS.gradients.brandText
                  }
                >
                  Level Up Every Session.
                </span>
              </h1>

              <p
                className={`mt-4 max-w-lg text-base leading-relaxed ${
                  isLightMode ? 'text-slate-600' : 'text-slate-400'
                }`}
              >
                A unified command center for deep work, structured study, personal finance, and verified progression — synced seamlessly across your devices.
              </p>
            </motion.div>

            {/* Interactive 3D Identity Core + 3 Balanced Telemetry Cards */}
            <div className="relative mt-8 flex h-[320px] xl:h-[350px] w-full max-w-[540px] items-center justify-center">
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

          {/* MOBILE COMPACT BRANDING (Dedicated < lg layout — immediately surfaces Auth Card) */}
          <div className="flex lg:hidden flex-col items-center text-center">
            <div className="mb-2.5">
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
              className={`${AUTH_DESIGN_TOKENS.typography.mobileHeadline} ${
                isLightMode ? 'text-slate-950' : 'text-[#F8FAFC]'
              }`}
            >
              Master Your Focus.{' '}
              <span
                className={
                  isLightMode
                    ? AUTH_DESIGN_TOKENS.gradients.brandTextLight
                    : AUTH_DESIGN_TOKENS.gradients.brandText
                }
              >
                Level Up Every Session.
              </span>
            </h1>
            <p
              className={`mt-1.5 max-w-sm text-xs sm:text-sm ${
                isLightMode ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              Productivity, study, and RPG progression in one workspace.
            </p>
          </div>

          {/* RIGHT SIDE (Desktop) / PRIMARY FOCUS (Mobile): Obsidian Glass Identity Card */}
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
              errorMessage={effectiveErrorMessage}
              successMessage={successMessage}
            />
          </div>
        </div>
      </main>
      <div className="relative z-20">
        <PublicLegalFooter
          compact
          onOpenCookieSettings={() => window.dispatchEvent(new CustomEvent('ff:open-cookie-settings'))}
        />
      </div>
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
        isLightMode ? 'bg-[#F8FAFC] text-slate-900' : 'bg-[#05070B] text-[#F8FAFC]'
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
          initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.95, y: 20, rotateX: 5 }}
          animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
          transition={{ duration: 0.55, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
          className={`${AUTH_DESIGN_TOKENS.spacing.cardRadius} p-[1px] ${
            isLightMode
              ? 'bg-gradient-to-b from-emerald-300 via-sky-300 to-slate-300 shadow-[0_28px_70px_-24px_rgba(16,185,129,0.22)]'
              : 'bg-gradient-to-b from-emerald-300/35 via-[#38BDF8]/25 to-slate-500/20 shadow-[0_36px_96px_-22px_rgba(2,6,16,0.94),0_0_48px_-22px_rgba(16,185,129,0.3)]'
          }`}
        >
          <section
            aria-labelledby="focusflow-id-ready-heading"
            className={`relative overflow-hidden ${AUTH_DESIGN_TOKENS.spacing.innerCardRadius} p-6 sm:p-8 backdrop-blur-2xl text-center ${
              isLightMode
                ? AUTH_DESIGN_TOKENS.surfaces.lightCard
                : AUTH_DESIGN_TOKENS.surfaces.darkCard
            }`}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-emerald-300/55 to-transparent"
            />

            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-300/30 bg-gradient-to-br from-emerald-500/20 via-teal-500/20 to-[#38BDF8]/20 shadow-[0_0_32px_-8px_rgba(16,185,129,0.5)]">
              <ShieldCheck className="h-6 w-6 text-emerald-400" aria-hidden="true" />
            </div>

            <h1
              id="focusflow-id-ready-heading"
              className="text-2xl font-semibold tracking-tight"
            >
              Your FocusFlow ID is Ready
            </h1>
            <p
              className={`mt-2 text-sm leading-relaxed ${
                isLightMode ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              Use this personal 6-character ID anytime to sign straight back into your account without a password.
            </p>

            {/* Prominent 6-Slot ID Display */}
            <div
              className={`mt-6 rounded-2xl border p-5 ${
                isLightMode
                  ? 'border-sky-200 bg-slate-50/90'
                  : 'border-[#38BDF8]/22 bg-[#070B13]/90 shadow-[inset_0_1px_0_rgba(226,232,240,0.06)]'
              }`}
            >
              <p
                className={`font-mono text-[10px] font-semibold uppercase tracking-[0.22em] ${
                  isLightMode ? 'text-sky-700' : 'text-[#67E8F9]'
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
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8, scale: 0.88 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{
                      duration: 0.32,
                      delay: 0.1 + idx * 0.045,
                      ease: AUTH_DESIGN_TOKENS.motion.easeLuxury,
                    }}
                    className={`flex h-12 w-10 sm:h-13 sm:w-11 items-center justify-center rounded-xl border font-mono text-xl font-bold ${
                      isLightMode
                        ? 'border-slate-300 bg-white text-slate-950 shadow-xs'
                        : 'border-slate-200/20 bg-slate-200/[0.06] text-white shadow-[0_0_20px_-10px_rgba(56,189,248,0.45)]'
                    }`}
                  >
                    {char}
                  </motion.span>
                ))}
              </div>

              <motion.button
                type="button"
                onClick={handleCopy}
                whileHover={prefersReducedMotion ? undefined : { scale: 1.02 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                className={`mt-4 inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] cursor-pointer ${
                  isLightMode
                    ? 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                    : 'border-slate-300/15 bg-slate-200/[0.06] text-slate-100 hover:bg-slate-200/[0.12]'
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
              whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.006 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
              className="mt-6 flex w-full min-h-[50px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#1D4ED8] via-[#2563EB] to-[#0EA5E9] px-5 py-3.5 text-sm font-semibold text-white shadow-[0_14px_34px_-12px_rgba(37,99,235,0.68)] transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0F1A] cursor-pointer"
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
