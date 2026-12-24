/**
 * Personal Diary OS — Strongly Typed Data Model
 * Standalone module (completely separate from Decision Journal, Time Capsule & Night Shutdown).
 * 100% deterministic, zero AI, privacy-first by default.
 */

export interface DiaryAttachment {
  attachmentId: string;
  entryId: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  dataUrl: string; // local compressed data URL (private, UID-scoped)
  uploadedAt: string;
  caption: string;
}

export interface DiaryEntry {
  id: string;
  userId: string;
  title: string;
  content: string; // Markdown / plain text — never raw unsanitized HTML
  entryDate: string; // YYYY-MM-DD in configured timezone
  timezone: string;
  tags: string[];
  category: string;
  templateId: string | null;
  attachments: DiaryAttachment[];
  isPinned: boolean;
  isArchived: boolean;
  favourite?: boolean;
  moodLabel?: string; // Optional user-selected label (never inferred)
  energyLabel?: string; // Optional user-selected label (never inferred)
  locationLabel?: string;
  customMetadata?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  schemaVersion: 1;
}

export interface DiaryCategoryItem {
  id: string;
  name: string;
  isBuiltIn: boolean;
  color: string;
}

export interface DiaryTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  starterContent: string;
}

export interface DiaryPrivacySettings {
  hidePreviews: boolean;
  blurContent: boolean;
  hideThumbnails: boolean;
  autoLockMinutes: number; // 0 = off
  onThisDayEnabled: boolean;
}

export interface DiaryReminderSettings {
  enabled: boolean;
  preferredTime: string; // HH:MM
  quietStartHour: number;
  quietEndHour: number;
  days: number[]; // 0-6 (Sun-Sat)
}

export interface DiaryDraft {
  editingId: string | null;
  title: string;
  content: string;
  entryDate: string;
  category: string;
  tagsInput: string;
  templateId: string | null;
  moodLabel?: string;
  energyLabel?: string;
  locationLabel?: string;
  attachments: DiaryAttachment[];
  savedAt: string;
}

export interface DiaryStore {
  entries: DiaryEntry[];
  customCategories: DiaryCategoryItem[];
  savedPrompts: string[];
  privacy: DiaryPrivacySettings;
  reminders: DiaryReminderSettings;
  schemaVersion: 1;
}

export type DiarySortMode = 'newest' | 'oldest' | 'updated' | 'title_asc';

export interface DiaryFilterOptions {
  query?: string;
  category?: string;
  tag?: string;
  dateFrom?: string;
  dateTo?: string;
  onlyFavourite?: boolean;
  onlyPinned?: boolean;
  onlyWithAttachments?: boolean;
  scope?: 'active' | 'archived' | 'trash';
  sort?: DiarySortMode;
}
