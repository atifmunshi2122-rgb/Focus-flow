import React from 'react';
import { motion } from 'motion/react';
import { CheckCircle2 } from 'lucide-react';

/**
 * Restrained completion confirmation sweep (GPU opacity/transform only).
 * Triggered strictly after the authoritative source module confirms persistence.
 */
export const MissionCompleteEffect: React.FC<{
  active: boolean;
  accentHex?: string;
  reducedMotion?: boolean;
}> = ({ active, accentHex = '#22D3EE', reducedMotion = false }) => {
  if (!active) return null;

  if (reducedMotion) {
    return (
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/18 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-200"
      >
        <CheckCircle2 className="h-3 w-3" />
        Saved
      </span>
    );
  }

  return (
    <>
      <motion.span
        aria-hidden="true"
        initial={{ x: '-110%', opacity: 0 }}
        animate={{ x: '120%', opacity: [0, 0.55, 0] }}
        transition={{ duration: 0.58, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none absolute inset-0 rounded-xl"
        style={{
          background: `linear-gradient(90deg, transparent 0%, ${accentHex}38 48%, rgba(52,211,153,0.34) 65%, transparent 100%)`,
        }}
      />
      <motion.span
        aria-hidden="true"
        initial={{ opacity: 0, y: 4, scale: 0.9 }}
        animate={{ opacity: [0, 1, 1, 0], y: [4, -10, -14, -18], scale: [0.9, 1, 1, 0.96] }}
        transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none absolute right-3 top-2 inline-flex items-center gap-1 rounded-full border border-emerald-300/50 bg-emerald-500/20 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-100"
      >
        <CheckCircle2 className="h-3 w-3" />
        Done
      </motion.span>
    </>
  );
};
