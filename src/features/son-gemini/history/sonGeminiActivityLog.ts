/**
 * Son Gemini AI — UID-Scoped Activity Log & Audit History
 * Never stores secrets, passwords, or activation codes.
 * The AI agent has no tool to delete or modify this security audit log.
 */

import type {
  SonGeminiActivityEntry,
  SonGeminiChatMessage,
} from '../types/sonGemini.ts';

const ACTIVITY_PREFIX = 'ff_son_gemini_activity_v1_';
const CHAT_PREFIX = 'ff_son_gemini_chat_v1_';
const MAX_ACTIVITY_ENTRIES = 200;
const MAX_CHAT_MESSAGES = 100;

function sanitizeText(text: string): string {
  // Never store anything that looks like a Bearer token or API key
  return text
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 1000);
}

export function loadActivityLog(uid: string | null | undefined): SonGeminiActivityEntry[] {
  if (!uid || !uid.trim()) return [];
  try {
    const raw = localStorage.getItem(`${ACTIVITY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e) => e && typeof e === 'object' && e.uid === uid);
  } catch {
    return [];
  }
}

export function appendActivityEntry(
  uid: string | null | undefined,
  entry: SonGeminiActivityEntry
): SonGeminiActivityEntry[] {
  if (!uid || !uid.trim() || entry.uid !== uid) return [];
  const safeEntry: SonGeminiActivityEntry = {
    ...entry,
    requestSummary: sanitizeText(entry.requestSummary),
    failureReason: entry.failureReason ? sanitizeText(entry.failureReason) : undefined,
  };
  const next = [safeEntry, ...loadActivityLog(uid)].slice(0, MAX_ACTIVITY_ENTRIES);
  try {
    localStorage.setItem(`${ACTIVITY_PREFIX}${uid}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function exportActivityLogJson(uid: string | null | undefined): string {
  const entries = loadActivityLog(uid);
  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      count: entries.length,
      entries,
    },
    null,
    2
  );
}

export function loadChatHistory(uid: string | null | undefined): SonGeminiChatMessage[] {
  if (!uid || !uid.trim()) return [];
  try {
    const raw = localStorage.getItem(`${CHAT_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveChatHistory(
  uid: string | null | undefined,
  messages: SonGeminiChatMessage[]
): void {
  if (!uid || !uid.trim()) return;
  try {
    const safe = messages.slice(-MAX_CHAT_MESSAGES).map((m) => ({
      ...m,
      content: sanitizeText(m.content),
    }));
    localStorage.setItem(`${CHAT_PREFIX}${uid}`, JSON.stringify(safe));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearChatHistory(uid: string | null | undefined): void {
  if (!uid || !uid.trim()) return;
  try {
    localStorage.removeItem(`${CHAT_PREFIX}${uid}`);
  } catch {
    // Ignore
  }
}
