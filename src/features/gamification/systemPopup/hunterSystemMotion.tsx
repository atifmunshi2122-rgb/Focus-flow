import React, { useEffect, useRef, useState } from 'react';
import { animate, motion, type Transition } from 'motion/react';
import { HUNTER_MOTION_TOKENS } from './hunterMotionEffectsModel.ts';

export { HUNTER_MOTION_TOKENS } from './hunterMotionEffectsModel.ts';

/**
 * Calibrated Hunter System Motion Tokens
 * Follows the exact timing architecture:
 * - Backdrop reveal: 420ms (350–500ms)
 * - Main frame materialization: 640ms (550–750ms)
 * - Title reveal: 480ms (400–600ms)
 * - Stat card stagger: 90ms (70–110ms)
 * - Panel reveal: 420ms (350–500ms)
 * - Hover feedback: 180ms (150–220ms)
 * - Button press: 130ms (100–160ms)
 * - Popup exit: 290ms (250–350ms)
 */
export const HUNTER_TIMING = {
  backdrop: HUNTER_MOTION_TOKENS.duration.backdrop,
  centerPulse: HUNTER_MOTION_TOKENS.duration.centerPulse,
  frame: HUNTER_MOTION_TOKENS.duration.frame,
  scanBeam: HUNTER_MOTION_TOKENS.duration.scanBeam,
  logoDelay: 0.24,
  titleDelay: 0.3,
  titleDuration: HUNTER_MOTION_TOKENS.duration.title,
  statusDelay: 0.38,
  statStartDelay: 0.4,
  statStagger: HUNTER_MOTION_TOKENS.stagger.stat,
  panelDelay: 0.52,
  panelStagger: HUNTER_MOTION_TOKENS.stagger.panel,
  panelDuration: HUNTER_MOTION_TOKENS.duration.panel,
  voiceDelay: 0.62,
  footerDelay: 0.68,
  hover: HUNTER_MOTION_TOKENS.duration.hover,
  press: HUNTER_MOTION_TOKENS.duration.press,
  exit: HUNTER_MOTION_TOKENS.duration.exit,
} as const;

export const HUNTER_EASE_OUT: [number, number, number, number] = HUNTER_MOTION_TOKENS.easing.easeOut;
export const HUNTER_EASE_IN_OUT: [number, number, number, number] = HUNTER_MOTION_TOKENS.easing.easeInOut;

export const HUNTER_SPRING: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
  mass: 0.9,
};

/**
 * Detects coarse-pointer / touch devices so desktop pointer parallax and
 * heavier particle layers are cleanly reduced or disabled on mobile.
 */
export function useIsTouchDevice(): boolean {
  const [isTouch, setIsTouch] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(pointer: coarse)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(pointer: coarse)');
    const onChange = () => setIsTouch(mq.matches);
    onChange();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  return isTouch;
}

/**
 * Word-by-word cinematic title reveal (400–600ms total).
 * Never replays on unrelated parent rerenders because each word uses initial/animate
 * with stable keys and zero state-driven remounting.
 */
export const HunterWordReveal: React.FC<{
  text: string;
  noAnim: boolean;
  delay?: number;
  className?: string;
}> = ({ text, noAnim, delay = HUNTER_TIMING.titleDelay, className = '' }) => {
  const words = text.split(' ').filter(Boolean);

  if (noAnim) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={`inline-flex flex-wrap items-center justify-center gap-x-[0.28em] ${className}`}>
      {words.map((word, idx) => (
        <motion.span
          key={`${idx}-${word}`}
          initial={{ opacity: 0, y: 12, filter: 'blur(4px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{
            duration: HUNTER_TIMING.titleDuration * 0.72,
            delay: delay + idx * 0.075,
            ease: HUNTER_EASE_OUT,
          }}
          className="inline-block will-change-transform"
        >
          {word}
        </motion.span>
      ))}
    </span>
  );
};

/**
 * Smooth numerical count-up for real stat metrics.
 * Counts from 0 on initial mount (or previous value on live update) to the real value,
 * then emits a restrained glow highlight when counting completes.
 * Preserves `null` truthfully as '—'.
 */
export const HunterCountUpNumber: React.FC<{
  value: number | null;
  noAnim: boolean;
  accentHex: string;
  delay?: number;
  padTwoDigits?: boolean;
  formatThousands?: boolean;
  className?: string;
}> = ({
  value,
  noAnim,
  accentHex,
  delay = 0.42,
  padTwoDigits = true,
  formatThousands = false,
  className = '',
}) => {
  const [display, setDisplay] = useState<number | null>(() => (noAnim || value === null ? value : 0));
  const [settledGlow, setSettledGlow] = useState(false);
  const prevRef = useRef<number | null>(noAnim ? value : 0);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    if (value === null) {
      prevRef.current = null;
      setDisplay(null);
      setSettledGlow(false);
      return;
    }

    if (noAnim) {
      prevRef.current = value;
      setDisplay(value);
      setSettledGlow(false);
      return;
    }

    const from = hasMountedRef.current ? (prevRef.current ?? 0) : 0;
    const effectiveDelay = hasMountedRef.current ? 0 : delay;
    hasMountedRef.current = true;

    if (from === value) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }

    let glowTimer: ReturnType<typeof setTimeout> | null = null;
    const controls = animate(from, value, {
      duration: 0.62,
      delay: effectiveDelay,
      ease: HUNTER_EASE_OUT,
      onUpdate: (latest) => {
        const rounded = Math.round(latest);
        prevRef.current = rounded;
        setDisplay(rounded);
      },
      onComplete: () => {
        prevRef.current = value;
        setDisplay(value);
        setSettledGlow(true);
        glowTimer = setTimeout(() => setSettledGlow(false), 620);
      },
    });

    return () => {
      controls.stop();
      if (glowTimer !== null) clearTimeout(glowTimer);
    };
  }, [value, noAnim, delay]);

  const formatted =
    display === null
      ? '—'
      : formatThousands
        ? display.toLocaleString('en-US')
        : padTwoDigits && display >= 0 && display < 10
          ? `0${display}`
          : String(display);

  return (
    <span
      className={`inline-block tabular-nums transition-all duration-300 ${className}`}
      style={
        settledGlow && !noAnim
          ? {
              textShadow: `0 0 18px ${accentHex}, 0 0 6px rgba(255,255,255,0.55)`,
            }
          : undefined
      }
    >
      {formatted}
    </span>
  );
};

/**
 * Animated progress bar that smoothly animates from 0% to actual progress on reveal,
 * smoothly interpolates whenever real progress changes, and emits a restrained
 * energy pulse when progress genuinely increases.
 */
export const HunterProgressBar: React.FC<{
  percent: number;
  done?: boolean;
  accentHex: string;
  noAnim: boolean;
  delay?: number;
}> = ({ percent, done = false, accentHex, noAnim, delay = 0.25 }) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const prevPercentRef = useRef<number>(clamped);
  const [pulseKey, setPulseKey] = useState(0);

  useEffect(() => {
    if (!noAnim && clamped > prevPercentRef.current) {
      setPulseKey((k) => k + 1);
    }
    prevPercentRef.current = clamped;
  }, [clamped, noAnim]);

  return (
    <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800/90 ring-1 ring-white/8">
      <motion.div
        initial={noAnim ? false : { scaleX: 0 }}
        animate={{ scaleX: clamped / 100 }}
        transition={
          noAnim
            ? { duration: 0 }
            : {
                duration: 0.56,
                delay,
                ease: HUNTER_EASE_OUT,
              }
        }
        style={{
          originX: 0,
          background: done
            ? 'linear-gradient(90deg, #10B981 0%, #34D399 100%)'
            : `linear-gradient(90deg, #38BDF8 0%, ${accentHex} 100%)`,
          boxShadow: done
            ? '0 0 10px rgba(52,211,153,0.45)'
            : `0 0 10px ${accentHex}44`,
        }}
        className="relative h-full w-full rounded-full will-change-transform"
      >
        {!noAnim && clamped > 0 && (
          <span
            aria-hidden="true"
            className="ff-hunter-shimmer pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/45 to-transparent"
          />
        )}
      </motion.div>
      {!noAnim && pulseKey > 0 && (
        <span
          key={pulseKey}
          aria-hidden="true"
          className="ff-hunter-progress-pulse pointer-events-none absolute inset-0 rounded-full"
          style={{
            boxShadow: `inset 0 0 10px ${done ? '#34D399' : accentHex}`,
            backgroundColor: done ? 'rgba(52,211,153,0.28)' : `${accentHex}33`,
          }}
        />
      )}
    </div>
  );
};

interface HunterEnergyButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  noAnim: boolean;
  rippleColor?: string;
  children: React.ReactNode;
}

/**
 * Interactive HUD button with smooth hover elevation (180ms), crisp press scale (130ms),
 * and a lightweight click energy ripple that never blocks user clicks.
 */
export const HunterEnergyButton: React.FC<HunterEnergyButtonProps> = ({
  noAnim,
  rippleColor = 'rgba(186, 230, 253, 0.45)',
  onClick,
  className = '',
  disabled,
  children,
  ...rest
}) => {
  const [rippleKey, setRippleKey] = useState(0);
  const [ripplePos, setRipplePos] = useState<{ x: number; y: number } | null>(null);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!noAnim && !disabled) {
      const rect = e.currentTarget.getBoundingClientRect();
      setRipplePos({
        x: e.clientX ? e.clientX - rect.left : rect.width / 2,
        y: e.clientY ? e.clientY - rect.top : rect.height / 2,
      });
      setRippleKey((k) => k + 1);
    }
    onClick?.(e);
  };

  return (
    <motion.button
      type={rest.type ?? 'button'}
      disabled={disabled}
      whileHover={noAnim || disabled ? undefined : { y: -1.5 }}
      whileTap={noAnim || disabled ? undefined : { scale: 0.965, y: 0 }}
      transition={{ duration: HUNTER_TIMING.hover, ease: HUNTER_EASE_OUT }}
      onClick={handleClick}
      className={`relative overflow-hidden ${className}`}
      {...(rest as Record<string, unknown>)}
    >
      {children}
      {!noAnim && ripplePos && rippleKey > 0 && (
        <motion.span
          key={rippleKey}
          aria-hidden="true"
          initial={{ scale: 0, opacity: 0.7 }}
          animate={{ scale: 2.8, opacity: 0 }}
          transition={{ duration: 0.42, ease: HUNTER_EASE_OUT }}
          className="pointer-events-none absolute h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            left: ripplePos.x,
            top: ripplePos.y,
            background: `radial-gradient(circle, ${rippleColor} 0%, transparent 72%)`,
          }}
        />
      )}
    </motion.button>
  );
};
