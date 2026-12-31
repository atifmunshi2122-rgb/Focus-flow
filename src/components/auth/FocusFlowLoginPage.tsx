import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  ArrowRight,
  KeyRound,
  AlertCircle,
  Loader2,
  Check,
  CheckCircle2,
  Copy,
  ShieldCheck,
  Mail,
  Lock,
  ChevronLeft,
} from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import { useApp } from '../../context/AppContext.tsx';
import { LoginFuturisticBackdrop } from './LoginFuturisticBackdrop.tsx';

const FOCUSFLOW_ID_LENGTH = 6;

function sanitizeFocusFlowIdInput(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, FOCUSFLOW_ID_LENGTH);
}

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

const GoogleMark: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

export const FocusFlowLoginPage: React.FC = () => {
  const {
    signInWithGoogle,
    signInWithFocusFlowId,
    signInWithEmail,
    enterGuestMode,
  } = useApp();

  const prefersReducedMotion = useReducedMotion() ?? false;
  const isDesktopFinePointer = useDesktopFinePointer();
  const enable3D = isDesktopFinePointer && !prefersReducedMotion;

  // Global mouse parallax motion values (zero React re-renders)
  const rawMouseX = useMotionValue(0);
  const rawMouseY = useMotionValue(0);
  const smoothMouseX = useSpring(rawMouseX, { stiffness: 110, damping: 24, mass: 0.6 });
  const smoothMouseY = useSpring(rawMouseY, { stiffness: 110, damping: 24, mass: 0.6 });

  // Card 3D tilt motion values
  const rawCardX = useMotionValue(0);
  const rawCardY = useMotionValue(0);
  const smoothCardX = useSpring(rawCardX, { stiffness: 180, damping: 22, mass: 0.5 });
  const smoothCardY = useSpring(rawCardY, { stiffness: 180, damping: 22, mass: 0.5 });
  const cardRotateX = useTransform(smoothCardY, [-0.5, 0.5], enable3D ? [5, -5] : [0, 0]);
  const cardRotateY = useTransform(smoothCardX, [-0.5, 0.5], enable3D ? [-5.5, 5.5] : [0, 0]);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const idInputRef = useRef<HTMLInputElement | null>(null);

  const [focusFlowId, setFocusFlowId] = useState('');
  const [isIdFocused, setIsIdFocused] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isIdLoading, setIsIdLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Discreet legacy email/password migration view so existing legacy accounts are never locked out
  const [showLegacyEmail, setShowLegacyEmail] = useState(false);
  const [legacyEmail, setLegacyEmail] = useState('');
  const [legacyPassword, setLegacyPassword] = useState('');
  const [isLegacyLoading, setIsLegacyLoading] = useState(false);

  const isBusy = isGoogleLoading || isIdLoading || isLegacyLoading;
  const isIdValid = focusFlowId.length === FOCUSFLOW_ID_LENGTH;

  const handleContainerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enable3D) return;
    const nx = e.clientX / window.innerWidth - 0.5;
    const ny = e.clientY / window.innerHeight - 0.5;
    rawMouseX.set(nx);
    rawMouseY.set(ny);
  };

  const handleContainerPointerLeave = () => {
    if (!enable3D) return;
    rawMouseX.set(0);
    rawMouseY.set(0);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enable3D || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    rawCardX.set(Math.max(-0.5, Math.min(0.5, relX - 0.5)));
    rawCardY.set(Math.max(-0.5, Math.min(0.5, relY - 0.5)));
    cardRef.current.style.setProperty('--login-spot-x', `${Math.round(relX * 100)}%`);
    cardRef.current.style.setProperty('--login-spot-y', `${Math.round(relY * 100)}%`);
  };

  const handleCardPointerLeave = () => {
    if (!enable3D) return;
    rawCardX.set(0);
    rawCardY.set(0);
  };

  const handleGoogleSignIn = async () => {
    if (isBusy) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsGoogleLoading(true);
    try {
      await signInWithGoogle();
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

  const handleIdChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = sanitizeFocusFlowIdInput(e.target.value);
    setFocusFlowId(cleaned);
    if (errorMessage) setErrorMessage(null);
  };

  const handleIdPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    const cleaned = sanitizeFocusFlowIdInput(pasted);
    setFocusFlowId(cleaned);
    if (errorMessage) setErrorMessage(null);
  };

  const handleIdKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === ' ') {
      e.preventDefault();
    }
  };

  const handleFocusFlowIdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    if (!isIdValid) {
      setErrorMessage('Please enter all 6 alphanumeric characters of your FocusFlow ID.');
      idInputRef.current?.focus();
      return;
    }
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsIdLoading(true);
    try {
      await signInWithFocusFlowId(focusFlowId);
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
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsLegacyLoading(true);
    try {
      await signInWithEmail(legacyEmail.trim(), legacyPassword);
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

  return (
    <div
      onPointerMove={handleContainerPointerMove}
      onPointerLeave={handleContainerPointerLeave}
      className="relative min-h-dvh w-full overflow-hidden bg-[#040612] text-slate-100 flex flex-col items-center justify-center px-4 py-10 sm:px-6"
    >
      <LoginFuturisticBackdrop
        mouseX={smoothMouseX}
        mouseY={smoothMouseY}
        enableParallax={enable3D}
        reduceMotion={prefersReducedMotion}
        variant="login"
      />

      <main className="relative z-10 w-full max-w-[448px]" style={{ perspective: '1200px' }}>
        {/* Brand Header */}
        <motion.header
          initial={prefersReducedMotion ? false : { opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="mb-7 text-center"
        >
          <div className="relative mx-auto mb-4 flex h-14 w-14 items-center justify-center">
            <div
              aria-hidden="true"
              className="absolute -inset-2 rounded-3xl bg-gradient-to-tr from-violet-600/50 via-blue-500/45 to-cyan-400/45 blur-xl opacity-80"
            />
            <motion.div
              whileHover={prefersReducedMotion ? undefined : { scale: 1.06, rotate: 4 }}
              transition={{ type: 'spring', stiffness: 320, damping: 20 }}
              className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 via-indigo-500 to-cyan-400 shadow-[0_0_36px_-6px_rgba(99,102,241,0.8)] ring-1 ring-white/25"
            >
              <Sparkles className="h-6 w-6 text-white drop-shadow-sm" aria-hidden="true" />
            </motion.div>
          </div>

          <h1 className="text-3xl sm:text-[34px] font-semibold tracking-tight bg-gradient-to-b from-white via-white to-indigo-200/85 bg-clip-text text-transparent">
            FocusFlow
          </h1>
          <p className="mt-1.5 text-sm font-medium text-slate-300/80">
            Your Personal Productivity Universe
          </p>
        </motion.header>

        {/* 3D Tiltable Glassmorphism Auth Card */}
        <motion.div
          ref={cardRef}
          onPointerMove={handleCardPointerMove}
          onPointerLeave={handleCardPointerLeave}
          initial={
            prefersReducedMotion
              ? false
              : { opacity: 0, scale: 0.94, y: 24, rotateX: 8 }
          }
          animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
          transition={{ duration: 0.65, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          style={
            enable3D
              ? {
                  rotateX: cardRotateX,
                  rotateY: cardRotateY,
                  transformStyle: 'preserve-3d',
                }
              : undefined
          }
          className="group relative rounded-[28px] p-[1px] bg-gradient-to-b from-cyan-300/30 via-violet-400/20 to-indigo-500/15 shadow-[0_32px_90px_-20px_rgba(2,6,23,0.9),0_0_50px_-20px_rgba(99,102,241,0.4)] will-change-transform"
        >
          {/* Ambient outer hover border aura */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[1px] rounded-[28px] opacity-0 transition-opacity duration-300 group-hover:opacity-100 bg-gradient-to-r from-violet-500/30 via-blue-500/25 to-cyan-400/30 blur-md -z-10"
          />

          <section
            aria-label="Sign in to FocusFlow"
            className="relative overflow-hidden rounded-[27px] bg-[#0a0f26]/75 p-6 sm:p-8 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
          >
            {/* Interactive Cursor Specular Spotlight (desktop only) */}
            {enable3D && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                style={{
                  background:
                    'radial-gradient(360px circle at var(--login-spot-x, 50%) var(--login-spot-y, 0%), rgba(129, 140, 248, 0.14), rgba(34, 211, 238, 0.05) 45%, transparent 72%)',
                }}
              />
            )}

            {/* Top Hairline Luminous Highlight */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/60 to-transparent"
            />

            <div className="relative z-10">
              {/* Animated Error & Success Feedback */}
              <AnimatePresence mode="popLayout">
                {errorMessage && (
                  <motion.div
                    key="auth-error"
                    role="alert"
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
                    animate={
                      prefersReducedMotion
                        ? { opacity: 1 }
                        : { opacity: 1, y: 0, scale: 1, x: [0, -4, 4, -2, 0] }
                    }
                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                    transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                    className="mb-5 flex items-start gap-2.5 rounded-2xl border border-rose-400/35 bg-rose-500/12 px-4 py-3 text-sm text-rose-100 shadow-[0_8px_24px_-12px_rgba(244,63,94,0.45)]"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"
                      aria-hidden="true"
                    />
                    <span>{errorMessage}</span>
                  </motion.div>
                )}

                {successMessage && !errorMessage && (
                  <motion.div
                    key="auth-success"
                    role="status"
                    aria-live="polite"
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.25 }}
                    className="mb-5 flex items-start gap-2.5 rounded-2xl border border-emerald-400/35 bg-emerald-500/12 px-4 py-3 text-sm text-emerald-100 shadow-[0_8px_24px_-12px_rgba(16,185,129,0.4)]"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                      aria-hidden="true"
                    />
                    <span>{successMessage}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence mode="wait" initial={false}>
                {!showLegacyEmail ? (
                  <motion.div
                    key="primary-login-view"
                    initial={prefersReducedMotion ? false : { opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 12 }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {/* Option 1: Continue with Google */}
                    <div>
                      <motion.button
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={isBusy}
                        whileHover={
                          isBusy || prefersReducedMotion
                            ? undefined
                            : { y: -1.5, scale: 1.01 }
                        }
                        whileTap={
                          isBusy || prefersReducedMotion ? undefined : { scale: 0.985 }
                        }
                        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                        className="group/google relative flex w-full items-center justify-center gap-3 overflow-hidden rounded-2xl bg-white px-5 py-3.5 text-sm font-semibold text-slate-900 shadow-[0_12px_30px_-12px_rgba(255,255,255,0.45),0_0_0_1px_rgba(255,255,255,0.5)] transition-colors duration-150 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a0f26] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-indigo-200/35 to-transparent transition-transform duration-700 group-hover/google:translate-x-full motion-reduce:transition-none"
                        />
                        {isGoogleLoading ? (
                          <Loader2
                            className="relative z-10 h-5 w-5 animate-spin motion-reduce:animate-none text-indigo-600"
                            aria-hidden="true"
                          />
                        ) : (
                          <GoogleMark className="relative z-10 h-5 w-5" />
                        )}
                        <span className="relative z-10">
                          {isGoogleLoading ? 'Connecting to Google...' : 'Continue with Google'}
                        </span>
                      </motion.button>
                    </div>

                    {/* Elegant Divider */}
                    <div className="my-6 flex items-center gap-3" role="separator">
                      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-white/15 to-white/10" />
                      <span className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-400/80">
                        OR
                      </span>
                      <div className="h-px flex-1 bg-gradient-to-l from-transparent via-white/15 to-white/10" />
                    </div>

                    {/* Option 2: Continue with FocusFlow ID */}
                    <form onSubmit={handleFocusFlowIdSubmit} noValidate className="space-y-4">
                      <div>
                        <label
                          htmlFor="focusflow-id-input"
                          className="mb-2.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-200"
                        >
                          <span className="flex items-center gap-1.5">
                            <KeyRound className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                            Continue with FocusFlow ID
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] transition-colors duration-200 ${
                              isIdValid
                                ? 'bg-cyan-400/15 text-cyan-300 ring-1 ring-cyan-400/35'
                                : 'bg-white/[0.05] text-slate-400'
                            }`}
                          >
                            {isIdValid && (
                              <Check className="h-3 w-3 text-cyan-300" aria-hidden="true" />
                            )}
                            {focusFlowId.length}/{FOCUSFLOW_ID_LENGTH}
                          </span>
                        </label>

                        {/* Luminous Input Container */}
                        <div
                          className={`relative rounded-2xl p-[1px] transition-all duration-200 ${
                            isIdFocused
                              ? 'bg-gradient-to-r from-violet-400/75 via-blue-400/75 to-cyan-400/75 shadow-[0_0_26px_-6px_rgba(56,189,248,0.55)]'
                              : isIdValid
                                ? 'bg-gradient-to-r from-cyan-400/55 via-indigo-400/55 to-violet-400/55 shadow-[0_0_20px_-8px_rgba(99,102,241,0.45)]'
                                : 'bg-white/12 hover:bg-white/20'
                          }`}
                        >
                          <input
                            ref={idInputRef}
                            id="focusflow-id-input"
                            name="focusFlowId"
                            type="text"
                            inputMode="text"
                            autoComplete="off"
                            autoCapitalize="characters"
                            autoCorrect="off"
                            spellCheck={false}
                            maxLength={FOCUSFLOW_ID_LENGTH}
                            value={focusFlowId}
                            onChange={handleIdChange}
                            onPaste={handleIdPaste}
                            onKeyDown={handleIdKeyDown}
                            onFocus={() => setIsIdFocused(true)}
                            onBlur={() => setIsIdFocused(false)}
                            disabled={isBusy}
                            aria-invalid={Boolean(errorMessage)}
                            placeholder="Enter 6-character FocusFlow ID"
                            aria-describedby="focusflow-id-slots-hint"
                            className="w-full rounded-[15px] bg-[#060919]/92 px-4 py-3.5 text-center font-mono text-base font-semibold tracking-[0.34em] text-white placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400/75 transition-colors duration-150 focus:bg-[#050816] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                          />
                        </div>

                        {/* Animated 6-Character Visual Slot Indicators */}
                        <div
                          id="focusflow-id-slots-hint"
                          aria-hidden="true"
                          onClick={() => idInputRef.current?.focus()}
                          className="mt-3 grid grid-cols-6 gap-2 cursor-text"
                        >
                          {Array.from({ length: FOCUSFLOW_ID_LENGTH }).map((_, idx) => {
                            const char = focusFlowId[idx] || '';
                            const isActiveSlot =
                              isIdFocused &&
                              idx === focusFlowId.length &&
                              focusFlowId.length < FOCUSFLOW_ID_LENGTH;

                            return (
                              <div
                                key={idx}
                                className={`relative flex h-11 items-center justify-center rounded-xl border font-mono text-sm font-bold transition-all duration-200 motion-reduce:transition-none ${
                                  char
                                    ? isIdValid
                                      ? 'border-cyan-400/55 bg-cyan-500/12 text-cyan-100 shadow-[0_0_16px_-6px_rgba(34,211,238,0.65)]'
                                      : 'border-violet-400/55 bg-violet-500/14 text-indigo-100 shadow-[0_0_14px_-6px_rgba(139,92,246,0.55)]'
                                    : isActiveSlot
                                      ? 'border-cyan-400/60 bg-[#080d22]/90 text-cyan-300 shadow-[0_0_16px_-6px_rgba(34,211,238,0.5)]'
                                      : 'border-white/10 bg-[#060919]/55 text-slate-600'
                                }`}
                              >
                                <AnimatePresence mode="wait" initial={false}>
                                  {char ? (
                                    <motion.span
                                      key={`${idx}-${char}`}
                                      initial={
                                        prefersReducedMotion ? false : { opacity: 0, scale: 0.65, y: 4 }
                                      }
                                      animate={{ opacity: 1, scale: 1, y: 0 }}
                                      exit={{ opacity: 0, scale: 0.7 }}
                                      transition={{ type: 'spring', stiffness: 480, damping: 24 }}
                                    >
                                      {char}
                                    </motion.span>
                                  ) : (
                                    <span
                                      key={`${idx}-empty`}
                                      className={
                                        isActiveSlot && !prefersReducedMotion
                                          ? 'h-4 w-0.5 rounded-full bg-cyan-400 animate-pulse'
                                          : 'text-slate-600'
                                      }
                                    >
                                      {isActiveSlot ? '' : '•'}
                                    </span>
                                  )}
                                </AnimatePresence>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Primary FocusFlow ID Submit Button */}
                      <motion.button
                        type="submit"
                        disabled={!isIdValid || isBusy}
                        whileHover={
                          !isIdValid || isBusy || prefersReducedMotion
                            ? undefined
                            : { y: -1.5, scale: 1.01 }
                        }
                        whileTap={
                          !isIdValid || isBusy || prefersReducedMotion
                            ? undefined
                            : { scale: 0.985 }
                        }
                        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                        className="relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-r from-violet-600 via-indigo-500 to-cyan-500 px-5 py-3.5 text-sm font-semibold text-white shadow-[0_14px_34px_-10px_rgba(99,102,241,0.75),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all duration-200 hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a0f26] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none cursor-pointer"
                      >
                        {isIdValid && !isBusy && !prefersReducedMotion && (
                          <span
                            aria-hidden="true"
                            className="ff-login-btn-sheen pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent"
                          />
                        )}
                        {isIdLoading ? (
                          <>
                            <Loader2
                              className="relative z-10 h-4 w-4 animate-spin motion-reduce:animate-none"
                              aria-hidden="true"
                            />
                            <span className="relative z-10">Verifying FocusFlow ID...</span>
                          </>
                        ) : (
                          <>
                            <span className="relative z-10">Continue with FocusFlow ID</span>
                            <ArrowRight className="relative z-10 h-4 w-4" aria-hidden="true" />
                          </>
                        )}
                      </motion.button>
                    </form>

                    {/* Explanatory note */}
                    <p className="mt-6 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3 text-center text-xs leading-relaxed text-slate-300/80">
                      New to FocusFlow? Sign in with Google once to create your account and receive your personal 6-character FocusFlow ID.
                    </p>
                  </motion.div>
                ) : (
                  /* Discreet Legacy Email/Password Sign-In View */
                  <motion.form
                    key="legacy-login-view"
                    onSubmit={handleLegacyEmailSubmit}
                    initial={prefersReducedMotion ? false : { opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -14 }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          setShowLegacyEmail(false);
                          setErrorMessage(null);
                          setSuccessMessage(null);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white transition cursor-pointer"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        Back to sign in
                      </button>
                      <span className="rounded-full border border-violet-400/25 bg-violet-500/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-violet-200">
                        Legacy Account
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-300/80">
                      Sign in with your existing email and password to access your account and receive your personal 6-character FocusFlow ID.
                    </p>

                    <div>
                      <label
                        htmlFor="legacy-email-input"
                        className="mb-1.5 block text-xs font-medium text-slate-200"
                      >
                        Email address
                      </label>
                      <div className="relative">
                        <Mail
                          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                          aria-hidden="true"
                        />
                        <input
                          id="legacy-email-input"
                          type="email"
                          autoComplete="email"
                          required
                          value={legacyEmail}
                          onChange={(e) => setLegacyEmail(e.target.value)}
                          disabled={isBusy}
                          placeholder="you@example.com"
                          className="w-full rounded-xl border border-white/12 bg-[#060919]/85 py-3 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 transition focus:border-cyan-400/70 focus:outline-none focus:ring-2 focus:ring-cyan-400/25"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="legacy-password-input"
                        className="mb-1.5 block text-xs font-medium text-slate-200"
                      >
                        Password
                      </label>
                      <div className="relative">
                        <Lock
                          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                          aria-hidden="true"
                        />
                        <input
                          id="legacy-password-input"
                          type="password"
                          autoComplete="current-password"
                          required
                          value={legacyPassword}
                          onChange={(e) => setLegacyPassword(e.target.value)}
                          disabled={isBusy}
                          placeholder="Enter your password"
                          className="w-full rounded-xl border border-white/12 bg-[#060919]/85 py-3 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 transition focus:border-cyan-400/70 focus:outline-none focus:ring-2 focus:ring-cyan-400/25"
                        />
                      </div>
                    </div>

                    <motion.button
                      type="submit"
                      disabled={isBusy || !legacyEmail.trim() || !legacyPassword}
                      whileHover={
                        isBusy || !legacyEmail.trim() || !legacyPassword || prefersReducedMotion
                          ? undefined
                          : { y: -1, scale: 1.01 }
                      }
                      whileTap={
                        isBusy || !legacyEmail.trim() || !legacyPassword || prefersReducedMotion
                          ? undefined
                          : { scale: 0.985 }
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-indigo-500 to-blue-500 px-5 py-3.5 text-sm font-semibold text-white shadow-[0_12px_30px_-10px_rgba(99,102,241,0.7)] transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                      {isLegacyLoading ? (
                        <>
                          <Loader2
                            className="h-4 w-4 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                          <span>Signing in...</span>
                        </>
                      ) : (
                        <span>Sign in to Legacy Account</span>
                      )}
                    </motion.button>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>
          </section>
        </motion.div>

        {/* Discreet footer links for legacy account migration & local preview */}
        <motion.footer
          initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-slate-400/80"
        >
          {!showLegacyEmail && (
            <>
              <button
                type="button"
                onClick={() => {
                  setShowLegacyEmail(true);
                  setErrorMessage(null);
                  setSuccessMessage(null);
                }}
                className="hover:text-cyan-300 transition-colors focus:outline-none focus-visible:underline cursor-pointer"
              >
                Legacy email sign-in
              </button>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
            </>
          )}
          <button
            type="button"
            onClick={enterGuestMode}
            className="hover:text-cyan-300 transition-colors focus:outline-none focus-visible:underline cursor-pointer"
          >
            Explore local preview
          </button>
        </motion.footer>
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

  const prefersReducedMotion = useReducedMotion() ?? false;
  const isDesktopFinePointer = useDesktopFinePointer();
  const enable3D = isDesktopFinePointer && !prefersReducedMotion;

  const rawMouseX = useMotionValue(0);
  const rawMouseY = useMotionValue(0);
  const smoothMouseX = useSpring(rawMouseX, { stiffness: 110, damping: 24, mass: 0.6 });
  const smoothMouseY = useSpring(rawMouseY, { stiffness: 110, damping: 24, mass: 0.6 });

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
        if (!enable3D) return;
        rawMouseX.set(e.clientX / window.innerWidth - 0.5);
        rawMouseY.set(e.clientY / window.innerHeight - 0.5);
      }}
      onPointerLeave={() => {
        if (!enable3D) return;
        rawMouseX.set(0);
        rawMouseY.set(0);
      }}
      className="relative min-h-dvh w-full overflow-hidden bg-[#040612] text-slate-100 flex flex-col items-center justify-center px-4 py-10 sm:px-6"
    >
      <LoginFuturisticBackdrop
        mouseX={smoothMouseX}
        mouseY={smoothMouseY}
        enableParallax={enable3D}
        reduceMotion={prefersReducedMotion}
        variant="ready"
      />

      <main className="relative z-10 w-full max-w-[468px]" style={{ perspective: '1200px' }}>
        <motion.div
          initial={
            prefersReducedMotion
              ? false
              : { opacity: 0, scale: 0.94, y: 24, rotateX: 8 }
          }
          animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-[28px] p-[1px] bg-gradient-to-b from-emerald-300/35 via-cyan-400/25 to-indigo-500/20 shadow-[0_32px_90px_-20px_rgba(2,6,23,0.9),0_0_50px_-20px_rgba(16,185,129,0.35)]"
        >
          <section
            aria-labelledby="focusflow-id-ready-heading"
            className="relative overflow-hidden rounded-[27px] bg-[#0a0f26]/78 p-6 sm:p-8 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] text-center"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-emerald-300/60 to-transparent"
            />

            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 via-teal-500 to-cyan-500 shadow-[0_0_36px_-6px_rgba(16,185,129,0.7)] ring-1 ring-white/25">
              <ShieldCheck className="h-6 w-6 text-white" aria-hidden="true" />
            </div>

            <h1
              id="focusflow-id-ready-heading"
              className="text-2xl font-semibold tracking-tight text-white"
            >
              Your FocusFlow ID is Ready!
            </h1>
            <p className="mt-2 text-sm text-slate-300/80">
              Use this personal 6-character ID anytime to sign straight back into your account without a password.
            </p>

            {/* Prominent ID Display */}
            <div className="mt-6 rounded-2xl border border-cyan-400/25 bg-[#060919]/85 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-300">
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
                    className="flex h-12 w-10 sm:h-13 sm:w-11 items-center justify-center rounded-xl border border-cyan-300/25 bg-white/[0.05] font-mono text-xl font-bold text-white shadow-[0_0_20px_-10px_rgba(34,211,238,0.5)]"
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
                className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.07] px-4 py-2 text-xs font-semibold text-slate-100 transition hover:bg-white/[0.14] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 cursor-pointer"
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
              </motion.button>
            </div>

            <div className="mt-5 rounded-2xl border border-amber-400/25 bg-amber-500/8 px-4 py-3 text-left text-xs leading-relaxed text-amber-100/90">
              <strong className="font-semibold text-amber-200">Keep this ID private.</strong>{' '}
              Anyone with your FocusFlow ID can sign into your account. Save it in a safe place—you can also view it anytime in{' '}
              <span className="font-medium text-white">Settings → Account &amp; Profile</span>.
            </div>

            <motion.button
              type="button"
              onClick={onContinue}
              whileHover={prefersReducedMotion ? undefined : { y: -1.5, scale: 1.01 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-indigo-500 to-cyan-500 px-5 py-3.5 text-sm font-semibold text-white shadow-[0_14px_34px_-10px_rgba(99,102,241,0.75)] transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a0f26] cursor-pointer"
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
