import React, { useEffect, useRef } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ThemeModal } from '../ui/ThemePrimitives.tsx';

interface ShortcutCheatSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpen: () => void;
}

const SHORTCUT_GROUPS = [
  {
    title: 'Global Navigation (Press G, then key)',
    items: [
      { keys: 'G → D', desc: 'Go to Dashboard' },
      { keys: 'G → F', desc: 'Go to Focus & Pomodoro' },
      { keys: 'G → T', desc: 'Go to Task Manager' },
      { keys: 'G → S', desc: 'Go to Study OS' },
      { keys: 'G → H', desc: 'Go to 3D My Home' },
      { keys: 'G → N', desc: 'Go to Finance Overview' },
      { keys: 'G → A', desc: 'Go to Analytics & Reports' },
    ],
  },
  {
    title: 'Power Tools & Focus Controls',
    items: [
      { keys: '⌘ / Ctrl + K', desc: 'Open Global Command Palette' },
      { keys: '?', desc: 'Toggle Keyboard Shortcuts Guide' },
      { keys: 'Space / F', desc: 'Start or Pause Focus Timer (on Focus tab)' },
      { keys: 'S / R', desc: 'Skip or Reset Focus Interval (on Focus tab)' },
      { keys: '1 / 2 / 3', desc: 'SM-2 Flashcard Recall Rating (Hard / Good / Easy)' },
    ],
  },
];

export const ShortcutCheatSheetModal: React.FC<ShortcutCheatSheetModalProps> = ({
  isOpen,
  onClose,
  onOpen,
}) => {
  const { setCurrentTab, showToast } = useApp();
  const gChordTimerRef = useRef<number | null>(null);
  const gPressedRef = useRef(false);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;

      if (e.key === '?') {
        e.preventDefault();
        if (isOpen) onClose();
        else onOpen();
        return;
      }

      if (e.key === 'Escape' && isOpen) {
        onClose();
        return;
      }

      const lower = e.key.toLowerCase();
      if (gPressedRef.current) {
        gPressedRef.current = false;
        if (gChordTimerRef.current) window.clearTimeout(gChordTimerRef.current);
        const tabMap: Record<string, { tab: string; label: string }> = {
          d: { tab: 'dashboard', label: 'Dashboard' },
          f: { tab: 'focus', label: 'Focus & Pomodoro' },
          t: { tab: 'tasks', label: 'Tasks' },
          s: { tab: 'study', label: 'Study OS' },
          h: { tab: 'my_home', label: '3D My Home' },
          n: { tab: 'finance', label: 'Finance' },
          a: { tab: 'analytics', label: 'Analytics' },
        };
        const match = tabMap[lower];
        if (match) {
          e.preventDefault();
          setCurrentTab(match.tab as any);
          showToast(`Jumped to ${match.label}`, 'info');
        }
        return;
      }

      if (lower === 'g') {
        gPressedRef.current = true;
        if (gChordTimerRef.current) window.clearTimeout(gChordTimerRef.current);
        gChordTimerRef.current = window.setTimeout(() => {
          gPressedRef.current = false;
        }, 900);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (gChordTimerRef.current) window.clearTimeout(gChordTimerRef.current);
    };
  }, [isOpen, onClose, onOpen, setCurrentTab, showToast]);

  return (
    <ThemeModal
      isOpen={isOpen}
      onClose={onClose}
      title="Keyboard Shortcuts & Quick Navigation"
      subtitle="Navigate FocusFlow without touching your mouse"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {SHORTCUT_GROUPS.map((group) => (
          <div key={group.title} className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)] flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
              {group.title}
            </h4>
            <div className="divide-y divide-[var(--ff-border-color)] rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] overflow-hidden">
              {group.items.map((item) => (
                <div
                  key={item.keys}
                  className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="text-[var(--ff-text-secondary)]">{item.desc}</span>
                  <kbd className="px-2 py-0.5 rounded-md bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] font-mono text-[11px] font-bold text-[var(--ff-text-primary)] shrink-0">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--ff-accent)] text-white"
          >
            <X className="w-3.5 h-3.5" /> Close
          </button>
        </div>
      </div>
    </ThemeModal>
  );
};
