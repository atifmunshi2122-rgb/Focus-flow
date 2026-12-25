import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Square,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { useTimerStore } from '../../context/timerStore.ts';
import { api } from '../../lib/api.ts';
import type { Task } from '../../types/index.ts';

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface DocumentPictureInPictureAPI {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
  window?: Window | null;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureAPI;
  }
}

export function isDocumentPipSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function')
  );
}

type PipListener = (win: Window | null) => void;
let activePipWindow: Window | null = null;
const pipListeners = new Set<PipListener>();

function notifyPipListeners() {
  for (const fn of pipListeners) fn(activePipWindow);
}

function copyDocumentStyles(targetDoc: Document) {
  for (const styleSheet of Array.from(document.styleSheets)) {
    try {
      const cssRules = Array.from(styleSheet.cssRules)
        .map((rule) => rule.cssText)
        .join('\n');
      const style = targetDoc.createElement('style');
      style.textContent = cssRules;
      targetDoc.head.appendChild(style);
    } catch {
      if (styleSheet.href) {
        const link = targetDoc.createElement('link');
        link.rel = 'stylesheet';
        link.href = styleSheet.href;
        targetDoc.head.appendChild(link);
      }
    }
  }
  // Mirror root CSS theme variables and dark/light classes
  targetDoc.documentElement.className = document.documentElement.className;
  const rootStyle = document.documentElement.getAttribute('style');
  if (rootStyle) {
    targetDoc.documentElement.setAttribute('style', rootStyle);
  }
}

export async function toggleDocumentPipWindow(onUnsupported?: () => void): Promise<boolean> {
  if (activePipWindow && !activePipWindow.closed) {
    activePipWindow.close();
    activePipWindow = null;
    notifyPipListeners();
    return false;
  }
  if (!isDocumentPipSupported() || !window.documentPictureInPicture) {
    onUnsupported?.();
    return false;
  }
  try {
    const pipWin = await window.documentPictureInPicture.requestWindow({
      width: 340,
      height: 390,
    });
    pipWin.document.title = 'FocusFlow Mini Timer';
    copyDocumentStyles(pipWin.document);
    pipWin.document.body.style.margin = '0';
    pipWin.document.body.style.background = 'var(--ff-bg-primary, #0b0f17)';
    pipWin.document.body.style.color = 'var(--ff-text-primary, #f8fafc)';
    pipWin.document.body.style.fontFamily = 'var(--ff-font-sans, system-ui, sans-serif)';

    pipWin.addEventListener('pagehide', () => {
      activePipWindow = null;
      notifyPipListeners();
    });

    activePipWindow = pipWin;
    notifyPipListeners();
    return true;
  } catch {
    onUnsupported?.();
    return false;
  }
}

export function useDocumentPipWindow(): Window | null {
  const [win, setWin] = useState<Window | null>(() => activePipWindow);
  useEffect(() => {
    const handler: PipListener = (next) => setWin(next);
    pipListeners.add(handler);
    return () => {
      pipListeners.delete(handler);
    };
  }, []);
  return win;
}

/**
 * Mounted once at app root so the Document Picture-in-Picture window stays
 * alive and synced even when navigating across tabs.
 */
export const DocumentPipMiniTimerHost: React.FC = () => {
  const pipWindow = useDocumentPipWindow();
  const {
    isRunning,
    timeLeft,
    totalDuration,
    stopwatchElapsed,
    timerEngine,
    timerMode,
  } = useTimerStore();
  const {
    activeTask,
    activeStudySubjectCode,
    startTimer,
    pauseTimer,
    resetTimer,
    skipInterval,
    refreshKey,
    triggerRefresh,
    showToast,
  } = useApp();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!pipWindow) return;
    let cancelled = false;
    api
      .getTasks()
      .then((list) => {
        if (!cancelled) {
          setTasks((list || []).filter((t) => t.status !== 'completed' && !t.deletedAt).slice(0, 6));
        }
      })
      .catch(() => {
        if (!cancelled) setTasks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [pipWindow, refreshKey]);

  if (!pipWindow || pipWindow.closed) return null;

  const displayTime = formatClock(timerEngine === 'stopwatch' ? stopwatchElapsed : timeLeft);
  const progressPct =
    timerEngine === 'stopwatch'
      ? Math.min(100, Math.round((stopwatchElapsed / 3600) * 100))
      : totalDuration > 0
        ? Math.min(100, Math.max(0, Math.round(((totalDuration - timeLeft) / totalDuration) * 100)))
        : 0;

  const modeLabel =
    timerEngine === 'stopwatch'
      ? 'Stopwatch'
      : timerMode === 'work'
        ? 'Deep Focus'
        : timerMode === 'short_break'
          ? 'Short Break'
          : 'Long Break';

  const handleToggleTask = async (task: Task) => {
    try {
      await api.updateTask(task.id, { status: 'completed' });
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      triggerRefresh();
    } catch {
      showToast('Could not update task', 'error');
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTaskTitle.trim();
    if (!clean || adding) return;
    setAdding(true);
    try {
      await api.createTask({ title: clean, priority: 'medium', category: 'General' });
      setNewTaskTitle('');
      triggerRefresh();
    } catch {
      showToast('Could not add task', 'error');
    } finally {
      setAdding(false);
    }
  };

  return createPortal(
    <div className="min-h-screen flex flex-col justify-between p-3.5 bg-[var(--ff-bg-primary,#0b0f17)] text-[var(--ff-text-primary,#f8fafc)] select-none">
      {/* Header + Mode */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
            <span className={`w-1.5 h-1.5 rounded-full ${isRunning ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
            {modeLabel}
          </span>
          <button
            type="button"
            onClick={() => void toggleDocumentPipWindow()}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition"
            title="Close Mini Timer"
            aria-label="Close Mini Timer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Countdown Clock */}
        <div className="rounded-2xl p-3 bg-[var(--ff-surface-elevated,#111827)] border border-[var(--ff-border-color,rgba(255,255,255,0.1))] text-center space-y-2">
          <div className="font-mono tabular-nums text-4xl font-black tracking-tight">
            {displayTime}
          </div>
          {(activeTask?.title || activeStudySubjectCode) && (
            <div className="text-[11px] font-medium text-emerald-300 truncate px-2">
              {activeTask?.title || `Studying ${activeStudySubjectCode}`}
            </div>
          )}
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={isRunning ? pauseTimer : startTimer}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition cursor-pointer"
            >
              {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              {isRunning ? 'Pause' : 'Start'}
            </button>
            <button
              type="button"
              onClick={resetTimer}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 transition cursor-pointer"
              title="Reset Timer"
              aria-label="Reset Timer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            {timerEngine === 'pomodoro' && (
              <button
                type="button"
                onClick={skipInterval}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 transition cursor-pointer"
                title="Skip Phase"
                aria-label="Skip Phase"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Active Task Checklist */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 px-0.5">
            <span className="flex items-center gap-1">
              <CheckSquare className="w-3 h-3 text-indigo-400" /> Up Next Checklist
            </span>
            <span>{tasks.length}</span>
          </div>
          <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
            {tasks.length === 0 ? (
              <p className="text-[11px] text-slate-400 px-1 py-2">All pending tasks cleared.</p>
            ) : (
              tasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void handleToggleTask(t)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--ff-surface-elevated,#111827)] hover:bg-white/10 border border-[var(--ff-border-color,rgba(255,255,255,0.08))] text-left text-xs transition cursor-pointer group"
                >
                  <Square className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-400 shrink-0" />
                  <span className="truncate flex-1">{t.title}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Inline Quick Task Input */}
      <form onSubmit={(e) => void handleQuickAdd(e)} className="flex items-center gap-1.5 pt-2">
        <input
          type="text"
          value={newTaskTitle}
          onChange={(e) => setNewTaskTitle(e.target.value)}
          placeholder="Quick add task..."
          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-[var(--ff-surface-elevated,#111827)] border border-[var(--ff-border-color,rgba(255,255,255,0.12))] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-400"
        />
        <button
          type="submit"
          disabled={adding || !newTaskTitle.trim()}
          className="p-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white transition cursor-pointer"
          aria-label="Add task"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>,
    pipWindow.document.body
  );
};

interface DocumentPipTriggerButtonProps {
  compact?: boolean;
  className?: string;
}

export const DocumentPipTriggerButton: React.FC<DocumentPipTriggerButtonProps> = ({
  compact = false,
  className = '',
}) => {
  const { showToast } = useApp();
  const pipWindow = useDocumentPipWindow();
  const active = Boolean(pipWindow && !pipWindow.closed);

  const handleClick = () => {
    void toggleDocumentPipWindow(() => {
      showToast(
        'Always-on-top Picture-in-Picture requires Chrome, Arc, Edge, or Brave on desktop.',
        'info'
      );
    });
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`cursor-pointer p-1.5 rounded-full transition ${
          active
            ? 'bg-indigo-500/35 text-indigo-200'
            : 'bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300'
        } ${className}`}
        title={active ? 'Close Floating Mini Timer (PiP)' : 'Pop out Always-on-Top Mini Timer (PiP)'}
        aria-label={active ? 'Close Floating Mini Timer' : 'Open Floating Mini Timer'}
      >
        <PictureInPicture2 className="w-3.5 h-3.5" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`p-2 rounded-lg border transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center ${
        active
          ? 'border-[var(--ff-accent)] bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]'
          : 'border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]'
      } ${className}`}
      title={active ? 'Close Always-on-Top Mini Timer (PiP)' : 'Pop out Always-on-Top Floating Mini Timer (Mac PiP)'}
      aria-label={active ? 'Close Floating Mini Timer' : 'Pop out Floating Mini Timer'}
    >
      <PictureInPicture2 className="w-4 h-4" />
    </button>
  );
};
