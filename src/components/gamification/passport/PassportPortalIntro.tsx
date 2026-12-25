import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { HolographicRankEmblem } from './HolographicRankEmblem.tsx';
import { AmbientParticleLayer } from './AmbientParticleLayer.tsx';
import { PASSPORT_EASE } from './passportMotion.ts';

interface PassportPortalIntroProps {
  world: WorldPresentationAdapter;
  rankCode?: string;
  displayName?: string;
  reducedMotion: boolean;
  onComplete?: () => void;
}

/**
 * Crisp 1.35s holographic protocol opening sequence for the Public Identity Portal.
 * Automatically skipped (0ms) when prefers-reduced-motion or user override is active,
 * and allows instant Skip on click/tap without blocking interaction.
 */
export const PassportPortalIntro: React.FC<PassportPortalIntroProps> = ({
  world,
  rankCode = 'E',
  displayName,
  reducedMotion,
  onComplete,
}) => {
  const [visible, setVisible] = useState(!reducedMotion);

  useEffect(() => {
    if (reducedMotion) {
      setVisible(false);
      onComplete?.();
      return;
    }
    const timer = window.setTimeout(() => {
      setVisible(false);
      onComplete?.();
    }, 1350);
    return () => window.clearTimeout(timer);
  }, [reducedMotion, onComplete]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="presentation"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.42, ease: PASSPORT_EASE }}
          onClick={() => {
            setVisible(false);
            onComplete?.();
          }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center cursor-pointer"
          style={{ backgroundColor: world.palette.voidBg }}
        >
          <AmbientParticleLayer
            world={world}
            reducedMotion={reducedMotion}
            density="portal"
            showWorldArtwork={false}
          />

          <div className="relative z-10 flex flex-col items-center gap-5">
            <motion.p
              initial={{ opacity: 0, letterSpacing: '0.45em' }}
              animate={{ opacity: 1, letterSpacing: '0.28em' }}
              transition={{ duration: 0.45, ease: PASSPORT_EASE }}
              className="font-mono text-[11px] font-bold uppercase"
              style={{ color: world.palette.primaryAccent }}
            >
              FOCUSFLOW // HUNTER IDENTITY PROTOCOL
            </motion.p>

            <motion.div
              initial={{ opacity: 0, scale: 0.65 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.55, delay: 0.14, ease: PASSPORT_EASE }}
            >
              <HolographicRankEmblem
                rankCode={rankCode}
                world={world}
                reducedMotion={reducedMotion}
                size="lg"
                animatedEntrance
              />
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.38, ease: PASSPORT_EASE }}
              className="space-y-1"
            >
              <p className="text-lg font-extrabold tracking-tight text-white sm:text-xl">
                {displayName || 'Hunter Identity Verification'}
              </p>
              <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-slate-400">
                {world.environmentTag}
              </p>
            </motion.div>

            <motion.span
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.6 }}
              transition={{ delay: 0.5 }}
              className="font-mono text-[10px] uppercase tracking-widest text-slate-400"
            >
              Tap anywhere to enter portal
            </motion.span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
