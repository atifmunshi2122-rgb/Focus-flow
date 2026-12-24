/**
 * Deterministic Pre-Restore / Pre-Sync Diff Engine (Zero AI)
 * Compares current local workspace collections against an incoming backup or sheet pull
 * and reports exact (+added, ~edited, -removed) counts before any overwrite occurs.
 */

export interface CollectionDiff {
  collection: string;
  added: number;
  edited: number;
  removed: number;
  unchanged: number;
  sampleAdded: string[];
  sampleRemoved: string[];
}

export interface BackupDiffSummary {
  totalAdded: number;
  totalEdited: number;
  totalRemoved: number;
  collections: CollectionDiff[];
}

function getRecordId(item: unknown, fallbackIndex: number): string {
  if (item && typeof item === 'object') {
    const rec = item as Record<string, unknown>;
    if (typeof rec.id === 'string' && rec.id.trim()) return rec.id;
    if (typeof rec.code === 'string' && rec.code.trim()) return rec.code;
  }
  return `__idx_${fallbackIndex}`;
}

function getRecordLabel(item: unknown): string {
  if (item && typeof item === 'object') {
    const rec = item as Record<string, unknown>;
    const label = rec.title ?? rec.name ?? rec.description ?? rec.source ?? rec.topicTitle ?? rec.id;
    if (typeof label === 'string' && label.trim()) return label.trim().slice(0, 60);
  }
  return 'Untitled item';
}

function stableSignature(item: unknown): string {
  if (!item || typeof item !== 'object') return JSON.stringify(item);
  const rec = item as Record<string, unknown>;
  const sortedKeys = Object.keys(rec)
    .filter((k) => k !== 'updatedAt' && k !== 'lastSyncedAt')
    .sort();
  const normalized: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    normalized[k] = rec[k];
  }
  return JSON.stringify(normalized);
}

export function computeBackupDiff(
  localData: Record<string, unknown>,
  incomingData: Record<string, unknown>,
  collectionsToCompare?: string[]
): BackupDiffSummary {
  const keys =
    collectionsToCompare ||
    Array.from(new Set([...Object.keys(localData), ...Object.keys(incomingData)])).filter(
      (k) => Array.isArray(localData[k]) || Array.isArray(incomingData[k])
    );

  const diffs: CollectionDiff[] = [];
  let totalAdded = 0;
  let totalEdited = 0;
  let totalRemoved = 0;

  for (const key of keys) {
    const localArr = Array.isArray(localData[key]) ? (localData[key] as unknown[]) : [];
    const incomingArr = Array.isArray(incomingData[key]) ? (incomingData[key] as unknown[]) : [];
    if (localArr.length === 0 && incomingArr.length === 0) continue;

    const localMap = new Map<string, { item: unknown; sig: string; label: string }>();
    localArr.forEach((item, idx) => {
      const id = getRecordId(item, idx);
      localMap.set(id, { item, sig: stableSignature(item), label: getRecordLabel(item) });
    });

    const incomingMap = new Map<string, { item: unknown; sig: string; label: string }>();
    incomingArr.forEach((item, idx) => {
      const id = getRecordId(item, idx);
      incomingMap.set(id, { item, sig: stableSignature(item), label: getRecordLabel(item) });
    });

    let added = 0;
    let edited = 0;
    let removed = 0;
    let unchanged = 0;
    const sampleAdded: string[] = [];
    const sampleRemoved: string[] = [];

    for (const [id, inc] of incomingMap.entries()) {
      const loc = localMap.get(id);
      if (!loc) {
        added += 1;
        if (sampleAdded.length < 3) sampleAdded.push(inc.label);
      } else if (loc.sig !== inc.sig) {
        edited += 1;
      } else {
        unchanged += 1;
      }
    }

    for (const [id, loc] of localMap.entries()) {
      if (!incomingMap.has(id)) {
        removed += 1;
        if (sampleRemoved.length < 3) sampleRemoved.push(loc.label);
      }
    }

    totalAdded += added;
    totalEdited += edited;
    totalRemoved += removed;

    diffs.push({
      collection: key,
      added,
      edited,
      removed,
      unchanged,
      sampleAdded,
      sampleRemoved,
    });
  }

  return {
    totalAdded,
    totalEdited,
    totalRemoved,
    collections: diffs.sort((a, b) => b.added + b.edited + b.removed - (a.added + a.edited + a.removed)),
  };
}
