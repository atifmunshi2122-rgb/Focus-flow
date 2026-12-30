import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bell,
  Bold,
  BookOpen,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileText,
  Heading2,
  Heart,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Minimize2,
  Pin,
  Plus,
  Printer,
  Quote,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { compressReceiptImage } from '../../lib/receiptPhotoHelper.ts';
import {
  BUILT_IN_DIARY_CATEGORIES,
  BUILT_IN_PROMPTS,
  DIARY_TEMPLATES,
  buildDiaryJsonBackup,
  buildDiaryMarkdownExport,
  buildDiaryPlainTextExport,
  countWords,
  createDiaryEntry,
  detectDuplicateTitleOnDate,
  getMonthEntryCounts,
  getOnThisDayEntries,
  loadDiaryDraft,
  loadDiaryStore,
  previewAndMergeDiaryBackup,
  saveDiaryDraft,
  saveDiaryStore,
  searchAndFilterEntries,
} from '../../lib/diary/diaryEngine.ts';
import type {
  DiaryAttachment,
  DiaryEntry,
  DiarySortMode,
  DiaryStore,
  DiaryTemplate,
} from '../../types/diary.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

type DiaryTab = 'entries' | 'editor' | 'calendar' | 'export';

export const PersonalDiaryView: React.FC = () => {
  const { user, firebaseUser, settings, showToast, confirmAction } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(tz), [tz]);

  const [store, setStore] = useState<DiaryStore>(() => loadDiaryStore(uid));
  const [activeTab, setActiveTab] = useState<DiaryTab>('entries');
  const [scope, setScope] = useState<'active' | 'archived' | 'trash'>('active');

  // Search & filter state
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortMode, setSortMode] = useState<DiarySortMode>('newest');
  const [onlyFav, setOnlyFav] = useState(false);

  // Calendar state
  const [calMonth, setCalMonth] = useState(todayStr.slice(0, 7)); // YYYY-MM
  const [selectedCalDate, setSelectedCalDate] = useState<string | null>(null);

  // Editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [entryDate, setEntryDate] = useState(todayStr);
  const [category, setCategory] = useState('Personal');
  const [tagsInput, setTagsInput] = useState('');
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [moodLabel, setMoodLabel] = useState('');
  const [energyLabel, setEnergyLabel] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [attachments, setAttachments] = useState<DiaryAttachment[]>([]);
  const [minimalMode, setMinimalMode] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<string>('Ready');
  const [restorePreviewMsg, setRestorePreviewMsg] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const hydratedUidRef = useRef<string | null>(uid);
  const draftOwnerUidRef = useRef<string>(uid);
  const autosaveTimerRef = useRef<number | null>(null);
  const editorSnapshotRef = useRef({
    editingId,
    title,
    content,
    entryDate,
    category,
    tagsInput,
    templateId,
    moodLabel,
    energyLabel,
    locationLabel,
    attachments,
  });
  editorSnapshotRef.current = {
    editingId,
    title,
    content,
    entryDate,
    category,
    tagsInput,
    templateId,
    moodLabel,
    energyLabel,
    locationLabel,
    attachments,
  };

  // Reload user-scoped diary on account switch (strict isolation & zero cross-account draft leakage)
  useEffect(() => {
    const prevUid = draftOwnerUidRef.current;
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    // Preserve any unsaved draft under the PREVIOUS owner UID before clearing
    if (prevUid !== uid) {
      const snap = editorSnapshotRef.current;
      if (snap.title.trim() || snap.content.trim() || snap.attachments.length > 0) {
        saveDiaryDraft(prevUid, {
          ...snap,
          savedAt: new Date().toISOString(),
        });
      }
      hydratedUidRef.current = null;
    }

    setStore(loadDiaryStore(uid));
    setEditingId(null);
    setTitle('');
    setContent('');
    setEntryDate(todayStr);
    setCategory('Personal');
    setTagsInput('');
    setTemplateId(null);
    setMoodLabel('');
    setEnergyLabel('');
    setLocationLabel('');
    setAttachments([]);

    const draft = loadDiaryDraft(uid);
    if (draft && (draft.title.trim() || draft.content.trim())) {
      setAutosaveStatus(`Draft recovered (${draft.savedAt.slice(11, 16)})`);
    } else {
      setAutosaveStatus('Ready');
    }

    draftOwnerUidRef.current = uid;
    hydratedUidRef.current = uid;
  }, [uid, todayStr]);

  const persist = (next: DiaryStore) => {
    setStore(next);
    saveDiaryStore(uid, next);
  };

  // Debounced draft autosave strictly bound to the hydrated owner UID
  useEffect(() => {
    if (activeTab !== 'editor') return;
    if (hydratedUidRef.current !== uid || draftOwnerUidRef.current !== uid) return;
    if (!title.trim() && !content.trim() && attachments.length === 0) return;

    const targetUid = uid;
    setAutosaveStatus('Saving draft...');
    const timer = window.setTimeout(() => {
      if (
        hydratedUidRef.current !== targetUid ||
        draftOwnerUidRef.current !== targetUid
      ) {
        return;
      }
      const savedAt = new Date().toISOString();
      saveDiaryDraft(targetUid, {
        editingId,
        title,
        content,
        entryDate,
        category,
        tagsInput,
        templateId,
        moodLabel,
        energyLabel,
        locationLabel,
        attachments,
        savedAt,
      });
      setAutosaveStatus(`Draft saved ${savedAt.slice(11, 16)}`);
    }, 600);
    autosaveTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (autosaveTimerRef.current === timer) {
        autosaveTimerRef.current = null;
      }
    };
  }, [uid, activeTab, editingId, title, content, entryDate, category, tagsInput, templateId, moodLabel, energyLabel, locationLabel, attachments]);

  const allCategories = useMemo(
    () => [...BUILT_IN_DIARY_CATEGORIES, ...store.customCategories],
    [store.customCategories]
  );

  const filteredEntries = useMemo(
    () =>
      searchAndFilterEntries(store.entries, {
        query,
        category: categoryFilter,
        onlyFavourite: onlyFav,
        scope,
        sort: sortMode,
      }),
    [store.entries, query, categoryFilter, onlyFav, scope, sortMode]
  );

  const onThisDay = useMemo(
    () => (store.privacy.onThisDayEnabled ? getOnThisDayEntries(store.entries, todayStr) : []),
    [store.entries, todayStr, store.privacy.onThisDayEnabled]
  );

  const monthCounts = useMemo(
    () => getMonthEntryCounts(store.entries, calMonth),
    [store.entries, calMonth]
  );

  const duplicateMatch = useMemo(
    () => detectDuplicateTitleOnDate(store.entries, entryDate, title, editingId),
    [store.entries, entryDate, title, editingId]
  );

  const stats = useMemo(() => {
    const active = store.entries.filter((e) => !e.deletedAt && !e.isArchived);
    return {
      total: active.length,
      pinned: active.filter((e) => e.isPinned).length,
      fav: active.filter((e) => e.favourite).length,
      hasToday: active.some((e) => e.entryDate === todayStr),
    };
  }, [store.entries, todayStr]);

  const startNewEntry = (tpl?: DiaryTemplate) => {
    setEditingId(null);
    setTitle(tpl ? `${tpl.name} — ${todayStr}` : '');
    setContent(tpl ? tpl.starterContent : '');
    setEntryDate(todayStr);
    setCategory(tpl ? tpl.category : 'Personal');
    setTagsInput('');
    setTemplateId(tpl ? tpl.id : null);
    setMoodLabel('');
    setEnergyLabel('');
    setLocationLabel('');
    setAttachments([]);
    setPreviewMode(false);
    setActiveTab('editor');
  };

  const openEntryForEdit = (entry: DiaryEntry) => {
    setEditingId(entry.id);
    setTitle(entry.title);
    setContent(entry.content);
    setEntryDate(entry.entryDate);
    setCategory(entry.category);
    setTagsInput(entry.tags.join(', '));
    setTemplateId(entry.templateId);
    setMoodLabel(entry.moodLabel || '');
    setEnergyLabel(entry.energyLabel || '');
    setLocationLabel(entry.locationLabel || '');
    setAttachments(entry.attachments);
    setPreviewMode(false);
    setActiveTab('editor');
  };

  const handleRecoverDraft = () => {
    const draft = loadDiaryDraft(uid);
    if (!draft) {
      showToast('No saved draft found', 'info');
      return;
    }
    setEditingId(draft.editingId);
    setTitle(draft.title);
    setContent(draft.content);
    setEntryDate(draft.entryDate);
    setCategory(draft.category);
    setTagsInput(draft.tagsInput);
    setTemplateId(draft.templateId);
    setMoodLabel(draft.moodLabel || '');
    setEnergyLabel(draft.energyLabel || '');
    setLocationLabel(draft.locationLabel || '');
    setAttachments(draft.attachments || []);
    setActiveTab('editor');
    showToast('Draft recovered', 'success');
  };

  const handleSaveEntry = () => {
    if (!title.trim() && !content.trim()) {
      showToast('Write a title or content before saving', 'error');
      return;
    }
    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const nowIso = new Date().toISOString();

    if (editingId) {
      const nextEntries = store.entries.map((e) =>
        e.id === editingId
          ? {
              ...e,
              title: title.trim() || 'Untitled Entry',
              content,
              entryDate,
              category,
              tags,
              templateId,
              moodLabel: moodLabel.trim() || undefined,
              energyLabel: energyLabel.trim() || undefined,
              locationLabel: locationLabel.trim() || undefined,
              attachments,
              updatedAt: nowIso,
            }
          : e
      );
      persist({ ...store, entries: nextEntries });
      showToast('Diary entry updated', 'success');
    } else {
      const newEntry = createDiaryEntry(uid, {
        title,
        content,
        entryDate,
        timezone: tz,
        category,
        tags,
        templateId,
        moodLabel,
        energyLabel,
        locationLabel,
        attachments,
      });
      persist({ ...store, entries: [newEntry, ...store.entries] });
      showToast('Diary entry saved privately', 'success');
    }

    saveDiaryDraft(uid, null);
    setAutosaveStatus('Saved');
    setActiveTab('entries');
  };

  const insertFormat = (prefix: string, suffix = '') => {
    const el = textareaRef.current;
    if (!el) {
      setContent((c) => `${c}${prefix}${suffix}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end);
    const next = `${content.slice(0, start)}${prefix}${selected}${suffix}${content.slice(end)}`;
    setContent(next);
  };

  const handleAttachPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      showToast('Only JPEG, PNG, or WebP images are supported', 'error');
      return;
    }
    try {
      const dataUrl = await compressReceiptImage(file);
      const att: DiaryAttachment = {
        attachmentId: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        entryId: editingId || 'draft',
        fileName: file.name,
        mimeType: file.type as DiaryAttachment['mimeType'],
        sizeBytes: file.size,
        dataUrl,
        uploadedAt: new Date().toISOString(),
        caption: '',
      };
      setAttachments((prev) => [...prev, att]);
      showToast('Photo attached privately', 'success');
    } catch {
      showToast('Could not process photo attachment', 'error');
    }
  };

  const downloadBlob = (contentStr: string, filename: string, mime: string) => {
    const blob = new Blob([contentStr], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const res = previewAndMergeDiaryBackup(store.entries, uid, json);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      persist({ ...store, entries: res.mergedEntries });
      setRestorePreviewMsg(
        `Merged ${res.addedCount} new entr${res.addedCount === 1 ? 'y' : 'ies'} (${res.skippedDuplicates} duplicate${res.skippedDuplicates === 1 ? '' : 's'} skipped safely).`
      );
      showToast(`Restored ${res.addedCount} diary entries`, 'success');
    } catch {
      showToast('Invalid JSON backup file', 'error');
    }
  };

  const shiftMonth = (delta: number) => {
    const [y, m] = calMonth.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setCalMonth(d.toISOString().slice(0, 7));
  };

  const calendarDays = useMemo(() => {
    const [y, m] = calMonth.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Array.from({ length: daysInMonth }, (_, i) => {
      const day = String(i + 1).padStart(2, '0');
      return `${calMonth}-${day}`;
    });
  }, [calMonth]);

  return (
    <div className="space-y-5">
      {/* Header & KPI Strip */}
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-[var(--ff-text-primary)]">Personal Diary OS</h1>
              <p className="text-xs text-[var(--ff-text-muted)]">
                Private daily writing, memories &amp; photo journal · {todayStr}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ThemeButton
              variant="secondary"
              size="sm"
              onClick={() =>
                persist({
                  ...store,
                  privacy: { ...store.privacy, hidePreviews: !store.privacy.hidePreviews },
                })
              }
              title="Blur/hide diary previews & thumbnails"
            >
              {store.privacy.hidePreviews ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{store.privacy.hidePreviews ? 'Show Previews' : 'Privacy Blur'}</span>
            </ThemeButton>
            <ThemeButton variant="primary" size="sm" onClick={() => startNewEntry()}>
              <Plus className="w-4 h-4" />
              <span>Write New Entry</span>
            </ThemeButton>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Today</div>
            <div className="text-sm font-bold text-[var(--ff-text-primary)] mt-0.5">
              {stats.hasToday ? 'Entry written' : 'Not written yet'}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Total Entries</div>
            <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">{stats.total}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Pinned</div>
            <div className="text-lg font-mono font-bold text-amber-700 dark:text-amber-300">{stats.pinned}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Favourites</div>
            <div className="text-lg font-mono font-bold text-rose-700 dark:text-rose-300">{stats.fav}</div>
          </div>
        </div>
      </ThemeCard>

      {/* Main Navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'entries', label: 'Entries & Archive', icon: FileText },
            { id: 'editor', label: editingId ? 'Edit Entry' : 'Write Editor', icon: Sparkles },
            { id: 'calendar', label: 'Calendar & Memories', icon: CalendarIcon },
            { id: 'export', label: 'Export & Reminders', icon: Download },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <ThemeButton
              key={tab.id}
              variant={activeTab === tab.id ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </ThemeButton>
          );
        })}
      </div>

      {/* ON THIS DAY */}
      {activeTab === 'entries' && onThisDay.length > 0 && (
        <ThemeCard className="p-4 border border-amber-500/35 bg-amber-500/8 space-y-2">
          <div className="text-xs font-bold text-amber-700 dark:text-amber-300">On This Day (Previous Years)</div>
          {onThisDay.slice(0, 2).map((e) => (
            <div key={e.id} className="text-xs flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--ff-text-primary)]">{e.title}</span>
              <span className="font-mono text-[11px] text-amber-700 dark:text-amber-300">{e.entryDate}</span>
            </div>
          ))}
        </ThemeCard>
      )}

      {/* TAB: ENTRIES / ARCHIVE / TRASH */}
      {activeTab === 'entries' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {(['active', 'archived', 'trash'] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setScope(sc)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border capitalize ${
                    scope === sc
                      ? 'bg-[var(--ff-accent)] text-white border-transparent'
                      : 'text-[var(--ff-text-secondary)] border-[var(--ff-border-color)]'
                  }`}
                >
                  {sc}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ff-text-muted)]" />
                <ThemeInput
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search diary..."
                  className="pl-8 h-9 text-xs w-44"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-9 rounded-lg px-2 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                <option value="all">All Categories</option>
                {allCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as DiarySortMode)}
                className="h-9 rounded-lg px-2 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="updated">Recently Updated</option>
                <option value="title_asc">A–Z Title</option>
              </select>
              <button
                type="button"
                onClick={() => setOnlyFav((v) => !v)}
                className={`px-2.5 h-9 rounded-lg text-xs border inline-flex items-center gap-1 ${
                  onlyFav
                    ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/40'
                    : 'text-[var(--ff-text-muted)] border-[var(--ff-border-color)]'
                }`}
              >
                <Heart className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {filteredEntries.length === 0 ? (
            <ThemeCard className="p-8 text-center space-y-3">
              <p className="text-xs text-[var(--ff-text-muted)]">
                No entries in {scope}. Start a blank page or choose a template below.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {DIARY_TEMPLATES.slice(0, 4).map((tpl) => (
                  <ThemeButton key={tpl.id} variant="secondary" size="sm" onClick={() => startNewEntry(tpl)}>
                    {tpl.name}
                  </ThemeButton>
                ))}
                <ThemeButton variant="ghost" size="sm" onClick={handleRecoverDraft}>
                  Recover Draft
                </ThemeButton>
              </div>
            </ThemeCard>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredEntries.map((entry) => (
                <ThemeCard key={entry.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {entry.isPinned && <Pin className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300 shrink-0" />}
                        <h3 className="text-sm font-bold text-[var(--ff-text-primary)] truncate">
                          {entry.title}
                        </h3>
                      </div>
                      <div className="text-[11px] font-mono text-[var(--ff-text-muted)] mt-0.5">
                        {entry.entryDate} · {entry.category}
                      </div>
                    </div>
                    <ThemeBadge tone="neutral">{countWords(entry.content)}w</ThemeBadge>
                  </div>

                  <p
                    className={`text-xs text-[var(--ff-text-secondary)] line-clamp-3 whitespace-pre-line ${
                      store.privacy.hidePreviews ? 'blur-sm select-none' : ''
                    }`}
                  >
                    {entry.content || '(Empty page)'}
                  </p>

                  {entry.attachments.length > 0 && !store.privacy.hidePreviews && (
                    <div className="flex gap-1.5">
                      {entry.attachments.slice(0, 3).map((att) => (
                        <img
                          key={att.attachmentId}
                          src={att.dataUrl}
                          alt={att.caption || att.fileName}
                          className="w-12 h-12 rounded-lg object-cover border border-[var(--ff-border-color)]"
                        />
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--ff-border-color)]/50">
                    <div className="flex flex-wrap gap-1">
                      {entry.tags.slice(0, 3).map((t) => (
                        <span
                          key={t}
                          className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--ff-surface-muted)] text-[var(--ff-text-muted)]"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      {scope !== 'trash' ? (
                        <>
                          <ThemeButton variant="ghost" size="sm" onClick={() => openEntryForEdit(entry)}>
                            Edit
                          </ThemeButton>
                          <button
                            type="button"
                            onClick={() =>
                              persist({
                                ...store,
                                entries: store.entries.map((e) =>
                                  e.id === entry.id ? { ...e, isPinned: !e.isPinned } : e
                                ),
                              })
                            }
                            className="p-1.5 rounded-lg hover:bg-[var(--ff-surface-muted)] text-amber-700 dark:text-amber-300"
                            title="Pin"
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              persist({
                                ...store,
                                entries: store.entries.map((e) =>
                                  e.id === entry.id ? { ...e, favourite: !e.favourite } : e
                                ),
                              })
                            }
                            className="p-1.5 rounded-lg hover:bg-[var(--ff-surface-muted)] text-rose-700 dark:text-rose-300"
                            title="Favourite"
                          >
                            <Heart className={`w-3.5 h-3.5 ${entry.favourite ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              persist({
                                ...store,
                                entries: store.entries.map((e) =>
                                  e.id === entry.id ? { ...e, isArchived: !e.isArchived } : e
                                ),
                              })
                            }
                            className="p-1.5 rounded-lg hover:bg-[var(--ff-surface-muted)] text-[var(--ff-text-muted)]"
                            title="Archive / Unarchive"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await confirmAction({
                                title: 'Move Diary Entry to Trash',
                                message: 'You can restore it later from the Trash tab.',
                                itemLabel: entry.title,
                                confirmLabel: 'Move to Trash',
                                tone: 'danger',
                              });
                              if (!ok) return;
                              persist({
                                ...store,
                                entries: store.entries.map((e) =>
                                  e.id === entry.id ? { ...e, deletedAt: new Date().toISOString() } : e
                                ),
                              });
                            }}
                            className="p-1.5 rounded-lg hover:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <ThemeButton
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              persist({
                                ...store,
                                entries: store.entries.map((e) =>
                                  e.id === entry.id ? { ...e, deletedAt: null } : e
                                ),
                              })
                            }
                          >
                            <RotateCcw className="w-3 h-3" /> Restore
                          </ThemeButton>
                          <ThemeButton
                            variant="danger"
                            size="sm"
                            onClick={() =>
                              persist({
                                ...store,
                                entries: store.entries.filter((e) => e.id !== entry.id),
                              })
                            }
                          >
                            Delete Forever
                          </ThemeButton>
                        </>
                      )}
                    </div>
                  </div>
                </ThemeCard>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: EDITOR */}
      {activeTab === 'editor' && (
        <ThemeCard className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-[var(--ff-text-muted)]">
              {autosaveStatus} · {countWords(content)} words · {content.length} chars
            </span>
            <div className="flex flex-wrap gap-2">
              <ThemeButton variant="ghost" size="sm" onClick={() => setMinimalMode((v) => !v)}>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>{minimalMode ? 'Show Metadata' : 'Minimal Mode'}</span>
              </ThemeButton>
              <ThemeButton variant="secondary" size="sm" onClick={() => setPreviewMode((v) => !v)}>
                {previewMode ? 'Edit' : 'Preview'}
              </ThemeButton>
              <ThemeButton variant="primary" size="sm" onClick={handleSaveEntry}>
                <Save className="w-3.5 h-3.5" />
                <span>{editingId ? 'Update Entry' : 'Save Entry'}</span>
              </ThemeButton>
            </div>
          </div>

          {duplicateMatch && (
            <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300">
              Heads up: another entry with the same title already exists on {entryDate}.
            </div>
          )}

          <ThemeInput
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Entry title..."
            className="text-base font-bold"
          />

          {!minimalMode && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <ThemeInput type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                {allCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              <ThemeInput
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Tags (comma separated)"
              />
              <ThemeInput
                value={moodLabel}
                onChange={(e) => setMoodLabel(e.target.value)}
                placeholder="Mood label (optional)"
              />
            </div>
          )}

          {/* Templates & Prompts */}
          {!minimalMode && (
            <div className="flex flex-wrap gap-1.5 items-center text-[11px]">
              <span className="text-[var(--ff-text-muted)] mr-1">Prompts:</span>
              {BUILT_IN_PROMPTS.slice(0, 3).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setContent((c) => `${c}${c ? '\n\n' : ''}> ${p}\n`)}
                  className="px-2.5 py-1 rounded-full bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] border border-[var(--ff-border-color)]"
                >
                  + {p}
                </button>
              ))}
            </div>
          )}

          {/* Formatting Toolbar */}
          <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-xl bg-[var(--ff-surface-muted)]/60 border border-[var(--ff-border-color)]">
            <button type="button" onClick={() => insertFormat('**', '**')} className="p-1.5 rounded hover:bg-white/10" title="Bold"><Bold className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => insertFormat('*', '*')} className="p-1.5 rounded hover:bg-white/10" title="Italic"><Italic className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => insertFormat('## ')} className="p-1.5 rounded hover:bg-white/10" title="Heading"><Heading2 className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => insertFormat('- ')} className="p-1.5 rounded hover:bg-white/10" title="Bullet List"><List className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => insertFormat('1. ')} className="p-1.5 rounded hover:bg-white/10" title="Numbered List"><ListOrdered className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => insertFormat('> ')} className="p-1.5 rounded hover:bg-white/10" title="Quote"><Quote className="w-3.5 h-3.5" /></button>
            <label className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] text-[11px] font-semibold cursor-pointer">
              <ImagePlus className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />
              <span>Attach Photo</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAttachPhoto} className="hidden" />
            </label>
          </div>

          {previewMode ? (
            <div className="min-h-[260px] p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/30 whitespace-pre-wrap text-sm text-[var(--ff-text-primary)] leading-relaxed">
              {content || 'Nothing written yet.'}
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={12}
              placeholder="Write freely about your day, memories, or thoughts..."
              className="w-full rounded-xl p-4 text-sm leading-relaxed ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--ff-accent)]"
            />
          )}

          {attachments.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {attachments.map((att) => (
                <div key={att.attachmentId} className="p-2.5 rounded-xl border border-[var(--ff-border-color)] flex items-center gap-3">
                  <img src={att.dataUrl} alt={att.fileName} className="w-16 h-16 rounded-lg object-cover shrink-0" />
                  <div className="flex-1 min-w-0 space-y-1">
                    <ThemeInput
                      value={att.caption}
                      onChange={(e) =>
                        setAttachments((prev) =>
                          prev.map((a) =>
                            a.attachmentId === att.attachmentId ? { ...a, caption: e.target.value } : a
                          )
                        )
                      }
                      placeholder="Add photo caption..."
                      className="h-8 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((a) => a.attachmentId !== att.attachmentId))}
                      className="text-[11px] text-rose-700 dark:text-rose-300 hover:underline"
                    >
                      Remove photo
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ThemeCard>
      )}

      {/* TAB: CALENDAR */}
      {activeTab === 'calendar' && (
        <ThemeCard className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <ThemeButton variant="secondary" size="sm" onClick={() => shiftMonth(-1)}>
              <ChevronLeft className="w-4 h-4" />
            </ThemeButton>
            <h3 className="text-sm font-bold font-mono text-[var(--ff-text-primary)]">{calMonth}</h3>
            <div className="flex gap-1.5">
              <ThemeButton variant="ghost" size="sm" onClick={() => setCalMonth(todayStr.slice(0, 7))}>
                Today
              </ThemeButton>
              <ThemeButton variant="secondary" size="sm" onClick={() => shiftMonth(1)}>
                <ChevronRight className="w-4 h-4" />
              </ThemeButton>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-2">
            {calendarDays.map((d) => {
              const count = monthCounts[d] || 0;
              const isToday = d === todayStr;
              const isSelected = d === selectedCalDate;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelectedCalDate(isSelected ? null : d)}
                  className={`p-2 rounded-xl border text-center text-xs transition ${
                    isSelected
                      ? 'bg-[var(--ff-accent)] text-white border-transparent'
                      : count > 0
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[var(--ff-surface-muted)]/35 border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                  } ${isToday ? 'ring-2 ring-amber-400/70' : ''}`}
                >
                  <div className="font-mono font-bold">{Number(d.slice(8, 10))}</div>
                  {count > 0 && <div className="text-[9px] font-mono">{count} entr{count === 1 ? 'y' : 'ies'}</div>}
                </button>
              );
            })}
          </div>

          {selectedCalDate && (
            <div className="space-y-2 pt-2 border-t border-[var(--ff-border-color)]">
              <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">
                Entries on {selectedCalDate}
              </h4>
              {store.entries.filter((e) => !e.deletedAt && e.entryDate === selectedCalDate).length === 0 ? (
                <p className="text-xs text-[var(--ff-text-muted)]">No entries on this date.</p>
              ) : (
                store.entries
                  .filter((e) => !e.deletedAt && e.entryDate === selectedCalDate)
                  .map((e) => (
                    <div key={e.id} className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 flex items-center justify-between text-xs">
                      <span className="font-semibold">{e.title}</span>
                      <ThemeButton variant="secondary" size="sm" onClick={() => openEntryForEdit(e)}>
                        Open
                      </ThemeButton>
                    </div>
                  ))
              )}
            </div>
          )}
        </ThemeCard>
      )}

      {/* TAB: EXPORT & REMINDERS */}
      {activeTab === 'export' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ThemeCard className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Export, Backup &amp; Restore</h3>
            <div className="flex flex-wrap gap-2">
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() =>
                  downloadBlob(
                    buildDiaryMarkdownExport(store.entries.filter((e) => !e.deletedAt)),
                    `personal-diary-${todayStr}.md`,
                    'text/markdown'
                  )
                }
              >
                <Download className="w-3.5 h-3.5" /> Markdown
              </ThemeButton>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() =>
                  downloadBlob(
                    buildDiaryPlainTextExport(store.entries.filter((e) => !e.deletedAt)),
                    `personal-diary-${todayStr}.txt`,
                    'text/plain'
                  )
                }
              >
                <Download className="w-3.5 h-3.5" /> Plain Text
              </ThemeButton>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() =>
                  downloadBlob(
                    JSON.stringify(buildDiaryJsonBackup(store, store.entries.filter((e) => !e.deletedAt)), null, 2),
                    `personal-diary-backup-${todayStr}.json`,
                    'application/json'
                  )
                }
              >
                <Download className="w-3.5 h-3.5" /> JSON Backup
              </ThemeButton>
              <ThemeButton variant="ghost" size="sm" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" /> Print / PDF
              </ThemeButton>
            </div>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-[var(--ff-border-color)] text-xs font-semibold cursor-pointer hover:bg-[var(--ff-surface-muted)]">
              <Upload className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
              <span>Restore from JSON Backup (Safe Merge)</span>
              <input type="file" accept="application/json" onChange={handleRestoreFile} className="hidden" />
            </label>
            {restorePreviewMsg && <p className="text-xs text-emerald-700 dark:text-emerald-300">{restorePreviewMsg}</p>}
          </ThemeCard>

          <ThemeCard className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)] inline-flex items-center gap-2">
                <Bell className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                Private Diary Reminders
              </h3>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={store.reminders.enabled}
                  onChange={(e) =>
                    persist({
                      ...store,
                      reminders: { ...store.reminders, enabled: e.target.checked },
                    })
                  }
                />
                Enabled
              </label>
            </div>
            <ThemeInput
              type="time"
              value={store.reminders.preferredTime}
              onChange={(e) =>
                persist({
                  ...store,
                  reminders: { ...store.reminders, preferredTime: e.target.value },
                })
              }
            />
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Privacy guarantee: reminders only say &ldquo;Your diary reminder is ready.&rdquo; — never your entry contents.
            </p>
          </ThemeCard>
        </div>
      )}
    </div>
  );
};

export default PersonalDiaryView;
