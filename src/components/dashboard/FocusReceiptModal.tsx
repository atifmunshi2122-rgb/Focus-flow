import React, { useEffect, useRef, useState } from 'react';
import { FocusReceiptData } from '../../types/features15.ts';
import { ThemeButton } from '../ui/ThemePrimitives.tsx';
import { haptics } from '../../lib/haptics.ts';
import {
  Download,
  Share2,
  Eye,
  EyeOff,
  Check,
  Receipt,
  Flame,
  Smartphone,
  X,
} from 'lucide-react';

interface FocusReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: FocusReceiptData;
}

type CardVariant = 'story' | 'receipt';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export const FocusReceiptModal: React.FC<FocusReceiptModalProps> = ({
  isOpen,
  onClose,
  data,
}) => {
  const [hideFinancials, setHideFinancials] = useState<boolean>(data.hideFinancials || false);
  const [variant, setVariant] = useState<CardVariant>('story');
  const [isCopied, setIsCopied] = useState(false);
  const receiptCardRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (isOpen) {
      setHideFinancials(Boolean(data.hideFinancials));
    }
  }, [isOpen, data.hideFinancials]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  if (!isOpen) return null;

  const handleDownloadStoryCard = () => {
    haptics.success();
    const canvas = document.createElement('canvas');
    const W = 1080;
    const H = 1920;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Deep Obsidian Editorial Background
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#05060b');
    bgGrad.addColorStop(0.45, '#0b0e1a');
    bgGrad.addColorStop(1, '#05070e');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Ambient Indigo & Emerald Glows
    const glow1 = ctx.createRadialGradient(220, 320, 40, 220, 320, 560);
    glow1.addColorStop(0, 'rgba(99, 102, 241, 0.34)');
    glow1.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, H);

    const glow2 = ctx.createRadialGradient(880, 1460, 40, 880, 1460, 580);
    glow2.addColorStop(0, 'rgba(16, 185, 129, 0.24)');
    glow2.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);

    // 3. Outer Hairline Frame
    drawRoundedRect(ctx, 56, 56, W - 112, H - 112, 48);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 4. Top Brand Header
    ctx.fillStyle = '#a5b4fc';
    ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('FOCUSFLOW & FINANCE', 112, 162);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.font = '600 26px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(data.date, W - 112, 162);

    // Editorial Headline
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 66px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Daily Proof', 112, 278);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.font = '500 32px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(data.userName || 'FocusFlow Member', 112, 334);

    // 5. Center Hero Score Ring
    const cx = W / 2;
    const cy = 690;
    const radius = 215;

    // Track ring
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 24;
    ctx.stroke();

    // Progress arc
    const scorePct = Math.max(0, Math.min(1, (data.productivityScore || 0) / 100));
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + Math.PI * 2 * scorePct;
    const ringGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
    ringGrad.addColorStop(0, '#818cf8');
    ringGrad.addColorStop(1, '#34d399');
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.strokeStyle = ringGrad;
    ctx.lineWidth = 24;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Score digits
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 132px "JetBrains Mono", monospace';
    ctx.fillText(String(data.productivityScore), cx, cy + 36);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
    ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('PRODUCTIVITY INDEX / 100', cx, cy + 92);

    // 6. 2x2 Frosted Stat Grid
    const focusHours = Math.floor((data.totalPomodoroMinutes || 0) / 60);
    const focusRem = (data.totalPomodoroMinutes || 0) % 60;
    const focusLabel = focusHours > 0 ? `${focusHours}h ${focusRem}m` : `${focusRem}m`;
    const curr = data.currency || '₹';
    const savedAmt = ((data.moneySavedPaise || 0) / 100).toLocaleString(undefined, {
      maximumFractionDigits: 0,
    });

    const stats = [
      {
        label: 'DEEP FOCUS',
        value: focusLabel,
        sub: `${data.pomodoroSessionsCount} sessions`,
        accent: '#818cf8',
      },
      {
        label: 'TASKS SHIPPED',
        value: String(data.completedTasksCount),
        sub: `${data.totalStudyMinutes}m study logged`,
        accent: '#34d399',
      },
      {
        label: 'ACTIVE STREAK',
        value: `${data.currentStreak}d`,
        sub: 'Consistent flow',
        accent: '#fbbf24',
      },
      hideFinancials
        ? {
            label: 'HABITS DONE',
            value: String(data.completedHabitsCount ?? 0),
            sub: 'Private finance mode',
            accent: '#38bdf8',
          }
        : {
            label: 'CAPITAL CONSERVED',
            value: `${curr}${savedAmt}`,
            sub: `Spent ${curr}${Math.round((data.dailyExpensePaise || 0) / 100)} today`,
            accent: '#34d399',
          },
    ];

    const cardW = 414;
    const cardH = 264;
    const gap = 28;
    const startX = 112;
    const startY = 1020;

    stats.forEach((st, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = startX + col * (cardW + gap);
      const y = startY + row * (cardH + gap);

      drawRoundedRect(ctx, x, y, cardW, cardH, 32);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Top accent dot
      ctx.beginPath();
      ctx.arc(x + 42, y + 48, 8, 0, Math.PI * 2);
      ctx.fillStyle = st.accent;
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
      ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(st.label, x + 64, y + 56);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 66px "JetBrains Mono", monospace';
      ctx.fillText(st.value, x + 36, y + 158);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
      ctx.font = '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(st.sub, x + 36, y + 216);
    });

    // 7. Bottom Footer Manifesto
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.font = '600 30px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Build quietly. Compound daily.', cx, 1730);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText('FOCUSFLOW OS · ZERO-AI DETERMINISTIC ENGINE', cx, 1785);

    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `focusflow-story-9x16-${data.date}.png`;
    link.href = dataUrl;
    link.click();
  };

  const handleDownloadThermalReceipt = () => {
    haptics.success();
    const canvas = document.createElement('canvas');
    const width = 480;
    const height = hideFinancials ? 580 : 680;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#faf8f5';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#171717';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('FOCUSFLOW & FINANCE', width / 2, 40);

    ctx.font = '12px monospace';
    ctx.fillText('DAILY PRODUCTIVITY RECEIPT', width / 2, 60);
    ctx.fillText('=========================================', width / 2, 80);

    ctx.textAlign = 'left';
    ctx.font = '12px monospace';
    ctx.fillText(`DATE: ${data.date}`, 30, 110);
    ctx.fillText(`USER: ${data.userName || 'Student'}`, 30, 130);
    ctx.fillText(`TERMINAL: #FF-V18-STATION`, 30, 150);
    ctx.fillText('-----------------------------------------', 30, 170);

    let y = 195;
    ctx.fillText('METRIC                       VALUE', 30, y);
    y += 20;
    ctx.fillText('-----------------------------------------', 30, y);
    y += 25;

    ctx.fillText(`DEEP WORK FOCUS              ${data.totalPomodoroMinutes} MIN`, 30, y);
    y += 22;
    ctx.fillText(`POMODORO SESSIONS            ${data.pomodoroSessionsCount} SESS`, 30, y);
    y += 22;
    ctx.fillText(`STUDY LOGGED                 ${data.totalStudyMinutes} MIN`, 30, y);
    y += 22;
    ctx.fillText(`TASKS COMPLETED              ${data.completedTasksCount} ITEMS`, 30, y);
    y += 22;
    ctx.fillText(`ACTIVE FLOW STREAK           ${data.currentStreak} DAYS`, 30, y);
    y += 25;

    if (!hideFinancials && (data.moneySavedPaise !== undefined || data.dailyExpensePaise !== undefined)) {
      ctx.fillText('-----------------------------------------', 30, y);
      y += 25;
      const expense = ((data.dailyExpensePaise || 0) / 100).toFixed(2);
      const saved = ((data.moneySavedPaise || 0) / 100).toFixed(2);
      ctx.fillText(`DAILY EXPENSES               ${data.currency || '₹'} ${expense}`, 30, y);
      y += 22;
      ctx.fillText(`SAVED CAPITAL                ${data.currency || '₹'} ${saved}`, 30, y);
      y += 25;
    }

    ctx.fillText('=========================================', 30, y);
    y += 25;
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`PRODUCTIVITY SCORE:          ${data.productivityScore} / 100`, 30, y);
    y += 35;

    ctx.font = '24px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('|||| ||| |||||| |||| |||||| |||||', width / 2, y);
    y += 22;
    ctx.font = '10px monospace';
    ctx.fillText('THANK YOU FOR BUILDING YOUR FUTURE', width / 2, y);

    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `focusflow-receipt-${data.date}.png`;
    link.href = dataUrl;
    link.click();
  };

  const handleShare = async () => {
    haptics.tap();
    const shareText = `Today on FocusFlow: ${data.totalPomodoroMinutes}m Deep Focus, ${data.completedTasksCount} tasks completed, ${data.currentStreak} day streak! Score: ${data.productivityScore}/100.`;
    const copyText = `FocusFlow Summary (${data.date})\nDeep Focus: ${data.totalPomodoroMinutes}m\nTasks: ${data.completedTasksCount}\nStreak: ${data.currentStreak} days\nScore: ${data.productivityScore}/100`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: `FocusFlow Daily Summary - ${data.date}`,
          text: shareText,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(copyText);
      setIsCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setIsCopied(false), 2500);
    } catch {
      // Clipboard unavailable
    }
  };

  const focusHours = Math.floor((data.totalPomodoroMinutes || 0) / 60);
  const focusRem = (data.totalPomodoroMinutes || 0) % 60;
  const focusFormatted = focusHours > 0 ? `${focusHours}h ${focusRem}m` : `${focusRem}m`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)] p-4 sm:p-5 space-y-4 shadow-2xl my-auto">
        {/* Modal Top Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--ff-border-color)] pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="p-2 rounded-xl bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] shrink-0">
              {variant === 'story' ? <Smartphone className="w-4 h-4" /> : <Receipt className="w-4 h-4" />}
            </span>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] truncate">
              {variant === 'story' ? '9:16 Shareable Story Card' : "Today's Focus Receipt"}
            </h3>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setHideFinancials(!hideFinancials)}
              className="px-2 py-1 rounded-lg text-xs font-medium text-[var(--ff-text-muted)] hover:bg-[var(--ff-surface-muted)] flex items-center gap-1"
              title={hideFinancials ? 'Show Financials' : 'Hide Financials'}
            >
              {hideFinancials ? <EyeOff className="w-3.5 h-3.5 text-amber-400" /> : <Eye className="w-3.5 h-3.5" />}
              <span className="text-[11px]">{hideFinancials ? 'Private' : 'All'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-1.5 rounded-lg text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-muted)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Switcher: 9:16 Story Card vs Thermal Receipt */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
          <button
            type="button"
            onClick={() => {
              haptics.tap();
              setVariant('story');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              variant === 'story'
                ? 'bg-[var(--ff-accent)] text-[var(--ff-accent-contrast)] shadow-sm'
                : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>9:16 Story Card</span>
          </button>
          <button
            type="button"
            onClick={() => {
              haptics.tap();
              setVariant('receipt');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
              variant === 'receipt'
                ? 'bg-[var(--ff-accent)] text-[var(--ff-accent-contrast)] shadow-sm'
                : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Thermal Receipt</span>
          </button>
        </div>

        {variant === 'story' ? (
          /* Branded 9:16 Editorial Story Card Preview */
          <div
            className="relative mx-auto w-full max-w-[270px] aspect-[9/16] rounded-3xl overflow-hidden border border-white/10 p-5 flex flex-col justify-between text-white select-none shadow-2xl"
            style={{
              background:
                'radial-gradient(240px circle at 18% 18%, rgba(99,102,241,0.34), transparent 68%), radial-gradient(220px circle at 84% 82%, rgba(16,185,129,0.26), transparent 68%), linear-gradient(160deg, #05060b 0%, #0b0e1a 52%, #05070e 100%)',
            }}
          >
            {/* Header */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[9px] font-bold tracking-widest uppercase">
                <span className="text-indigo-300">FocusFlow &amp; Finance</span>
                <span className="font-mono text-white/55">{data.date}</span>
              </div>
              <div className="text-lg font-extrabold tracking-tight leading-tight">Daily Proof</div>
              <div className="text-[11px] text-white/60 truncate">
                {data.userName || 'FocusFlow Member'}
              </div>
            </div>

            {/* Score Gauge */}
            <div className="flex flex-col items-center justify-center my-1">
              <div className="relative w-28 h-28 flex items-center justify-center">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke="rgba(255,255,255,0.09)"
                    strokeWidth="8"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke="url(#ffStoryGrad)"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={314}
                    strokeDashoffset={314 * (1 - Math.max(0, Math.min(1, data.productivityScore / 100)))}
                  />
                  <defs>
                    <linearGradient id="ffStoryGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#818cf8" />
                      <stop offset="100%" stopColor="#34d399" />
                    </linearGradient>
                  </defs>
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-3xl font-black font-mono tabular-nums leading-none">
                    {data.productivityScore}
                  </span>
                  <span className="text-[8px] font-bold uppercase tracking-widest text-white/55 mt-1">
                    Index / 100
                  </span>
                </div>
              </div>
            </div>

            {/* 2x2 Glass Stat Grid */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-2.5">
                <div className="text-[8px] font-bold uppercase tracking-wider text-indigo-300">
                  Deep Focus
                </div>
                <div className="text-base font-extrabold font-mono tabular-nums mt-0.5">
                  {focusFormatted}
                </div>
                <div className="text-[9px] text-white/50">{data.pomodoroSessionsCount} sessions</div>
              </div>

              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-2.5">
                <div className="text-[8px] font-bold uppercase tracking-wider text-emerald-300">
                  Tasks Done
                </div>
                <div className="text-base font-extrabold font-mono tabular-nums mt-0.5">
                  {data.completedTasksCount}
                </div>
                <div className="text-[9px] text-white/50">{data.totalStudyMinutes}m study</div>
              </div>

              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-2.5">
                <div className="text-[8px] font-bold uppercase tracking-wider text-amber-300">
                  Flow Streak
                </div>
                <div className="text-base font-extrabold font-mono tabular-nums mt-0.5 flex items-center gap-1">
                  <span>{data.currentStreak}d</span>
                  <Flame className="w-3.5 h-3.5 text-amber-400" />
                </div>
                <div className="text-[9px] text-white/50">Active streak</div>
              </div>

              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-2.5">
                <div className="text-[8px] font-bold uppercase tracking-wider text-sky-300">
                  {hideFinancials ? 'Habits Done' : 'Conserved'}
                </div>
                <div className="text-base font-extrabold font-mono tabular-nums mt-0.5 truncate">
                  {hideFinancials
                    ? data.completedHabitsCount ?? 0
                    : `${data.currency || '₹'}${Math.round((data.moneySavedPaise || 0) / 100).toLocaleString()}`}
                </div>
                <div className="text-[9px] text-white/50">
                  {hideFinancials ? 'Private mode' : 'Net conserved'}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="text-center pt-1">
              <div className="text-[10px] font-semibold text-white/75">
                Build quietly. Compound daily.
              </div>
              <div className="text-[8px] font-mono tracking-widest text-white/35 uppercase mt-0.5">
                FocusFlow OS · 1080×1920 HD
              </div>
            </div>
          </div>
        ) : (
          /* Thermal Supermarket Receipt Container */
          <div
            ref={receiptCardRef}
            className="relative mx-auto w-full max-w-sm rounded-lg bg-[#faf8f5] text-neutral-900 font-mono text-xs p-5 sm:p-6 shadow-md border-t-4 border-dashed border-neutral-300 border-b-4 select-none"
          >
            <div className="text-center space-y-1 pb-3 border-b border-dashed border-neutral-400">
              <div className="font-extrabold text-sm tracking-wider">FOCUSFLOW &amp; FINANCE</div>
              <div className="text-[10px] tracking-widest text-neutral-600">DAILY PRODUCTIVITY RECEIPT</div>
              <div className="text-[9px] text-neutral-500 pt-1">
                DATE: {data.date} · TERMINAL: #FF-01
              </div>
            </div>

            <div className="py-2.5 text-[11px] space-y-0.5 border-b border-dashed border-neutral-400">
              <div className="flex justify-between">
                <span className="text-neutral-500">USER:</span>
                <span className="font-bold">{data.userName || 'FocusFlow Member'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">STATION:</span>
                <span>Personal Command Station</span>
              </div>
            </div>

            <div className="py-3 space-y-2 border-b border-dashed border-neutral-400 text-[11px]">
              <div className="flex justify-between">
                <span>DEEP WORK FOCUS</span>
                <span className="font-bold">{data.totalPomodoroMinutes} MIN</span>
              </div>
              <div className="flex justify-between">
                <span>POMODORO SESSIONS</span>
                <span className="font-bold">{data.pomodoroSessionsCount} SESS</span>
              </div>
              <div className="flex justify-between">
                <span>STUDY LOGGED</span>
                <span className="font-bold">{data.totalStudyMinutes} MIN</span>
              </div>
              <div className="flex justify-between">
                <span>TASKS COMPLETED</span>
                <span className="font-bold">{data.completedTasksCount} ITEMS</span>
              </div>
              <div className="flex justify-between items-center">
                <span>ACTIVE FLOW STREAK</span>
                <span className="font-bold text-emerald-700 inline-flex items-center gap-1">
                  {data.currentStreak} DAYS
                  <Flame className="w-3 h-3 text-amber-600" />
                </span>
              </div>

              {!hideFinancials && (data.moneySavedPaise !== undefined || data.dailyExpensePaise !== undefined) && (
                <>
                  <div className="pt-2 border-t border-dotted border-neutral-300" />
                  <div className="flex justify-between text-neutral-700">
                    <span>DAILY EXPENDITURE</span>
                    <span className="font-mono">
                      {data.currency || '₹'} {((data.dailyExpensePaise || 0) / 100).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-800 font-bold">
                    <span>CAPITAL CONSERVED</span>
                    <span className="font-mono">
                      {data.currency || '₹'} {((data.moneySavedPaise || 0) / 100).toFixed(2)}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="py-3 text-center space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                Productivity Index
              </div>
              <div className="text-2xl font-black tracking-tight text-neutral-900">
                {data.productivityScore} <span className="text-xs font-normal text-neutral-500">/ 100</span>
              </div>
            </div>

            <div className="pt-2 text-center border-t border-dashed border-neutral-400 space-y-1.5">
              <div className="text-lg tracking-[0.25em] text-neutral-800 font-mono select-none">
                ||| | ||||| || |||||| | |||
              </div>
              <div className="text-[9px] uppercase tracking-wider text-neutral-500">
                KEEP BUILDING. THE COMPOUND EFFECT IS REAL.
              </div>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <ThemeButton variant="secondary" size="sm" onClick={handleShare}>
            {isCopied ? (
              <>
                <Check className="w-3.5 h-3.5 mr-1 text-emerald-400" />
                Copied!
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5 mr-1" />
                Share
              </>
            )}
          </ThemeButton>

          <ThemeButton
            variant="primary"
            size="sm"
            onClick={variant === 'story' ? handleDownloadStoryCard : handleDownloadThermalReceipt}
          >
            <Download className="w-3.5 h-3.5 mr-1" />
            {variant === 'story' ? 'Download 9:16 PNG' : 'Download Receipt PNG'}
          </ThemeButton>
        </div>
      </div>
    </div>
  );
};
