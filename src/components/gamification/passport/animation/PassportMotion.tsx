import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  motion,
  useReducedMotion,
} from 'motion/react';
import { usePassportMotion, PASSPORT_EASE } from '../passportMotion.ts';

/**
 * Shared motion helpers for the cinematic Passport animation layer.
 *
 * These wrap existing repo conventions (motion/react + passportMotion.ts)
 * without adding any new animation packages.
 */

/* ============================================================================
   1. Cinematic page entrance – background reveal chamber
   ============================================================================ */

interface PassportCinematicEntranceProps {
  children: ReactNode;
  worldAccentColor: string;
  reducedMotion: boolean;
  delayMs?: number;
}

export function PassportCinematicEntrance({
  children,
  worldAccentColor,
  reducedMotion,
  delayMs = 0,
}: PassportCinematicEntranceProps) {
  const accentStyle = {
    '--passport-accent': worldAccentColor,
  } as React.CSSProperties;

  return (
    <section
      className={`passport-cinematic-chamber relative overflow-hidden ${
        reducedMotion ? 'passport-reduced-motion' : ''
      }`.trim()}
      style={accentStyle}
    >
      <motion.div
        className="passport-cinematic-bg-reveal visible"
        style={{
          ...accentStyle,
          background:
            'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.04) 0%, transparent 70%)',
        }}
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={
          reducedMotion
            ? { duration: 0.01 }
            : { duration: 0.65, delay: delayMs / 1000, ease: PASSPORT_EASE }
        }
      />
      <div className="passport-cinematic-vignette" />
      <div className="relative z-10">{children}</div>
    </section>
  );
}

/* ============================================================================
   2. Floating Rank Emblem – breath + glow + aura
   ============================================================================ */

interface PassportFloatingRankEmblemProps {
  children: ReactNode;
  worldAccentColor: string;
  reducedMotion: boolean;
  size?: "sm" | "md" | "lg";
  animatedEntrance?: boolean;
  delayMs?: number;
}

export function PassportFloatingRankEmblem({
  children,
  worldAccentColor,
  reducedMotion,
  size = "lg",
  animatedEntrance = false,
  delayMs = 100,
}: PassportFloatingRankEmblemProps) {
  const breath = useMemo(
    () => ({
      scale: [1, 1.12, 1],
      opacity: [0.35, 0.65, 0.35],
    }),
    []
  );

  const entrance = useMemo(() => {
    if (reducedMotion || !animatedEntrance) return false;
    return { opacity: [0, 1], scale: [0.72, 1], rotate: [-12, 0] };
  }, [reducedMotion, animatedEntrance]);

  const delay = useMemo(
    () => ({ duration: 0.55, delay: delayMs / 1000, ease: PASSPORT_EASE }),
    [delayMs]
  );

  const isTouch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

  return (
    <div className="passport-rank-emblem-wrap inline-block isolation-isolate">
      {!reducedMotion && (
        <motion.div
          className="passport-rank-emblem-aura"
          style={{
            background: `radial-gradient(circle at 50% 50%, ${worldAccentColor}, transparent 70%)`,
          } as React.CSSProperties}
          initial={false}
          animate={{ opacity: 0.55 }}
          transition={{ duration: 1.1, delay: delayMs / 1000, ease: PASSPORT_EASE }}
        />
      )}
      <motion.div
        className={`passport-rank-emblem-breath-ring ${isTouch ? "opacity-25" : ""}`}
        style={{ color: worldAccentColor } as React.CSSProperties}
        initial={false}
        animate={breath}
        transition={{
          duration: 6,
          repeat: Infinity,
          ease: "easeInOut",
          delay: delayMs / 1000,
        }}
      />
      <motion.div
        className="relative grid place-items-center shrink-0 select-none"
        initial={entrance ? { opacity: 0, scale: 0.72, rotate: -12 } : false}
        animate={entrance ? { opacity: 1, scale: 1, rotate: 0 } : { opacity: 1 }}
        transition={delay}
        style={{ color: worldAccentColor } as React.CSSProperties}
      >
        {children}
      </motion.div>
    </div>
  );
}

/* ============================================================================
   3. Interactive 3D Cards – mouse tilt + holographic light reflection
   ============================================================================ */

interface PassportHolographicCardProps {
  children: ReactNode;
  reducedMotion: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function PassportHolographicCard({
  children,
  reducedMotion,
  className,
  style,
}: PassportHolographicCardProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const isTouch =
    typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (reducedMotion || isTouch || e.pointerType !== "mouse") return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      setTilt({ rx: (0.5 - py) * 5, ry: (px - 0.5) * 5 });
      setIsHovered(true);
    },
    [reducedMotion, isTouch]
  );

  const handlePointerLeave = useCallback(() => {
    setTilt({ rx: 0, ry: 0 });
    setIsHovered(false);
  }, []);

  return (
    <div
      className={`passport-holographic-card ${isHovered ? "passport-hover-active" : ""} ${className || ""}`}
      style={style}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      {children}
    </div>
  );
}

/* ============================================================================
   4. World-specific animation auras (tied to worldId / themeOverride)
   ============================================================================ */

interface PassportWorldAuraProps {
  worldId: string;
  reducedMotion: boolean;
  delayMs?: number;
}

export function PassportWorldAura({
  worldId,
  reducedMotion,
  delayMs = 0,
}: PassportWorldAuraProps) {
  const delay = useMemo(
    () => ({ duration: 0.75, delay: delayMs / 1000, ease: PASSPORT_EASE }),
    [delayMs]
  );

  if (reducedMotion) return null;

  return (
    <motion.div
      aria-hidden="true"
      className={`passport-world-aura visible ${worldId}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 0.35 }}
      transition={delay}
    />
  );
}

/* ============================================================================
   5. Scroll section reveal via IntersectionObserver
   ============================================================================ */

interface PassportSectionRevealProps {
  children: ReactNode;
  reducedMotion: boolean;
  delayMs?: number;
  threshold?: number;
  className?: string;
}

export function PassportSectionReveal({
  children,
  reducedMotion,
  delayMs = 0,
  threshold = 0.05,
  className = '',
}: PassportSectionRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState<boolean>(() => {
    if (reducedMotion) return true;
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return true;
    return false;
  });

  useEffect(() => {
    if (reducedMotion) {
      setIsVisible(true);
      return;
    }
    const el = ref.current;
    if (!el) return;

    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.unobserve(el);
        }
      },
      { threshold, rootMargin: '0px 0px -24px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [reducedMotion, threshold]);

  const delayStyle =
    !reducedMotion && delayMs > 0
      ? ({ transitionDelay: `${Math.max(0, Math.min(delayMs, 900))}ms` } as React.CSSProperties)
      : undefined;

  return (
    <div
      ref={ref}
      style={delayStyle}
      className={[
        'passport-section-reveal',
        isVisible || reducedMotion ? 'passport-reveal-visible' : '',
        reducedMotion ? 'passport-reduced-motion' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </div>
  );
}

/* ============================================================================
   6. QR border glow only — never animates/distorts/rotates QR pixels
   ============================================================================ */

interface PassportQRBorderGlowProps {
  isPublished: boolean;
  reducedMotion: boolean;
  accentColor: string;
  delayMs?: number;
  children: ReactNode;
}

export function PassportQRBorderGlow({
  isPublished,
  reducedMotion,
  accentColor,
  delayMs = 0,
  children,
}: PassportQRBorderGlowProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (reducedMotion || !isPublished) {
      setIsVisible(false);
      return;
    }
    const timer = setTimeout(() => setIsVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [reducedMotion, isPublished, delayMs]);

  if (!isPublished || reducedMotion) {
    return <>{children}</>;
  }

  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className={`passport-qr-border-glow ${isVisible ? 'visible' : ''}`.trim()}
        style={{ color: accentColor } as React.CSSProperties}
      />
      {children}
    </div>
  );
}

/* ============================================================================
   7. Trophy hover lift + glow wrapper
   ============================================================================ */

interface PassportTrophyRevealProps {
  children: ReactNode;
  reducedMotion: boolean;
  index?: number;
}

export function PassportTrophyReveal({
  children,
  reducedMotion,
  index = 0,
}: PassportTrophyRevealProps) {
  const delay = Math.min(index * 0.055, 0.42);

  return (
    <motion.div
      className="passport-trophy-reveal"
      initial={reducedMotion ? false : { opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={
        reducedMotion
          ? { duration: 0.01 }
          : { duration: 0.36, delay, ease: PASSPORT_EASE }
      }
      whileHover={reducedMotion ? undefined : { y: -2 }}
      whileTap={reducedMotion ? undefined : { scale: 0.98 }}
    >
      {children}
    </motion.div>
  );
}

/* ============================================================================
   8. Tab visibility pause support
   ============================================================================ */

interface PassportPauseOnHiddenProps {
  children: ReactNode;
}

export function PassportPauseOnHidden({ children }: PassportPauseOnHiddenProps) {
  const [isHidden, setIsHidden] = useState(false);

  useEffect(() => {
    const onVisibilityChange = () => setIsHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  return (
    <div className={isHidden ? "passport-pause-animation" : ""}>
      {children}
    </div>
  );
}

/* ============================================================================
   9. Staggered container for sequenced reveal (hero → emblem → XP → sections)
   ============================================================================ */

interface PassportStaggerContainerProps {
  children: ReactNode;
  reducedMotion: boolean;
  delayChildren?: number;
}

export function PassportStaggerContainer({
  children,
  reducedMotion,
  delayChildren = 0.08,
}: PassportStaggerContainerProps) {
  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={
        reducedMotion
          ? { duration: 0.01 }
          : {
              duration: 0.5,
              staggerChildren: 0.065,
              delayChildren,
              ease: PASSPORT_EASE,
            }
      }
    >
      {children}
    </motion.div>
  );
}

export default {
  PassportCinematicEntrance,
  PassportFloatingRankEmblem,
  PassportHolographicCard,
  PassportWorldAura,
  PassportSectionReveal,
  PassportQRBorderGlow,
  PassportTrophyReveal,
  PassportPauseOnHidden,
  PassportStaggerContainer,
};
