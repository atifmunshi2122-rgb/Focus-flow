/**
 * Personal Memory OS 1.0 + 2.0 — Strongly Typed Local-First Data Model
 * Firebase Spark compliant: ZERO Firestore reads/writes during normal module operation.
 * Zero AI, zero fabricated memories or speculative connections.
 */

export type MemoryImportance = 'low' | 'normal' | 'high' | 'critical';

export type PersonalMemoryCategory =
  | 'Personal Preferences'
  | 'Important Information'
  | 'Goals'
  | 'Future Plans'
  | 'Important Dates'
  | 'Personal Rules'
  | 'Ideas and Notes'
  | string;

export interface MemoryVersionSnapshot {
  version: number;
  title: string;
  content: string;
  updatedAt: string;
}

export interface PersonalMemoryItem {
  id: string;
  ownerUid: string;
  conflictKey?: string; // Optional user-defined key for deterministic conflict detection
  title: string;
  content: string;
  category: PersonalMemoryCategory;
  tags: string[];
  topicId?: string;
  subjectId?: string;
  taskId?: string;
  importance: MemoryImportance;
  pinned: boolean;
  archived: boolean;
  reminderEnabled: boolean;
  reminderAt?: string | null;
  source: 'user_created' | 'inbox_classified';
  version: number;
  versionHistory: MemoryVersionSnapshot[];
  reviewIntervalDays: number;
  nextReviewAt: string | null; // YYYY-MM-DD
  reviewCount: number;
  status: 'active' | 'learned' | 'needs_practice';
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
}

export interface LessonMemoryItem {
  id: string;
  ownerUid: string;
  linkedMistakeId?: string | null;
  topicId?: string;
  title: string;
  whatHappened: string;
  whatIWasTryingToDo: string;
  whatIShouldRemember: string;
  nextAction: string;
  tags: string[];
  important: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryInboxItem {
  id: string;
  ownerUid: string;
  title: string;
  content: string;
  fingerprint: string;
  tag?: string;
  sourceRef?: string;
  archived: boolean;
  createdAt: string;
}

export type MemoryTimelineEventType =
  | 'memory_created'
  | 'memory_updated'
  | 'memory_archived'
  | 'memory_restored'
  | 'memory_reviewed'
  | 'memory_learned'
  | 'lesson_created'
  | 'inbox_captured'
  | 'inbox_classified';

export interface MemoryTimelineEvent {
  id: string;
  ownerUid: string;
  eventType: MemoryTimelineEventType;
  title: string;
  relatedId: string;
  occurredAt: string; // ISO
  dateKey: string; // YYYY-MM-DD
}

export type MemoryRelationType =
  | 'related_to'
  | 'derived_from'
  | 'linked_to'
  | 'occurred_in'
  | 'learned_from'
  | 'requires_review';

export interface MemoryRelationshipEdge {
  id: string;
  ownerUid: string;
  fromId: string;
  fromType: 'memory' | 'lesson' | 'mistake' | 'topic' | 'task';
  toId: string;
  toType: 'memory' | 'lesson' | 'mistake' | 'topic' | 'task';
  relation: MemoryRelationType;
  createdAt: string;
}

export interface PersonalMemorySettings {
  automaticMistakeCapture: boolean;
  personalMemoryReminders: boolean;
  beforeYouStartEnabled: boolean;
  popupFrequency: 'once_per_session' | 'due_only' | 'disabled';
  quietStartHour: number;
  quietEndHour: number;
  dailyReminderLimit: number;
}

export interface PersonalMemoryStore {
  memories: PersonalMemoryItem[];
  lessons: LessonMemoryItem[];
  inbox: MemoryInboxItem[];
  timeline: MemoryTimelineEvent[];
  relationships: MemoryRelationshipEdge[];
  customCategories: string[];
  settings: PersonalMemorySettings;
  lastBackupAt: string | null;
  schemaVersion: 2;
}
