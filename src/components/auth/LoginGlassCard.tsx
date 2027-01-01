import React, { useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
} from 'motion/react';
import { GoogleLoginButton } from './GoogleLoginButton.tsx';
import { FocusFlowIdLogin } from './FocusFlowIdLogin.tsx';
import { AUTH_DESIGN_TOKENS } from './authDesignTokens.ts';

interface LoginGlassCardProps {
  enable3D: boolean;
  reduceMotion: boolean;
  isLightMode: boolean;
  isBusy: boolean;
  isGoogleLoading: boolean;
  isIdLoading: boolean;
  isLegacyLoading: boolean;
  authSuccessMethod?: 'google' | 'id' | 'legacy' | null;
  focusFlowId: string;
  onFocusFlowIdChange: (val: string) => void;
  onGoogleSignIn: () => void;
  onFocusFlowIdSubmit: (e: React.FormEvent) => void;
  showLegacyEmail: boolean;
  onToggleLegacyEmail: (show: boolean) => void;
  legacyEmail: string;
  onLegacyEmailChange: (val: string) => void;
  legacyPassword: string;
  onLegacyPasswordChange: (val: string) => void;
  onLegacyEmailSubmit: (e: React.FormEvent) => void;
  onEnterGuestMode: () => void;
  errorMessage: string | null;
  successMessage: string | null;
}

export const LoginGlassCard: React.FC<LoginGlassCardProps> = ({
  enable3D,
  reduceMotion,
  isLightMode,
  isBusy,
  isGoogleLoading,
  isIdLoading,
  isLegacyLoading,
  authSuccessMethod = null,
  focusFlowId,
  onFocusFlowIdChange,
  onGoogleSignIn,
  onFocusFlowIdSubmit,
  showLegacyEmail,
  onToggleLegacyEmail,
  legacyEmail,
  onLegacyEmailChange,
  legacyPassword,
  onLegacyPasswordChange,
  onLegacyEmailSubmit,
  onEnterGuestMode,
  errorMessage,
  successMessage,
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);

  const rawCardX = useMotionValue(0);
  const rawCardY = useMotionValue(0);
  const smoothCardX = useSpring(rawCardX, { stiffness: 175, damping: 24, mass: 0.5 });
  const smoothCardY = useSpring(rawCardY, { stiffness: 175, damping: 24, mass: 0.5 });
  const rotateX = useTransform(smoothCardY, [-0.5, 0.5], enable3D ? [3.5, -3.5] : [0, 0]);
  const rotateY = useTransform(smoothCardX, [-0.5, 0.5], enable3D ? [-4, 4] : [0, 0]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enable3D || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    rawCardX.set(Math.max(-0.5, Math.min(0.5, relX - 0.5)));
    rawCardY.set(Math.max(-0.5, Math.min(0.5, relY - 0.5)));
    cardRef.current.style.setProperty('--login-spot-x', `${Math.round(relX * 100)}%`);
    cardRef.current.style.setProperty('--login-spot-y', `${Math.round(relY * 100)}%`);
  };

  const handlePointerLeave = () => {
    if (!enable3D) return;
    rawCardX.set(0);
    rawCardY.set(0);
  };

  return (
    <div className="w-full max-w-[444px] mx-auto" style={{ perspective: '1200px' }}>
      <motion.div
        ref={cardRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: 18, rotateX: 4 }}
        animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
        transition={{
          duration: AUTH_DESIGN_TOKENS.motion.cardDuration,
          delay: 0.1,
          ease: AUTH_DESIGN_TOKENS.motion.easeLuxury,
        }}
        style={
          enable3D
            ? {
                rotateX,
                rotateY,
                transformStyle: 'preserve-3d',
              }
            : undefined
        }
        className={`group relative ${AUTH_DESIGN_TOKENS.spacing.cardRadius} p-[1px] transition-shadow duration-300 will-change-transform ${
          authSuccessMethod
            ? AUTH_DESIGN_TOKENS.borders.successFrame
            : isLightMode
              ? AUTH_DESIGN_TOKENS.borders.lightFrame
              : AUTH_DESIGN_TOKENS.borders.darkFrame
        }`}
      >
        {/* Subtle Metallic Edge Bloom on Hover */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[1px] -z-10 rounded-[26px] bg-gradient-to-r from-slate-200/18 via-[#38BDF8]/22 to-[#2563EB]/18 opacity-0 blur-md transition-opacity duration-300 group-hover:opacity-100"
        />

        <section
          aria-label="FocusFlow Identity Portal Sign In"
          className={`relative overflow-hidden ${AUTH_DESIGN_TOKENS.spacing.innerCardRadius} p-6 sm:p-8 transition-colors duration-300 ${
            isLightMode ? AUTH_DESIGN_TOKENS.surfaces.lightCard : AUTH_DESIGN_TOKENS.surfaces.darkCard
          }`}
        >
          {/* Restrained Cursor Spotlight (desktop fine-pointer only) */}
          {enable3D && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
              style={{
                background: isLightMode
                  ? 'radial-gradient(320px circle at var(--login-spot-x, 50%) var(--login-spot-y, 0%), rgba(37, 99, 235, 0.06), transparent 70%)'
                  : 'radial-gradient(320px circle at var(--login-spot-x, 50%) var(--login-spot-y, 0%), rgba(56, 189, 248, 0.1), rgba(37, 99, 235, 0.05) 45%, transparent 72%)',
              }}
            />
          )}

          {/* Top Hairline Metallic Specular Highlight */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent ${
              isLightMode ? 'via-sky-400/55' : 'via-slate-200/45'
            } to-transparent`}
          />

          <div className="relative z-10">
            {/* Portal Card Header */}
            <div className="mb-6">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] ${
                    isLightMode
                      ? 'border-slate-200 bg-slate-100/90 text-slate-700'
                      : 'border-slate-300/15 bg-slate-200/[0.05] text-slate-300'
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8]" />
                  Identity Portal
                </span>
                <span
                  className={`font-mono text-[10px] uppercase tracking-[0.16em] ${
                    isLightMode ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  Encrypted Auth
                </span>
              </div>
              <h2
                className={`${AUTH_DESIGN_TOKENS.typography.cardHeading} ${
                  isLightMode ? 'text-slate-950' : 'text-[#F8FAFC]'
                }`}
              >
                Access your workspace
              </h2>
              <p
                className={`mt-1.5 text-sm leading-relaxed ${
                  isLightMode ? 'text-slate-600' : 'text-slate-400'
                }`}
              >
                Authenticate with Google or enter your 6-character FocusFlow ID.
              </p>
            </div>

            {/* Animated Error & Success Banners */}
            <AnimatePresence mode="popLayout">
              {errorMessage && (
                <motion.div
                  key="auth-error"
                  role="alert"
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
                  animate={
                    reduceMotion
                      ? { opacity: 1 }
                      : { opacity: 1, y: 0, scale: 1, x: [0, -3, 3, -2, 0] }
                  }
                  exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  transition={{ duration: 0.28, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
                  className={`mb-5 flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm ${
                    isLightMode
                      ? 'border-rose-300 bg-rose-50 text-rose-800'
                      : 'border-rose-400/35 bg-rose-500/12 text-rose-100 shadow-[0_8px_24px_-12px_rgba(244,63,94,0.38)]'
                  }`}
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
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.24 }}
                  className={`mb-5 flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm ${
                    isLightMode
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-emerald-400/35 bg-emerald-500/12 text-emerald-100'
                  }`}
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
                  key="primary-login-methods"
                  initial={reduceMotion ? false : { opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 8 }}
                  transition={{ duration: 0.2, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
                >
                  {/* Method A: Continue with Google */}
                  <GoogleLoginButton
                    onClick={onGoogleSignIn}
                    isLoading={isGoogleLoading}
                    isSuccess={authSuccessMethod === 'google'}
                    disabled={isBusy || Boolean(authSuccessMethod)}
                    reduceMotion={reduceMotion}
                    isLightMode={isLightMode}
                  />

                  {/* Hairline Metallic Divider */}
                  <div className="my-5 flex items-center gap-3" role="separator">
                    <div
                      className={`h-px flex-1 ${
                        isLightMode
                          ? 'bg-gradient-to-r from-transparent via-slate-300 to-slate-200'
                          : 'bg-gradient-to-r from-transparent via-slate-300/18 to-slate-300/10'
                      }`}
                    />
                    <span
                      className={`font-mono text-[10px] font-semibold uppercase tracking-[0.22em] ${
                        isLightMode ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      OR
                    </span>
                    <div
                      className={`h-px flex-1 ${
                        isLightMode
                          ? 'bg-gradient-to-l from-transparent via-slate-300 to-slate-200'
                          : 'bg-gradient-to-l from-transparent via-slate-300/18 to-slate-300/10'
                      }`}
                    />
                  </div>

                  {/* Method B: Login with FocusFlow ID */}
                  <FocusFlowIdLogin
                    value={focusFlowId}
                    onChange={onFocusFlowIdChange}
                    onSubmit={onFocusFlowIdSubmit}
                    isLoading={isIdLoading}
                    isSuccess={authSuccessMethod === 'id'}
                    disabled={isBusy || Boolean(authSuccessMethod)}
                    hasError={Boolean(errorMessage)}
                    reduceMotion={reduceMotion}
                    isLightMode={isLightMode}
                  />

                  {/* Security & Provisioning Assurance */}
                  <div
                    className={`mt-5 flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-xs leading-relaxed ${
                      isLightMode
                        ? 'border-slate-200 bg-slate-50/90 text-slate-600'
                        : 'border-slate-300/[0.08] bg-slate-200/[0.03] text-slate-400'
                    }`}
                  >
                    <ShieldCheck
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        isLightMode ? 'text-[#2563EB]' : 'text-[#38BDF8]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      First time here? Sign in once with Google to provision your permanent 6-character FocusFlow ID. Sessions are secured by Firebase Auth.
                    </span>
                  </div>
                </motion.div>
              ) : (
                /* Discreet Legacy Email Compatibility View */
                <motion.form
                  key="legacy-email-form"
                  onSubmit={onLegacyEmailSubmit}
                  initial={reduceMotion ? false : { opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -10 }}
                  transition={{ duration: 0.2, ease: AUTH_DESIGN_TOKENS.motion.easeLuxury }}
                  className="space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => onToggleLegacyEmail(false)}
                      className={`inline-flex items-center gap-1 text-xs font-medium transition-colors focus:outline-none focus-visible:underline cursor-pointer ${
                        isLightMode
                          ? 'text-slate-600 hover:text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Back to Identity Portal
                    </button>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                        isLightMode
                          ? 'border-blue-200 bg-blue-50 text-blue-700'
                          : 'border-[#38BDF8]/25 bg-[#2563EB]/15 text-[#93C5FD]'
                      }`}
                    >
                      Legacy Account
                    </span>
                  </div>

                  <p
                    className={`text-xs leading-relaxed ${
                      isLightMode ? 'text-slate-600' : 'text-slate-400'
                    }`}
                  >
                    Sign in with your existing email and password to access your account and receive your permanent 6-character FocusFlow ID.
                  </p>

                  <div>
                    <label
                      htmlFor="legacy-email-input"
                      className={`mb-1.5 block text-xs font-medium ${
                        isLightMode ? 'text-slate-700' : 'text-slate-200'
                      }`}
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
                        onChange={(e) => onLegacyEmailChange(e.target.value)}
                        disabled={isBusy}
                        placeholder="you@example.com"
                        className={`w-full rounded-xl border py-3 pl-10 pr-4 text-sm transition focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/30 ${
                          isLightMode
                            ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB]'
                            : 'border-slate-300/14 bg-[#070B13] text-white placeholder:text-slate-500 focus:border-[#38BDF8]/70'
                        }`}
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="legacy-password-input"
                      className={`mb-1.5 block text-xs font-medium ${
                        isLightMode ? 'text-slate-700' : 'text-slate-200'
                      }`}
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
                        onChange={(e) => onLegacyPasswordChange(e.target.value)}
                        disabled={isBusy}
                        placeholder="Enter your password"
                        className={`w-full rounded-xl border py-3 pl-10 pr-4 text-sm transition focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/30 ${
                          isLightMode
                            ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB]'
                            : 'border-slate-300/14 bg-[#070B13] text-white placeholder:text-slate-500 focus:border-[#38BDF8]/70'
                        }`}
                      />
                    </div>
                  </div>

                  <motion.button
                    type="submit"
                    disabled={isBusy || !legacyEmail.trim() || !legacyPassword}
                    aria-busy={isLegacyLoading}
                    whileHover={
                      isBusy || !legacyEmail.trim() || !legacyPassword || reduceMotion
                        ? undefined
                        : { y: -1, scale: 1.006 }
                    }
                    whileTap={
                      isBusy || !legacyEmail.trim() || !legacyPassword || reduceMotion
                        ? undefined
                        : { scale: 0.985 }
                    }
                    className="flex w-full min-h-[50px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#1D4ED8] via-[#2563EB] to-[#0EA5E9] px-5 py-3.5 text-sm font-semibold text-white shadow-[0_12px_30px_-10px_rgba(37,99,235,0.65)] transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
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

      {/* Discreet Secondary Actions: Legacy Email & Guest Mode */}
      <footer
        className={`mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs ${
          isLightMode ? 'text-slate-500' : 'text-slate-400'
        }`}
      >
        {!showLegacyEmail && (
          <>
            <button
              type="button"
              onClick={() => onToggleLegacyEmail(true)}
              className={`min-h-[40px] px-1.5 transition-colors focus:outline-none focus-visible:underline cursor-pointer ${
                isLightMode ? 'hover:text-[#2563EB]' : 'hover:text-[#67E8F9]'
              }`}
            >
              Legacy email sign-in
            </button>
            <span aria-hidden="true" className="opacity-35">
              ·
            </span>
          </>
        )}
        <button
          type="button"
          onClick={onEnterGuestMode}
          className={`min-h-[40px] px-1.5 transition-colors focus:outline-none focus-visible:underline cursor-pointer ${
            isLightMode ? 'hover:text-[#2563EB]' : 'hover:text-[#67E8F9]'
          }`}
        >
          Explore Guest Mode
        </button>
      </footer>
    </div>
  );
};
