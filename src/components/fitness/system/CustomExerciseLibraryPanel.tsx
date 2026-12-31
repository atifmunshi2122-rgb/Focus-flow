import React, { useState } from 'react';
import { Play, RefreshCw, Trash2, Edit3, Check, X } from 'lucide-react';
import type { CustomExerciseProfile } from '../../../lib/fitness/camera/customMovementRecognizer.ts';
import { ThemeBadge, ThemeButton, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { SystemWindow } from './SystemWindow.tsx';

interface CustomExerciseLibraryPanelProps {
  profiles: CustomExerciseProfile[];
  onTestRecognition: (profile: CustomExerciseProfile) => void;
  onRecalibrate: (profile: CustomExerciseProfile) => void;
  onToggleEnabled: (profile: CustomExerciseProfile) => void;
  onRename: (profile: CustomExerciseProfile, newName: string) => void;
  onDelete: (profileId: string) => void;
}

export const CustomExerciseLibraryPanel: React.FC<CustomExerciseLibraryPanelProps> = ({
  profiles,
  onTestRecognition,
  onRecalibrate,
  onToggleEnabled,
  onRename,
  onDelete,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  if (profiles.length === 0) {
    return (
      <SystemWindow className="p-4 text-xs" label="Custom Exercise Library · On-Device DTW">
        <div className="text-[var(--ff-text-muted)]">
          No learned custom exercises yet. Start Camera Workout and select{' '}
          <strong className="text-[var(--ff-text-primary)]">Learn This Exercise</strong> when an
          unrecognized movement is detected.
        </div>
      </SystemWindow>
    );
  }

  return (
    <SystemWindow className="p-4 sm:p-5 space-y-3 text-xs" label="Custom Exercise Library · On-Device DTW">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
            Custom Exercise Library ({profiles.length})
          </h4>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Normalized pose-sequence DTW templates stored locally per account. Only Validated &amp; Enabled profiles run in Auto-Detect.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {profiles.map((p) => {
          const isEditing = editingId === p.id;
          const tone =
            p.status === 'Validated'
              ? 'success'
              : p.status === 'Unreliable'
              ? 'warning'
              : 'neutral';
          return (
            <div
              key={p.id}
              className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/30 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                {isEditing ? (
                  <div className="flex items-center gap-1 flex-1">
                    <ThemeInput
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      className="h-7 text-xs"
                    />
                    <button
                      type="button"
                      aria-label="Save name"
                      onClick={() => {
                        const trimmed = draftName.trim();
                        if (trimmed) onRename(p, trimmed);
                        setEditingId(null);
                      }}
                      className="p-1 text-emerald-400"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Cancel rename"
                      onClick={() => setEditingId(null)}
                      className="p-1 text-[var(--ff-text-muted)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div>
                    <div className="font-bold text-[var(--ff-text-primary)]">{p.name}</div>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">
                      {p.mode === 'isometric' ? 'Isometric Hold' : 'Repetition'} · {p.templates.length} demos ·{' '}
                      {Math.round(p.confidenceScore * 100)}% conf
                    </div>
                  </div>
                )}
                <ThemeBadge tone={tone}>{p.status}</ThemeBadge>
              </div>

              <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                Last trained: {p.lastTrainedAt.slice(0, 10)}
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                <ThemeButton
                  variant="primary"
                  size="sm"
                  onClick={() => onTestRecognition(p)}
                >
                  <Play className="w-3 h-3 mr-1" />
                  Test
                </ThemeButton>
                <ThemeButton
                  variant="secondary"
                  size="sm"
                  onClick={() => onRecalibrate(p)}
                >
                  <RefreshCw className="w-3 h-3 mr-1" />
                  Recalibrate
                </ThemeButton>
                <ThemeButton
                  variant="secondary"
                  size="sm"
                  onClick={() => onToggleEnabled(p)}
                >
                  {p.status === 'Disabled' ? 'Enable' : 'Disable'}
                </ThemeButton>
                <ThemeButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setEditingId(p.id);
                    setDraftName(p.name);
                  }}
                >
                  <Edit3 className="w-3 h-3 mr-1" />
                  Edit
                </ThemeButton>
                <ThemeButton
                  variant="danger"
                  size="sm"
                  onClick={() => onDelete(p.id)}
                >
                  <Trash2 className="w-3 h-3 mr-1" />
                  Delete
                </ThemeButton>
              </div>
            </div>
          );
        })}
      </div>
    </SystemWindow>
  );
};
