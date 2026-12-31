import React from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface FocusFlowLoaderProps {
  message?: string;
  subMessage?: string;
  fullscreen?: boolean;
}

/**
 * Reusable Signature FocusFlow Loading Identity:
 * Animated neural crystal emblem, sleek progress shimmer, accessible status role,
 * and reduced-motion fallback.
 */
export const FocusFlowLoader: React.FC<FocusFlowLoaderProps> = ({
  message = 'FocusFlow',
  subMessage = 'Restoring your workspace...',
  fullscreen = true,
}) => {
  const reduceMotion = useReducedMotion() ?? false;

  const content = (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center gap-4 text-center"
    >
      <motion.div
        initial={reduceMotion ? false : { scale: 0.92, opacity: 0.8 }}
        animate={reduceMotion ? { opacity: 1 } : { scale: [0.96, 1.04, 0.96], opacity: 1 }}
        transition={
          reduceMotion
            ? { duration: 0.2 }
            : { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
        }
        className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] shadow-[0_0_36px_-6px_rgba(139,92,246,0.7)] ring-1 ring-white/25"
      >
        <svg viewBox="0 0 24 24" className="h-6 w-6 text-white" fill="none" aria-hidden="true">
          <path
            d="M12 2.5L19 8.5L16.5 19.5L12 21.5L7.5 19.5L5 8.5L12 2.5Z"
            stroke="currentColor"
            strokeWidth="1.6"
            fill="rgba(255,255,255,0.2)"
          />
          <path d="M12 2.5V21.5M5 8.5H19" stroke="currentColor" strokeWidth="1.2" opacity="0.7" />
        </svg>
      </motion.div>

      <div className="space-y-1">
        <div className="text-base font-semibold tracking-tight text-[#F8FAFC]">
          {message}
        </div>
        <div className="text-xs text-[#94A3B8]">{subMessage}</div>
      </div>

      <div className="h-1 w-40 overflow-hidden rounded-full bg-white/10">
        {reduceMotion ? (
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#22D3EE]" />
        ) : (
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: '200%' }}
            transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
            className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE]"
          />
        )}
      </div>
    </div>
  );

  if (!fullscreen) return content;

  return (
    <div className="min-h-screen bg-[#080A12] text-[#F8FAFC] grid place-items-center px-4">
      {content}
    </div>
  );
};
