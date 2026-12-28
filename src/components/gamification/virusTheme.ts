/**
 * Virus Study RPG — Shared Design System Tokens & Accent Themes
 *
 * Core Surfaces (immutable dark SaaS foundation):
 * - App surface: #0B1020
 * - Card surface: #121A2B
 * - Elevated surface: #182238
 * - Primary text: #F4F5FA
 * - Secondary text: #929CB1
 * - Subtle border: #1E2942
 */

export type VirusAccentId =
  | 'electric_violet'
  | 'emerald_pulse'
  | 'amber_forge'
  | 'glacier_cyan';

export interface VirusAccentTheme {
  id: VirusAccentId;
  name: string;
  description: string;
  primary: string;
  secondary: string;
  softBg: string;
  border: string;
}

export const VIRUS_ACCENT_THEMES: Record<VirusAccentId, VirusAccentTheme> = {
  electric_violet: {
    id: 'electric_violet',
    name: 'Electric Violet',
    description: 'Signature Virus dark SaaS accent',
    primary: '#9878FF',
    secondary: '#B8A0FF',
    softBg: 'rgba(152, 120, 255, 0.14)',
    border: 'rgba(152, 120, 255, 0.34)',
  },
  emerald_pulse: {
    id: 'emerald_pulse',
    name: 'Emerald Pulse',
    description: 'Calm focus & consistency green',
    primary: '#34D399',
    secondary: '#6EE7B7',
    softBg: 'rgba(52, 211, 153, 0.14)',
    border: 'rgba(52, 211, 153, 0.34)',
  },
  amber_forge: {
    id: 'amber_forge',
    name: 'Amber Forge',
    description: 'Warm streak & mastery gold',
    primary: '#FBBF24',
    secondary: '#FDE68A',
    softBg: 'rgba(251, 191, 36, 0.14)',
    border: 'rgba(251, 191, 36, 0.34)',
  },
  glacier_cyan: {
    id: 'glacier_cyan',
    name: 'Glacier Cyan',
    description: 'Crisp analytical slate cyan',
    primary: '#38BDF8',
    secondary: '#7DD3FC',
    softBg: 'rgba(56, 189, 248, 0.14)',
    border: 'rgba(56, 189, 248, 0.34)',
  },
};

export function getVirusAccentStyle(accentId: VirusAccentId = 'electric_violet'): React.CSSProperties {
  const theme = VIRUS_ACCENT_THEMES[accentId] || VIRUS_ACCENT_THEMES.electric_violet;
  return {
    ['--virus-accent' as string]: theme.primary,
    ['--virus-accent-soft' as string]: theme.secondary,
    ['--virus-accent-bg' as string]: theme.softBg,
    ['--virus-accent-border' as string]: theme.border,
  };
}

export const VIRUS_UI = {
  canvas: 'bg-[#060913] text-[#F4F5FA]',
  card: 'rounded-2xl bg-[#0B1021]/95 border border-[#1E2942]/90 text-[#F4F5FA] shadow-[0_14px_38px_-22px_rgba(0,0,0,0.85)]',
  cardInteractive:
    'rounded-2xl bg-[#0B1021]/95 border border-[#1E2942]/90 text-[#F4F5FA] transition-all duration-200 hover:bg-[#111932] hover:border-violet-400/35 hover:-translate-y-0.5 shadow-[0_14px_38px_-22px_rgba(0,0,0,0.85)]',
  elevated: 'rounded-xl bg-[#10182E]/90 border border-[#24324F]/90 text-[#F4F5FA]',
  divider: 'border-[#1E2942]',
  textPrimary: 'text-[#F4F5FA]',
  textSecondary: 'text-[#929CB1]',
  accentPill: 'bg-[#9878FF]/15 text-[#B8A0FF] border border-[#9878FF]/30',
  accentButton:
    'cursor-pointer bg-[#9878FF] hover:bg-[#8764F7] text-[#0B1020] font-semibold transition-colors',
  subtleButton:
    'cursor-pointer bg-[#182238] hover:bg-[#1F2C47] border border-[#24324F] text-[#F4F5FA] font-medium transition-colors',
} as const;
