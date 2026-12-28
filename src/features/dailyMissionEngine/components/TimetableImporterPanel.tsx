import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
  XCircle,
} from 'lucide-react';
import type { StudySubject } from '../../../types/study.ts';
import type {
  ClassType,
  CollegeScheduleConfig,
  WeekdayIndex,
} from '../engine/collegeScheduleEngine.ts';
import {
  applyTimetableImport,
  buildTimetableImportPreview,
  compareImportWithExistingSchedule,
  detectImportedOverlaps,
  type ImportedTimetableEntry,
  type TimetableImportApplyMode,
  type TimetableImportPreview,
  type TimetableImportSourceKind,
} from '../engine/timetableImporterEngine.ts';

interface TimetableImporterPanelProps {
  config: CollegeScheduleConfig;
  studySubjects?: readonly StudySubject[];
  onApplyConfig: (next: CollegeScheduleConfig) => void;
}

const WEEKDAY_OPTS: ReadonlyArray<{ idx: WeekdayIndex; label: string }> = [
  { idx: 1, label: 'Mon' },
  { idx: 2, label: 'Tue' },
  { idx: 3, label: 'Wed' },
  { idx: 4, label: 'Thu' },
  { idx: 5, label: 'Fri' },
  { idx: 6, label: 'Sat' },
  { idx: 0, label: 'Sun' },
];

export const TimetableImporterPanel: React.FC<TimetableImporterPanelProps> = ({
  config,
  studySubjects = [],
  onApplyConfig,
}) => {
  const [pastedText, setPastedText] = useState('');
  const [preview, setPreview] = useState<TimetableImportPreview | null>(null);
  const [applyMode, setApplyMode] = useState<TimetableImportApplyMode>('merge');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const name = file.name.toLowerCase();
    let kind: TimetableImportSourceKind = 'pasted_text';
    if (name.endsWith('.csv')) kind = 'csv';
    else if (name.endsWith('.xlsx')) kind = 'xlsx';
    else if (name.endsWith('.pdf')) kind = 'pdf';
    else if (
      name.endsWith('.png') ||
      name.endsWith('.jpg') ||
      name.endsWith('.jpeg')
    ) {
      kind = 'image';
    }

    const buf = new Uint8Array(await file.arrayBuffer());
    const text = kind === 'csv' ? new TextDecoder().decode(buf) : undefined;

    const nextPreview = await buildTimetableImportPreview({
      sourceKind: kind,
      rawText: text,
      fileBytes: buf,
      fileName: file.name,
      existingConfig: config,
      studySubjects,
    });
    setPreview(nextPreview);
    setStatusMessage(
      nextPreview.notices[0] ??
        `Extracted ${nextPreview.entries.length} candidate row(s) locally from ${file.name}.`
    );
    e.target.value = '';
  };

  const handleParsePastedText = async () => {
    if (!pastedText.trim()) return;
    const nextPreview = await buildTimetableImportPreview({
      sourceKind: 'pasted_text',
      rawText: pastedText,
      existingConfig: config,
      studySubjects,
    });
    setPreview(nextPreview);
    setStatusMessage(
      `Extracted ${nextPreview.entries.length} candidate row(s) locally.`
    );
  };

  const updatePreviewEntry = (
    entryId: string,
    patch: Partial<ImportedTimetableEntry>
  ) => {
    if (!preview) return;
    const nextEntries = preview.entries.map((entry) => {
      if (entry.id !== entryId) return entry;
      const merged = { ...entry, ...patch };
      const issues: string[] = [];
      const uncertain: string[] = [];
      if (merged.weekday === null) {
        uncertain.push('weekday');
        issues.push('Weekday required');
      }
      if (!merged.startTime || !merged.endTime) {
        uncertain.push('startTime', 'endTime');
        issues.push('Start and end time required');
      }
      return {
        ...merged,
        uncertainFields: uncertain,
        validationIssues: issues,
      };
    });

    setPreview({
      ...preview,
      entries: nextEntries,
      internalOverlaps: detectImportedOverlaps(nextEntries),
      diff: compareImportWithExistingSchedule(nextEntries, config),
    });
  };

  const handleConfirmImport = () => {
    if (!preview) return;
    const res = applyTimetableImport({
      existingConfig: config,
      preview,
      mode: applyMode,
      confirmedByUser: true,
    });
    if (res.applied) {
      onApplyConfig(res.config);
      setPreview(null);
      setPastedText('');
      setStatusMessage(res.reason);
    } else {
      setStatusMessage(res.reason);
    }
  };

  return (
    <section className="rounded-2xl border border-cyan-400/25 bg-slate-950/70 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-cyan-300" />
          <div>
            <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-100">
              Smart College Timetable Importer (Local &amp; Private)
            </h3>
            <p className="text-[11px] text-slate-400">
              Import CSV, XLSX, PDF, JPG/PNG, or pasted timetable text locally without uploading to third-party AI.
            </p>
          </div>
        </div>
        <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-cyan-100 hover:bg-cyan-500/25">
          <Upload className="h-3.5 w-3.5" />
          <span>Upload File</span>
          <input
            type="file"
            accept=".csv,.xlsx,.pdf,.png,.jpg,.jpeg"
            onChange={(e) => void handleFileUpload(e)}
            className="hidden"
          />
        </label>
      </div>

      <div className="space-y-2">
        <textarea
          rows={3}
          value={pastedText}
          onChange={(e) => setPastedText(e.target.value)}
          placeholder="Paste timetable text or CSV here (e.g. Mon 09:00-10:30 DBMS Lecture Room LH-101)..."
          className="w-full rounded-xl border border-white/12 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handleParsePastedText()}
            className="cursor-pointer rounded-lg bg-cyan-500 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-950 hover:bg-cyan-400"
          >
            Extract &amp; Preview
          </button>
          {statusMessage && (
            <span className="text-xs text-cyan-200">{statusMessage}</span>
          )}
        </div>
      </div>

      {preview && (
        <div className="space-y-3 border-t border-white/10 pt-3">
          {/* Diff & Conflict Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2 text-xs">
            <div className="flex flex-wrap gap-3 font-mono text-[11px]">
              <span className="text-emerald-300">+{preview.diff.added.length} added</span>
              <span className="text-amber-300">~{preview.diff.changed.length} changed</span>
              <span className="text-rose-300">-{preview.diff.removed.length} removed</span>
              <span className="text-slate-400">{preview.diff.unchangedCount} unchanged</span>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Import mode"
                value={applyMode}
                onChange={(e) =>
                  setApplyMode(e.target.value as TimetableImportApplyMode)
                }
                className="rounded-lg border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
              >
                <option value="merge">Merge with Existing</option>
                <option value="replace_future">Replace Future Classes</option>
              </select>
              <button
                type="button"
                onClick={handleConfirmImport}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1 font-mono text-[11px] font-bold uppercase text-slate-950 hover:bg-emerald-400"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Confirm Import
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreview(null);
                  setPastedText('');
                }}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 font-mono text-[11px] text-slate-300"
              >
                <XCircle className="h-3.5 w-3.5" /> Discard
              </button>
            </div>
          </div>

          {(preview.internalOverlaps.length > 0 ||
            preview.diff.conflicts.length > 0) && (
            <div className="space-y-1">
              {[...preview.internalOverlaps, ...preview.diff.conflicts].map(
                (c, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-2 rounded-lg border border-rose-400/35 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-100"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-300 shrink-0" />
                    <span>{c.reason}</span>
                  </div>
                )
              )}
            </div>
          )}

          {/* Editable Preview Rows */}
          <div className="space-y-2">
            {preview.entries.map((entry) => {
              const hasIssue =
                entry.uncertainFields.length > 0 ||
                entry.validationIssues.length > 0;
              return (
                <div
                  key={entry.id}
                  className={`grid grid-cols-1 sm:grid-cols-6 gap-2 rounded-xl border p-2.5 text-xs ${
                    hasIssue
                      ? 'border-amber-400/45 bg-amber-500/10'
                      : 'border-white/10 bg-slate-900/70'
                  }`}
                >
                  <select
                    value={entry.weekday ?? ''}
                    onChange={(e) =>
                      updatePreviewEntry(entry.id, {
                        weekday:
                          e.target.value === ''
                            ? null
                            : (Number(e.target.value) as WeekdayIndex),
                      })
                    }
                    className="rounded border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
                  >
                    <option value="">Weekday?</option>
                    {WEEKDAY_OPTS.map((w) => (
                      <option key={w.idx} value={w.idx}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={entry.subjectName}
                    onChange={(e) =>
                      updatePreviewEntry(entry.id, { subjectName: e.target.value })
                    }
                    className="sm:col-span-2 rounded border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                  <input
                    type="time"
                    value={entry.startTime}
                    onChange={(e) =>
                      updatePreviewEntry(entry.id, { startTime: e.target.value })
                    }
                    className="rounded border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                  <input
                    type="time"
                    value={entry.endTime}
                    onChange={(e) =>
                      updatePreviewEntry(entry.id, { endTime: e.target.value })
                    }
                    className="rounded border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                  <select
                    value={entry.classType}
                    onChange={(e) =>
                      updatePreviewEntry(entry.id, {
                        classType: e.target.value as ClassType,
                      })
                    }
                    className="rounded border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
                  >
                    <option value="lecture">Lecture</option>
                    <option value="practical">Practical</option>
                    <option value="lab">Lab</option>
                    <option value="seminar">Seminar</option>
                    <option value="tutorial">Tutorial</option>
                  </select>
                  {hasIssue && (
                    <div className="sm:col-span-6 text-[11px] text-amber-200">
                      Review needed: {entry.validationIssues.join(' · ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};

export default TimetableImporterPanel;
