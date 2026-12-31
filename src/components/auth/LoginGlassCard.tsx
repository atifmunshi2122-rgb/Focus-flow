import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  ChevronLeft,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

export const FOCUSFLOW_ID_LENGTH = 6;

export function sanitizeFocusFlowIdInput(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, FOCUSFLOW_ID_LENGTH);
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

interface LoginGlassCardProps {
  reducedMotion: boolean;
  isTouchDevice: boolean;
  onGoogleSignIn: () => Promise<void>;
  onFocusFlowIdSubmit: (focusFlowId: string) => Promise<void>;
  onLegacyEmailSubmit: (email: string, password: string) => Promise<void>;
  onEnterGuestMode: () => void;
  isGoogleLoading: boolean;
  isIdLoading: boolean;
  isLegacyLoading: boolean;
  errorMessage: string | null;
  onClearError: () => void;
}

export const LoginGlassCard: React.FC<LoginGlassCardProps> = ({
  reducedMotion,
  isTouchDevice,
  onGoogleSignIn,
  onFocusFlowIdSubmit,
  onLegacyEmailSubmit,
  onEnterGuestMode,
  isGoogleLoading,
  isIdLoading,
  isLegacyLoading,
  errorMessage,
  onClearError,
}) => {
  const [focusFlowId, setFocusFlowId] = useState('');
  const [isIdFocused, setIsIdFocused] = useState(false);
  const [showLegacyEmail, setShowLegacyEmail] = useState(false);
  const [legacyEmail, setLegacyEmail] = useState('');
  const [legacyPassword, setLegacyPassword] = useState('');
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const idInputRef = useRef<HTMLInputElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);

  const isBusy = isGoogleLoading || isIdLoading || isLegacyLoading;
  const isIdValid = focusFlowId.length === FOCUSFLOW_ID_LENGTH;

  const handleCardPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (reducedMotion || isTouchDevice || e.pointerType === 'touch') return;
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -py * 3.5, ry: px * 3.5 });
  };

  const handleCardPointerLeave = () => {
    if (tilt.rx !== 0 || tilt.ry !== 0) {
      setTilt({ rx: 0, ry: 0 });
    }
  };

  const handleIdChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFocusFlowId(sanitizeFocusFlowIdInput(e.target.value));
    if (errorMessage) onClearError();
  };

  const handleIdPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    setFocusFlowId(sanitizeFocusFlowIdInput(pasted));
    if (errorMessage) onClearError();
  };

  const handleIdKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === ' ') e.preventDefault();
  };

  const handleSubmitId = (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || !isIdValid) return;
    void onFocusFlowIdSubmit(focusFlowId);
  };

  const handleSubmitLegacy = (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || !legacyEmail.trim() || !legacyPassword) return;
    void onLegacyEmailSubmit(legacyEmail.trim(), legacyPassword);
  };

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, scale: 0.97, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.45, delay: 0.14, ease: 'easeOut' }}
      className="w-full max-w-[440px] mx-auto"
      style={{ perspective: 1100 }}
    >
      <section
        ref={cardRef}
        aria-label="Sign in to FocusFlow"
        onPointerMove={handleCardPointerMove}
        onPointerLeave={handleCardPointerLeave}
        style={
          reducedMotion || isTouchDevice
            ? undefined
            : {
                transform: `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`,
                transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
        }
        className="relative overflow-hidden rounded-3xl border border-white/12 bg-[#0B1020]/80 p-6 sm:p-8 shadow-[0_28px_90px_-24px_rgba(0,0,0,0.85),0_0_0_1px_rgba(139,92,246,0.12)] backdrop-blur-2xl"
      >
        {/* Subtle holographic top rim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[#C4B5FD]/50 to-transparent"
        />

        {/* Card Header */}
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 lg:hidden mb-1">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] shadow-[0_0_18px_rgba(139,92,246,0.5)]">
                <Sparkles className="h-3.5 w-3.5 text-white" aria-hidden="true" />
              </div>
              <span className="text-sm font-semibold text-[#F8FAFC]">FocusFlow</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#F8FAFC]">
              Welcome back
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[#94A3B8]">
              Sign in to enter your workspace and sync progress.
            </p>
          </div>
          <div
            aria-hidden="true"
            className="hidden sm:flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-[#C4B5FD]"
          >
            <ShieldCheck className="h-5 w-5" />
          </div>
        </div>

        {/* Accessible Error Banner */}
        {errorMessage && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            role="alert"
            aria-live="assertive"
            className="mb-5 flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </motion.div>
        )}

        {!showLegacyEmail ? (
          <>
            {/* Method A: Continue with Google */}
            <button
              type="button"
              onClick={() => void onGoogleSignIn()}
              disabled={isBusy}
              className="group relative flex w-full items-center justify-center gap-3 overflow-hidden rounded-2xl bg-[#F8FAFC] px-5 py-3.5 text-sm font-semibold text-[#080A12] shadow-[0_12px_30px_-10px_rgba(248,250,252,0.3)] transition duration-150 motion-reduce:transition-none hover:bg-white active:scale-[0.99] motion-reduce:active:scale-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1020] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isGoogleLoading ? (
                <Loader2
                  className="h-5 w-5 animate-spin motion-reduce:animate-none text-slate-700"
                  aria-hidden="true"
                />
              ) : (
                <GoogleMark className="h-5 w-5" />
              )}
              <span>
                {isGoogleLoading ? 'Signing in with Google...' : 'Continue with Google'}
              </span>
            </button>

            {/* Divider */}
            <div className="my-6 flex items-center gap-3" role="separator">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#94A3B8]/70">
                OR
              </span>
              <div className="h-px flex-1 bg-white/10" />
            </div>

            {/* Method B: Login with 6-character FocusFlow ID */}
            <form onSubmit={handleSubmitId} noValidate className="space-y-4">
              <div>
                <label
                  htmlFor="focusflow-id-input"
                  className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-300"
                >
                  <span className="flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-[#8B5CF6]" aria-hidden="true" />
                    Login with FocusFlow ID
                  </span>
                  <span className="font-mono text-[11px] font-normal text-[#94A3B8]">
                    {focusFlowId.length}/{FOCUSFLOW_ID_LENGTH}
                  </span>
                </label>

                <div
                  className={`rounded-2xl p-[1px] transition duration-200 ${
                    isIdFocused
                      ? 'bg-gradient-to-r from-[#8B5CF6]/70 via-[#3B82F6]/70 to-[#22D3EE]/70 shadow-[0_0_24px_-6px_rgba(139,92,246,0.45)]'
                      : 'bg-white/10'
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
                    placeholder="Enter your 6-character FocusFlow ID"
                    aria-describedby="focusflow-id-slots-hint"
                    className="w-full rounded-[15px] bg-[#080A12]/90 px-4 py-3.5 text-center font-mono text-base font-semibold tracking-[0.3em] text-[#F8FAFC] placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:tracking-normal placeholder:text-[#94A3B8]/65 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>

                {/* Visual 6-slot indicator */}
                <div
                  id="focusflow-id-slots-hint"
                  aria-hidden="true"
                  onClick={() => idInputRef.current?.focus()}
                  className="mt-2.5 grid grid-cols-6 gap-2 cursor-text"
                >
                  {Array.from({ length: FOCUSFLOW_ID_LENGTH }).map((_, idx) => {
                    const char = focusFlowId[idx] || '';
                    const isActiveSlot =
                      idx === focusFlowId.length && focusFlowId.length < FOCUSFLOW_ID_LENGTH;
                    return (
                      <div
                        key={idx}
                        className={`flex h-10 items-center justify-center rounded-xl border font-mono text-sm font-semibold transition duration-150 motion-reduce:transition-none ${
                          char
                            ? 'border-[#8B5CF6]/55 bg-[#8B5CF6]/15 text-[#F8FAFC] shadow-[0_0_14px_-4px_rgba(139,92,246,0.5)]'
                            : isActiveSlot && isIdFocused
                              ? 'border-[#22D3EE]/60 bg-[#080A12]/80 text-[#22D3EE]'
                              : isActiveSlot
                                ? 'border-white/25 bg-[#080A12]/70 text-slate-500'
                                : 'border-white/10 bg-[#080A12]/45 text-slate-600'
                        }`}
                      >
                        {char || '•'}
                      </div>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={!isIdValid || isBusy}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#8B5CF6] via-[#3B82F6] to-[#8B5CF6] bg-[length:200%_100%] px-5 py-3.5 text-sm font-semibold text-white shadow-[0_12px_32px_-10px_rgba(59,130,246,0.65)] transition duration-200 motion-reduce:transition-none hover:bg-right hover:brightness-110 active:scale-[0.99] motion-reduce:active:scale-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1020] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
              >
                {isIdLoading ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <span>Continue with ID</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            {/* Security & onboarding info */}
            <div className="mt-5 rounded-2xl border border-white/8 bg-white/[0.025] px-4 py-3 text-center text-xs leading-relaxed text-[#94A3B8]">
              New to FocusFlow? Create your account with Google and receive your personal FocusFlow ID.
            </div>
          </>
        ) : (
          /* Discreet Legacy Email/Password Sign-In View */
          <form onSubmit={handleSubmitLegacy} className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setShowLegacyEmail(false);
                  onClearError();
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] transition"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to sign in
              </button>
              <span className="text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]/70">
                Legacy Account
              </span>
            </div>

            <p className="text-xs leading-relaxed text-[#94A3B8]">
              Sign in with your existing email and password to access your account and receive your personal 6-character FocusFlow ID.
            </p>

            <div>
              <label
                htmlFor="legacy-email-input"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Email address
              </label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]"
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
                  className="w-full rounded-xl border border-white/12 bg-[#080A12]/85 py-3 pl-10 pr-4 text-sm text-[#F8FAFC] placeholder:text-[#94A3B8]/60 focus:border-[#8B5CF6]/70 focus:outline-none focus:ring-2 focus:ring-[#8B5CF6]/30"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="legacy-password-input"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Password
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]"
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
                  className="w-full rounded-xl border border-white/12 bg-[#080A12]/85 py-3 pl-10 pr-4 text-sm text-[#F8FAFC] placeholder:text-[#94A3B8]/60 focus:border-[#8B5CF6]/70 focus:outline-none focus:ring-2 focus:ring-[#8B5CF6]/30"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy || !legacyEmail.trim() || !legacyPassword}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#3B82F6] px-5 py-3 text-sm font-semibold text-white transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-50"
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
            </button>
          </form>
        )}
      </section>

      {/* Discreet footer links for legacy account migration & guest preview */}
      <footer className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-[#94A3B8]">
        {!showLegacyEmail && (
          <>
            <button
              type="button"
              onClick={() => {
                setShowLegacyEmail(true);
                onClearError();
              }}
              className="hover:text-[#F8FAFC] transition focus:outline-none focus-visible:underline"
            >
              Legacy email sign-in
            </button>
            <span aria-hidden="true" className="text-slate-700">
              ·
            </span>
          </>
        )}
        <button
          type="button"
          onClick={onEnterGuestMode}
          className="hover:text-[#F8FAFC] transition focus:outline-none focus-visible:underline"
        >
          Explore local preview
        </button>
      </footer>
    </motion.div>
  );
};
