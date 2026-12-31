import React, { useState, useRef } from 'react';
import {
  Sparkles,
  ArrowRight,
  KeyRound,
  AlertCircle,
  Loader2,
  Check,
  Copy,
  ShieldCheck,
  Mail,
  Lock,
  ChevronLeft,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';

const FOCUSFLOW_ID_LENGTH = 6;

function sanitizeFocusFlowIdInput(raw: string): string {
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

export const FocusFlowLoginPage: React.FC = () => {
  const {
    signInWithGoogle,
    signInWithFocusFlowId,
    signInWithEmail,
    enterGuestMode,
  } = useApp();

  const [focusFlowId, setFocusFlowId] = useState('');
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isIdLoading, setIsIdLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Discreet legacy email/password migration view so existing legacy accounts are never locked out
  const [showLegacyEmail, setShowLegacyEmail] = useState(false);
  const [legacyEmail, setLegacyEmail] = useState('');
  const [legacyPassword, setLegacyPassword] = useState('');
  const [isLegacyLoading, setIsLegacyLoading] = useState(false);

  const idInputRef = useRef<HTMLInputElement | null>(null);
  const isBusy = isGoogleLoading || isIdLoading || isLegacyLoading;
  const isIdValid = focusFlowId.length === FOCUSFLOW_ID_LENGTH;

  const handleGoogleSignIn = async () => {
    if (isBusy) return;
    setErrorMessage(null);
    setIsGoogleLoading(true);
    try {
      await signInWithGoogle();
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
    if (isBusy || !isIdValid) return;
    setErrorMessage(null);
    setIsIdLoading(true);
    try {
      await signInWithFocusFlowId(focusFlowId);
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
    setIsLegacyLoading(true);
    try {
      await signInWithEmail(legacyEmail.trim(), legacyPassword);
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
    <div className="relative min-h-screen w-full overflow-hidden bg-[#060913] text-slate-100 flex flex-col items-center justify-center px-4 py-10 sm:px-6">
      {/* Restrained ambient backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 h-[420px] w-[720px] rounded-full bg-indigo-600/15 blur-[120px]" />
        <div className="absolute -bottom-48 right-1/4 h-[360px] w-[520px] rounded-full bg-violet-500/10 blur-[120px]" />
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.6) 1px, transparent 0)',
            backgroundSize: '28px 28px',
          }}
        />
      </div>

      <main className="relative z-10 w-full max-w-[440px]">
        {/* Brand Header */}
        <header className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-sky-500 shadow-[0_0_40px_-8px_rgba(99,102,241,0.65)] ring-1 ring-white/20">
            <Sparkles className="h-6 w-6 text-white" aria-hidden="true" />
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">
            FocusFlow
          </h1>
          <p className="mt-1.5 text-sm font-medium text-slate-400">
            Your Personal Productivity Universe
          </p>
        </header>

        {/* Glass Auth Card */}
        <section
          aria-label="Sign in to FocusFlow"
          className="rounded-3xl border border-white/10 bg-slate-900/70 p-6 sm:p-8 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.75)] backdrop-blur-xl"
        >
          {errorMessage && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}

          {!showLegacyEmail ? (
            <>
              {/* Primary Method 1: Continue with Google */}
              <div>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={isBusy}
                  className="group relative flex w-full items-center justify-center gap-3 rounded-2xl bg-white px-5 py-3.5 text-sm font-semibold text-slate-900 shadow-sm transition duration-150 motion-reduce:transition-none hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 disabled:cursor-not-allowed disabled:opacity-60"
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
              </div>

              {/* Divider */}
              <div className="my-6 flex items-center gap-3" role="separator">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                  OR
                </span>
                <div className="h-px flex-1 bg-white/10" />
              </div>

              {/* Primary Method 2: Login with FocusFlow ID */}
              <form onSubmit={handleFocusFlowIdSubmit} noValidate className="space-y-4">
                <div>
                  <label
                    htmlFor="focusflow-id-input"
                    className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-300"
                  >
                    <span className="flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
                      Login with FocusFlow ID
                    </span>
                    <span className="font-mono text-[11px] font-normal text-slate-500">
                      {focusFlowId.length}/{FOCUSFLOW_ID_LENGTH}
                    </span>
                  </label>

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
                    disabled={isBusy}
                    placeholder="Enter your 6-character FocusFlow ID"
                    aria-describedby="focusflow-id-slots-hint"
                    className="w-full rounded-2xl border border-white/10 bg-slate-950/75 px-4 py-3.5 text-center font-mono text-base font-semibold tracking-[0.3em] text-white placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-500 transition duration-150 motion-reduce:transition-none focus:border-indigo-400/70 focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-60"
                  />

                  {/* Visual 6-character slot indicator */}
                  <div
                    id="focusflow-id-slots-hint"
                    aria-hidden="true"
                    onClick={() => idInputRef.current?.focus()}
                    className="mt-2.5 grid grid-cols-6 gap-2 cursor-text"
                  >
                    {Array.from({ length: FOCUSFLOW_ID_LENGTH }).map((_, idx) => {
                      const char = focusFlowId[idx] || '';
                      const isActiveSlot = idx === focusFlowId.length && focusFlowId.length < FOCUSFLOW_ID_LENGTH;
                      return (
                        <div
                          key={idx}
                          className={`flex h-10 items-center justify-center rounded-xl border font-mono text-sm font-semibold transition duration-150 motion-reduce:transition-none ${
                            char
                              ? 'border-indigo-400/50 bg-indigo-500/10 text-indigo-100'
                              : isActiveSlot
                                ? 'border-white/25 bg-slate-950/70 text-slate-600'
                                : 'border-white/10 bg-slate-950/40 text-slate-700'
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
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-500 via-violet-500 to-indigo-500 px-5 py-3.5 text-sm font-semibold text-white shadow-[0_10px_30px_-10px_rgba(99,102,241,0.65)] transition duration-150 motion-reduce:transition-none hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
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

              {/* Explanatory note */}
              <p className="mt-6 rounded-2xl border border-white/5 bg-white/[0.02] px-4 py-3 text-center text-xs leading-relaxed text-slate-400">
                New to FocusFlow? Create your account with Google and receive your personal FocusFlow ID.
              </p>
            </>
          ) : (
            /* Discreet Legacy Email/Password Sign-In View */
            <form onSubmit={handleLegacyEmailSubmit} className="space-y-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setShowLegacyEmail(false);
                    setErrorMessage(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white transition"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back to sign in
                </button>
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  Legacy Account
                </span>
              </div>

              <p className="text-xs leading-relaxed text-slate-400">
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
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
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
                    className="w-full rounded-xl border border-white/10 bg-slate-950/75 py-3 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-indigo-400/70 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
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
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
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
                    className="w-full rounded-xl border border-white/10 bg-slate-950/75 py-3 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-indigo-400/70 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isBusy || !legacyEmail.trim() || !legacyPassword}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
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

        {/* Discreet footer links for legacy account migration & local preview */}
        <footer className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-slate-500">
          {!showLegacyEmail && (
            <button
              type="button"
              onClick={() => {
                setShowLegacyEmail(true);
                setErrorMessage(null);
              }}
              className="hover:text-slate-300 transition focus:outline-none focus-visible:underline"
            >
              Legacy email sign-in
            </button>
          )}
          <span aria-hidden="true" className="text-slate-700">
            ·
          </span>
          <button
            type="button"
            onClick={enterGuestMode}
            className="hover:text-slate-300 transition focus:outline-none focus-visible:underline"
          >
            Explore local preview
          </button>
        </footer>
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
    <div className="relative min-h-screen w-full overflow-hidden bg-[#060913] text-slate-100 flex flex-col items-center justify-center px-4 py-10 sm:px-6">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 h-[420px] w-[720px] rounded-full bg-emerald-500/12 blur-[120px]" />
        <div className="absolute -bottom-48 left-1/4 h-[360px] w-[520px] rounded-full bg-indigo-500/12 blur-[120px]" />
      </div>

      <main className="relative z-10 w-full max-w-[460px]">
        <section
          aria-labelledby="focusflow-id-ready-heading"
          className="rounded-3xl border border-white/10 bg-slate-900/75 p-6 sm:p-8 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.75)] backdrop-blur-xl text-center"
        >
          <div className="mx-auto mb-5 flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-500 shadow-[0_0_36px_-8px_rgba(16,185,129,0.6)] ring-1 ring-white/20">
            <ShieldCheck className="h-6 w-6 text-white" aria-hidden="true" />
          </div>

          <h1
            id="focusflow-id-ready-heading"
            className="text-2xl font-semibold tracking-tight text-white"
          >
            Your FocusFlow ID is Ready!
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Use this personal 6-character ID anytime to sign straight back into your account without a password.
          </p>

          {/* Prominent ID Display */}
          <div className="mt-6 rounded-2xl border border-indigo-400/30 bg-slate-950/80 p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-indigo-300">
              Personal FocusFlow ID
            </p>
            <div
              className="mt-3 flex items-center justify-center gap-2"
              aria-label={`Your FocusFlow ID is ${focusFlowId.split('').join(' ')}`}
            >
              {focusFlowId.split('').map((char, idx) => (
                <span
                  key={idx}
                  className="flex h-12 w-10 sm:h-13 sm:w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] font-mono text-xl font-bold text-white"
                >
                  {char}
                </span>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-slate-100 transition hover:bg-white/[0.12] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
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
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-500 via-violet-500 to-indigo-500 px-5 py-3.5 text-sm font-semibold text-white shadow-[0_10px_30px_-10px_rgba(99,102,241,0.65)] transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
          >
            <span>Continue to FocusFlow</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </section>
      </main>
    </div>
  );
};
