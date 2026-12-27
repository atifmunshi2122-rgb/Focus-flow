import React, { useId } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import type { VisualQualityId, VisualQualitySelection } from '../../../../features/visual-effects/qualityProfiles.ts';

const QUALITY_OPTIONS: Array<{ id: VisualQualitySelection; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'ultra', label: 'Ultra' },
  { id: 'high', label: 'High' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'low', label: 'Low' },
];

export interface Passport3DQualityControllerProps {
  qualitySelection: VisualQualitySelection;
  resolvedQuality: VisualQualityId;
  onQualityChange: (next: VisualQualitySelection) => void;
  onResetView?: () => void;
  extraControls?: React.ReactNode;
  className?: string;
}

/**
 * Compact HTML overlay HUD for controlling 3D chamber quality and resetting camera view.
 * Kept in regular DOM so it stays accessible, sharp, and keyboard-operable.
 */
export const Passport3DQualityController: React.FC<Passport3DQualityControllerProps> = ({
  qualitySelection,
  resolvedQuality,
  onQualityChange,
  onResetView,
  extraControls,
  className = '',
}) => {
  const selectId = useId();
  return (
    <div
      className={`pointer-events-auto flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-full border border-white/15 bg-black/65 px-2.5 py-1 text-[10px] text-slate-200 backdrop-blur-md shadow-lg no-scrollbar ${className}`.trim()}
    >
      {extraControls && <span className="shrink-0">{extraControls}</span>}
      {extraControls && <span className="h-3 w-px shrink-0 bg-white/15" aria-hidden="true" />}
      <Sparkles className="h-3 w-3 shrink-0 text-sky-300" aria-hidden="true" />
      <label className="flex shrink-0 items-center gap-1">
        <span className="sr-only">3D Quality Profile</span>
        <select
          id={selectId}
          name="passport3dFxQuality"
          value={qualitySelection}
          onChange={(e) => onQualityChange(e.target.value as VisualQualitySelection)}
          aria-label="3D Visual Quality"
          className="cursor-pointer bg-transparent font-mono text-[10px] font-semibold text-slate-100 focus:outline-none"
        >
          {QUALITY_OPTIONS.map((q) => (
            <option key={q.id} value={q.id} className="bg-slate-950 text-white">
              FX: {q.label}
            </option>
          ))}
        </select>
      </label>
      <span className="hidden md:inline shrink-0 font-mono text-[9px] uppercase tracking-wider text-slate-400">
        ({resolvedQuality.replace('_', ' ')})
      </span>
      {onResetView && (
        <>
          <span className="h-3 w-px shrink-0 bg-white/15" aria-hidden="true" />
          <button
            type="button"
            onClick={onResetView}
            title="Return to overview camera"
            aria-label="Return to overview camera"
            className="cursor-pointer inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
            <span className="hidden sm:inline">Overview</span>
          </button>
        </>
      )}
    </div>
  );
};
