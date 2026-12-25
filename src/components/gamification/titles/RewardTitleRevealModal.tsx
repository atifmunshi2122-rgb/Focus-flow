import React from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Award, Check, Sparkles, X } from 'lucide-react';
import type {
  RewardTitleDefinition,
  RewardTitleRarity,
} from '../../../features/gamification/rewardTitlesEngine.ts';

interface RewardTitleRevealModalProps {
  title: RewardTitleDefinition | null;
  onEquip: (titleId: string) => void;
  onClose: () => void;
}

const RARITY_STYLES: Record<
  RewardTitleRarity,
  { label: string; border: string; badge: string; glow: string }
> = {
  common: {
    label: 'Common',
    border: 'border-slate-400/40',
    badge: 'bg-slate-500/20 text-slate-200 border-slate-400/30',
    glow: 'rgba(148,163,184,0.18)',
  },
  uncommon: {
    label: 'Uncommon',
    border: 'border-emerald-400/45',
    badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35',
    glow: 'rgba(16,185,129,0.24)',
  },
  rare: {
    label: 'Rare',
    border: 'border-sky-400/50',
    badge: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
    glow: 'rgba(56,189,248,0.28)',
  },
  epic: {
    label: 'Epic',
    border: 'border-violet-400/55',
    badge: 'bg-violet-500/20 text-violet-200 border-violet-400/40',
    glow: 'rgba(167,139,250,0.32)',
  },
  legendary: {
    label: 'Legendary',
    border: 'border-amber-400/60',
    badge: 'bg-amber-500/20 text-amber-200 border-amber-400/45',
    glow: 'rgba(251,191,36,0.36)',
  },
  mythic: {
    label: 'Mythic',
    border: 'border-rose-400/65',
    badge: 'bg-rose-500/20 text-rose-200 border-rose-400/45',
    glow: 'rgba(251,113,133,0.40)',
  },
  secret: {
    label: 'Secret',
    border: 'border-fuchsia-400/65',
    badge: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/45',
    glow: 'rgba(232,121,249,0.40)',
  },
  transcendent: {
    label: 'Transcendent',
    border: 'border-cyan-300/75',
    badge: 'bg-gradient-to-r from-cyan-500/25 via-indigo-500/25 to-fuchsia-500/25 text-cyan-100 border-cyan-300/50',
    glow: 'rgba(103,232,249,0.45)',
  },
};

export const RewardTitleRevealModal: React.FC<RewardTitleRevealModalProps> = ({
  title,
  onEquip,
  onClose,
}) => {
  const reducedMotion = Boolean(useReducedMotion());

  return (
    <AnimatePresence>
      {title && (() => {
        const style = RARITY_STYLES[title.rarity];
        return (
          <motion.div
            key="reward-title-backdrop"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="Reward Title Unlocked"
          >
            <motion.div
              key={title.titleId}
              initial={reducedMotion ? false : { opacity: 0, scale: 0.92, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
              transition={reducedMotion ? { duration: 0.01 } : { duration: 0.32 }}
              className={`relative w-full max-w-md rounded-3xl border bg-slate-900/95 p-6 text-center text-white shadow-2xl ${style.border}`}
              style={{ boxShadow: `0 24px 70px rgba(0,0,0,0.65), 0 0 48px ${style.glow}` }}
            >
              <button
                type="button"
                onClick={onClose}
                aria-label="Close reward reveal"
                className="cursor-pointer absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-white/5">
                <Award className="h-7 w-7 text-amber-300" aria-hidden="true" />
              </div>

              <div className="mt-4 flex items-center justify-center gap-2">
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-slate-400">
                  TITLE UNLOCKED
                </span>
                <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${style.badge}`}>
                  {style.label}
                </span>
              </div>

              <h2 className="mt-2 text-2xl font-black tracking-tight text-white">
                {title.titleName}
              </h2>
              <p className="mt-1 text-xs font-medium text-sky-300">{title.category}</p>
              <p className="mt-3 text-xs leading-relaxed text-slate-300">
                {title.shortDescription}
              </p>

              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onEquip(title.titleId);
                    onClose();
                  }}
                  className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-5 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-sky-300"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Equip Title
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Dismiss
                </button>
              </div>
            </motion.div>
          </motion.div>
        );
      })()}
    </AnimatePresence>
  );
};
