import React, { useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  Loader2,
  Lock,
  Mail,
  Shield,
  Sparkles,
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
  const smoothCardX = useSpring(rawCardX, { stiffness: 180, damping: 24, mass: 0.5 });
  const smoothCardY = useSpring(rawCardY, { stiffness: 180, damping: 24, mass: 0.5 });
  const rotateX = useTransform(smoothCardY, [-0.5, 0.5], enable3D ? [4.5, -4.5] : [0, 0]);
  const rotateY = useTransform(smoothCardX, [-0.5, 0.5], enable3D ? [-5, 5] : [0, 0]);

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
    <div className="w-full max-w-[440px] mx-auto" style={{ perspective: '1200px' }}>
      <motion.div
        ref={cardRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        initial={
          reduceMotion ? false : { opacity: 0, scale: 0.95, y: 20, rotateX: 6 }
        }
        animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
        transition={{ duration: 0.6, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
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
        {/* Soft Holographic Outer Hover Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[1px] -z-10 rounded-[28px] bg-gradient-to-r from-[#8B5CF6]/28 via-[#3B82F6]/22 to-[#22D3EE]/28 opacity-0 blur-md transition-opacity duration-300 group-hover:opacity-100"
        />

        <section
          aria-label="Sign in to FocusFlow"
          className={`relative overflow-hidden rounded-[27px] p-6 sm:p-8 backdrop-blur-2xl transition-colors duration-300 ${
            isLightMode
              ? 'bg-white/82 text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.95)]'
              : 'bg-[#0B1020]/80 text-[#F8FAFC] shadow-[inset_0_1px_0_rgba(255,255,255,0.11)]'
          }`}
        >
          {/* Restrained Cursor Spotlight (desktop fine-pointer only) */}
          {enable3D && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
              style={{
                background: isLightMode
                  ? 'radial-gradient(340px circle at var(--login-spot-x, 50%) var(--login-spot-y, 0%), rgba(139, 92, 246, 0.08), transparent 70%)'
                  : 'radial-gradient(340px circle at var(--login-spot-x, 50%) var(--login-spot-y, 0%), rgba(139, 92, 246, 0.14), rgba(34, 211, 238, 0.05) 45%, transparent 72%)',
              }}
            />
          )}

          {/* Top Hairline Specular Highlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#22D3EE]/60 to-transparent"
          />

          <div className="relative z-10">
            {/* Card Header */}
            <div className="mb-6">
              <div className="flex items-center gap-2.5 mb-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] shadow-[0_0_24px_-6px_rgba(139,92,246,0.7)] ring-1 ring-white/25">
                  <Sparkles className="h-4 w-4 text-white" aria-hidden="true" />
                </div>
                <span
                  className={`text-xs font-semibold uppercase tracking-[0.2em] ${
                    isLightMode ? 'text-indigo-600' : 'text-[#C4B5FD]'
                  }`}
                >
                  FocusFlow Access
                </span>
              </div>
              <h2
                className={`text-2xl font-semibold tracking-tight ${
                  isLightMode ? 'text-slate-900' : 'text-[#F8FAFC]'
                }`}
              >
                Welcome back
              </h2>
              <p
                className={`mt-1 text-sm ${
                  isLightMode ? 'text-slate-600' : 'text-[#94A3B8]'
                }`}
              >
                Sign in with Google or your 6-character FocusFlow ID to sync your workspace.
              </p>
            </div>

            {/* Animated Error & Success Banners */}
            <AnimatePresence mode="popLayout">
              {errorMessage && (
                <motion.div
                  key="auth-error"
                  role="alert"
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
                  animate={
                    reduceMotion
                      ? { opacity: 1 }
                      : { opacity: 1, y: 0, scale: 1, x: [0, -4, 4, -2, 0] }
                  }
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                  className={`mb-5 flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm ${
                    isLightMode
                      ? 'border-rose-300 bg-rose-50 text-rose-800'
                      : 'border-rose-400/35 bg-rose-500/12 text-rose-100 shadow-[0_8px_24px_-12px_rgba(244,63,94,0.45)]'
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
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25 }}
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
                  initial={reduceMotion ? false : { opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 10 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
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

                  {/* Visual Divider */}
                  <div className="my-5 flex items-center gap-3" role="separator">
                    <div
                      className={`h-px flex-1 ${
                        isLightMode
                          ? 'bg-gradient-to-r from-transparent via-slate-300 to-slate-200'
                          : 'bg-gradient-to-r from-transparent via-white/15 to-white/10'
                      }`}
                    />
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-[0.22em] ${
                        isLightMode ? 'text-slate-400' : 'text-[#94A3B8]/80'
                      }`}
                    >
                      OR
                    </span>
                    <div
                      className={`h-px flex-1 ${
                        isLightMode
                          ? 'bg-gradient-to-l from-transparent via-slate-300 to-slate-200'
                          : 'bg-gradient-to-l from-transparent via-white/15 to-white/10'
                      }`}
                    />
                  </div>

                  {/* Method B: Continue with FocusFlow ID */}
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

                  {/* Privacy & Security Assurance */}
                  <div
                    className={`mt-5 flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-xs leading-relaxed ${
                      isLightMode
                        ? 'border-indigo-100 bg-indigo-50/60 text-slate-600'
                        : 'border-white/[0.07] bg-white/[0.03] text-[#94A3B8]'
                    }`}
                  >
                    <Shield
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        isLightMode ? 'text-indigo-500' : 'text-[#22D3EE]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      New here? Sign in once with Google to receive your permanent 6-character FocusFlow ID. Sessions are secured by Firebase Auth.
                    </span>
                  </div>
                </motion.div>
              ) : (
                /* Discreet Legacy Email Compatibility View */
                <motion.form
                  key="legacy-email-form"
                  onSubmit={onLegacyEmailSubmit}
                  initial={reduceMotion ? false : { opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -12 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => onToggleLegacyEmail(false)}
                      className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                        isLightMode
                          ? 'text-slate-600 hover:text-slate-900'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Back to sign in
                    </button>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                        isLightMode
                          ? 'border-violet-200 bg-violet-50 text-violet-700'
                          : 'border-[#C4B5FD]/25 bg-[#8B5CF6]/12 text-[#C4B5FD]'
                      }`}
                    >
                      Legacy Account
                    </span>
                  </div>

                  <p
                    className={`text-xs leading-relaxed ${
                      isLightMode ? 'text-slate-600' : 'text-[#94A3B8]'
                    }`}
                  >
                    Sign in with your existing email and password to access your account and receive your personal 6-character FocusFlow ID.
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
                        className={`w-full rounded-xl border py-3 pl-10 pr-4 text-sm transition focus:outline-none focus:ring-2 focus:ring-[#22D3EE]/30 ${
                          isLightMode
                            ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:border-indigo-500'
                            : 'border-white/12 bg-[#080A12]/85 text-white placeholder:text-slate-500 focus:border-[#22D3EE]/70'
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
                        className={`w-full rounded-xl border py-3 pl-10 pr-4 text-sm transition focus:outline-none focus:ring-2 focus:ring-[#22D3EE]/30 ${
                          isLightMode
                            ? 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:border-indigo-500'
                            : 'border-white/12 bg-[#080A12]/85 text-white placeholder:text-slate-500 focus:border-[#22D3EE]/70'
                        }`}
                      />
                    </div>
                  </div>

                  <motion.button
                    type="submit"
                    disabled={isBusy || !legacyEmail.trim() || !legacyPassword}
                    whileHover={
                      isBusy || !legacyEmail.trim() || !legacyPassword || reduceMotion
                        ? undefined
                        : { y: -1, scale: 1.008 }
                    }
                    whileTap={
                      isBusy || !legacyEmail.trim() || !legacyPassword || reduceMotion
                        ? undefined
                        : { scale: 0.985 }
                    }
                    className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] px-5 py-3.5 text-sm font-semibold text-white shadow-[0_12px_30px_-10px_rgba(59,130,246,0.65)] transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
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
          isLightMode ? 'text-slate-500' : 'text-[#94A3B8]/85'
        }`}
      >
        {!showLegacyEmail && (
          <>
            <button
              type="button"
              onClick={() => onToggleLegacyEmail(true)}
              className={`min-h-[36px] px-1 transition-colors focus:outline-none focus-visible:underline cursor-pointer ${
                isLightMode ? 'hover:text-indigo-600' : 'hover:text-[#22D3EE]'
              }`}
            >
              Legacy email sign-in
            </button>
            <span aria-hidden="true" className="opacity-40">
              ·
            </span>
          </>
        )}
        <button
          type="button"
          onClick={onEnterGuestMode}
          className={`min-h-[36px] px-1 transition-colors focus:outline-none focus-visible:underline cursor-pointer ${
            isLightMode ? 'hover:text-indigo-600' : 'hover:text-[#22D3EE]'
          }`}
        >
          Explore Guest Mode
        </button>
      </footer>
    </div>
  );
};
