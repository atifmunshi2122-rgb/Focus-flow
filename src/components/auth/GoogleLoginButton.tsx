import React, { useRef } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { motion, useMotionValue, useSpring } from 'motion/react';

interface GoogleLoginButtonProps {
  onClick: () => void;
  isLoading: boolean;
  isSuccess?: boolean;
  disabled: boolean;
  reduceMotion: boolean;
  isLightMode?: boolean;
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

export const GoogleLoginButton: React.FC<GoogleLoginButtonProps> = ({
  onClick,
  isLoading,
  isSuccess = false,
  disabled,
  reduceMotion,
  isLightMode = false,
}) => {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const magX = useMotionValue(0);
  const magY = useMotionValue(0);
  const springX = useSpring(magX, { stiffness: 320, damping: 24 });
  const springY = useSpring(magY, { stiffness: 320, damping: 24 });

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (reduceMotion || disabled || e.pointerType === 'touch' || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const dx = ((e.clientX - rect.left) / rect.width - 0.5) * 6;
    const dy = ((e.clientY - rect.top) / rect.height - 0.5) * 4;
    magX.set(dx);
    magY.set(dy);
  };

  const handlePointerLeave = () => {
    magX.set(0);
    magY.set(0);
  };

  return (
    <motion.button
      ref={btnRef}
      type="button"
      onClick={onClick}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      disabled={disabled}
      aria-busy={isLoading}
      style={reduceMotion ? undefined : { x: springX, y: springY }}
      whileHover={disabled || reduceMotion ? undefined : { scale: 1.006 }}
      whileTap={disabled || reduceMotion ? undefined : { scale: 0.985 }}
      transition={{ type: 'spring', stiffness: 420, damping: 28 }}
      className={`group/google relative flex w-full min-h-[50px] items-center justify-center gap-3 overflow-hidden rounded-2xl px-5 py-3.5 text-sm font-semibold tracking-[-0.01em] transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer ${
        isSuccess
          ? 'bg-emerald-500 text-white shadow-[0_12px_30px_-10px_rgba(16,185,129,0.55)] focus-visible:ring-offset-[#0A0F1A]'
          : isLightMode
            ? 'border border-slate-300/90 bg-slate-900 text-white hover:bg-slate-800 shadow-[0_12px_28px_-12px_rgba(15,23,42,0.42)] focus-visible:ring-offset-white'
            : 'border border-white/60 bg-gradient-to-b from-[#FFFFFF] to-[#EDF2F7] text-slate-950 hover:from-[#FFFFFF] hover:to-[#F8FAFC] shadow-[0_14px_34px_-14px_rgba(226,232,240,0.34),inset_0_1px_0_rgba(255,255,255,0.95)] focus-visible:ring-offset-[#0A0F1A]'
      }`}
    >
      {/* Subtle Metallic Sweep on Hover */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-sky-300/25 to-transparent transition-transform duration-700 group-hover/google:translate-x-full motion-reduce:transition-none"
      />
      {isSuccess ? (
        <Check className="relative z-10 h-5 w-5 shrink-0 text-white" aria-hidden="true" />
      ) : isLoading ? (
        <Loader2
          className={`relative z-10 h-5 w-5 animate-spin motion-reduce:animate-none ${
            isLightMode ? 'text-[#38BDF8]' : 'text-[#2563EB]'
          }`}
          aria-hidden="true"
        />
      ) : (
        <GoogleMark className="relative z-10 h-5 w-5 shrink-0" />
      )}
      <span className="relative z-10">
        {isSuccess
          ? 'Signed in with Google'
          : isLoading
            ? 'Connecting to Google...'
            : 'Continue with Google'}
      </span>
    </motion.button>
  );
};
