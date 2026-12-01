import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase.ts';

export interface SplitEntry {
  id: string;
  friendName: string;
  description: string;
  /** Positive = friend owes you; Negative = you owe friend */
  netPaise: number;
  date: string;
  dueDate?: string;
  settled: boolean;
  updatedAt?: string;
}

export const SPLIT_LEDGER_KEY_PREFIX = 'ff_split_ledger_v1_';

export function getSplitStorageKey(uid: string): string {
  return `${SPLIT_LEDGER_KEY_PREFIX}${uid}`;
}

export function getLocalSplits(uid: string): SplitEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getSplitStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SplitEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalSplits(
  uid: string,
  splits: SplitEntry[],
  sourceId = 'split_ledger_sync'
): void {
  if (typeof window === 'undefined') return;
  const key = getSplitStorageKey(uid);
  try {
    window.localStorage.setItem(key, JSON.stringify(splits));
    window.dispatchEvent(
      new CustomEvent('ff:uid-scoped-storage-updated', {
        detail: { key, sourceId },
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function mergeSplitLists(local: SplitEntry[], remote: SplitEntry[]): SplitEntry[] {
  const map = new Map<string, SplitEntry>();
  for (const item of remote) {
    if (item && typeof item.id === 'string') {
      map.set(item.id, item);
    }
  }
  for (const item of local) {
    if (!item || typeof item.id !== 'string') continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else {
      const localTs = item.updatedAt || '';
      const remoteTs = existing.updatedAt || '';
      if (localTs > remoteTs) {
        map.set(item.id, item);
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const dateCmp = (b.date || '').localeCompare(a.date || '');
    if (dateCmp !== 0) return dateCmp;
    return (b.id || '').localeCompare(a.id || '');
  });
}

export async function syncSplitsToCloud(
  uid: string,
  splits: SplitEntry[],
  isSignedIn: boolean
): Promise<void> {
  if (!isSignedIn || !uid || uid === 'usr_guest') return;
  try {
    const docRef = doc(db, `users/${uid}/settings/split_ledger`);
    await setDoc(
      docRef,
      {
        items: splits,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('[SplitLedgerSync] Failed to sync splits to Firestore:', err);
  }
}

export async function loadSplitsFromCloud(
  uid: string,
  isSignedIn: boolean
): Promise<SplitEntry[]> {
  const local = getLocalSplits(uid);
  if (!isSignedIn || !uid || uid === 'usr_guest') return local;

  try {
    const docRef = doc(db, `users/${uid}/settings/split_ledger`);
    const snap = await getDoc(docRef);
    const remoteItems = snap.exists()
      ? ((snap.data() as { items?: SplitEntry[] }).items || [])
      : [];

    if (!Array.isArray(remoteItems) || remoteItems.length === 0) {
      if (local.length > 0) {
        await syncSplitsToCloud(uid, local, true);
      }
      return local;
    }

    const merged = mergeSplitLists(local, remoteItems);
    const changedFromLocal = JSON.stringify(merged) !== JSON.stringify(local);
    const changedFromRemote = JSON.stringify(merged) !== JSON.stringify(remoteItems);

    if (changedFromLocal) {
      saveLocalSplits(uid, merged, 'split_ledger_cloud_pull');
    }
    if (changedFromRemote) {
      await syncSplitsToCloud(uid, merged, true);
    }
    return merged;
  } catch (err) {
    console.warn('[SplitLedgerSync] Failed to load splits from Firestore:', err);
    return local;
  }
}

export async function addSplitEntryAndSync(
  uid: string,
  isSignedIn: boolean,
  entry: SplitEntry,
  sourceId = 'quick_action_modal'
): Promise<SplitEntry[]> {
  const existing = getLocalSplits(uid);
  const nextEntry: SplitEntry = {
    ...entry,
    updatedAt: entry.updatedAt || new Date().toISOString(),
  };
  const next = [nextEntry, ...existing];
  saveLocalSplits(uid, next, sourceId);
  await syncSplitsToCloud(uid, next, isSignedIn);
  return next;
}

export interface PendingSplitSummary {
  friendsOwePaise: number;
  iOwePaise: number;
  openFriendsCount: number;
  overdueFriendsCount: number;
  netPaise: number;
}

export function computePendingSplitSummary(
  splits: SplitEntry[],
  todayStr?: string
): PendingSplitSummary {
  const byFriend = new Map<string, { netPaise: number; earliestDueDate?: string }>();
  for (const s of splits) {
    if (s.settled) continue;
    const key = (s.friendName || '').trim();
    if (!key) continue;
    const cur = byFriend.get(key) || { netPaise: 0, earliestDueDate: undefined };
    cur.netPaise += s.netPaise || 0;
    if (s.dueDate && (!cur.earliestDueDate || s.dueDate < cur.earliestDueDate)) {
      cur.earliestDueDate = s.dueDate;
    }
    byFriend.set(key, cur);
  }
  let friendsOwePaise = 0;
  let iOwePaise = 0;
  let openFriendsCount = 0;
  let overdueFriendsCount = 0;
  for (const info of byFriend.values()) {
    if (info.netPaise === 0) continue;
    openFriendsCount++;
    if (info.netPaise > 0) friendsOwePaise += info.netPaise;
    else iOwePaise += Math.abs(info.netPaise);
    if (todayStr && info.earliestDueDate && info.earliestDueDate < todayStr) {
      overdueFriendsCount++;
    }
  }
  return {
    friendsOwePaise,
    iOwePaise,
    openFriendsCount,
    overdueFriendsCount,
    netPaise: friendsOwePaise - iOwePaise,
  };
}
