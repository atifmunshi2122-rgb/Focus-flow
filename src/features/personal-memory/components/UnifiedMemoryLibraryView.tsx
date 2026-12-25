import React, { useMemo, useState } from 'react';
import { Eye, Paperclip, Search } from 'lucide-react';
import {
  ThemeBadge,
  ThemeButton,
  ThemeCard,
  ThemeInput,
  ThemeModal,
  ThemeSelect,
} from '../../../components/ui/ThemePrimitives.tsx';
import type {
  PersonalMemoryItem,
  PersonalMemoryStore,
  UnifiedMemoryItem,
} from '../types/personalMemory.ts';

export type UnifiedMemoryFilter =
  | 'all'
  | 'personal'
  | 'mistake_memory'
  | 'study_mistakes'
  | 'lessons'
  | 'inbox'
  | 'diary'
  | 'decisions'
  | 'journals'
  | 'imported';

export interface UnifiedLibraryDisplayRecord {
  id: string;
  title: string;
  content: string;
  category: string;
  sourceModule: string;
  sourceRecordId: string;
  sourceLabel: string;
  originalDate: string;
  tags: string[];
  subjectId?: string;
  importance: string;
  isImported: boolean;
  resolved?: boolean;
  attachmentCount: number;
  rawUnified?: UnifiedMemoryItem;
  rawNative?: PersonalMemoryItem;
}

export function buildUnifiedDisplayRecords(
  store: PersonalMemoryStore
): UnifiedLibraryDisplayRecord[] {
  const unified = Array.isArray(store.unifiedMemories) ? store.unifiedMemories : [];
  const unifiedNativeIds = new Set(
    unified
      .filter((u) => u.sourceModule === 'personal_memory_os')
      .map((u) => u.sourceRecordId)
  );

  const items: UnifiedLibraryDisplayRecord[] = [];

  for (const m of store.memories) {
    if (m.archived || unifiedNativeIds.has(m.id)) continue;
    items.push({
      id: m.id,
      title: m.title,
      content: m.content,
      category: m.category,
      sourceModule: m.source,
      sourceRecordId: m.id,
      sourceLabel: m.source.replace(/_/g, ' '),
      originalDate: typeof m.createdAt === 'string' ? m.createdAt : '',
      tags: m.tags || [],
      subjectId: m.subjectId || m.topicId,
      importance: m.importance,
      isImported: false,
      resolved: m.resolved || m.status === 'learned',
      attachmentCount: 0,
      rawNative: m,
    });
  }

  for (const u of unified) {
    const refs = u.originalMetadata?.attachmentRefs;
    items.push({
      id: u.id,
      title: u.originalTitle,
      content: u.originalContent,
      category: u.category,
      sourceModule: u.sourceModule,
      sourceRecordId: u.sourceRecordId,
      sourceLabel: u.sourceModule.replace(/_/g, ' '),
      originalDate:
        typeof u.originalCreatedAt === 'string' && u.originalCreatedAt
          ? u.originalCreatedAt
          : typeof u.createdAt === 'string'
            ? u.createdAt
            : '',
      tags: u.tags || [],
      subjectId: u.subjectId,
      importance: u.importance,
      isImported: true,
      resolved: u.resolved,
      attachmentCount: Array.isArray(refs) ? refs.length : 0,
      rawUnified: u,
    });
  }

  return items.sort((a, b) => (b.originalDate || '').localeCompare(a.originalDate || ''));
}

export function filterAndSearchUnifiedRecords(
  records: UnifiedLibraryDisplayRecord[],
  filter: UnifiedMemoryFilter,
  query: string
): UnifiedLibraryDisplayRecord[] {
  const q = query.trim().toLowerCase();
  return records.filter((rec) => {
    const cat = rec.category.toLowerCase();
    if (filter === 'imported' && !rec.isImported) return false;
    if (filter === 'mistake_memory' && rec.sourceModule !== 'mistake_memory') return false;
    if (filter === 'study_mistakes' && !cat.includes('mistake')) return false;
    if (filter === 'decisions' && !cat.includes('decision') && rec.sourceModule !== 'decision_journal') {
      return false;
    }
    if (filter === 'lessons' && !cat.includes('lesson') && rec.sourceModule !== 'lesson_memory') {
      return false;
    }
    if (filter === 'inbox' && rec.sourceModule !== 'memory_inbox') return false;
    if (filter === 'diary' && rec.sourceModule !== 'personal_diary') return false;
    if (
      filter === 'journals' &&
      !cat.includes('journal') &&
      !cat.includes('reflection') &&
      rec.sourceModule !== 'nightly_journal' &&
      rec.sourceModule !== 'time_capsule'
    ) {
      return false;
    }
    if (
      filter === 'personal' &&
      (cat.includes('mistake') ||
        rec.sourceModule === 'nightly_journal' ||
        rec.sourceModule === 'personal_diary')
    ) {
      return false;
    }

    if (!q) return true;
    const haystack = `${rec.title} ${rec.content} ${rec.category} ${rec.subjectId || ''} ${rec.tags.join(' ')} ${rec.sourceLabel} ${rec.sourceRecordId}`.toLowerCase();
    return haystack.includes(q);
  });
}

interface UnifiedMemoryLibraryViewProps {
  store: PersonalMemoryStore;
}

export const UnifiedMemoryLibraryView: React.FC<UnifiedMemoryLibraryViewProps> = ({ store }) => {
  const [filter, setFilter] = useState<UnifiedMemoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRecord, setSelectedRecord] = useState<UnifiedLibraryDisplayRecord | null>(null);

  const allRecords = useMemo(() => buildUnifiedDisplayRecords(store), [store]);
  const visibleRecords = useMemo(
    () => filterAndSearchUnifiedRecords(allRecords, filter, searchQuery),
    [allRecords, filter, searchQuery]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ff-text-muted)]" />
          <ThemeInput
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, topic, content, or tags..."
            className="pl-8 text-xs"
            aria-label="Search unified memories"
          />
        </div>

        <div className="flex items-center gap-2">
          <ThemeSelect
            value={filter}
            onChange={(e) => setFilter(e.target.value as UnifiedMemoryFilter)}
            className="text-xs h-9"
            aria-label="Filter unified memories"
          >
            <option value="all">All Memories ({allRecords.length})</option>
            <option value="personal">Personal Memories</option>
            <option value="mistake_memory">Mistake Memories</option>
            <option value="study_mistakes">Study &amp; Repeated Mistakes</option>
            <option value="lessons">Lessons Learned</option>
            <option value="inbox">Memory Inbox</option>
            <option value="diary">Personal Diary</option>
            <option value="decisions">Decisions</option>
            <option value="journals">Nightly Journals &amp; Capsules</option>
            <option value="imported">Imported Only</option>
          </ThemeSelect>
        </div>
      </div>

      {visibleRecords.length === 0 ? (
        <ThemeCard className="p-6 text-center text-xs text-[var(--ff-text-muted)]">
          No memories match the current filter or search query.
        </ThemeCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleRecords.map((rec) => (
            <ThemeCard key={rec.id} className="p-4 space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-[var(--ff-text-primary)] truncate">
                    {rec.title}
                  </h4>
                  <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                    {rec.category} · {rec.sourceLabel} · {(rec.originalDate || 'Unknown').slice(0, 10)} · {rec.sourceRecordId}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ThemeBadge tone={rec.isImported ? 'info' : 'neutral'}>
                    {rec.isImported ? 'Imported' : 'Native'}
                  </ThemeBadge>
                  {rec.resolved && <ThemeBadge tone="success">Resolved</ThemeBadge>}
                  <ThemeButton
                    size="xs"
                    variant="ghost"
                    onClick={() => setSelectedRecord(rec)}
                    title="Inspect original details"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </ThemeButton>
                </div>
              </div>

              <p className="text-[var(--ff-text-secondary)] line-clamp-3">{rec.content}</p>

              {(rec.subjectId || rec.tags.length > 0 || rec.attachmentCount > 0) && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {rec.subjectId && <ThemeBadge tone="accent">{rec.subjectId}</ThemeBadge>}
                  {rec.attachmentCount > 0 && (
                    <ThemeBadge tone="warning">
                      <Paperclip className="w-3 h-3 mr-0.5 inline" />
                      {rec.attachmentCount} attachment ref(s)
                    </ThemeBadge>
                  )}
                  {rec.tags.slice(0, 4).map((tag) => (
                    <ThemeBadge key={tag} tone="neutral">
                      #{tag}
                    </ThemeBadge>
                  ))}
                </div>
              )}
            </ThemeCard>
          ))}
        </div>
      )}

      <ThemeModal
        isOpen={Boolean(selectedRecord)}
        onClose={() => setSelectedRecord(null)}
        title={selectedRecord?.title || 'Memory Details'}
        subtitle={
          selectedRecord
            ? `Source: ${selectedRecord.sourceLabel} (${selectedRecord.sourceRecordId}) · Original Date: ${(selectedRecord.originalDate || 'Unknown').slice(0, 10)}`
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {selectedRecord && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-1.5">
              <ThemeBadge tone="accent">{selectedRecord.category}</ThemeBadge>
              <ThemeBadge tone="neutral">Importance: {selectedRecord.importance}</ThemeBadge>
              <ThemeBadge tone={selectedRecord.isImported ? 'info' : 'neutral'}>
                {selectedRecord.isImported ? 'Migrated Record' : 'Native Record'}
              </ThemeBadge>
            </div>

            <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] whitespace-pre-wrap text-[var(--ff-text-primary)]">
              {selectedRecord.content}
            </div>

            {selectedRecord.rawUnified && (
              <div className="space-y-1">
                <div className="font-semibold text-[var(--ff-text-muted)] uppercase text-[10px]">
                  Preserved Original Metadata
                </div>
                <pre className="p-2.5 rounded-lg bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-[10px] overflow-x-auto max-h-48 text-[var(--ff-text-secondary)]">
                  {JSON.stringify(selectedRecord.rawUnified.originalMetadata, null, 2)}
                </pre>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <ThemeButton variant="secondary" size="sm" onClick={() => setSelectedRecord(null)}>
                Close
              </ThemeButton>
            </div>
          </div>
        )}
      </ThemeModal>
    </div>
  );
};
