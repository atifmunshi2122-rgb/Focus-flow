import type { IntelligenceMessage } from './intelligenceTypes.ts';

const STORAGE_PREFIX = 'ff_intelligence_history_v1_';
const MAX_STORED_MESSAGES = 80;

function getKey(uid: string | null | undefined): string {
  const safe = typeof uid === 'string' && uid.trim() ? uid.trim() : 'usr_guest';
  return `${STORAGE_PREFIX}${safe}`;
}

export function loadIntelligenceMessages(uid: string | null | undefined): IntelligenceMessage[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is IntelligenceMessage =>
          m &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string'
      )
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

export function saveIntelligenceMessages(
  uid: string | null | undefined,
  messages: IntelligenceMessage[]
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(getKey(uid), JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)));
  } catch {
    // Ignore storage quota errors — UI remains responsive in memory.
  }
}

export function clearIntelligenceMessages(uid: string | null | undefined): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(getKey(uid));
  } catch {
    // ignore
  }
}
