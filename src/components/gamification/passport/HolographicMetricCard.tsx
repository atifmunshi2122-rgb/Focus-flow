import React, { useEffect, useState } from 'react';
import { animate, motion } from 'motion/react';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { PASSPORT_EASE } from './passportMotion.ts';

interface HolographicMetricCardProps {
  label: string;
  valueText: string;
  numericValue?: number;
  suffix?: string;
  sublabel?: string;
  icon: React.ReactNode;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  allow3DTilt?: boolean;
  index?: number;
}

/**
 * Glassmorphic metric chamber card with GPU numeric count-up and optional desktop 3D depth.
 * Strictly renders real passed values (never fabricates zero when unavailable).
 */
export const HolographicMetricCard: React.FC<HolographicMetricCardProps> = ({
  label,
  valueText,
  numericValue,
  suffix = '',
  sublabel,
  icon,
  world,
  reducedMotion,
  allow3DTilt = false,
  index = 0,
}) => {
  const [displayNum, setDisplayNum] = useState<number>(numericValue ?? 0);
  const [tilt, setTilt] = useState<{ rx: number; ry: number; active: boolean }>({
    rx: 0,
    ry: 0,
    active: false,
  });

  useEffect(() => {
    if (typeof numericValue !== 'number' || !Number.isFinite(numericValue)) return;
    if (reducedMotion) {
      setDisplayNum(numericValue);
      return;
    }
    setDisplayNum(0);
    const controls = animate(0, numericValue, {
      duration: 0.9,
      delay: Math.min(index * 0.06, 0.3),
      ease: PASSPORT_EASE,
      onUpdate: (latest) => setDisplayNum(Math.round(latest)),
      onComplete: () => setDisplayNum(numericValue),
    });
    return () => controls.stop();
  }, [numericValue, reducedMotion, index]);

  const renderedValue =
    typeof numericValue === 'number' && Number.isFinite(numericValue)
      ? `${displayNum.toLocaleString()}${suffix}`
      : valueText;

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={
        reducedMotion
          ? { duration: 0.01 }
          : { duration: 0.42, delay: Math.min(index * 0.06, 0.36), ease: PASSPORT_EASE }
      }
      onPointerMove={(e) => {
        if (!allow3DTilt || e.pointerType !== 'mouse') return;
        const rect = e.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = (e.clientX - rect.left) / rect.width;
        const py = (e.clientY - rect.top) / rect.height;
        setTilt({
          rx: (0.5 - py) * 5,
          ry: (px - 0.5) * 5,
          active: true,
        });
      }}
      onPointerLeave={() => {
        if (tilt.active) setTilt({ rx: 0, ry: 0, active: false });
      }}
      className="group relative overflow-hidden rounded-2xl border p-4 backdrop-blur-xl transition-transform duration-200 will-change-transform"
      style={{
        background: `linear-gradient(155deg, ${world.palette.surfaceElevated}, ${world.palette.surfaceGlass})`,
        borderColor: world.palette.borderSubtle,
        transform:
          allow3DTilt && tilt.active
            ? `perspective(900px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`
            : undefined,
        boxShadow: `0 12px 28px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.08)`,
      }}
    >
      {/* Top Edge Energy Hairline */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] opacity-65 transition-opacity group-hover:opacity-100"
        style={{
          background: `linear-gradient(90deg, transparent, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent}, transparent)`,
        }}
      />

      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
        <span className="truncate text-slate-300">{label}</span>
        <span
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.04]"
          style={{ color: world.palette.primaryAccent }}
        >
          {icon}
        </span>
      </div>

      <p className="mt-3 text-2xl font-black tracking-tight text-white tabular-nums sm:text-[1.7rem]">
        {renderedValue}
      </p>

      {sublabel && <p className="mt-1 text-[11px] text-slate-400 truncate">{sublabel}</p>}

      {/* Animated subtle progress underline */}
      <motion.div
        aria-hidden="true"
        initial={reducedMotion ? false : { scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={
          reducedMotion
            ? { duration: 0.01 }
            : { duration: 0.65, delay: Math.min(index * 0.06, 0.36), ease: PASSPORT_EASE }
        }
        className="mt-3 h-[2px] w-full origin-left rounded-full opacity-55"
        style={{
          background: `linear-gradient(90deg, ${world.palette.primaryAccent}, transparent)`,
        }}
      />
    </motion.div>
  );
};
