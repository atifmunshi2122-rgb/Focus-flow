/**
 * Personal Memory OS 1.0 + 2.0 — Deterministic Local-First Engine (Zero AI)
 * ZERO Firestore reads/writes during normal operations (Firebase Spark compliant).
 */

import type {
  LessonMemoryItem,
  MemoryImportance,
  MemoryInboxItem,
  MemoryObservationKind,
  MemoryRelationshipEdge,
  MemoryTimelineEvent,
  MemoryTimelineEventType,
  PersonalMemoryCategory,
  PersonalMemoryItem,
  PersonalMemoryStore,
} from '../types/personalMemory.ts';
import {
  PERSONAL_MEMORY_IDB_EVENT,
  pickNewerMemoryStore,
  readPersonalMemoryFromIndexedDb,
  writePersonalMemoryToIndexedDb,
} from './personalMemoryIndexedDb.ts';

const MEMORY_STORAGE_PREFIX = 'ff_personal_memory_os_v2_';
const REVIEW_INTERVALS = [1, 3, 7, 14, 30];

export const DEFAULT_MEMORY_CATEGORIES = [
  'Study Mistakes',
  'Repeated Task Misses',
  'Productivity Patterns',
  'Habit Patterns',
  'Important Decisions',
  'User Preferences',
  'Lessons Learned',
  'Personal Preferences',
  'Important Information',
  'Goals',
  'Future Plans',
  'Important Dates',
  'Personal Rules',
  'Ideas and Notes',
];

export function defaultPersonalMemoryStore(): PersonalMemoryStore {
  return {
    memories: [],
    lessons: [],
    inbox: [],
    timeline: [],
    relationships: [],
    customCategories: [],
    deletedIds: [],
    unifiedMemories: [],
    migrationLog: [],
    migrationCheckpoint: null,
    settings: {
      automaticMemoryEnabled: true,
      automaticMistakeCapture: true,
      googleDriveBackupEnabled: false,
      driveSyncIntervalMs: 300_000,
      personalMemoryReminders: true,
      beforeYouStartEnabled: true,
      popupFrequency: 'once_per_session',
      quietStartHour: 23,
      quietEndHour: 7,
      dailyReminderLimit: 5,
    },
    lastBackupAt: null,
    updatedAt: new Date(0).toISOString(),
    schemaVersion: 2,
  };
}

function normalizeStore(parsed: Partial<PersonalMemoryStore>): PersonalMemoryStore {
  const defaults = defaultPersonalMemoryStore();
  return {
    memories: Array.isArray(parsed.memories) ? parsed.memories : [],
    lessons: Array.isArray(parsed.lessons) ? parsed.lessons : [],
    inbox: Array.isArray(parsed.inbox) ? parsed.inbox : [],
    timeline: Array.isArray(parsed.timeline) ? parsed.timeline : [],
    relationships: Array.isArray(parsed.relationships) ? parsed.relationships : [],
    customCategories: Array.isArray(parsed.customCategories) ? parsed.customCategories : [],
    deletedIds: Array.isArray(parsed.deletedIds) ? parsed.deletedIds : [],
    unifiedMemories: Array.isArray(parsed.unifiedMemories) ? parsed.unifiedMemories : [],
    migrationLog: Array.isArray(parsed.migrationLog) ? parsed.migrationLog : [],
    migrationCheckpoint: parsed.migrationCheckpoint ?? null,
    settings: { ...defaults.settings, ...(parsed.settings || {}) },
    lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : defaults.updatedAt,
    schemaVersion: 2,
  };
}

export function loadPersonalMemoryStore(uid?: string | null): PersonalMemoryStore {
  if (typeof window === 'undefined') return defaultPersonalMemoryStore();
  try {
    const raw = window.localStorage.getItem(`${MEMORY_STORAGE_PREFIX}${uid || 'usr_guest'}`);
    if (!raw) return defaultPersonalMemoryStore();
    return normalizeStore(JSON.parse(raw) as Partial<PersonalMemoryStore>);
  } catch {
    return defaultPersonalMemoryStore();
  }
}

/**
 * IndexedDB-first hydration for Personal Memory OS.
 * Safely migrates localStorage -> IndexedDB and never overwrites newer state.
 */
export async function hydratePersonalMemoryStore(
  uid?: string | null
): Promise<PersonalMemoryStore> {
  const safeUid = uid?.trim() || 'usr_guest';
  const localFallback =
    typeof window !== 'undefined' && window.localStorage.getItem(`${MEMORY_STORAGE_PREFIX}${safeUid}`)
      ? loadPersonalMemoryStore(safeUid)
      : null;

  const idbRes = await readPersonalMemoryFromIndexedDb(safeUid);
  const idbStore = idbRes.ok && idbRes.store ? normalizeStore(idbRes.store) : null;
  const picked = pickNewerMemoryStore(idbStore, localFallback);

  if (!picked.store) {
    const fresh = defaultPersonalMemoryStore();
    await writePersonalMemoryToIndexedDb(safeUid, fresh);
    return fresh;
  }

  if (picked.winner === 'localstorage') {
    await writePersonalMemoryToIndexedDb(safeUid, picked.store);
  } else if (picked.winner === 'indexeddb' && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${MEMORY_STORAGE_PREFIX}${safeUid}`, JSON.stringify(picked.store));
    } catch {
      // ignore localStorage quota errors; IndexedDB remains authoritative
    }
  }

  return picked.store;
}

/**
 * Persists Personal Memory store to IndexedDB and awaits completion.
 * Only reports `{ ok: true }` after the IndexedDB write succeeds (or when
 * IndexedDB is unavailable in non-browser tests, clearly notes fallback).
 * Updates localStorage cache and emits the sync event only on success.
 */
export async function savePersonalMemoryStoreAsync(
  uid: string | null | undefined,
  store: PersonalMemoryStore
): Promise<{ ok: true; store: PersonalMemoryStore } | { ok: false; error: string }> {
  const safeUid = uid?.trim() || 'usr_guest';
  const stamped: PersonalMemoryStore = {
    ...store,
    updatedAt: new Date().toISOString(),
  };

  const idbRes = await writePersonalMemoryToIndexedDb(safeUid, stamped);
  if (!idbRes.ok) {
    return { ok: false, error: idbRes.error };
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${MEMORY_STORAGE_PREFIX}${safeUid}`,
        JSON.stringify(stamped)
      );
      window.dispatchEvent(
        new CustomEvent(PERSONAL_MEMORY_IDB_EVENT, { detail: { uid: safeUid, store: stamped } })
      );
    } catch {
      // IndexedDB is authoritative; ignore localStorage quota error
    }
  }

  return { ok: true, store: stamped };
}

export function savePersonalMemoryStore(
  uid: string | null | undefined,
  store: PersonalMemoryStore
): void {
  const safeUid = uid?.trim() || 'usr_guest';
  const stamped: PersonalMemoryStore = {
    ...store,
    updatedAt: new Date().toISOString(),
  };

  void writePersonalMemoryToIndexedDb(safeUid, stamped);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${MEMORY_STORAGE_PREFIX}${safeUid}`,
        JSON.stringify(stamped)
      );
      window.dispatchEvent(
        new CustomEvent(PERSONAL_MEMORY_IDB_EVENT, { detail: { uid: safeUid, store: stamped } })
      );
    } catch {
      // ignore storage quota errors
    }
  }
}

/** Deterministic normalized content fingerprint for exact duplicate detection. */
export function computeContentFingerprint(title: string, content: string): string {
  const norm = `${title.trim().toLowerCase()}|${content.trim().toLowerCase().replace(/\s+/g, ' ')}`;
  return norm;
}

function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function appendTimeline(
  timeline: MemoryTimelineEvent[],
  ownerUid: string,
  eventType: MemoryTimelineEventType,
  title: string,
  relatedId: string,
  occurredAt: string
): MemoryTimelineEvent[] {
  const id = `tl_${eventType}_${relatedId}_${occurredAt.slice(0, 16)}`;
  if (timeline.some((e) => e.id === id)) return timeline;
  const ev: MemoryTimelineEvent = {
    id,
    ownerUid,
    eventType,
    title,
    relatedId,
    occurredAt,
    dateKey: occurredAt.slice(0, 10),
  };
  return [ev, ...timeline].slice(0, 400);
}

/** Conflict check based ONLY on explicit user-defined conflictKey or exact fingerprint. */
export function detectMemoryConflict(
  memories: PersonalMemoryItem[],
  candidate: { title: string; content: string; conflictKey?: string }
): { kind: 'none' | 'exact_duplicate' | 'key_conflict'; existing: PersonalMemoryItem | null } {
  const fp = computeContentFingerprint(candidate.title, candidate.content);
  for (const m of memories) {
    if (m.archived) continue;
    if (computeContentFingerprint(m.title, m.content) === fp) {
      return { kind: 'exact_duplicate', existing: m };
    }
    if (candidate.conflictKey && m.conflictKey && m.conflictKey === candidate.conflictKey) {
      return { kind: 'key_conflict', existing: m };
    }
  }
  return { kind: 'none', existing: null };
}

export function addPersonalMemory(
  store: PersonalMemoryStore,
  ownerUid: string,
  input: {
    title: string;
    content: string;
    category: string;
    tags?: string[];
    topicId?: string;
    taskId?: string;
    conflictKey?: string;
    importance?: MemoryImportance;
    source?: 'user_created' | 'inbox_classified';
  },
  todayStr: string
): { store: PersonalMemoryStore; memory: PersonalMemoryItem } {
  const now = new Date().toISOString();
  const memory: PersonalMemoryItem = {
    id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ownerUid,
    conflictKey: input.conflictKey?.trim() || undefined,
    title: input.title.trim() || 'Untitled Memory',
    content: input.content.trim(),
    category: input.category || 'Important Information',
    tags: Array.from(new Set((input.tags || []).map((t) => t.trim()).filter(Boolean))),
    topicId: input.topicId?.trim() || undefined,
    taskId: input.taskId?.trim() || undefined,
    importance: input.importance || 'normal',
    pinned: false,
    archived: false,
    reminderEnabled: false,
    reminderAt: null,
    source: input.source || 'user_created',
    version: 1,
    versionHistory: [],
    reviewIntervalDays: 1,
    nextReviewAt: addDaysYmd(todayStr, 1),
    reviewCount: 0,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
  return {
    memory,
    store: {
      ...store,
      memories: [memory, ...store.memories],
      timeline: appendTimeline(store.timeline, ownerUid, 'memory_created', memory.title, memory.id, now),
    },
  };
}

/** Safe update preserving previous version snapshot (never silently overwrites). */
export function updatePersonalMemoryWithVersion(
  store: PersonalMemoryStore,
  ownerUid: string,
  memoryId: string,
  patch: { title: string; content: string }
): PersonalMemoryStore {
  const now = new Date().toISOString();
  return {
    ...store,
    memories: store.memories.map((m) => {
      if (m.id !== memoryId) return m;
      const snapshot = { version: m.version, title: m.title, content: m.content, updatedAt: m.updatedAt };
      return {
        ...m,
        title: patch.title.trim() || m.title,
        content: patch.content.trim(),
        version: m.version + 1,
        versionHistory: [snapshot, ...m.versionHistory].slice(0, 10),
        updatedAt: now,
      };
    }),
    timeline: appendTimeline(store.timeline, ownerUid, 'memory_updated', patch.title, memoryId, now),
  };
}

export function reviewPersonalMemory(
  store: PersonalMemoryStore,
  ownerUid: string,
  memoryId: string,
  action: 'learned' | 'needs_practice' | 'review_later',
  todayStr: string
): PersonalMemoryStore {
  const now = new Date().toISOString();
  let reviewedTitle = 'Memory';
  const nextMemories = store.memories.map((m) => {
    if (m.id !== memoryId) return m;
    reviewedTitle = m.title;
    if (action === 'learned') {
      return { ...m, status: 'learned' as const, nextReviewAt: null, reviewCount: m.reviewCount + 1, updatedAt: now };
    }
    const nextIdx = REVIEW_INTERVALS.findIndex((d) => d > m.reviewIntervalDays);
    const nextInterval =
      action === 'needs_practice' ? 1 : nextIdx === -1 ? 30 : REVIEW_INTERVALS[nextIdx];
    return {
      ...m,
      status: action === 'needs_practice' ? ('needs_practice' as const) : ('active' as const),
      reviewIntervalDays: nextInterval,
      nextReviewAt: addDaysYmd(todayStr, nextInterval),
      reviewCount: m.reviewCount + 1,
      updatedAt: now,
    };
  });
  return {
    ...store,
    memories: nextMemories,
    timeline: appendTimeline(
      store.timeline,
      ownerUid,
      action === 'learned' ? 'memory_learned' : 'memory_reviewed',
      reviewedTitle,
      memoryId,
      now
    ),
  };
}

export function captureToInbox(
  store: PersonalMemoryStore,
  ownerUid: string,
  input: { title: string; content: string; tag?: string; sourceRef?: string }
): { store: PersonalMemoryStore; item: MemoryInboxItem; isDuplicate: boolean } {
  const fp = computeContentFingerprint(input.title, input.content);
  const isDuplicate = store.inbox.some((i) => !i.archived && i.fingerprint === fp);
  const now = new Date().toISOString();
  const item: MemoryInboxItem = {
    id: `inb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ownerUid,
    title: input.title.trim() || 'Quick Note',
    content: input.content.trim(),
    fingerprint: fp,
    tag: input.tag?.trim() || undefined,
    sourceRef: input.sourceRef?.trim() || undefined,
    archived: false,
    createdAt: now,
  };
  return {
    item,
    isDuplicate,
    store: {
      ...store,
      inbox: [item, ...store.inbox],
      timeline: appendTimeline(store.timeline, ownerUid, 'inbox_captured', item.title, item.id, now),
    },
  };
}

export function addLessonMemory(
  store: PersonalMemoryStore,
  ownerUid: string,
  input: {
    title: string;
    whatHappened: string;
    whatIWasTryingToDo?: string;
    whatIShouldRemember: string;
    nextAction?: string;
    linkedMistakeId?: string | null;
    topicId?: string;
    tags?: string[];
  }
): { store: PersonalMemoryStore; lesson: LessonMemoryItem } {
  const now = new Date().toISOString();
  const lesson: LessonMemoryItem = {
    id: `les_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ownerUid,
    linkedMistakeId: input.linkedMistakeId ?? null,
    topicId: input.topicId?.trim() || undefined,
    title: input.title.trim() || 'Untitled Lesson',
    whatHappened: input.whatHappened.trim(),
    whatIWasTryingToDo: (input.whatIWasTryingToDo || '').trim(),
    whatIShouldRemember: input.whatIShouldRemember.trim(),
    nextAction: (input.nextAction || '').trim(),
    tags: input.tags || [],
    important: false,
    archived: false,
    createdAt: now,
    updatedAt: now,
  };
  const nextEdges: MemoryRelationshipEdge[] = input.linkedMistakeId
    ? [
        {
          id: `rel_${lesson.id}_${input.linkedMistakeId}`,
          ownerUid,
          fromId: lesson.id,
          fromType: 'lesson',
          toId: input.linkedMistakeId,
          toType: 'mistake',
          relation: 'learned_from',
          createdAt: now,
        },
        ...store.relationships,
      ]
    : store.relationships;
  return {
    lesson,
    store: {
      ...store,
      lessons: [lesson, ...store.lessons],
      relationships: nextEdges,
      timeline: appendTimeline(store.timeline, ownerUid, 'lesson_created', lesson.title, lesson.id, now),
    },
  };
}

/** Exact-ID Context Memory & Before You Start lookup (never fuzzy text matching). */
export function lookupContextMemories(
  store: PersonalMemoryStore,
  context: { topicId?: string; taskId?: string; tag?: string }
): {
  memories: PersonalMemoryItem[];
  lessons: LessonMemoryItem[];
  dueReviewsCount: number;
} {
  if (!context.topicId && !context.taskId && !context.tag) {
    return { memories: [], lessons: [], dueReviewsCount: 0 };
  }
  const memories = store.memories.filter((m) => {
    if (m.archived) return false;
    if (context.topicId && m.topicId === context.topicId) return true;
    if (context.taskId && m.taskId === context.taskId) return true;
    if (context.tag && m.tags.includes(context.tag)) return true;
    return false;
  });
  const lessons = store.lessons.filter((l) => {
    if (l.archived) return false;
    if (context.topicId && l.topicId === context.topicId) return true;
    if (context.tag && l.tags.includes(context.tag)) return true;
    return false;
  });
  const dueReviewsCount = memories.filter((m) => m.status !== 'learned' && Boolean(m.nextReviewAt)).length;
  return { memories, lessons, dueReviewsCount };
}

/** Real deterministic Insights — zero invented accuracy or psychological scores. */
export function computeMemoryInsights(store: PersonalMemoryStore, todayStr: string) {
  const activeMemories = store.memories.filter((m) => !m.archived);
  const archivedMemories = store.memories.filter((m) => m.archived);
  const dueToday = activeMemories.filter(
    (m) => m.status !== 'learned' && m.nextReviewAt && m.nextReviewAt <= todayStr
  ).length;
  const learned = activeMemories.filter((m) => m.status === 'learned').length;
  const pinned = activeMemories.filter((m) => m.pinned).length;
  const inboxPending = store.inbox.filter((i) => !i.archived).length;
  const cleanupCandidates =
    store.inbox.filter((i) => i.archived).length +
    archivedMemories.length;

  return {
    totalMemories: activeMemories.length,
    archivedMemories: archivedMemories.length,
    totalLessons: store.lessons.filter((l) => !l.archived).length,
    dueToday,
    learned,
    pinned,
    inboxPending,
    relationshipsCount: store.relationships.length,
    cleanupCandidates,
  };
}

export function buildPersonalMemoryBackup(store: PersonalMemoryStore): Record<string, unknown> {
  return {
    format: 'focusflow-personal-memory-os-v2',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    memories: store.memories.map(({ ownerUid: _u, ...rest }) => rest),
    lessons: store.lessons.map(({ ownerUid: _u, ...rest }) => rest),
    inbox: store.inbox.map(({ ownerUid: _u, ...rest }) => rest),
    timeline: store.timeline.map(({ ownerUid: _u, ...rest }) => rest),
    relationships: store.relationships.map(({ ownerUid: _u, ...rest }) => rest),
    customCategories: store.customCategories,
    settings: store.settings,
    unifiedMemories: Array.isArray(store.unifiedMemories)
      ? store.unifiedMemories.map(({ ownerUid: _u, ...rest }) => rest)
      : [],
    deletedIds: Array.isArray(store.deletedIds) ? store.deletedIds : [],
  };
}

export function restorePersonalMemoryBackup(
  current: PersonalMemoryStore,
  ownerUid: string,
  raw: unknown
): {
  ok: true;
  addedMemories: number;
  addedLessons: number;
  skippedDuplicates: number;
  store: PersonalMemoryStore;
} | {
  ok: false;
  error: string;
} {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Invalid JSON backup.' };
  const parsed = raw as Partial<PersonalMemoryStore> & { format?: string };
  if (parsed.format !== 'focusflow-personal-memory-os-v2' || !Array.isArray(parsed.memories)) {
    return { ok: false, error: 'Unrecognized Personal Memory OS backup format.' };
  }

  const memIds = new Set(current.memories.map((m) => m.id));
  const deletedSet = new Set(current.deletedIds || []);
  const mergedMemories = [...current.memories];
  let addedMemories = 0;
  let skippedDuplicates = 0;

  for (const m of parsed.memories) {
    if (!m || !m.id) continue;
    if (deletedSet.has(m.id)) {
      skippedDuplicates += 1;
      continue;
    }
    if (memIds.has(m.id)) {
      skippedDuplicates += 1;
      continue;
    }
    memIds.add(m.id);
    mergedMemories.push({ ...m, ownerUid });
    addedMemories += 1;
  }

  const lesIds = new Set(current.lessons.map((l) => l.id));
  const mergedLessons = [...current.lessons];
  let addedLessons = 0;
  for (const l of Array.isArray(parsed.lessons) ? parsed.lessons : []) {
    if (!l || !l.id || lesIds.has(l.id)) continue;
    lesIds.add(l.id);
    mergedLessons.push({ ...l, ownerUid });
    addedLessons += 1;
  }

  const inboxIds = new Set(current.inbox.map((i) => i.id));
  const mergedInbox = [...current.inbox];
  for (const i of Array.isArray(parsed.inbox) ? parsed.inbox : []) {
    if (!i || !i.id || inboxIds.has(i.id)) continue;
    inboxIds.add(i.id);
    mergedInbox.push({ ...i, ownerUid });
  }

  const timelineIds = new Set(current.timeline.map((t) => t.id));
  const mergedTimeline = [...current.timeline];
  for (const t of Array.isArray(parsed.timeline) ? parsed.timeline : []) {
    if (!t || !t.id || timelineIds.has(t.id)) continue;
    timelineIds.add(t.id);
    mergedTimeline.push({ ...t, ownerUid });
  }

  const relIds = new Set(current.relationships.map((r) => r.id));
  const mergedRelationships = [...current.relationships];
  for (const r of Array.isArray(parsed.relationships) ? parsed.relationships : []) {
    if (!r || !r.id || relIds.has(r.id)) continue;
    relIds.add(r.id);
    mergedRelationships.push({ ...r, ownerUid });
  }

  const mergedCustomCategories = Array.from(
    new Set([
      ...(current.customCategories || []),
      ...(Array.isArray(parsed.customCategories) ? parsed.customCategories : []),
    ])
  );

  const unifiedIds = new Set((current.unifiedMemories || []).map((u) => u.id));
  const mergedUnifiedMemories = [...(current.unifiedMemories || [])];
  for (const u of Array.isArray(parsed.unifiedMemories) ? parsed.unifiedMemories : []) {
    if (!u || !u.id || deletedSet.has(u.id) || unifiedIds.has(u.id)) continue;
    unifiedIds.add(u.id);
    mergedUnifiedMemories.push({ ...u, ownerUid });
  }

  const mergedDeletedIds = Array.from(
    new Set([
      ...(current.deletedIds || []),
      ...(Array.isArray(parsed.deletedIds) ? parsed.deletedIds : []),
    ])
  );

  return {
    ok: true,
    addedMemories,
    addedLessons,
    skippedDuplicates,
    store: {
      ...current,
      memories: mergedMemories,
      lessons: mergedLessons,
      inbox: mergedInbox,
      timeline: mergedTimeline,
      relationships: mergedRelationships,
      customCategories: mergedCustomCategories,
      unifiedMemories: mergedUnifiedMemories,
      deletedIds: mergedDeletedIds,
      settings: parsed.settings ? { ...current.settings, ...parsed.settings } : current.settings,
      lastBackupAt: new Date().toISOString(),
    },
  };
}

const SENSITIVE_PATTERNS: RegExp[] = [
  /\b(nvapi|sk|pk|ghp|gho|AIza|xoxb|xoxp)-[A-Za-z0-9_-]{10,}\b/i,
  /\bBearer\s+[A-Za-z0-9._-]{12,}\b/i,
  /\b(password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|cvv|pin)\s*[:=]\s*\S+/i,
  /\b(?:\d[ -]*?){13,19}\b/, // Potential payment card numbers
];

/** Blocks passwords, API keys, tokens, and financial credentials from automatic capture. */
export function containsSensitivePersonalData(text: string): boolean {
  if (!text) return false;
  return SENSITIVE_PATTERNS.some((re) => re.test(text));
}

export interface AutoCaptureMemoryInput {
  sourceEventId: string;
  dedupeKey: string;
  title: string;
  content: string;
  category: PersonalMemoryCategory;
  observationKind: MemoryObservationKind;
  confidence?: number;
  topicId?: string;
  taskId?: string;
  tags?: string[];
  importance?: MemoryImportance;
}

export interface AutoCaptureResult {
  captured: boolean;
  isRecurrence: boolean;
  shouldRemind: boolean;
  reason?: string;
  memory?: PersonalMemoryItem;
  store: PersonalMemoryStore;
}

/**
 * Deterministic local-only automatic memory capture.
 * - Never invents events or infers mistakes from missing data.
 * - Blocks sensitive credentials/secrets.
 * - Deduplicates by sourceEventId and updates recurrence count for matching dedupeKey.
 */
export function autoCaptureMemoryEvent(
  store: PersonalMemoryStore,
  ownerUid: string,
  input: AutoCaptureMemoryInput,
  todayStr: string
): AutoCaptureResult {
  if (!store.settings.automaticMemoryEnabled) {
    return { captured: false, isRecurrence: false, shouldRemind: false, reason: 'automatic_capture_disabled', store };
  }
  if (!input.sourceEventId.trim() || !input.dedupeKey.trim() || !input.title.trim() || !input.content.trim()) {
    return { captured: false, isRecurrence: false, shouldRemind: false, reason: 'missing_evidence', store };
  }
  if (containsSensitivePersonalData(input.title) || containsSensitivePersonalData(input.content)) {
    return { captured: false, isRecurrence: false, shouldRemind: false, reason: 'sensitive_data_blocked', store };
  }

  // Exact event ID deduplication
  if (store.memories.some((m) => m.sourceEventIds?.includes(input.sourceEventId))) {
    return { captured: false, isRecurrence: false, shouldRemind: false, reason: 'duplicate_source_event', store };
  }

  const now = new Date().toISOString();
  const deletedSet = new Set(store.deletedIds || []);
  const existing = store.memories.find(
    (m) => !m.archived && m.dedupeKey === input.dedupeKey && !deletedSet.has(m.id)
  );

  if (existing) {
    const nextCount = (existing.occurrenceCount || 1) + 1;
    const isDismissed =
      Boolean(existing.dismissedUntil) && existing.dismissedUntil! > now;
    const shouldRemind =
      store.settings.personalMemoryReminders &&
      !existing.resolved &&
      !isDismissed &&
      nextCount >= 2;

    const updated: PersonalMemoryItem = {
      ...existing,
      occurrenceCount: nextCount,
      sourceEventIds: Array.from(new Set([...(existing.sourceEventIds || []), input.sourceEventId])).slice(-50),
      content: input.content.trim() || existing.content,
      resolved: false,
      updatedAt: now,
    };

    const nextStore: PersonalMemoryStore = {
      ...store,
      memories: store.memories.map((m) => (m.id === existing.id ? updated : m)),
      timeline: appendTimeline(store.timeline, ownerUid, 'memory_recurred', updated.title, updated.id, now),
    };
    return {
      captured: true,
      isRecurrence: true,
      shouldRemind,
      memory: updated,
      store: nextStore,
    };
  }

  const confidence =
    input.observationKind === 'observed'
      ? 1
      : Math.max(0.1, Math.min(0.95, input.confidence ?? 0.75));

  const memory: PersonalMemoryItem = {
    id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ownerUid,
    dedupeKey: input.dedupeKey.trim(),
    title: input.title.trim(),
    content: input.content.trim(),
    category: input.category,
    tags: Array.from(new Set((input.tags || []).map((t) => t.trim()).filter(Boolean))),
    topicId: input.topicId?.trim() || undefined,
    taskId: input.taskId?.trim() || undefined,
    importance: input.importance || 'normal',
    pinned: false,
    archived: false,
    reminderEnabled: true,
    reminderAt: null,
    dismissedUntil: null,
    resolved: false,
    source: 'auto_captured',
    sourceEventIds: [input.sourceEventId],
    occurrenceCount: 1,
    observationKind: input.observationKind,
    confidence,
    version: 1,
    versionHistory: [],
    reviewIntervalDays: 1,
    nextReviewAt: addDaysYmd(todayStr, 1),
    reviewCount: 0,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };

  return {
    captured: true,
    isRecurrence: false,
    shouldRemind: false,
    memory,
    store: {
      ...store,
      memories: [memory, ...store.memories],
      timeline: appendTimeline(store.timeline, ownerUid, 'memory_auto_captured', memory.title, memory.id, now),
    },
  };
}

export function deletePersonalMemory(
  store: PersonalMemoryStore,
  ownerUid: string,
  memoryId: string
): PersonalMemoryStore {
  const target = store.memories.find((m) => m.id === memoryId);
  const now = new Date().toISOString();
  return {
    ...store,
    memories: store.memories.filter((m) => m.id !== memoryId),
    deletedIds: Array.from(new Set([...(store.deletedIds || []), memoryId])).slice(-500),
    timeline: target
      ? appendTimeline(store.timeline, ownerUid, 'memory_deleted', target.title, memoryId, now)
      : store.timeline,
  };
}

export function markMemoryResolved(
  store: PersonalMemoryStore,
  ownerUid: string,
  memoryId: string
): PersonalMemoryStore {
  const now = new Date().toISOString();
  let title = 'Memory';
  return {
    ...store,
    memories: store.memories.map((m) => {
      if (m.id !== memoryId) return m;
      title = m.title;
      return { ...m, resolved: true, status: 'learned' as const, updatedAt: now };
    }),
    timeline: appendTimeline(store.timeline, ownerUid, 'memory_resolved', title, memoryId, now),
  };
}

export function snoozeMemoryReminder(
  store: PersonalMemoryStore,
  memoryId: string,
  hours = 24
): PersonalMemoryStore {
  const until = new Date(Date.now() + hours * 3600_000).toISOString();
  return {
    ...store,
    memories: store.memories.map((m) =>
      m.id === memoryId ? { ...m, dismissedUntil: until, updatedAt: new Date().toISOString() } : m
    ),
  };
}
