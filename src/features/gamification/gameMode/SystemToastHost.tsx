import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Swords, X } from 'lucide-react';
import { SYSTEM_TOAST_EVENT, type SystemToastPayload } from './gameModeStore.ts';

export const SystemToastHost: React.FC = () => {
  const [toasts, setToasts] = useState<SystemToastPayload[]>([]);

  useEffect(() => {
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent<SystemToastPayload>).detail;
      if (!detail) return;
      setToasts((prev) => [detail, ...prev].slice(0, 3));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== detail.id));
      }, 4500);
    };
    window.addEventListener(SYSTEM_TOAST_EVENT, onToast);
    return () => window.removeEventListener(SYSTEM_TOAST_EVENT, onToast);
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed top-[calc(4.5rem+env(safe-area-inset-top))] left-1/2 z-[65] flex w-[min(28rem,calc(100vw-1rem))] -translate-x-1/2 flex-col gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, scaleY: 0.85, y: -8 }}
            animate={{ opacity: 1, scaleY: 1, y: 0 }}
            exit={{ opacity: 0, scaleY: 0.85, y: -8 }}
            transition={{ duration: 0.18 }}
            onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
            className="pointer-events-auto cursor-pointer rounded-xl border bg-slate-950/90 p-3.5 text-slate-100 shadow-2xl backdrop-blur-md"
            style={{ borderColor: t.accentHex }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-widest" style={{ color: t.accentHex }}>
                <Swords className="h-3.5 w-3.5" />
                <span>{t.systemTag}</span>
              </div>
              <X className="h-3.5 w-3.5 opacity-60" />
            </div>
            <div className="mt-1 text-sm font-bold text-slate-50">{t.headline}</div>
            {t.rewards.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {t.rewards.map((r, i) => (
                  <span
                    key={i}
                    className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[11px] font-medium text-slate-100"
                  >
                    {r}
                  </span>
                ))}
              </div>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
