/**
 * FocusFlow Auth & Glass Material Design Tokens
 * Reusable surface, border, shadow, gradient, typography, spacing, and motion tokens.
 */

export const AUTH_DESIGN_TOKENS = {
  colors: {
    midnightBlack: '#080A12',
    deepNavy: '#0B1020',
    darkViolet: '#17102D',
    electricViolet: '#8B5CF6',
    neonBlue: '#3B82F6',
    cyan: '#22D3EE',
    softLavender: '#C4B5FD',
    white: '#F8FAFC',
    mutedGray: '#94A3B8',
  },
  surfaces: {
    darkCard:
      'bg-[#0B1020]/82 text-[#F8FAFC] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl',
    lightCard:
      'bg-white/84 text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-2xl',
    darkPreviewCard:
      'border-white/10 bg-[#0B1020]/76 text-[#F8FAFC] shadow-[0_18px_44px_-14px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.09)]',
    lightPreviewCard:
      'border-indigo-200/80 bg-white/78 text-slate-900 shadow-[0_14px_34px_-14px_rgba(79,70,229,0.22),inset_0_1px_0_rgba(255,255,255,0.9)]',
  },
  borders: {
    darkFrame:
      'bg-gradient-to-b from-[#22D3EE]/34 via-[#8B5CF6]/26 to-[#3B82F6]/18 shadow-[0_32px_90px_-20px_rgba(2,6,23,0.92),0_0_54px_-22px_rgba(139,92,246,0.42)]',
    lightFrame:
      'bg-gradient-to-b from-indigo-300/75 via-violet-200/70 to-cyan-200/75 shadow-[0_28px_70px_-24px_rgba(79,70,229,0.28)]',
    successFrame:
      'bg-gradient-to-b from-emerald-400/55 via-[#22D3EE]/45 to-[#8B5CF6]/35 shadow-[0_32px_90px_-20px_rgba(16,185,129,0.35)]',
  },
  gradients: {
    brandText: 'bg-gradient-to-r from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] bg-clip-text text-transparent',
    primaryCta: 'bg-gradient-to-r from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE]',
    emblem: 'bg-gradient-to-br from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE]',
  },
  typography: {
    heroHeadline: 'text-4xl xl:text-[46px] font-semibold leading-[1.08] tracking-tight',
    mobileHeadline: 'text-2xl sm:text-3xl font-semibold leading-tight tracking-tight',
    cardHeading: 'text-xl sm:text-2xl font-semibold tracking-tight',
    eyebrow: 'text-[11px] font-semibold uppercase tracking-[0.18em]',
  },
  spacing: {
    cardRadius: 'rounded-[28px]',
    innerCardRadius: 'rounded-[27px]',
    inputRadius: 'rounded-2xl',
  },
  motion: {
    easeLuxury: [0.22, 1, 0.36, 1] as const,
    entranceDuration: 0.55,
    cardDuration: 0.6,
    successTransitionMs: 320,
  },
} as const;
