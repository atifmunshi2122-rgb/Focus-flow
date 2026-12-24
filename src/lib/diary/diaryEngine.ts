/**
 * Personal Diary OS — Deterministic Engine & UID-Scoped Persistence (Zero AI)
 * Pure CRUD, search/filtering, On This Day, archive/trash, duplicate warning,
 * Markdown/PlainText/JSON export, and non-destructive merge restore.
 */

import type {
  DiaryCategoryItem,
  DiaryDraft,
  DiaryEntry,
  DiaryFilterOptions,
  DiaryStore,
  DiaryTemplate,
} from '../../types/diary.ts';

const DIARY_STORAGE_PREFIX = 'ff_personal_diary_v1_';
const DIARY_DRAFT_PREFIX = 'ff_personal_diary_draft_v1_';

export const BUILT_IN_DIARY_CATEGORIES: DiaryCategoryItem[] = [
  { id: 'cat_personal', name: 'Personal', isBuiltIn: true, color: '#6366f1' },
  { id: 'cat_daily', name: 'Daily Life', isBuiltIn: true, color: '#38bdf8' },
  { id: 'cat_college', name: 'College Life', isBuiltIn: true, color: '#a78bfa' },
  { id: 'cat_memories', name: 'Memories', isBuiltIn: true, color: '#f59e0b' },
  { id: 'cat_travel', name: 'Travel', isBuiltIn: true, color: '#10b981' },
  { id: 'cat_friends', name: 'Friends', isBuiltIn: true, color: '#ec4899' },
  { id: 'cat_family', name: 'Family', isBuiltIn: true, color: '#f97316' },
  { id: 'cat_experiences', name: 'Experiences', isBuiltIn: true, color: '#14b8a6' },
  { id: 'cat_ideas', name: 'Ideas', isBuiltIn: true, color: '#eab308' },
  { id: 'cat_other', name: 'Other', isBuiltIn: true, color: '#94a3b8' },
];

export const DIARY_TEMPLATES: DiaryTemplate[] = [
  {
    id: 'tpl_daily',
    name: 'Daily Diary',
    description: 'Simple daily reflection structure.',
    category: 'Daily Life',
    starterContent: '## What happened today?\n\n\n## What would I like to remember?\n\n\n## What did I learn?\n',
  },
  {
    id: 'tpl_college',
    name: 'College Life',
    description: 'Capture classes, friends, and campus moments.',
    category: 'College Life',
    starterContent: "## Today's college activities\n\n\n## Classes or experiences\n\n\n## Important moments & notes\n",
  },
  {
    id: 'tpl_travel',
    name: 'Travel Diary',
    description: 'Preserve trips, destinations, and highlights.',
    category: 'Travel',
    starterContent: '## Destination\n\n\n## Places visited\n\n\n## Personal memories\n',
  },
  {
    id: 'tpl_gratitude',
    name: 'Gratitude Journal',
    description: 'Pause to note positive moments.',
    category: 'Personal',
    starterContent: '## Something I appreciated\n\n\n## A positive experience\n\n\n## Something meaningful\n',
  },
  {
    id: 'tpl_free',
    name: 'Free Writing',
    description: 'Completely blank writing page.',
    category: 'Personal',
    starterContent: '',
  },
  {
    id: 'tpl_weekly',
    name: 'Weekly Reflection',
    description: 'Summarize memorable highlights from the week.',
    category: 'Memories',
    starterContent: '## Memorable moments\n\n\n## New experiences\n\n\n## Notes for next week\n',
  },
];

export const BUILT_IN_PROMPTS: string[] = [
  'What was the most memorable part of today?',
  'What new thing did I discover?',
  'What would I like to remember about this week?',
  'What experience made me curious?',
  'What would I like to try next?',
  'Who made today a little better and why?',
];

export function defaultDiaryStore(): DiaryStore {
  return {
    entries: [],
    customCategories: [],
    savedPrompts: [],
    privacy: {
      hidePreviews: false,
      blurContent: false,
      hideThumbnails: false,
      autoLockMinutes: 0,
      onThisDayEnabled: true,
    },
    reminders: {
      enabled: false,
      preferredTime: '21:30',
      quietStartHour: 23,
      quietEndHour: 7,
      days: [0, 1, 2, 3, 4, 5, 6],
    },
    schemaVersion: 1,
  };
}

export function loadDiaryStore(uid?: string | null): DiaryStore {
  if (typeof window === 'undefined') return defaultDiaryStore();
  try {
    const raw = window.localStorage.getItem(`${DIARY_STORAGE_PREFIX}${uid || 'usr_guest'}`);
    if (!raw) return defaultDiaryStore();
    const parsed = JSON.parse(raw) as Partial<DiaryStore>;
    const defaults = defaultDiaryStore();
    return {
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
      customCategories: Array.isArray(parsed.customCategories) ? parsed.customCategories : [],
      savedPrompts: Array.isArray(parsed.savedPrompts) ? parsed.savedPrompts : [],
      privacy: { ...defaults.privacy, ...(parsed.privacy || {}) },
      reminders: { ...defaults.reminders, ...(parsed.reminders || {}) },
      schemaVersion: 1,
    };
  } catch {
    return defaultDiaryStore();
  }
}

export function saveDiaryStore(uid: string | null | undefined, store: DiaryStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${DIARY_STORAGE_PREFIX}${uid || 'usr_guest'}`,
      JSON.stringify(store)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadDiaryDraft(uid?: string | null): DiaryDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${DIARY_DRAFT_PREFIX}${uid || 'usr_guest'}`);
    if (!raw) return null;
    return JSON.parse(raw) as DiaryDraft;
  } catch {
    return null;
  }
}

export function saveDiaryDraft(uid: string | null | undefined, draft: DiaryDraft | null): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${DIARY_DRAFT_PREFIX}${uid || 'usr_guest'}`;
    if (!draft) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // ignore
  }
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function createDiaryEntry(
  userId: string,
  input: {
    title: string;
    content: string;
    entryDate: string;
    timezone: string;
    category: string;
    tags: string[];
    templateId?: string | null;
    moodLabel?: string;
    energyLabel?: string;
    locationLabel?: string;
    attachments?: DiaryEntry['attachments'];
  }
): DiaryEntry {
  const nowIso = new Date().toISOString();
  return {
    id: `diary_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    userId,
    title: input.title.trim() || 'Untitled Entry',
    content: input.content,
    entryDate: /^\d{4}-\d{2}-\d{2}$/.test(input.entryDate) ? input.entryDate : nowIso.slice(0, 10),
    timezone: input.timezone || 'Asia/Kolkata',
    tags: Array.from(new Set(input.tags.map((t) => t.trim()).filter(Boolean))),
    category: input.category.trim() || 'Personal',
    templateId: input.templateId ?? null,
    attachments: Array.isArray(input.attachments) ? input.attachments : [],
    isPinned: false,
    isArchived: false,
    favourite: false,
    moodLabel: input.moodLabel?.trim() || undefined,
    energyLabel: input.energyLabel?.trim() || undefined,
    locationLabel: input.locationLabel?.trim() || undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    schemaVersion: 1,
  };
}

export function searchAndFilterEntries(
  entries: DiaryEntry[],
  opts: DiaryFilterOptions = {}
): DiaryEntry[] {
  const scope = opts.scope || 'active';
  const q = (opts.query || '').trim().toLowerCase();

  let list = entries.filter((e) => {
    if (scope === 'trash') return Boolean(e.deletedAt);
    if (e.deletedAt) return false;
    if (scope === 'archived') return e.isArchived;
    return !e.isArchived;
  });

  if (opts.category && opts.category !== 'all') {
    list = list.filter((e) => e.category === opts.category);
  }
  if (opts.tag && opts.tag !== 'all') {
    list = list.filter((e) => e.tags.includes(opts.tag!));
  }
  if (opts.dateFrom) {
    list = list.filter((e) => e.entryDate >= opts.dateFrom!);
  }
  if (opts.dateTo) {
    list = list.filter((e) => e.entryDate <= opts.dateTo!);
  }
  if (opts.onlyFavourite) list = list.filter((e) => Boolean(e.favourite));
  if (opts.onlyPinned) list = list.filter((e) => e.isPinned);
  if (opts.onlyWithAttachments) list = list.filter((e) => e.attachments.length > 0);
  if (q) {
    list = list.filter((e) => {
      const captions = e.attachments.map((a) => a.caption).join(' ');
      const hay = `${e.title} ${e.content} ${e.category} ${e.tags.join(' ')} ${captions}`.toLowerCase();
      return hay.includes(q);
    });
  }

  const sort = opts.sort || 'newest';
  list = [...list].sort((a, b) => {
    if (scope === 'active' && a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    if (sort === 'oldest') return a.entryDate.localeCompare(b.entryDate);
    if (sort === 'updated') return b.updatedAt.localeCompare(a.updatedAt);
    if (sort === 'title_asc') return a.title.localeCompare(b.title);
    return b.entryDate.localeCompare(a.entryDate) || b.createdAt.localeCompare(a.createdAt);
  });

  return list;
}

export function getOnThisDayEntries(entries: DiaryEntry[], todayDateKey: string): DiaryEntry[] {
  const year = todayDateKey.slice(0, 4);
  const mmdd = todayDateKey.slice(5, 10);
  return entries
    .filter((e) => !e.deletedAt && e.entryDate.slice(5, 10) === mmdd && e.entryDate.slice(0, 4) !== year)
    .sort((a, b) => b.entryDate.localeCompare(a.entryDate));
}

export function detectDuplicateTitleOnDate(
  entries: DiaryEntry[],
  entryDate: string,
  title: string,
  excludeId?: string | null
): DiaryEntry | null {
  const norm = title.trim().toLowerCase();
  if (!norm) return null;
  return (
    entries.find(
      (e) =>
        !e.deletedAt &&
        e.id !== excludeId &&
        e.entryDate === entryDate &&
        e.title.trim().toLowerCase() === norm
    ) || null
  );
}

export function buildDiaryMarkdownExport(entries: DiaryEntry[]): string {
  return entries
    .map((e) => {
      const tagLine = e.tags.length > 0 ? `Tags: ${e.tags.join(', ')}\n` : '';
      return `# ${e.title}\nDate: ${e.entryDate} | Category: ${e.category}\n${tagLine}\n${e.content}\n\n---\n`;
    })
    .join('\n');
}

export function buildDiaryPlainTextExport(entries: DiaryEntry[]): string {
  return entries
    .map((e) => `${e.entryDate} — ${e.title} [${e.category}]\n\n${e.content}\n\n${'='.repeat(48)}\n`)
    .join('\n');
}

export function buildDiaryJsonBackup(store: DiaryStore, entries: DiaryEntry[]): Record<string, unknown> {
  return {
    format: 'focusflow-personal-diary-v1',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    entries: entries.map(({ userId: _omit, ...rest }) => rest),
    customCategories: store.customCategories,
    savedPrompts: store.savedPrompts,
  };
}

/** Validate & preview non-destructive merge restore. */
export function previewAndMergeDiaryBackup(
  currentEntries: DiaryEntry[],
  userId: string,
  rawJson: unknown
): {
  ok: true;
  addedCount: number;
  skippedDuplicates: number;
  mergedEntries: DiaryEntry[];
} | {
  ok: false;
  error: string;
} {
  if (!rawJson || typeof rawJson !== 'object') {
    return { ok: false, error: 'Invalid backup file: expected a JSON object.' };
  }
  const parsed = rawJson as { format?: string; entries?: unknown };
  if (parsed.format !== 'focusflow-personal-diary-v1' || !Array.isArray(parsed.entries)) {
    return { ok: false, error: 'Unrecognized diary backup format.' };
  }

  const existingIds = new Set(currentEntries.map((e) => e.id));
  const merged = [...currentEntries];
  let addedCount = 0;
  let skippedDuplicates = 0;

  for (const item of parsed.entries) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<DiaryEntry>;
    if (!rec.id || typeof rec.id !== 'string' || typeof rec.title !== 'string') continue;
    if (existingIds.has(rec.id)) {
      skippedDuplicates += 1;
      continue;
    }
    existingIds.add(rec.id);
    merged.push({
      id: rec.id,
      userId,
      title: rec.title,
      content: typeof rec.content === 'string' ? rec.content : '',
      entryDate: typeof rec.entryDate === 'string' ? rec.entryDate : new Date().toISOString().slice(0, 10),
      timezone: typeof rec.timezone === 'string' ? rec.timezone : 'Asia/Kolkata',
      tags: Array.isArray(rec.tags) ? rec.tags : [],
      category: typeof rec.category === 'string' ? rec.category : 'Personal',
      templateId: rec.templateId ?? null,
      attachments: Array.isArray(rec.attachments) ? rec.attachments : [],
      isPinned: Boolean(rec.isPinned),
      isArchived: Boolean(rec.isArchived),
      favourite: Boolean(rec.favourite),
      moodLabel: rec.moodLabel,
      energyLabel: rec.energyLabel,
      locationLabel: rec.locationLabel,
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString(),
      updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
      deletedAt: rec.deletedAt ?? null,
      schemaVersion: 1,
    });
    addedCount += 1;
  }

  return { ok: true, addedCount, skippedDuplicates, mergedEntries: merged };
}

export function getMonthEntryCounts(entries: DiaryEntry[], yearMonth: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const e of entries) {
    if (e.deletedAt || !e.entryDate.startsWith(yearMonth)) continue;
    counts[e.entryDate] = (counts[e.entryDate] || 0) + 1;
  }
  return counts;
}
