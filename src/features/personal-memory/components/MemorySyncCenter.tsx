import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudDownload,
  CloudOff,
  Download,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { requestGoogleDriveFileOnlyToken } from '../../../lib/googleAuthGis.ts';
import type { PersonalMemoryStore } from '../types/personalMemory.ts';
import {
  appendGatekeeperAuditLog,
  loadGatekeeperAuditLog,
} from '../gatekeeper/memoryGatekeeper.ts';
import {
  applyDriveRestoreStrategy,
  buildVerifiedBackupEnvelope,
  compareLocalAndRemoteBackup,
  downloadMasterBackupFromDrive,
  DRIVE_FOLDER_NAME,
  DRIVE_MASTER_FILE_NAME,
  DriveAuthError,
  findDriveBackupFile,
  restoreUnifiedAndMistakeFromEnvelope,
  runWithBackoff,
  safeMergeImportFromBackup,
  uploadOrUpdateMasterBackupOnDrive,
  type SyncComparisonResult,
} from '../gatekeeper/driveMemoryBackupService.ts';
import type { MemoryBackupEnvelope } from '../gatekeeper/memoryIntegrity.ts';
import {
  loadMemorySparkUsage,
  saveMemorySparkUsage,
} from '../gatekeeper/memoryUsageTracker.ts';
import { estimatePersonalMemoryStorageBytes } from '../engine/personalMemoryIndexedDb.ts';
import {
  hydrateMistakeMemoryStoreAsync,
  hydrateUnifiedMemoryStoreAsync,
} from '../../unifiedMemory/engine/memoryPersistenceCoordinator.ts';
import { hydrateLearningHubSnapshotFromIdb } from '../../learningHub/learningHubStore.ts';
import { subscribeMasterBackupDirty } from '../gatekeeper/backupChangeBus.ts';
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
  const [backupStatus, setBackupStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'skipped' | 'auth_expired' | 'error'
  >('idle');
  const [usage, setUsage] = useState(() => loadMemorySparkUsage(uid));
  const [auditLog, setAuditLog] = useState(() => loadGatekeeperAuditLog(uid));
  const [pendingRestore, setPendingRestore] = useState<{
    envelope: MemoryBackupEnvelope;
    comparison: SyncComparisonResult;
    fileId: string;
    folderId?: string;
  } | null>(null);

  const inFlightRef = useRef(false);
  const latestStoreRef = useRef(store);
  latestStoreRef.current = store;
  const activeUidRef = useRef(uid);
  const uidGenRef = useRef(0);
  activeUidRef.current = uid;
  const isStale = useCallback(
    (reqUid: string, reqGen: number) =>
      activeUidRef.current !== reqUid || uidGenRef.current !== reqGen,
    []
  );
  const storageBytes = estimatePersonalMemoryStorageBytes(store);
  const storageReport = analyzeMemoryStorage(
    store.memories,
    new Date().toISOString().slice(0, 10),
    90
  );

  const persistUsage = useCallback(
    (next: typeof usage, reqUid = uid, reqGen?: number) => {
      if (activeUidRef.current !== reqUid) return;
      if (typeof reqGen === 'number' && uidGenRef.current !== reqGen) return;
      setUsage(next);
      saveMemorySparkUsage(reqUid, next);
    },
    [uid]
  );

  const handleConnectDrive = async () => {
    const reqUid = uid;
    const reqGen = uidGenRef.current;
    setBusy(true);
    try {
      const token = await requestGoogleDriveFileOnlyToken({ prompt: 'consent' });
      if (isStale(reqUid, reqGen)) return;
      if (!token) throw new Error('Drive authorization cancelled or unavailable.');
      setDriveToken(token);
      setBackupStatus('idle');
      showToast('Connected to Google Drive (narrow drive.file scope only)', 'success');
    } catch (err) {
      if (!isStale(reqUid, reqGen)) {
        showToast(err instanceof Error ? err.message : 'Drive authorization failed', 'error');
      }
    } finally {
      if (!isStale(reqUid, reqGen)) {
        setBusy(false);
      }
    }
  };

  const handleBackupNow = useCallback(
    async (silent = false) => {
      if (!driveToken) {
        if (!silent) showToast('Connect Google Drive first', 'info');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (!silent) showToast('Offline — local memories are safe; Drive backup will wait.', 'info');
        return;
      }
      if (inFlightRef.current) return;

      const reqUid = uid;
      const reqGen = uidGenRef.current;
      inFlightRef.current = true;
      setBusy(true);
      setBackupStatus('syncing');
      try {
        const nextVersion = usage.backupVersion + 1;
        const [unifiedRes, mistakeRes, learningHubSnap] = await Promise.all([
          hydrateUnifiedMemoryStoreAsync(reqUid),
          hydrateMistakeMemoryStoreAsync(reqUid),
          hydrateLearningHubSnapshotFromIdb(reqUid),
        ]);
        if (isStale(reqUid, reqGen)) return;

        const envelope = await buildVerifiedBackupEnvelope({
          ownerUid: reqUid,
          backupVersion: nextVersion,
          memories: store.memories as unknown as Array<Record<string, unknown>>,
          lessons: store.lessons as unknown as Array<Record<string, unknown>>,
          inbox: store.inbox as unknown as Array<Record<string, unknown>>,
          deletedIds: store.deletedIds,
          unifiedMemory: unifiedRes.store as unknown as Record<string, unknown>,
          mistakeMemory: mistakeRes.store as unknown as Record<string, unknown>,
          learningHub: learningHubSnap as unknown as Record<string, unknown>,
          storeUpdatedAt: store.updatedAt,
        });
        if (isStale(reqUid, reqGen)) return;

        const res = await runWithBackoff(() =>
          uploadOrUpdateMasterBackupOnDrive({
            accessToken: driveToken,
            existingFileId: usage.lastMasterFileId,
            existingFolderId: usage.lastMasterFolderId,
            lastSyncedChecksum: usage.lastSyncedChecksum,
            verifyRemoteOnUnchanged: !silent,
            envelope,
            verifyReadBack: true,
          })
        );
        if (isStale(reqUid, reqGen)) return;

        if (res.skippedUnchanged) {
          setBackupStatus('skipped');
          if (!silent) {
            showToast('Backup already up to date (unchanged data skipped)', 'info');
          }
          return;
        }

        const sizeBytes = new TextEncoder().encode(JSON.stringify(envelope)).length;
        persistUsage(
          {
            ...usage,
            driveRequests: usage.driveRequests + 1,
            lastBackupBytes: sizeBytes,
            lastMasterFileId: res.fileId,
            lastMasterFolderId: res.folderId ?? usage.lastMasterFolderId,
            lastSyncedChecksum: envelope.checksum,
            pendingChangesCount: 0,
            backupVersion: nextVersion,
            lastExportAt: envelope.exportedAt,
          },
          reqUid,
          reqGen
        );
        onStoreUpdated({
          ...latestStoreRef.current,
          lastBackupAt: envelope.exportedAt,
        });
        setBackupStatus('synced');
        setAuditLog(
          appendGatekeeperAuditLog(reqUid, {
            decision: 'ALLOWED',
            recordType: 'memory',
            recordId: res.fileId,
            reason: res.updatedExisting
              ? `Updated ${DRIVE_FOLDER_NAME}/${DRIVE_MASTER_FILE_NAME} v${nextVersion} (SHA-256 verified)`
              : `Created ${DRIVE_FOLDER_NAME}/${DRIVE_MASTER_FILE_NAME} v${nextVersion} (SHA-256 verified)`,
          })
        );
        if (!silent) {
          showToast(
            res.updatedExisting
              ? `Backed up to ${DRIVE_FOLDER_NAME}/${DRIVE_MASTER_FILE_NAME} (v${nextVersion})`
              : `Created ${DRIVE_FOLDER_NAME}/${DRIVE_MASTER_FILE_NAME} (v${nextVersion})`,
            'success'
          );
        }
      } catch (err) {
        if (isStale(reqUid, reqGen)) return;
        if (err instanceof DriveAuthError) {
          setDriveToken(null);
          setBackupStatus('auth_expired');
          showToast(err.message, 'error');
        } else {
          setBackupStatus('error');
          if (!silent) {
            showToast(err instanceof Error ? err.message : 'Drive backup failed', 'error');
          }
        }
      } finally {
        if (!isStale(reqUid, reqGen)) {
          inFlightRef.current = false;
          setBusy(false);
        }
      }
    },
    [driveToken, isStale, onStoreUpdated, persistUsage, showToast, store, uid, usage]
  );

  const [extraDirtyTick, setExtraDirtyTick] = useState(0);

  useEffect(() => {
    return subscribeMasterBackupDirty(uid, () => {
      setExtraDirtyTick((t) => t + 1);
    });
  }, [uid]);

  // Clear any pending restore review, in-flight flags, and Drive token immediately if the authenticated account changes
  useEffect(() => {
    uidGenRef.current += 1;
    inFlightRef.current = false;
    setBusy(false);
    setDriveToken(null);
    setBackupStatus('idle');
    setPendingRestore(null);
    setUsage(loadMemorySparkUsage(uid));
    setAuditLog(loadGatekeeperAuditLog(uid));
  }, [uid]);

  // Debounced batched backup when Google Drive Backup is enabled and any included store changes
  useEffect(() => {
    if (!store.settings.googleDriveBackupEnabled || !driveToken) return;
    const personalDirty = Boolean(
      store.updatedAt && (!store.lastBackupAt || store.updatedAt > store.lastBackupAt)
    );
    if (!personalDirty && extraDirtyTick === 0) return;
    const delayMs = Math.max(3000, Math.min(store.settings.driveSyncIntervalMs || 300_000, 60_000));
    const timer = window.setTimeout(() => {
      setExtraDirtyTick(0);
      void handleBackupNow(true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [
    driveToken,
    extraDirtyTick,
    handleBackupNow,
    store.lastBackupAt,
    store.settings.driveSyncIntervalMs,
    store.settings.googleDriveBackupEnabled,
    store.updatedAt,
  ]);

  const handleRestoreFromDrive = async () => {
    if (!driveToken) {
      showToast('Connect Google Drive first', 'info');
      return;
    }
    const reqUid = uid;
    const reqGen = uidGenRef.current;
    setBusy(true);
    try {
      let fileId = usage.lastMasterFileId;
      let folderId = usage.lastMasterFolderId || undefined;
      if (!fileId) {
        const found = await findDriveBackupFile({
          accessToken: driveToken,
          folderId,
        });
        if (isStale(reqUid, reqGen)) return;
        if (!found) {
          showToast(`No ${DRIVE_MASTER_FILE_NAME} found in Google Drive`, 'info');
          return;
        }
        fileId = found.fileId;
        folderId = found.folderId;
      }

      const envelope = await downloadMasterBackupFromDrive({
        accessToken: driveToken,
        fileId,
        authenticatedUid: reqUid,
      });
      if (isStale(reqUid, reqGen)) return;
      const comparison = compareLocalAndRemoteBackup(store, envelope);
      setPendingRestore({ envelope, comparison, fileId, folderId });
    } catch (err) {
      if (isStale(reqUid, reqGen)) return;
      if (err instanceof DriveAuthError) {
        setDriveToken(null);
        setBackupStatus('auth_expired');
      }
      showToast(err instanceof Error ? err.message : 'Restore from Drive failed', 'error');
    } finally {
      if (!isStale(reqUid, reqGen)) {
        setBusy(false);
      }
    }
  };

  const handleConfirmRestoreStrategy = async (
    strategy: 'merge' | 'keep_local' | 'replace_with_remote'
  ) => {
    if (!pendingRestore) return;
    if (pendingRestore.envelope.ownerUid !== uid) {
      setPendingRestore(null);
      showToast(
        'Account changed before restore confirmation. Pending backup cleared — please re-download for the current account.',
        'error'
      );
      return;
    }
    const reqUid = uid;
    const reqGen = uidGenRef.current;
    const snapshotRestore = pendingRestore;
    setBusy(true);
    try {
      const report = await applyDriveRestoreStrategy({
        currentStore: store,
        authenticatedUid: reqUid,
        remoteEnvelope: snapshotRestore.envelope,
        strategy,
      });
      if (isStale(reqUid, reqGen)) return;
      const extraRestore = await restoreUnifiedAndMistakeFromEnvelope({
        authenticatedUid: reqUid,
        remoteEnvelope: snapshotRestore.envelope,
        strategy,
      });
      if (isStale(reqUid, reqGen)) return;
      onStoreUpdated(report.mergedStore);
      const allRestored = [
        ...(report.restoredCategories ?? ['memories']),
        ...extraRestore.restoredStores,
      ];
      persistUsage(
        {
          ...usage,
          lastMasterFileId: snapshotRestore.fileId,
          lastMasterFolderId: snapshotRestore.folderId ?? usage.lastMasterFolderId,
          lastImportAt: report.completedAt,
        },
        reqUid,
        reqGen
      );
      const hasFailures = extraRestore.failedStores.length > 0;
      const failedNames = extraRestore.failedStores.map((f) => f.store).join(', ');
      setAuditLog(
        appendGatekeeperAuditLog(reqUid, {
          decision: hasFailures ? 'REJECTED' : 'ALLOWED',
          recordType: 'memory',
          recordId: snapshotRestore.fileId,
          reason: hasFailures
            ? `Drive partial restore (${strategy}): restored [${allRestored.join('+')}], failed [${failedNames}]`
            : `Drive restore (${strategy}, ${allRestored.join('+')}): +${report.imported}, skipped ${report.duplicatesSkipped}, conflicts ${report.conflictsPreserved}`,
        })
      );
      setPendingRestore(null);
      if (hasFailures) {
        showToast(
          `Partial restore (${strategy}): restored ${allRestored.join(', ')}, failed: ${failedNames}`,
          'error'
        );
      } else {
        showToast(
          strategy === 'keep_local'
            ? 'Kept local Memory databases unchanged.'
            : `Drive restore (${strategy}): +${report.imported} items (${allRestored.join(', ')})`,
          'success'
        );
      }
    } catch (err) {
      if (!isStale(reqUid, reqGen)) {
        showToast(err instanceof Error ? err.message : 'Apply restore failed', 'error');
      }
    } finally {
      if (!isStale(reqUid, reqGen)) {
        setBusy(false);
      }
    }
  };

  const handleSafeMergeImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reqUid = uid;
    const reqGen = uidGenRef.current;
    setBusy(true);
    try {
      const raw = JSON.parse(await file.text());
      if (isStale(reqUid, reqGen)) return;
      const res = await safeMergeImportFromBackup({
        currentStore: store,
        authenticatedUid: reqUid,
        rawBackup: raw,
      });
      if (isStale(reqUid, reqGen)) return;
      if (!res.ok) {
        setAuditLog(
          appendGatekeeperAuditLog(reqUid, {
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
      persistUsage({ ...usage, lastImportAt: res.report.completedAt }, reqUid, reqGen);
      setAuditLog(
        appendGatekeeperAuditLog(reqUid, {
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
      if (!isStale(reqUid, reqGen)) {
        showToast('Invalid JSON backup file', 'error');
      }
    } finally {
      if (!isStale(reqUid, reqGen)) {
        setBusy(false);
      }
    }
  };

  const pendingChanges =
    store.updatedAt && (!store.lastBackupAt || store.updatedAt > store.lastBackupAt)
      ? Math.max(1, usage.pendingChangesCount || 1)
      : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] inline-flex items-center gap-2">
              <Cloud className="w-4 h-4 text-sky-700 dark:text-sky-300" />
              Google Drive Visible Backup
            </h3>
            <ThemeBadge tone={driveToken ? 'success' : backupStatus === 'auth_expired' ? 'warning' : 'neutral'}>
              {driveToken ? 'Connected' : backupStatus === 'auth_expired' ? 'Reconnect Needed' : 'Not Connected'}
            </ThemeBadge>
          </div>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Saves one consolidated file at{' '}
            <code className="font-mono">Google Drive / {DRIVE_FOLDER_NAME} / {DRIVE_MASTER_FILE_NAME}</code>{' '}
            using narrow <code className="font-mono">drive.file</code> scope. Access tokens stay in memory only and are never written to localStorage or IndexedDB.
          </p>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--ff-surface-muted)]/40 px-3 py-2">
            <span className="font-semibold">Google Drive Backup</span>
            <ThemeButton
              size="sm"
              variant={store.settings.googleDriveBackupEnabled ? 'primary' : 'secondary'}
              onClick={() =>
                onStoreUpdated({
                  ...store,
                  settings: {
                    ...store.settings,
                    googleDriveBackupEnabled: !store.settings.googleDriveBackupEnabled,
                  },
                })
              }
            >
              {store.settings.googleDriveBackupEnabled ? 'ON' : 'OFF'}
            </ThemeButton>
          </div>

          <div className="flex flex-wrap gap-2">
            {!driveToken ? (
              <ThemeButton variant="primary" size="sm" onClick={() => void handleConnectDrive()} disabled={busy}>
                <Cloud className="w-3.5 h-3.5" /> Connect Google Drive
              </ThemeButton>
            ) : (
              <>
                <ThemeButton variant="primary" size="sm" onClick={() => void handleBackupNow(false)} disabled={busy}>
                  <Download className="w-3.5 h-3.5" /> Backup Now
                </ThemeButton>
                <ThemeButton variant="secondary" size="sm" onClick={() => void handleRestoreFromDrive()} disabled={busy}>
                  <CloudDownload className="w-3.5 h-3.5" /> Restore from Google Drive
                </ThemeButton>
                <ThemeButton variant="ghost" size="sm" onClick={() => setDriveToken(null)}>
                  <CloudOff className="w-3.5 h-3.5" /> Disconnect
                </ThemeButton>
              </>
            )}
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-[var(--ff-border-color)] font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" /> Import Memory JSON
              <input type="file" accept="application/json" onChange={handleSafeMergeImportFile} className="hidden" />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono text-[var(--ff-text-muted)] pt-1">
            <div>
              <div>Last Backup</div>
              <strong className="text-[var(--ff-text-primary)]">
                {store.lastBackupAt ? store.lastBackupAt.slice(0, 16).replace('T', ' ') : 'Never'}
              </strong>
            </div>
            <div>
              <div>Status</div>
              <strong className="text-[var(--ff-text-primary)]">{backupStatus}</strong>
            </div>
            <div>
              <div>Pending Changes</div>
              <strong className="text-[var(--ff-text-primary)]">{pendingChanges}</strong>
            </div>
            <div>
              <div>Storage Usage</div>
              <strong className="text-[var(--ff-text-primary)]">{(storageBytes / 1024).toFixed(1)} KB</strong>
            </div>
          </div>
        </ThemeCard>

        <ThemeCard className="p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] inline-flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
              Memory Gatekeeper &amp; Spark Isolation
            </h3>
            <ThemeBadge tone="success">0 Firestore Ops</ThemeBadge>
          </div>
          <div className="grid grid-cols-3 gap-2 font-mono">
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Firestore Reads</div>
              <div className="text-base font-bold">0</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Firestore Writes</div>
              <div className="text-base font-bold">0</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Drive Calls</div>
              <div className="text-base font-bold text-sky-700 dark:text-sky-300">{usage.driveRequests}</div>
            </div>
          </div>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Primary storage is local IndexedDB. Client Gatekeeper validates schema, UID ownership, size (≤128 KB), duplicates &amp; conflicts before Drive export or restore.
          </p>
        </ThemeCard>
      </div>

      {pendingRestore && (
        <ThemeCard className="p-5 space-y-3 text-xs border-amber-400/50">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4" />
              <span>Review Google Drive Backup Before Restore</span>
            </div>
            <ThemeBadge tone="warning">
              Newer side: {pendingRestore.comparison.newerSide.toUpperCase()}
            </ThemeBadge>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
            <div className="p-2 rounded-lg bg-[var(--ff-surface-muted)]/40">
              Remote only: <strong>{pendingRestore.comparison.remoteOnlyCount}</strong>
            </div>
            <div className="p-2 rounded-lg bg-[var(--ff-surface-muted)]/40">
              Local only: <strong>{pendingRestore.comparison.localOnlyCount}</strong>
            </div>
            <div className="p-2 rounded-lg bg-[var(--ff-surface-muted)]/40">
              Conflicts: <strong>{pendingRestore.comparison.conflictCount}</strong>
            </div>
            <div className="p-2 rounded-lg bg-[var(--ff-surface-muted)]/40">
              Identical: <strong>{pendingRestore.comparison.identicalCount}</strong>
            </div>
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            Local updated: {pendingRestore.comparison.localUpdatedAt || 'Never'} · Drive updated:{' '}
            {pendingRestore.comparison.remoteUpdatedAt}
          </div>
          <div className="flex flex-wrap gap-2">
            <ThemeButton variant="primary" size="sm" onClick={() => void handleConfirmRestoreStrategy('merge')} disabled={busy}>
              Safe Merge (Preserve Newer)
            </ThemeButton>
            <ThemeButton variant="secondary" size="sm" onClick={() => void handleConfirmRestoreStrategy('keep_local')} disabled={busy}>
              Keep Local Only
            </ThemeButton>
            <ThemeButton variant="secondary" size="sm" onClick={() => void handleConfirmRestoreStrategy('replace_with_remote')} disabled={busy}>
              Replace Local with Drive
            </ThemeButton>
            <ThemeButton variant="ghost" size="sm" onClick={() => setPendingRestore(null)}>
              Cancel
            </ThemeButton>
          </div>
        </ThemeCard>
      )}

      <ThemeCard className="p-4 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-[var(--ff-text-primary)]">
            Hybrid Storage Classification (90d Suggestion Rule — Manual Approval Only)
          </span>
          <ThemeBadge tone="info">~{storageReport.estimatedReductionPct}% archivable</ThemeBadge>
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
