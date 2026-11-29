import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Sparkles, X } from 'lucide-react';
import type { FocusFlowWrappedSummary } from '../../lib/correlationAndWrappedEngine.ts';
import { ThemeButton } from '../ui/ThemePrimitives.tsx';
import { haptics } from '../../lib/haptics.ts';

interface FocusFlowWrappedModalProps {
  isOpen: boolean;
  onClose: () => void;
  summary: FocusFlowWrappedSummary;
}

export const FocusFlowWrappedModal: React.FC<FocusFlowWrappedModalProps> = ({
  isOpen,
  onClose,
  summary,
}) => {
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setSlideIdx(0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') {
        setSlideIdx((prev) => Math.min(summary.slides.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setSlideIdx((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, summary.slides.length]);

  if (!isOpen) return null;

  const current = summary.slides[slideIdx] || summary.slides[0];

  const handleExportWrappedPng = () => {
    haptics.success();
    const canvas = document.createElement('canvas');
    const W = 1080;
    const H = 1920;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#05060b');
    grad.addColorStop(0.5, '#0f1224');
    grad.addColorStop(1, '#04060c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W / 2, H * 0.36, 40, W / 2, H * 0.36, 560);
    glow.addColorStop(0, `${current.accentHex}55`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'center';
    ctx.fillStyle = current.accentHex;
    ctx.font = '700 30px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(`FOCUSFLOW WRAPPED · ${summary.periodLabel.toUpperCase()}`, W / 2, 180);

    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '700 28px "JetBrains Mono", monospace';
    ctx.fillText(current.kicker, W / 2, 620);

    ctx.fillStyle = '#ffffff';
    const bigFontSize = current.bigValue.length > 12 ? 68 : current.bigValue.length > 7 ? 96 : 132;
    ctx.font = `800 ${bigFontSize}px "JetBrains Mono", monospace`;
    ctx.fillText(current.bigValue, W / 2, 810, W - 120);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 48px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(current.title, W / 2, 920, W - 120);

    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.font = '500 32px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(current.subtitle, W / 2, 995, W - 140);

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '600 26px "JetBrains Mono", monospace';
    ctx.fillText(
      `${summary.totalFocusHours}h Focus  ·  ${summary.completedTasks} Tasks  ·  ${summary.savingsRatePct}% Saved`,
      W / 2,
      1660
    );

    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('FOCUSFLOW & FINANCE · ZERO-AI DETERMINISTIC OS', W / 2, 1750);

    const a = document.createElement('a');
    a.download = `focusflow-wrapped-${slideIdx + 1}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm rounded-3xl overflow-hidden border border-white/15 bg-[#090b14] text-white shadow-2xl">
        {/* Progress Bars */}
        <div className="flex items-center gap-1.5 px-4 pt-4">
          {summary.slides.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSlideIdx(idx)}
              aria-label={`Slide ${idx + 1}`}
              className="h-1 flex-1 rounded-full overflow-hidden bg-white/15"
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: idx <= slideIdx ? '100%' : '0%',
                  background: current.accentHex,
                }}
              />
            </button>
          ))}
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 pt-3 pb-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/75">
            <Sparkles className="w-3.5 h-3.5" style={{ color: current.accentHex }} />
            FocusFlow Wrapped · {summary.periodLabel}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Wrapped"
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Slide Stage */}
        <div
          className="px-6 py-12 text-center space-y-3 min-h-[300px] flex flex-col items-center justify-center transition-all"
          style={{
            background: `radial-gradient(280px circle at 50% 40%, ${current.accentHex}33, transparent 72%)`,
          }}
        >
          <span
            className="text-[11px] font-bold uppercase tracking-widest font-mono"
            style={{ color: current.accentHex }}
          >
            {current.kicker}
          </span>
          <div className="text-4xl sm:text-5xl font-black font-mono tabular-nums tracking-tight leading-tight break-words">
            {current.bigValue}
          </div>
          <h3 className="text-lg font-bold text-white">{current.title}</h3>
          <p className="text-xs text-white/65 max-w-xs leading-relaxed">{current.subtitle}</p>
        </div>

        {/* Controls Footer */}
        <div className="px-4 py-3.5 border-t border-white/10 flex items-center justify-between gap-2 bg-black/30">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={slideIdx === 0}
              onClick={() => {
                haptics.tap();
                setSlideIdx((p) => Math.max(0, p - 1));
              }}
              className="p-2 rounded-xl border border-white/15 hover:bg-white/10 disabled:opacity-30"
              aria-label="Previous slide"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={slideIdx >= summary.slides.length - 1}
              onClick={() => {
                haptics.tap();
                setSlideIdx((p) => Math.min(summary.slides.length - 1, p + 1));
              }}
              className="p-2 rounded-xl border border-white/15 hover:bg-white/10 disabled:opacity-30"
              aria-label="Next slide"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <ThemeButton variant="primary" size="sm" onClick={handleExportWrappedPng}>
            <Download className="w-3.5 h-3.5" />
            <span>Save 9:16 PNG</span>
          </ThemeButton>
        </div>
      </div>
    </div>
  );
};
