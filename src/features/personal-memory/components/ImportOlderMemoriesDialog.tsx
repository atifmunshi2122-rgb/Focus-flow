import React, { useCallback, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CloudDownload,
  Download,
  History,
  Loader2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import {
  ThemeBadge,
  ThemeButton,
  ThemeCard,
  ThemeModal,
} from '../../../components/ui/ThemePrimitives.tsx';
import { api } from '../../../lib/api.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../../lib/dateTime.ts';
import { loadMistakeMemoryStore } from '../../../lib/mistakeMemory/mistakeMemoryEngine.ts';
import {
  commitUnifiedMigrationToStore,
  getImportSummary,
  importCloudStudyMistakesWithConsent,
  migrateAllLegacyRecords,
  verifyMigrationSafety,
} from '../engine/migrationEngine.ts';
import { buildPersonalMemoryBackup } from '../engine/personalMemoryEngine.ts';
import type {
  ImportReport,
  MigrationSource,
  PersonalMemoryStore,
} from '../types/personalMemory.ts';

interface ImportOlderMemoriesDialogProps {
  store: PersonalMemoryStore;
  onStoreUpdated: (nextStore: PersonalMemoryStore) => void;
}

const SOURCE_LABELS: Array<{ key: MigrationSource; label: string }> = [
  { key: 'personal_memory_os', label: 'Personal Memory OS (IndexedDB / Local)' },
  { key: 'mistake_memory', label: 'Mistake Memory (Local)' },
  { key: 'decision_journal', label: 'Decision Journal (Local)' },
  { key: 'nightly_journal', label: 'Nightly Shutdown Journal (Local)' },
  { key: 'time_capsule', label: 'Time Capsule (Unlocked Letters)' },
];

export const ImportOlderMemoriesDialog: React.FC<ImportOlderMemoriesDialogProps> = ({
  store,
  onStoreUpdated,
}) => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = useMemo(
    () => getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
    [settings?.timezone]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [cloudImporting, setCloudImporting] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [previewReport, setPreviewReport] = useState<ImportReport | null>(null);
  const [finalReport, setFinalReport] = useState<{
    committedCount: number;
    duplicatesSkipped: number;
    skipped: number;
    errors: number;
  } | null>(null);
  const [safetyIssues, setSafetyIssues] = useState<string[]>([]);

  const handleOpenAndScan = useCallback(async () => {
    setIsOpen(true);
    setScanning(true);
    setConfirmed(false);
    setFinalReport(null);
    setSafetyIssues([]);
    try {
      const report = await migrateAllLegacyRecords(uid, store.unifiedMemories || []);
      const mmStore = loadMistakeMemoryStore(uid);
      const safety = verifyMigrationSafety(store, mmStore);
      setSafetyIssues(safety.issues);
      setPreviewReport(report);
    } catch {
      showToast('Failed to scan local legacy memory sources', 'error');
    } finally {
      setScanning(false);
    }
  }, [uid, store, showToast]);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    setPreviewReport(null);
    setFinalReport(null);
    setConfirmed(false);
  }, []);

  const handlePreMigrationExport = () => {
    const payload = buildPersonalMemoryBackup(store);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `FocusFlow_PreMigration_Backup_${todayStr}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('Pre-migration backup exported', 'success');
  };

  const handleConfirmImport = () => {
    if (!previewReport || !confirmed || importing) return;
    setImporting(true);
    try {
      const res = commitUnifiedMigrationToStore(store, uid, previewReport, { persist: true });
      onStoreUpdated(res.store);
      setFinalReport({
        committedCount: res.committedCount,
        duplicatesSkipped: previewReport.duplicatesSkipped,
        skipped: previewReport.skipped,
        errors: previewReport.errors.length,
      });
      showToast(`Imported ${res.committedCount} legacy record(s) into Unified Library`, 'success');
    } finally {
      setImporting(false);
    }
  };

  const handleCloudStudyMistakesImport = async () => {
    if (cloudImporting) return;
    setCloudImporting(true);
    try {
      const res = await importCloudStudyMistakesWithConsent({
        store,
        uid,
        userConfirmedCloudRead: true,
        fetchStudyMistakes: () => api.getStudyMistakes(),
        persist: true,
      });
      if (!res.ok) {
        showToast(res.error || 'Cloud study mistake import failed', 'error');
        return;
      }
      onStoreUpdated(res.store);
      showToast(
        `Imported ${res.importedCount} cloud Study Mistake(s) (${res.duplicatesSkipped} duplicate(s) skipped)`,
        'success'
      );
    } finally {
      setCloudImporting(false);
    }
  };

  const summary = previewReport ? getImportSummary(previewReport) : null;

  return (
    <>
      <ThemeButton variant="secondary" size="sm" onClick={() => void handleOpenAndScan()}>
        <History className="w-3.5 h-3.5" /> Import Older Memories
      </ThemeButton>

      <ThemeModal
        isOpen={isOpen}
        onClose={handleClose}
        title="Import Older Memories"
        subtitle="Unified Memory Migration — Local-first, idempotent, zero legacy deletion"
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4 text-xs">
          {scanning && (
            <div className="flex items-center gap-2 py-6 justify-center text-[var(--ff-text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Scanning local FocusFlow memory stores...</span>
            </div>
          )}

          {!scanning && previewReport && summary && !finalReport && (
            <>
              <ThemeCard className="p-3 space-y-2">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">Available</div>
                    <div className="text-sm font-bold text-[var(--ff-text-primary)]">{summary.totalAvailable}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">New to Import</div>
                    <div className="text-sm font-bold text-emerald-500">{summary.newRecords}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">Duplicates</div>
                    <div className="text-sm font-bold text-[var(--ff-text-secondary)]">{summary.duplicatesSkipped}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">Already Unified</div>
                    <div className="text-sm font-bold text-[var(--ff-text-secondary)]">{summary.alreadyExists}</div>
                  </div>
                </div>
              </ThemeCard>

              <div className="space-y-1.5">
                <div className="font-semibold text-[var(--ff-text-primary)]">Local Sources Breakdown</div>
                {SOURCE_LABELS.map(({ key, label }) => {
                  const row = previewReport.sourceBreakdown[key];
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between p-2 rounded-lg bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]"
                    >
                      <span className="text-[var(--ff-text-secondary)]">{label}</span>
                      <div className="flex items-center gap-1.5">
                        <ThemeBadge tone="neutral">{row.available} found</ThemeBadge>
                        {row.newToImport > 0 && <ThemeBadge tone="success">+{row.newToImport} new</ThemeBadge>}
                        {row.duplicates > 0 && <ThemeBadge tone="accent">{row.duplicates} dup</ThemeBadge>}
                      </div>
                    </div>
                  );
                })}
              </div>

              {safetyIssues.length > 0 && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400">
                  Safety check warning: {safetyIssues.join('; ')}
                </div>
              )}

              <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                    <CloudDownload className="w-3.5 h-3.5 text-indigo-400" />
                    Optional Cloud Study Mistakes (One-Time)
                  </div>
                  <ThemeButton
                    size="xs"
                    variant="secondary"
                    disabled={cloudImporting}
                    onClick={() => void handleCloudStudyMistakesImport()}
                  >
                    {cloudImporting ? 'Importing...' : 'Import from Cloud'}
                  </ThemeButton>
                </div>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  Cloud-only Study Mistakes are never read automatically. Clicking &quot;Import from Cloud&quot; performs a single explicit Firestore read.
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <ThemeButton size="xs" variant="ghost" onClick={handlePreMigrationExport}>
                  <Download className="w-3.5 h-3.5" /> Export Backup First
                </ThemeButton>
                <span className="text-[11px] text-[var(--ff-text-muted)] flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /> Legacy records are never deleted
                </span>
              </div>

              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-[var(--ff-border-color)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="rounded accent-[var(--ff-accent)]"
                />
                <span className="text-[var(--ff-text-secondary)]">
                  I confirm importing {summary.newRecords} eligible record(s) into my local Unified Memory Library.
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--ff-border-color)]">
                <ThemeButton variant="secondary" size="sm" onClick={handleClose}>
                  <XCircle className="w-3.5 h-3.5" /> Cancel
                </ThemeButton>
                <ThemeButton
                  variant="primary"
                  size="sm"
                  disabled={!confirmed || importing || summary.newRecords === 0}
                  onClick={handleConfirmImport}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {importing ? 'Importing...' : `Import ${summary.newRecords} Record(s)`}
                </ThemeButton>
              </div>
            </>
          )}

          {finalReport && (
            <div className="space-y-3">
              <ThemeCard className="p-4 border-emerald-500/40 bg-emerald-500/5 space-y-2">
                <div className="font-bold text-sm text-emerald-500 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Migration Complete
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>Imported: <strong>{finalReport.committedCount}</strong></div>
                  <div>Duplicates Skipped: <strong>{finalReport.duplicatesSkipped}</strong></div>
                  <div>Policy Skipped: <strong>{finalReport.skipped}</strong></div>
                  <div>Errors: <strong>{finalReport.errors}</strong></div>
                </div>
              </ThemeCard>
              <div className="flex justify-end">
                <ThemeButton variant="primary" size="sm" onClick={handleClose}>
                  Done
                </ThemeButton>
              </div>
            </div>
          )}
        </div>
      </ThemeModal>
    </>
  );
};
