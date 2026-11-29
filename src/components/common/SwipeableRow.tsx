import React, { useRef, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { triggerHaptic } from '../../lib/haptics.ts';

interface SwipeableRowProps {
  onSwipeRight?: () => void;
  onSwipeLeft?: () => void;
  rightLabel?: string;
  leftLabel?: string;
  disabled?: boolean;
  children: React.ReactNode;
}

const TRIGGER_THRESHOLD = 78;
const MAX_TRANSLATE = 112;

/**
 * Touch-first mobile swipe wrapper:
 * - Swipe right -> Complete / Done (emerald)
 * - Swipe left -> Move to Trash (rose)
 * Completely inert for mouse clicks/desktop drag-and-drop.
 */
export const SwipeableRow: React.FC<SwipeableRowProps> = ({
  onSwipeRight,
  onSwipeLeft,
  rightLabel = 'Done',
  leftLabel = 'Trash',
  disabled = false,
  children,
}) => {
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const lockedHorizontalRef = useRef(false);
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  if (disabled || (!onSwipeRight && !onSwipeLeft)) {
    return <>{children}</>;
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    lockedHorizontalRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startXRef.current === null || startYRef.current === null) return;
    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;

    if (!lockedHorizontalRef.current) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
        startXRef.current = null;
        startYRef.current = null;
        return;
      }
      if (Math.abs(dx) > 14) {
        lockedHorizontalRef.current = true;
        setDragging(true);
      } else {
        return;
      }
    }

    let next = dx;
    if (next > 0 && !onSwipeRight) next = 0;
    if (next < 0 && !onSwipeLeft) next = 0;
    next = Math.max(-MAX_TRANSLATE, Math.min(MAX_TRANSLATE, next));
    setOffsetX(next);
  };

  const handleTouchEnd = () => {
    if (lockedHorizontalRef.current) {
      if (offsetX >= TRIGGER_THRESHOLD && onSwipeRight) {
        triggerHaptic('success');
        onSwipeRight();
      } else if (offsetX <= -TRIGGER_THRESHOLD && onSwipeLeft) {
        triggerHaptic('warning');
        onSwipeLeft();
      }
    }
    startXRef.current = null;
    startYRef.current = null;
    lockedHorizontalRef.current = false;
    setDragging(false);
    setOffsetX(0);
  };

  return (
    <div
      className="relative overflow-hidden rounded-[var(--ff-radius-card,16px)] touch-pan-y"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {/* Background Action Reveals (Only visible while swiping on touch devices) */}
      {offsetX !== 0 && (
        <div className="absolute inset-0 flex items-center justify-between px-4 pointer-events-none select-none">
          <div
            className={`flex items-center gap-1.5 text-xs font-bold transition-opacity ${
              offsetX > 18 ? 'opacity-100 text-emerald-400' : 'opacity-0'
            }`}
          >
            <span className="w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
              <Check className="w-4 h-4" />
            </span>
            <span>{rightLabel}</span>
          </div>

          <div
            className={`flex items-center gap-1.5 text-xs font-bold transition-opacity ${
              offsetX < -18 ? 'opacity-100 text-rose-400' : 'opacity-0'
            }`}
          >
            <span>{leftLabel}</span>
            <span className="w-7 h-7 rounded-full bg-rose-500/20 border border-rose-400/40 flex items-center justify-center">
              <Trash2 className="w-4 h-4" />
            </span>
          </div>
        </div>
      )}

      <div
        style={{
          transform: offsetX !== 0 ? `translateX(${offsetX}px)` : undefined,
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
};
