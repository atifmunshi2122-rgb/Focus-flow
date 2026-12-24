/**
 * Son Gemini AI — Module-Level Permission & Autonomy Manager
 * Strictly UID-scoped. The AI agent can never elevate its own permissions.
 */

import {
  ALL_SON_GEMINI_MODULES,
  createDefaultPermissions,
  type SonGeminiModuleId,
  type SonGeminiPermissions,
  type ToolOperationType,
} from '../types/sonGemini.ts';

const PERMISSIONS_PREFIX = 'ff_son_gemini_perms_v1_';

function getKey(uid: string): string {
  return `${PERMISSIONS_PREFIX}${uid}`;
}

export function loadPermissions(uid: string | null | undefined): SonGeminiPermissions {
  const defaults = createDefaultPermissions();
  if (!uid || !uid.trim()) return defaults;
  try {
    const raw = localStorage.getItem(getKey(uid));
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SonGeminiPermissions>;
    if (!parsed || typeof parsed !== 'object') return defaults;

    const mergedModules = { ...defaults.modules };
    if (parsed.modules && typeof parsed.modules === 'object') {
      for (const mod of ALL_SON_GEMINI_MODULES) {
        const rule = parsed.modules[mod];
        if (rule && typeof rule === 'object') {
          mergedModules[mod] = {
            read: typeof rule.read === 'boolean' ? rule.read : defaults.modules[mod].read,
            create: typeof rule.create === 'boolean' ? rule.create : defaults.modules[mod].create,
            update: typeof rule.update === 'boolean' ? rule.update : defaults.modules[mod].update,
            delete: typeof rule.delete === 'boolean' ? rule.delete : defaults.modules[mod].delete,
          };
        }
      }
    }

    const autonomy = parsed.autonomy && typeof parsed.autonomy === 'object'
      ? {
          allowRoutineAutonomousActions:
            typeof parsed.autonomy.allowRoutineAutonomousActions === 'boolean'
              ? parsed.autonomy.allowRoutineAutonomousActions
              : defaults.autonomy.allowRoutineAutonomousActions,
          requireConfirmationForDestructive:
            typeof parsed.autonomy.requireConfirmationForDestructive === 'boolean'
              ? parsed.autonomy.requireConfirmationForDestructive
              : defaults.autonomy.requireConfirmationForDestructive,
          allowArchiveOperations:
            typeof parsed.autonomy.allowArchiveOperations === 'boolean'
              ? parsed.autonomy.allowArchiveOperations
              : defaults.autonomy.allowArchiveOperations,
          allowBackupOperations:
            typeof parsed.autonomy.allowBackupOperations === 'boolean'
              ? parsed.autonomy.allowBackupOperations
              : defaults.autonomy.allowBackupOperations,
        }
      : defaults.autonomy;

    return { modules: mergedModules, autonomy };
  } catch {
    return defaults;
  }
}

export function savePermissions(uid: string | null | undefined, perms: SonGeminiPermissions): void {
  if (!uid || !uid.trim()) return;
  try {
    localStorage.setItem(getKey(uid), JSON.stringify(perms));
  } catch {
    // Ignore storage quota errors
  }
}

export function hasModulePermission(
  perms: SonGeminiPermissions,
  moduleId: SonGeminiModuleId,
  operation: ToolOperationType
): boolean {
  const rule = perms.modules[moduleId];
  if (!rule) return false;
  switch (operation) {
    case 'READ':
      return rule.read;
    case 'CREATE':
      return rule.create;
    case 'UPDATE':
      return rule.update;
    case 'DELETE':
      return rule.delete;
  }
}

export function requiresApproval(params: {
  perms: SonGeminiPermissions;
  toolRequiresConfirmation: boolean;
  isBulkOrDestructive: boolean;
  operation: ToolOperationType;
  moduleId: SonGeminiModuleId;
}): boolean {
  if (params.toolRequiresConfirmation) return true;
  if (params.isBulkOrDestructive && params.perms.autonomy.requireConfirmationForDestructive) {
    return true;
  }
  if (params.operation === 'DELETE' && params.perms.autonomy.requireConfirmationForDestructive) {
    return true;
  }
  if (params.moduleId === 'finance' && (params.operation === 'UPDATE' || params.operation === 'DELETE')) {
    return true;
  }
  if (params.moduleId === 'recovery' && params.operation !== 'READ') {
    return true;
  }
  if (!params.perms.autonomy.allowRoutineAutonomousActions && params.operation !== 'READ') {
    return true;
  }
  return false;
}
