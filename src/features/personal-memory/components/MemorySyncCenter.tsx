import React, { useState } from 'react';
import { Cloud, Download, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { requestGoogleDriveToken } from '../../../lib/googleAuthGis.ts';
import type { PersonalMemoryStore } from '../types/personalMemory.ts';
import {
  appendGatekeeperAuditLog,
  loadGatekeeperAuditLog,
} from '../gatekeeper/memoryGatekeeper.ts';
import {
  buildVerifiedBackupEnvelope,
  safeMergeImportFromBackup,
  uploadOrUpdateMasterBackupOnDrive,
} from '../gatekeeper/driveMemoryBackupService.ts';
import {
  loadMemorySparkUsage,
  saveMemorySparkUsage,
} from '../gatekeeper/memoryUsageTracker.ts';
import { analyzeMemoryStorage } from '../gatekeeper/memoryStorageOptimizer.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../../components/ui/ThemePrimitives.tsx';

interface MemorySyncCenterProps {
  uid: string;
  store: PersonalMemoryStore;
  onStoreUpdated: (next: PersonalMemoryStore) => void;
}

export const MemorySyncCenter: React.FC<MemorySyncCenterProps> = ({
  uid,
  store,
  onStoreUpdated,
}) => {
  const { showToast } = useApp();
  // Short-lived Drive token stays strictly in React state (never localStorage/IndexedDB).
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState(() => loadMemorySparkUsage(uid));
  const [auditLog, setAuditLog] = useState(() => loadGatekeeperAuditLog(uid));
  const storageReport = analyzeMemoryStorage(store.memories, new Date().toISOString().slice(0, 10), 90);

  const persistUsage = (next: typeof usage) => {
    setUsage(next);
    saveMemorySparkUsage(uid, next);
  };

  const handleConnectDrive = async () => {
    setBusy(true);
    try {
      const token = await requestGoogleDriveToken({ prompt: 'consent' });
      if (!token) throw new Error('Drive authorization cancelled or unavailable.');
      setDriveToken(token);
      showToast('Connected to Google Drive (drive.file scope)', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Drive authorization failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportToDrive = async () => {
    if (!driveToken) {
      showToast('Connect Google Drive first', 'info');
      return;
    }
    setBusy(true);
    try {
      const nextVersion = usage.backupVersion + 1;
      const envelope = await buildVerifiedBackupEnvelope({
        ownerUid: uid,
        backupVersion: nextVersion,
        memories: store.memories as unknown as Array<Record<string, unknown>>,
        lessons: store.lessons as unknown as Array<Record<string, unknown>>,
        inbox: store.inbox as unknown as Array<Record<string, unknown>>,
      });
      const res = await uploadOrUpdateMasterBackupOnDrive({
        accessToken: driveToken,
        existingFileId: usage.lastMasterFileId,
        envelope,
      });
      const sizeBytes = new TextEncoder().encode(JSON.stringify(envelope)).length;
      persistUsage({
        ...usage,
        driveRequests: usage.driveRequests + 1,
        lastBackupBytes: sizeBytes,
        lastMasterFileId: res.fileId,
        backupVersion: nextVersion,
        lastExportAt: envelope.exportedAt,
      });
      setAuditLog(
        appendGatekeeperAuditLog(uid, {
          decision: 'ALLOWED',
          recordType: 'memory',
          recordId: res.fileId,
          reason: res.updatedExisting
            ? `Updated master Drive backup v${nextVersion} (SHA-256 verified)`
            : `Created master Drive backup v${nextVersion} (SHA-256 verified)`,
        })
      );
      showToast(
        res.updatedExisting
          ? `Updated master Drive backup (v${nextVersion})`
          : `Created master Drive backup (v${nextVersion})`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export to Drive failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSafeMergeImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const raw = JSON.parse(await file.text());
      const res = await safeMergeImportFromBackup({
        currentStore: store,
        authenticatedUid: uid,
        rawBackup: raw,
      });
      if (!res.ok) {
        setAuditLog(
          appendGatekeeperAuditLog(uid, {
            decision: 'REJECTED',
            recordType: 'memory',
            recordId: file.name,
            reason: res.error,
          })
        );
        showToast(res.error, 'error');
        return;
      }
      onStoreUpdated(res.report.mergedStore);
      persistUsage({ ...usage, lastImportAt: res.report.completedAt });
      setAuditLog(
        appendGatekeeperAuditLog(uid, {
          decision: 'ALLOWED',
          recordType: 'memory',
          recordId: file.name,
          reason: `Safe merge: +${res.report.imported}, skipped ${res.report.duplicatesSkipped}, conflicts ${res.report.conflictsPreserved}`,
        })
      );
      showToast(
        `Imported +${res.report.imported} (${res.report.duplicatesSkipped} skipped, ${res.report.conflictsPreserved} conflicts preserved)`,
        'success'
      );
    } catch {
      showToast('Invalid JSON backup file', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] inline-flex items-center gap-2">
              <Cloud className="w-4 h-4 text-sky-700 dark:text-sky-300" />
              Google Drive Backup Bridge
            </h3>
            <ThemeBadge tone={driveToken ? 'success' : 'neutral'}>
              {driveToken ? 'Connected' : 'Not Connected'}
            </ThemeBadge>
          </div>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Uses narrow <code className="font-mono">drive.file</code> scope. Access tokens remain in memory only and are never saved to localStorage.
          </p>
          <div className="flex flex-wrap gap-2">
            {!driveToken ? (
              <ThemeButton variant="primary" size="sm" onClick={() => void handleConnectDrive()} disabled={busy}>
                <Cloud className="w-3.5 h-3.5" /> Connect Google Drive
              </ThemeButton>
            ) : (
              <>
                <ThemeButton variant="primary" size="sm" onClick={() => void handleExportToDrive()} disabled={busy}>
                  <Download className="w-3.5 h-3.5" /> Export to Drive (v{usage.backupVersion + 1})
                </ThemeButton>
                <ThemeButton variant="ghost" size="sm" onClick={() => setDriveToken(null)}>
                  Disconnect
                </ThemeButton>
              </>
            )}
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-[var(--ff-border-color)] font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" /> Safe-Merge Import JSON
              <input type="file" accept="application/json" onChange={handleSafeMergeImportFile} className="hidden" />
            </label>
          </div>
          <div className="text-[11px] font-mono text-[var(--ff-text-muted)]">
            Last export: {usage.lastExportAt ? usage.lastExportAt.slice(0, 19).replace('T', ' ') : 'Never'} ·
            Size: {(usage.lastBackupBytes / 1024).toFixed(1)} KB
          </div>
        </ThemeCard>

        <ThemeCard className="p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] inline-flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
              Memory Gatekeeper &amp; Spark Estimates
            </h3>
            <ThemeBadge tone="info">Local Estimate</ThemeBadge>
          </div>
          <div className="grid grid-cols-3 gap-2 font-mono">
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Reads</div>
              <div className="text-base font-bold">{usage.estimatedReads}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Writes</div>
              <div className="text-base font-bold">{usage.estimatedWrites}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Drive Calls</div>
              <div className="text-base font-bold text-sky-700 dark:text-sky-300">{usage.driveRequests}</div>
            </div>
          </div>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Client Gatekeeper validates schema, UID ownership, size (≤128 KB), duplicates &amp; conflicts. Firestore Security Rules remain the final server boundary.
          </p>
        </ThemeCard>
      </div>

      <ThemeCard className="p-4 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-[var(--ff-text-primary)]">
            Hybrid Storage Classification (90d Suggestion Rule — Manual Approval Only)
          </span>
          <ThemeBadge tone="info">
            ~{storageReport.estimatedReductionPct}% archivable
          </ThemeBadge>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
          <div className="p-2 rounded-lg bg-[var(--ff-surface-muted)]/40">Active: <strong>{storageReport.activeCount}</strong></div>
          <div className="p-2 rounded-lg bg-[var(--ff-surface-muted)]/40">Important: <strong>{storageReport.importantCount}</strong></div>
          <div className="p-2 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300">Candidates: <strong>{storageReport.archiveCandidateCount}</strong></div>
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">Archived: <strong>{storageReport.archivedCount}</strong></div>
        </div>
      </ThemeCard>

      <ThemeCard className="p-4 space-y-2 text-xs">
        <div className="flex items-center gap-2 font-bold text-[var(--ff-text-primary)]">
          <RefreshCw className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300" />
          <span>Gatekeeper Audit Log ({auditLog.length})</span>
        </div>
        {auditLog.length === 0 ? (
          <p className="text-[var(--ff-text-muted)]">No Gatekeeper events recorded yet.</p>
        ) : (
          <div className="divide-y divide-[var(--ff-border-color)]/50 max-h-48 overflow-y-auto">
            {auditLog.slice(0, 12).map((entry) => (
              <div key={entry.id} className="py-1.5 flex items-center justify-between gap-2">
                <span className="truncate">{entry.reason}</span>
                <ThemeBadge tone={entry.decision === 'ALLOWED' ? 'success' : entry.decision === 'CONFLICT' ? 'warning' : 'danger'}>
                  {entry.decision}
                </ThemeBadge>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};
