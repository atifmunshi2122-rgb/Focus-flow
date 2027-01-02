/**
 * Pure 3-Way Merge & Conflict Detection Engine for Two-Way Google Sheets Sync (Decision 17).
 *
 * Guarantees:
 * - Conflict-free changes auto-merge cleanly.
 * - Concurrent divergent edits (e.g. FocusFlow ₹500 vs Google Sheets ₹600) produce explicit
 *   conflicts — NEVER silently overwriting either side.
 * - Disappearing rows in either Sheets or FocusFlow are treated as explicit deletion conflicts
 *   requiring user authorization — NEVER silently deleting data.
 * - Private shared-module collections (Couple Vaults, Study Squads) are explicitly blocked from
 *   attaching to personal two-way Sheets sync.
 */

export const FORBIDDEN_PERSONAL_SHEET_MODULES = new Set([
  'shared_vaults',
  'couple_vaults',
  'study_squads',
  'study_dms',
]);

export function assertModuleAllowedForPersonalSheetSync(moduleName: string): void {
  const normalized = moduleName.trim().toLowerCase();
  if (FORBIDDEN_PERSONAL_SHEET_MODULES.has(normalized)) {
    throw new Error(
      `Module "${moduleName}" contains shared multi-user data and cannot be synced to personal Google Sheets without explicit member authorization.`
    );
  }
}

export type FieldMergeAction =
  | 'noop'
  | 'apply_remote'
  | 'push_local'
  | 'conflict';

export interface FieldDiffResult {
  field: string;
  action: FieldMergeAction;
  baseValue: unknown;
  localValue: unknown;
  remoteValue: unknown;
  reason?: 'both_modified' | 'missing_in_sheet' | 'missing_in_app';
}

export interface RowThreeWayMergeResult {
  rowId: string;
  hasConflict: boolean;
  isDeletionConflict: boolean;
  autoApplyToApp: Record<string, unknown>;
  autoPushToSheet: Record<string, unknown>;
  conflicts: FieldDiffResult[];
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (typeof a === 'number' && typeof b === 'number') {
    return Object.is(a, b);
  }
  return String(a ?? '').trim() === String(b ?? '').trim();
}

/**
 * Compares a single logical row across:
 * - `base`: last synchronized snapshot
 * - `local`: current FocusFlow record (null if deleted/missing locally)
 * - `remote`: current Google Sheets row (null if deleted/missing in Sheet)
 */
export function computeRowThreeWayMerge(params: {
  rowId: string;
  fields: readonly string[];
  base: Record<string, unknown> | null;
  local: Record<string, unknown> | null;
  remote: Record<string, unknown> | null;
}): RowThreeWayMergeResult {
  const { rowId, fields, base, local, remote } = params;
  const autoApplyToApp: Record<string, unknown> = {};
  const autoPushToSheet: Record<string, unknown> = {};
  const conflicts: FieldDiffResult[] = [];

  // Deletion rule: never silently delete on either side!
  if (local && !remote) {
    return {
      rowId,
      hasConflict: true,
      isDeletionConflict: true,
      autoApplyToApp,
      autoPushToSheet,
      conflicts: [
        {
          field: '__row__',
          action: 'conflict',
          baseValue: base,
          localValue: local,
          remoteValue: null,
          reason: 'missing_in_sheet',
        },
      ],
    };
  }
  if (!local && remote) {
    return {
      rowId,
      hasConflict: true,
      isDeletionConflict: true,
      autoApplyToApp,
      autoPushToSheet,
      conflicts: [
        {
          field: '__row__',
          action: 'conflict',
          baseValue: base,
          localValue: null,
          remoteValue: remote,
          reason: 'missing_in_app',
        },
      ],
    };
  }
  if (!local && !remote) {
    return {
      rowId,
      hasConflict: false,
      isDeletionConflict: false,
      autoApplyToApp,
      autoPushToSheet,
      conflicts: [],
    };
  }

  for (const field of fields) {
    const bVal = base ? base[field] : undefined;
    const lVal = local ? local[field] : undefined;
    const rVal = remote ? remote[field] : undefined;

    if (valuesEqual(lVal, rVal)) {
      continue;
    }

    const localChanged = base ? !valuesEqual(lVal, bVal) : lVal !== undefined;
    const remoteChanged = base ? !valuesEqual(rVal, bVal) : rVal !== undefined;

    if (localChanged && !remoteChanged) {
      autoPushToSheet[field] = lVal;
    } else if (!localChanged && remoteChanged) {
      autoApplyToApp[field] = rVal;
    } else {
      // Both sides changed differently (e.g. FocusFlow ₹500 vs Google Sheets ₹600)
      conflicts.push({
        field,
        action: 'conflict',
        baseValue: bVal,
        localValue: lVal,
        remoteValue: rVal,
        reason: 'both_modified',
      });
    }
  }

  return {
    rowId,
    hasConflict: conflicts.length > 0,
    isDeletionConflict: false,
    autoApplyToApp,
    autoPushToSheet,
    conflicts,
  };
}
