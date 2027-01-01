import React, { useRef, useState } from 'react';
import { ArrowRight, Check, KeyRound, Loader2 } from 'lucide-react';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'motion/react';
import {
  FOCUSFLOW_ID_LENGTH,
  hasDisallowedFocusFlowIdChars,
  sanitizeFocusFlowIdInput,
} from './focusFlowIdValidation.ts';

export { FOCUSFLOW_ID_LENGTH, sanitizeFocusFlowIdInput };

interface FocusFlowIdLoginProps {
  value: string;
  onChange: (nextValue: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  isLoading: boolean;
  isSuccess?: boolean;
  disabled: boolean;
  hasError: boolean;
  reduceMotion: boolean;
  isLightMode?: boolean;
}

/**
 * Six-position FocusFlow ID authentication input:
 * - Six visually distinct, directly focusable character slots
 * - Auto-uppercase and strict A-Z / 0-9 character filtering
 * - Full keyboard navigation (auto-advance, Backspace step-back, ArrowLeft/Right, Home/End)
 * - Smart multi-character paste support across all 6 positions
 * - Preserves the ID-only backend authentication contract (no password field)
 */
export const FocusFlowIdLogin: React.FC<FocusFlowIdLoginProps> = ({
  value,
  onChange,
  onSubmit,
  isLoading,
  isSuccess = false,
  disabled,
  hasError,
  reduceMotion,
  isLightMode = false,
}) => {
  const cellRefs = useRef<Array<HTMLInputElement | null>>([]);
  const submitBtnRef = useRef<HTMLButtonElement | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [filteredNotice, setFilteredNotice] = useState(false);

  const magX = useMotionValue(0);
  const magY = useMotionValue(0);
  const springX = useSpring(magX, { stiffness: 320, damping: 24 });
  const springY = useSpring(magY, { stiffness: 320, damping: 24 });

  const isIdValid = value.length === FOCUSFLOW_ID_LENGTH;

  const focusCell = (index: number) => {
    const clamped = Math.max(0, Math.min(FOCUSFLOW_ID_LENGTH - 1, index));
    cellRefs.current[clamped]?.focus();
    cellRefs.current[clamped]?.select();
  };

  const handleBtnPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (
      reduceMotion ||
      disabled ||
      !isIdValid ||
      e.pointerType === 'touch' ||
      !submitBtnRef.current
    ) {
      return;
    }
    const rect = submitBtnRef.current.getBoundingClientRect();
    magX.set(((e.clientX - rect.left) / rect.width - 0.5) * 6);
    magY.set(((e.clientY - rect.top) / rect.height - 0.5) * 4);
  };

  const handleBtnPointerLeave = () => {
    magX.set(0);
    magY.set(0);
  };

  const updateFromCell = (index: number, rawInput: string) => {
    if (hasDisallowedFocusFlowIdChars(rawInput)) {
      setFilteredNotice(true);
    } else if (filteredNotice) {
      setFilteredNotice(false);
    }

    const cleaned = sanitizeFocusFlowIdInput(rawInput);
    const chars = value.padEnd(FOCUSFLOW_ID_LENGTH, ' ').split('');

    if (!cleaned) {
      chars[index] = '';
      const compact = chars.join('').replace(/\s+/g, '').slice(0, FOCUSFLOW_ID_LENGTH);
      onChange(compact);
      return;
    }

    if (cleaned.length > 1) {
      // Multi-character input (autofill or mobile keyboard suggestion)
      if (index === 0 || cleaned.length === FOCUSFLOW_ID_LENGTH) {
        onChange(cleaned);
        focusCell(Math.min(cleaned.length, FOCUSFLOW_ID_LENGTH - 1));
        return;
      }
      for (let offset = 0; offset < cleaned.length && index + offset < FOCUSFLOW_ID_LENGTH; offset++) {
        chars[index + offset] = cleaned[offset];
      }
      const next = chars.join('').replace(/\s+/g, '').slice(0, FOCUSFLOW_ID_LENGTH);
      onChange(next);
      focusCell(Math.min(index + cleaned.length, FOCUSFLOW_ID_LENGTH - 1));
      return;
    }

    // Single character typed
    const prefix = value.slice(0, index);
    const suffix = value.slice(index + 1);
    const next = sanitizeFocusFlowIdInput(`${prefix}${cleaned}${suffix}`);
    onChange(next);
    if (index < FOCUSFLOW_ID_LENGTH - 1) {
      focusCell(index + 1);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    setFilteredNotice(hasDisallowedFocusFlowIdChars(pasted));
    const cleaned = sanitizeFocusFlowIdInput(pasted);
    onChange(cleaned);
    focusCell(Math.min(cleaned.length, FOCUSFLOW_ID_LENGTH - 1));
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === ' ') {
      e.preventDefault();
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (index > 0) focusCell(index - 1);
      return;
    }

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (index < FOCUSFLOW_ID_LENGTH - 1) focusCell(index + 1);
      return;
    }

    if (e.key === 'Home') {
      e.preventDefault();
      focusCell(0);
      return;
    }

    if (e.key === 'End') {
      e.preventDefault();
      focusCell(Math.min(value.length, FOCUSFLOW_ID_LENGTH - 1));
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      if (value[index]) {
        const next = `${value.slice(0, index)}${value.slice(index + 1)}`;
        onChange(next);
      } else if (index > 0) {
        const prevIndex = index - 1;
        const next = `${value.slice(0, prevIndex)}${value.slice(index)}`;
        onChange(next);
        focusCell(prevIndex);
      }
      return;
    }

    if (e.key === 'Delete') {
      e.preventDefault();
      if (value[index]) {
        const next = `${value.slice(0, index)}${value.slice(index + 1)}`;
        onChange(next);
      }
    }
  };

  const handleCellFocus = (index: number) => {
    setFocusedIndex(index);
    // Keep sequential entry intuitive if user clicks an empty cell past the end
    if (index > value.length) {
      focusCell(value.length);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <label
            htmlFor="focusflow-id-input"
            className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] transition-colors ${
              isLightMode ? 'text-slate-700' : 'text-slate-200'
            }`}
          >
            <KeyRound
              className={`h-3.5 w-3.5 ${isLightMode ? 'text-[#2563EB]' : 'text-[#38BDF8]'}`}
              aria-hidden="true"
            />
            Login with FocusFlow ID
          </label>

          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] transition-colors duration-200 ${
              isIdValid
                ? isLightMode
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                  : 'border-[#38BDF8]/40 bg-[#38BDF8]/12 text-[#67E8F9]'
                : isLightMode
                  ? 'border-slate-200 bg-slate-100 text-slate-500'
                  : 'border-slate-300/12 bg-slate-200/[0.05] text-slate-400'
            }`}
          >
            {isIdValid && <Check className="h-3 w-3" aria-hidden="true" />}
            {value.length}/{FOCUSFLOW_ID_LENGTH}
          </span>
        </div>

        {/* Six Visually Distinct Interactive Character Positions */}
        <div
          role="group"
          aria-label="6-character FocusFlow ID"
          aria-describedby="focusflow-id-slots-hint"
          className="grid grid-cols-6 gap-2 sm:gap-2.5"
        >
          {Array.from({ length: FOCUSFLOW_ID_LENGTH }).map((_, idx) => {
            const char = value[idx] || '';
            const isSlotFocused = focusedIndex === idx;
            const isSlotFilled = Boolean(char);

            return (
              <div
                key={idx}
                className={`relative rounded-xl p-[1px] transition-all duration-200 motion-reduce:transition-none ${
                  hasError
                    ? 'bg-gradient-to-b from-rose-400/85 to-rose-600/80 shadow-[0_0_16px_-6px_rgba(244,63,94,0.45)]'
                    : isSlotFocused
                      ? 'bg-gradient-to-b from-[#67E8F9] via-[#38BDF8] to-[#2563EB] shadow-[0_0_20px_-6px_rgba(56,189,248,0.55)]'
                      : isSlotFilled
                        ? isIdValid
                          ? isLightMode
                            ? 'bg-gradient-to-b from-sky-400 to-blue-500'
                            : 'bg-gradient-to-b from-[#67E8F9]/65 to-[#2563EB]/55'
                          : isLightMode
                            ? 'bg-slate-400/80'
                            : 'bg-slate-200/30'
                        : isLightMode
                          ? 'bg-slate-300/85 hover:bg-slate-400'
                          : 'bg-slate-300/14 hover:bg-slate-200/24'
                }`}
              >
                <input
                  ref={(el) => {
                    cellRefs.current[idx] = el;
                  }}
                  id={idx === 0 ? 'focusflow-id-input' : `focusflow-id-char-${idx + 1}`}
                  name={idx === 0 ? 'focusFlowId' : `focusFlowId_${idx + 1}`}
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={FOCUSFLOW_ID_LENGTH}
                  value={char}
                  onChange={(e) => updateFromCell(idx, e.target.value)}
                  onPaste={handlePaste}
                  onKeyDown={(e) => handleKeyDown(idx, e)}
                  onFocus={() => handleCellFocus(idx)}
                  onBlur={() => setFocusedIndex((prev) => (prev === idx ? null : prev))}
                  disabled={disabled}
                  aria-label={`FocusFlow ID character ${idx + 1} of ${FOCUSFLOW_ID_LENGTH}`}
                  aria-invalid={hasError}
                  placeholder="·"
                  className={`flex h-12 sm:h-[52px] w-full rounded-[11px] text-center font-mono text-lg sm:text-xl font-bold uppercase caret-[#38BDF8] transition-colors duration-150 focus:outline-none disabled:cursor-not-allowed disabled:opacity-55 ${
                    isLightMode
                      ? 'bg-white text-slate-950 placeholder:text-slate-300 focus:bg-sky-50/40'
                      : 'bg-[#070B13] text-[#F8FAFC] placeholder:text-slate-600 focus:bg-[#0B1220]'
                  }`}
                />
              </div>
            );
          })}
        </div>

        {/* Inline Helper & Character Validation Hint */}
        <div
          id="focusflow-id-slots-hint"
          className="mt-2 flex items-center justify-between text-[11px]"
        >
          <AnimatePresence mode="wait" initial={false}>
            {filteredNotice ? (
              <motion.span
                key="filtered-notice"
                initial={reduceMotion ? false : { opacity: 0, y: -2 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className={isLightMode ? 'text-amber-700 font-medium' : 'text-amber-300/90 font-medium'}
              >
                Letters A–Z and numbers 0–9 only.
              </motion.span>
            ) : (
              <motion.span
                key="default-hint"
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className={isLightMode ? 'text-slate-500' : 'text-slate-400'}
              >
                6-character alphanumeric ID · auto-uppercased
              </motion.span>
            )}
          </AnimatePresence>

          {value.length > 0 && !disabled && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setFilteredNotice(false);
                focusCell(0);
              }}
              className={`font-medium transition-colors focus:outline-none focus-visible:underline cursor-pointer ${
                isLightMode
                  ? 'text-slate-500 hover:text-slate-900'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Primary FocusFlow ID Submit Button */}
      <motion.button
        ref={submitBtnRef}
        type="submit"
        disabled={!isIdValid || disabled}
        aria-busy={isLoading}
        onPointerMove={handleBtnPointerMove}
        onPointerLeave={handleBtnPointerLeave}
        style={reduceMotion ? undefined : { x: springX, y: springY }}
        whileHover={!isIdValid || disabled || reduceMotion ? undefined : { scale: 1.006 }}
        whileTap={!isIdValid || disabled || reduceMotion ? undefined : { scale: 0.985 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
        className={`relative flex w-full min-h-[50px] items-center justify-center gap-2 overflow-hidden rounded-2xl px-5 py-3.5 text-sm font-semibold tracking-[-0.01em] text-white transition-all duration-200 hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none cursor-pointer ${
          isLightMode ? 'focus-visible:ring-offset-white' : 'focus-visible:ring-offset-[#0A0F1A]'
        } ${
          isSuccess
            ? 'bg-emerald-500 shadow-[0_14px_34px_-10px_rgba(16,185,129,0.58)]'
            : 'bg-gradient-to-r from-[#1D4ED8] via-[#2563EB] to-[#0EA5E9] shadow-[0_14px_34px_-12px_rgba(37,99,235,0.68),inset_0_1px_0_rgba(255,255,255,0.28)]'
        }`}
      >
        {isIdValid && !disabled && !reduceMotion && !isSuccess && (
          <span
            aria-hidden="true"
            className="ff-login-btn-sheen pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent"
          />
        )}
        {isSuccess ? (
          <>
            <Check className="relative z-10 h-4 w-4" aria-hidden="true" />
            <span className="relative z-10">FocusFlow ID Verified</span>
          </>
        ) : isLoading ? (
          <>
            <Loader2
              className="relative z-10 h-4 w-4 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            <span className="relative z-10">Verifying FocusFlow ID...</span>
          </>
        ) : (
          <>
            <span className="relative z-10">Continue with FocusFlow ID</span>
            <ArrowRight className="relative z-10 h-4 w-4" aria-hidden="true" />
          </>
        )}
      </motion.button>
    </form>
  );
};
