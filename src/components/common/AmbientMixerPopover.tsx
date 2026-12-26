import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Headphones, Save, Volume2, VolumeX, X } from 'lucide-react';
import {
  BUILT_IN_MIXER_PRESETS,
  DEFAULT_MIXER_STATE,
  deleteCustomMixerPreset,
  getAmbientMixerState,
  loadCustomMixerPresets,
  saveCustomMixerPreset,
  setAmbientMixerLayers,
  stopAmbientMixer,
  type AmbientLayerId,
  type AmbientMixerPreset,
  type AmbientMixerState,
} from '../../lib/ambientAudio.ts';

const LAYERS: Array<{ id: AmbientLayerId; label: string }> = [
  { id: 'rain', label: 'Rain' },
  { id: 'cafe', label: 'Cafe' },
  { id: 'lofi', label: 'Lo-Fi Pad' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'drone', label: 'Focus Drone' },
  { id: 'brownNoise', label: 'Brown Noise' },
  { id: 'pinkNoise', label: 'Pink Noise' },
  { id: 'vinyl', label: 'Vinyl Crackle' },
  { id: 'binaural40hz', label: '40Hz Binaural' },
];

interface AmbientMixerPopoverProps {
  variant?: 'icon' | 'menu-row';
  onOpenChange?: (open: boolean) => void;
}

export const AmbientMixerPopover: React.FC<AmbientMixerPopoverProps> = ({
  variant = 'icon',
  onOpenChange,
}) => {
  const [open, setOpenState] = useState(false);
  const setOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setOpenState((prev) => {
        const val = typeof next === 'function' ? next(prev) : next;
        onOpenChange?.(val);
        return val;
      });
    },
    [onOpenChange]
  );
  const [layers, setLayers] = useState<AmbientMixerState>(() => getAmbientMixerState());
  const [customPresets, setCustomPresets] = useState<AmbientMixerPreset[]>(() =>
    loadCustomMixerPresets()
  );
  const [presetName, setPresetName] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 68, right: 12 });

  const isPlaying = (Object.values(layers) as number[]).some((v) => v > 0.01);

  const updatePos = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPos({
      top: Math.max(56, Math.round(rect.bottom + 8)),
      right: Math.max(12, Math.round(window.innerWidth - rect.right)),
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePos();
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, { passive: true });
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos);
    };
  }, [open, updatePos]);

  const handleLayerChange = async (id: AmbientLayerId, value: number) => {
    const next = await setAmbientMixerLayers({ [id]: value });
    setLayers(next);
  };

  const handleApplyPreset = async (preset: AmbientMixerPreset) => {
    const next = await setAmbientMixerLayers(preset.layers);
    setLayers(next);
  };

  const handleMuteAll = () => {
    stopAmbientMixer();
    setLayers({ ...DEFAULT_MIXER_STATE });
  };

  const handleSavePreset = () => {
    if (!presetName.trim() || !isPlaying) return;
    const updated = saveCustomMixerPreset(presetName, layers);
    setCustomPresets(updated);
    setPresetName('');
  };

  return (
    <div ref={containerRef} className={variant === 'menu-row' ? 'relative w-full' : 'relative shrink-0'}>
      {variant === 'menu-row' ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="Multi-Layer Ambient Sound Mixer"
          aria-expanded={open}
          className={`cursor-pointer w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors ${
            isPlaying
              ? 'bg-emerald-500/15 text-emerald-300'
              : 'text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Headphones className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Ambient Mixer</span>
          </span>
          {isPlaying && (
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
          )}
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`cursor-pointer relative flex items-center justify-center p-2 min-w-[38px] min-h-[38px] rounded-lg border transition-colors ${
            isPlaying
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
              : 'border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]'
          }`}
          style={{ borderRadius: 'var(--ff-radius-button)' }}
          title="Multi-Layer Ambient Sound Mixer"
          aria-label="Multi-Layer Ambient Sound Mixer"
          aria-expanded={open}
        >
          <Headphones className="w-3.5 h-3.5" />
          {isPlaying && (
            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          )}
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            data-ff-portal-overlay="ambient-mixer"
            role="dialog"
            aria-label="Ambient Sound Mixer"
            className="fixed w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--ff-border-color)] shadow-2xl p-3.5 z-[85] space-y-2.5"
            style={{
              top: `${pos.top}px`,
              right: `${pos.right}px`,
              maxHeight: `calc(100dvh - ${pos.top + 20}px - env(safe-area-inset-bottom))`,
              backgroundColor: 'color-mix(in oklab, var(--ff-bg-canvas, #0f172a) 94%, var(--ff-surface-elevated, #18181c))',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              boxShadow: '0 24px 48px -12px rgba(0, 0, 0, 0.58), 0 0 0 1px var(--ff-border-color)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Volume2 className="w-4 h-4 text-[var(--ff-accent-text)]" />
                <span className="text-xs font-extrabold text-[var(--ff-text-primary)]">
                  Ambient Sound Mixer
                </span>
              </div>
              <div className="flex items-center gap-1">
                {isPlaying && (
                  <button
                    type="button"
                    onClick={handleMuteAll}
                    className="cursor-pointer inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-400 text-[10px] font-bold hover:bg-rose-500/25"
                  >
                    <VolumeX className="w-3 h-3" /> Mute All
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close ambient mixer"
                  className="cursor-pointer p-1 rounded-lg text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

          {/* Curated Vibes */}
          <div className="flex flex-wrap gap-1.5">
            {[...BUILT_IN_MIXER_PRESETS, ...customPresets].map((p) => (
              <div key={p.id} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => void handleApplyPreset(p)}
                  className="cursor-pointer px-2.5 py-1 rounded-lg bg-[var(--ff-surface-muted)] hover:border-[var(--ff-accent)] border border-[var(--ff-border-color)] text-[11px] font-semibold text-[var(--ff-text-primary)] transition"
                >
                  {p.name}
                </button>
                {!p.builtIn && (
                  <button
                    type="button"
                    onClick={() => setCustomPresets(deleteCustomMixerPreset(p.id))}
                    className="cursor-pointer ml-0.5 text-[10px] text-rose-400 px-1"
                    title="Delete preset"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Independent Layer Sliders */}
          <div className="space-y-1.5">
            {LAYERS.map((layer) => {
              const pct = Math.round((layers[layer.id] || 0) * 100);
              return (
                <div key={layer.id} className="space-y-0.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[var(--ff-text-secondary)]">{layer.label}</span>
                    <span className="font-mono text-[var(--ff-text-muted)]">{pct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={85}
                    value={pct}
                    onChange={(e) => void handleLayerChange(layer.id, Number(e.target.value) / 100)}
                    aria-label={`${layer.label} volume`}
                    className="w-full accent-[var(--ff-accent)] h-1.5 cursor-pointer"
                  />
                </div>
              );
            })}
          </div>

          {/* Save Custom Mix */}
          {isPlaying && (
            <div className="flex gap-1.5 pt-2 border-t border-[var(--ff-border-color)]">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Save custom mix..."
                className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-xs text-[var(--ff-text-primary)]"
              />
              <button
                type="button"
                disabled={!presetName.trim()}
                onClick={handleSavePreset}
                className="cursor-pointer px-2.5 py-1 rounded-lg bg-[var(--ff-accent)] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
              >
                <Save className="w-3 h-3" /> Save
              </button>
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
};

export default AmbientMixerPopover;
