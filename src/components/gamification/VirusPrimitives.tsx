import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { VIRUS_UI } from './virusTheme.ts';

export const VirusCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
}> = ({ children, className = '', interactive = false }) => (
  <div className={`${interactive ? VIRUS_UI.cardInteractive : VIRUS_UI.card} ${className}`}>
    {children}
  </div>
);

export const VirusBadge: React.FC<{
  children: React.ReactNode;
  tone?: 'accent' | 'emerald' | 'amber' | 'danger' | 'neutral';
  className?: string;
}> = ({ children, tone = 'neutral', className = '' }) => {
  const toneClass =
    tone === 'accent'
      ? 'bg-[var(--virus-accent-bg,rgba(152,120,255,0.14))] text-[var(--virus-accent-soft,#B8A0FF)] border-[var(--virus-accent-border,rgba(152,120,255,0.34))]'
      : tone === 'emerald'
        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
        : tone === 'amber'
          ? 'bg-amber-500/15 text-amber-300 border-amber-400/30'
          : tone === 'danger'
            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
            : 'bg-[#182238] text-[#929CB1] border-[#24324F]';

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${toneClass} ${className}`}
    >
      {children}
    </span>
  );
};

export const VirusProgressBar: React.FC<{
  percent: number;
  tone?: 'accent' | 'emerald' | 'amber';
  heightClass?: string;
  ariaLabel?: string;
}> = ({ percent, tone = 'accent', heightClass = 'h-2', ariaLabel }) => {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  const fillStyle =
    tone === 'emerald'
      ? { width: `${clamped}%`, backgroundColor: '#34D399' }
      : tone === 'amber'
        ? { width: `${clamped}%`, backgroundColor: '#FBBF24' }
        : {
            width: `${clamped}%`,
            background:
              'linear-gradient(90deg, var(--virus-accent, #9878FF) 0%, var(--virus-accent-soft, #B8A0FF) 100%)',
          };

  return (
    <div
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={ariaLabel}
      className={`${heightClass} w-full rounded-full bg-[#182238] border border-[#24324F]/70 overflow-hidden`}
    >
      <div
        className="h-full rounded-full transition-all duration-500 ease-out"
        style={fillStyle}
      />
    </div>
  );
};

export const VirusEmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className={`${VIRUS_UI.card} p-8 sm:p-10 text-center space-y-2.5`}>
    <div className="w-10 h-10 rounded-xl bg-[#182238] border border-[#24324F] text-[#929CB1] flex items-center justify-center mx-auto">
      {icon}
    </div>
    <h3 className="text-sm font-semibold text-[#F4F5FA]">{title}</h3>
    <p className="text-xs text-[#929CB1] max-w-sm mx-auto leading-relaxed">{description}</p>
    {action && <div className="pt-1.5">{action}</div>}
  </div>
);

export const VirusSkeleton: React.FC<{ className?: string }> = ({ className = 'h-24 w-full' }) => (
  <div className={`rounded-xl bg-[#182238] border border-[#24324F]/60 animate-pulse ${className}`} />
);

export const VirusModal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidthClass = 'max-w-lg', children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-[#0B1020]/80 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${maxWidthClass} ${VIRUS_UI.card} border-[#24324F] shadow-2xl max-h-[88vh] flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#1E2942] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#F4F5FA] truncate">{title}</h2>
            {subtitle && <p className="text-xs text-[#929CB1] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer p-1.5 rounded-lg text-[#929CB1] hover:text-[#F4F5FA] hover:bg-[#182238] transition-colors shrink-0"
            aria-label={`Close ${title}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto space-y-4">{children}</div>
      </div>
    </div>
  );
};
