/**
 * FocusFlow Premium Identity Portal — Design Tokens
 * Obsidian / Graphite surfaces paired with restrained Metallic Silver,
 * Electric Blue, and Soft Cyan accents, plus high-contrast Light mode parity.
 */

export const AUTH_DESIGN_TOKENS = {
  colors: {
    obsidianVoid: '#05070B',
    graphiteDeep: '#0A0E17',
    graphiteElevated: '#111723',
    metallicSilver: '#E2E8F0',
    brushedSilver: '#94A3B8',
    electricBlue: '#2563EB',
    electricBlueBright: '#3B82F6',
    softCyan: '#38BDF8',
    iceCyan: '#67E8F9',
    white: '#F8FAFC',
    mutedGray: '#94A3B8',
  },
  surfaces: {
    darkCard:
      'bg-[#0A0F1A]/88 text-[#F8FAFC] shadow-[inset_0_1px_0_rgba(226,232,240,0.14),inset_0_-1px_0_rgba(15,23,42,0.75)] backdrop-blur-2xl',
    lightCard:
      'bg-white/90 text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.98)] backdrop-blur-2xl',
    darkPreviewCard:
      'border-slate-300/14 bg-[#0B111E]/82 text-[#F8FAFC] shadow-[0_20px_48px_-18px_rgba(2,6,16,0.88),inset_0_1px_0_rgba(226,232,240,0.12)]',
    lightPreviewCard:
      'border-slate-200/90 bg-white/86 text-slate-900 shadow-[0_16px_38px_-16px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.95)]',
  },
  borders: {
    darkFrame:
      'bg-gradient-to-b from-slate-200/26 via-[#38BDF8]/22 to-slate-600/18 shadow-[0_36px_96px_-22px_rgba(2,6,16,0.96),0_0_48px_-24px_rgba(56,189,248,0.28)]',
    lightFrame:
      'bg-gradient-to-b from-slate-300/85 via-sky-200/75 to-slate-200/85 shadow-[0_28px_72px_-24px_rgba(15,23,42,0.18)]',
    successFrame:
      'bg-gradient-to-b from-emerald-400/55 via-[#38BDF8]/42 to-[#2563EB]/30 shadow-[0_36px_96px_-22px_rgba(16,185,129,0.34)]',
  },
  gradients: {
    brandText:
      'bg-gradient-to-r from-[#E2E8F0] via-[#67E8F9] to-[#3B82F6] bg-clip-text text-transparent',
    brandTextLight:
      'bg-gradient-to-r from-slate-900 via-[#2563EB] to-[#0284C7] bg-clip-text text-transparent',
    primaryCta:
      'bg-gradient-to-r from-[#1D4ED8] via-[#2563EB] to-[#0EA5E9]',
    emblem:
      'bg-gradient-to-br from-[#1E293B] via-[#0F172A] to-[#0A0E17]',
  },
  typography: {
    heroHeadline: 'text-4xl xl:text-[46px] font-semibold leading-[1.08] tracking-[-0.03em]',
    mobileHeadline: 'text-2xl sm:text-3xl font-semibold leading-tight tracking-[-0.025em]',
    cardHeading: 'text-xl sm:text-2xl font-semibold tracking-[-0.02em]',
    eyebrow: 'text-[11px] font-semibold uppercase tracking-[0.2em]',
  },
  spacing: {
    cardRadius: 'rounded-[26px]',
    innerCardRadius: 'rounded-[25px]',
    inputRadius: 'rounded-2xl',
  },
  motion: {
    easeLuxury: [0.22, 1, 0.36, 1] as const,
    entranceDuration: 0.52,
    cardDuration: 0.56,
    successTransitionMs: 300,
  },
} as const;
