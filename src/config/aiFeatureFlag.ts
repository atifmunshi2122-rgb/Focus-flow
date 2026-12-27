/**
 * FocusFlow — Centralized AI Feature Lock Flag
 *
 * Flip `AI_FEATURES_ENABLED` to `true` when resuming AI development.
 * While `false`:
 * - All AI navigation items (desktop & mobile) and Settings AI entry points are hidden.
 * - Direct AI routes (`ai_command`, `son_gemini`) render `<AiTemporarilyLockedScreen />`.
 * - No AI chat sessions, network requests, cloud fallbacks, embeddings, or Local AI
 *   Companion bridge calls are initiated.
 * - Zero AI code, credentials, configs, or stored user data are deleted.
 * - Zero Firebase/Firestore reads or writes required.
 */

export const AI_FEATURES_ENABLED = false;

export const AI_TAB_IDS = new Set<string>(['ai_command', 'son_gemini']);

export const AI_SETTINGS_ITEM_IDS = new Set<string>(['son_gemini_control']);

export function isAiFeatureEnabled(override: boolean = AI_FEATURES_ENABLED): boolean {
  return override === true;
}

export function isAiTabId(tabId: string): boolean {
  return AI_TAB_IDS.has(tabId);
}
