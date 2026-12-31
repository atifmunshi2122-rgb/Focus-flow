import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';

interface LoginBackground3DProps {
  reducedMotion: boolean;
  isTouchDevice: boolean;
  surfaceMode?: 'obsidian' | 'aurora';
}

/**
 * Layered Midnight Black (#080A12) -> Deep Navy (#0B1020) -> Dark Violet (#17102D)
 * atmospheric backdrop with subtle radial lighting, architectural grid, and
 * restrained pointer spotlight (disabled on touch devices & reduced motion).
 */
export const LoginBackground3D: React.FC<LoginBackground3DProps> = ({
  reducedMotion,
  isTouchDevice,
  surfaceMode = 'obsidian',
}) => {
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (reducedMotion || isTouchDevice) {
      setCursorPos(null);
      return;
    }
    const handleMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      setCursorPos({ x: e.clientX, y: e.clientY });
    };
    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleMove);
  }, [reducedMotion, isTouchDevice]);

  const isAurora = surfaceMode === 'aurora';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden"
      style={{
        background: isAurora
          ? 'linear-gradient(140deg, #080A12 0%, #0D142B 48%, #1C1338 100%)'
          : 'linear-gradient(145deg, #080A12 0%, #0B1020 55%, #17102D 100%)',
      }}
    >
      {/* Top-left Electric Violet radial glow */}
      <motion.div
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: isAurora ? 0.24 : 0.16 }}
        transition={{ duration: 0.9, ease: 'easeOut' }}
        className="absolute -top-44 -left-32 h-[520px] w-[620px] rounded-full bg-[#8B5CF6] blur-[140px]"
      />

      {/* Bottom-right Neon Blue / Cyan radial glow */}
      <motion.div
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: isAurora ? 0.2 : 0.14 }}
        transition={{ duration: 1.1, ease: 'easeOut', delay: 0.1 }}
        className="absolute -bottom-48 -right-24 h-[480px] w-[580px] rounded-full bg-[#3B82F6] blur-[140px]"
      />

      {/* Subtle Cyan core highlight behind orb area */}
      <div className="hidden lg:block absolute top-1/2 left-[28%] -translate-x-1/2 -translate-y-1/2 h-[340px] w-[340px] rounded-full bg-[#22D3EE]/[0.08] blur-[110px]" />

      {/* Restrained architectural grid */}
      <div
        className="absolute inset-0 opacity-[0.045]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(196,181,253,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(196,181,253,0.45) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse at 45% 45%, black 30%, transparent 80%)',
          WebkitMaskImage: 'radial-gradient(ellipse at 45% 45%, black 30%, transparent 80%)',
        }}
      />

      {/* Optional restrained cursor-following ambient spotlight (desktop pointer only) */}
      {cursorPos && !reducedMotion && !isTouchDevice && (
        <div
          className="fixed inset-0 transition-opacity duration-300"
          style={{
            background: `radial-gradient(420px circle at ${cursorPos.x}px ${cursorPos.y}px, rgba(139, 92, 246, 0.08), rgba(34, 211, 238, 0.03) 40%, transparent 72%)`,
          }}
        />
      )}
    </div>
  );
};
