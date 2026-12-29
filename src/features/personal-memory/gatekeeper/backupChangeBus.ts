/**
 * Lightweight same-tab + cross-tab change notification bus for Google Drive Master Backup.
 * Zero polling, zero Firestore reads/writes.
 */

export type MasterBackupStoreKind =
  | 'personal'
  | 'unified'
  | 'mistake'
  | 'learningHub';

export const MASTER_BACKUP_DIRTY_EVENT = 'ff:master-backup-dirty';
const BROADCAST_CHANNEL_NAME = 'ff_master_backup_dirty_v1';

export interface MasterBackupDirtyDetail {
  uid: string;
  storeKind: MasterBackupStoreKind;
  updatedAt: string;
}

function normalizeUid(uid: string | null | undefined): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean || 'usr_guest';
}

const inMemoryListeners = new Set<(detail: MasterBackupDirtyDetail) => void>();

export function notifyMasterBackupDirty(
  uid: string | null | undefined,
  storeKind: MasterBackupStoreKind,
  updatedAt: string = new Date().toISOString()
): void {
  const detail: MasterBackupDirtyDetail = {
    uid: normalizeUid(uid),
    storeKind,
    updatedAt,
  };

  for (const listener of inMemoryListeners) {
    try {
      listener(detail);
    } catch {
      // isolate listener errors
    }
  }

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(
        new CustomEvent<MasterBackupDirtyDetail>(MASTER_BACKUP_DIRTY_EVENT, { detail })
      );
    } catch {
      // ignore environments without CustomEvent
    }
  }

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      ch.postMessage(detail);
      ch.close();
    } catch {
      // ignore BroadcastChannel failures in restricted contexts
    }
  }
}

export function subscribeMasterBackupDirty(
  uid: string | null | undefined,
  onDirty: (detail: MasterBackupDirtyDetail) => void
): () => void {
  const expectedUid = normalizeUid(uid);
  const cleanups: Array<() => void> = [];

  const memHandler = (detail: MasterBackupDirtyDetail) => {
    if (normalizeUid(detail.uid) !== expectedUid) return;
    onDirty(detail);
  };
  inMemoryListeners.add(memHandler);
  cleanups.push(() => inMemoryListeners.delete(memHandler));

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      ch.onmessage = (event: MessageEvent<MasterBackupDirtyDetail>) => {
        const detail = event.data;
        if (!detail || normalizeUid(detail.uid) !== expectedUid) return;
        onDirty(detail);
      };
      cleanups.push(() => ch.close());
    } catch {
      // ignore
    }
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}
