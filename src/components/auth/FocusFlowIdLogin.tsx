import React, { useRef, useState } from 'react';
import { ArrowRight, Check, KeyRound, Loader2 } from 'lucide-react';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'motion/react';

export const FOCUSFLOW_ID_LENGTH = 6;

export function sanitizeFocusFlowIdInput(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, FOCUSFLOW_ID_LENGTH);
}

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
  const inputRef = useRef<HTMLInputElement | null>(null);
  const submitBtnRef = useRef<HTMLButtonElement | null>(null);
  const [isFocused, setIsFocused] = useState(false);

  const magX = useMotionValue(0);
  const magY = useMotionValue(0);
  const springX = useSpring(magX, { stiffness: 320, damping: 24 });
  const springY = useSpring(magY, { stiffness: 320, damping: 24 });

  const isIdValid = value.length === FOCUSFLOW_ID_LENGTH;

  const handleBtnPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (reduceMotion || disabled || !isIdValid || e.pointerType === 'touch' || !submitBtnRef.current) return;
    const rect = submitBtnRef.current.getBoundingClientRect();
    magX.set(((e.clientX - rect.left) / rect.width - 0.5) * 7);
    magY.set(((e.clientY - rect.top) / rect.height - 0.5) * 5);
  };

  const handleBtnPointerLeave = () => {
    magX.set(0);
    magY.set(0);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange(sanitizeFocusFlowIdInput(e.target.value));
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    onChange(sanitizeFocusFlowIdInput(pasted));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === ' ') {
      e.preventDefault();
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div>
        <label
          htmlFor="focusflow-id-input"
          className={`mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wider transition-colors ${
            isLightMode ? 'text-slate-700' : 'text-slate-200'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <KeyRound
              className={`h-3.5 w-3.5 ${isLightMode ? 'text-violet-600' : 'text-[#22D3EE]'}`}
              aria-hidden="true"
            />
            Continue with FocusFlow ID
          </span>

          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] transition-colors duration-200 ${
              isIdValid
                ? isLightMode
                  ? 'bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300'
                  : 'bg-[#22D3EE]/15 text-[#22D3EE] ring-1 ring-[#22D3EE]/35'
                : isLightMode
                  ? 'bg-slate-100 text-slate-500'
                  : 'bg-white/[0.06] text-[#94A3B8]'
            }`}
          >
            {isIdValid && <Check className="h-3 w-3" aria-hidden="true" />}
            {value.length}/{FOCUSFLOW_ID_LENGTH}
          </span>
        </label>

        {/* Animated Gradient Focus Border */}
        <div
          className={`relative rounded-2xl p-[1px] transition-all duration-200 ${
            hasError
              ? 'bg-gradient-to-r from-rose-500/80 via-rose-400/70 to-rose-500/80 shadow-[0_0_20px_-6px_rgba(244,63,94,0.45)]'
              : isFocused
                ? 'bg-gradient-to-r from-[#8B5CF6]/85 via-[#3B82F6]/85 to-[#22D3EE]/85 shadow-[0_0_26px_-6px_rgba(34,211,238,0.5)]'
                : isIdValid
                  ? 'bg-gradient-to-r from-[#22D3EE]/60 via-[#3B82F6]/60 to-[#8B5CF6]/60 shadow-[0_0_20px_-8px_rgba(139,92,246,0.45)]'
                  : isLightMode
                    ? 'bg-slate-300/80 hover:bg-indigo-300'
                    : 'bg-white/12 hover:bg-white/22'
          }`}
        >
          <input
            ref={inputRef}
            id="focusflow-id-input"
            name="focusFlowId"
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            maxLength={FOCUSFLOW_ID_LENGTH}
            value={value}
            onChange={handleChange}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            disabled={disabled}
            aria-invalid={hasError}
            aria-describedby="focusflow-id-slots-hint"
            placeholder="Enter 6-character FocusFlow ID"
            className={`w-full rounded-[15px] px-4 py-3.5 text-center font-mono text-base font-semibold tracking-[0.34em] transition-colors duration-150 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
              isLightMode
                ? 'bg-white/95 text-slate-900 placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:bg-white'
                : 'bg-[#080A12]/90 text-[#F8FAFC] placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:tracking-normal placeholder:text-[#94A3B8]/70 focus:bg-[#070911]'
            }`}
          />
        </div>

        {/* Interactive 6-Character Visual Slot Indicators */}
        <div
          id="focusflow-id-slots-hint"
          aria-hidden="true"
          onClick={() => inputRef.current?.focus()}
          className="mt-2.5 grid grid-cols-6 gap-2 cursor-text"
        >
          {Array.from({ length: FOCUSFLOW_ID_LENGTH }).map((_, idx) => {
            const char = value[idx] || '';
            const isActiveSlot =
              isFocused && idx === value.length && value.length < FOCUSFLOW_ID_LENGTH;

            return (
              <div
                key={idx}
                className={`relative flex h-10 sm:h-11 items-center justify-center rounded-xl border font-mono text-sm font-bold transition-all duration-200 motion-reduce:transition-none ${
                  char
                    ? isIdValid
                      ? isLightMode
                        ? 'border-cyan-500/60 bg-cyan-50 text-cyan-900 shadow-xs'
                        : 'border-[#22D3EE]/55 bg-[#22D3EE]/12 text-cyan-100 shadow-[0_0_14px_-6px_rgba(34,211,238,0.65)]'
                      : isLightMode
                        ? 'border-violet-400/70 bg-violet-50 text-violet-900'
                        : 'border-[#8B5CF6]/55 bg-[#8B5CF6]/14 text-[#C4B5FD] shadow-[0_0_14px_-6px_rgba(139,92,246,0.55)]'
                    : isActiveSlot
                      ? isLightMode
                        ? 'border-indigo-500 bg-indigo-50/70 text-indigo-600'
                        : 'border-[#22D3EE]/60 bg-[#0B1020]/90 text-[#22D3EE] shadow-[0_0_14px_-6px_rgba(34,211,238,0.45)]'
                      : isLightMode
                        ? 'border-slate-200 bg-slate-50/80 text-slate-400'
                        : 'border-white/10 bg-[#080A12]/55 text-slate-600'
                }`}
              >
                <AnimatePresence mode="wait" initial={false}>
                  {char ? (
                    <motion.span
                      key={`${idx}-${char}`}
                      initial={reduceMotion ? false : { opacity: 0, scale: 0.65, y: 4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.7 }}
                      transition={{ type: 'spring', stiffness: 480, damping: 24 }}
                    >
                      {char}
                    </motion.span>
                  ) : (
                    <span
                      key={`${idx}-empty`}
                      className={
                        isActiveSlot && !reduceMotion
                          ? 'h-4 w-0.5 rounded-full bg-[#22D3EE] animate-pulse'
                          : isLightMode
                            ? 'text-slate-300'
                            : 'text-slate-600'
                      }
                    >
                      {isActiveSlot ? '' : '•'}
                    </span>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>

      {/* Primary FocusFlow ID CTA */}
      <motion.button
        ref={submitBtnRef}
        type="submit"
        disabled={!isIdValid || disabled}
        onPointerMove={handleBtnPointerMove}
        onPointerLeave={handleBtnPointerLeave}
        style={reduceMotion ? undefined : { x: springX, y: springY }}
        whileHover={
          !isIdValid || disabled || reduceMotion ? undefined : { scale: 1.008 }
        }
        whileTap={!isIdValid || disabled || reduceMotion ? undefined : { scale: 0.985 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
        className={`relative flex w-full min-h-[48px] items-center justify-center gap-2 overflow-hidden rounded-2xl px-5 py-3.5 text-sm font-semibold text-white transition-all duration-200 hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1020] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none cursor-pointer ${
          isSuccess
            ? 'bg-emerald-500 shadow-[0_14px_34px_-10px_rgba(16,185,129,0.68)]'
            : 'bg-gradient-to-r from-[#8B5CF6] via-[#3B82F6] to-[#22D3EE] shadow-[0_14px_34px_-10px_rgba(59,130,246,0.68),inset_0_1px_0_rgba(255,255,255,0.28)]'
        }`}
      >
        {isIdValid && !disabled && !reduceMotion && !isSuccess && (
          <span
            aria-hidden="true"
            className="ff-login-btn-sheen pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent"
          />
        )}
        {isSuccess ? (
          <>
            <Check className="relative z-10 h-4 w-4" aria-hidden="true" />
            <span className="relative z-10">FocusFlow ID Verified!</span>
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
