import React, { useEffect, useState } from 'react';
import {
  X,
  Plus,
  Pause,
  Play,
  Trash2,
  CalendarOff,
  Clock,
  Sliders,
} from 'lucide-react';
import { ThemeButton } from '../ui/ThemePrimitives.tsx';
import type { WeekdayIndex } from '../../features/dailyMissionEngine/engine/collegeScheduleEngine.ts';
import {
  cancelRoutineOccurrenceForDate,
  editRoutineBlockOccurrence,
  pauseRoutineBlock,
  resumeRoutineBlock,
  type BusyScheduleRepeatType,
  type PersonalRoutineConfig,
  type RecurringEditScope,
  type RoutineBlockConfig,
  type RoutineCategory,
} from '../../features/dailyMissionEngine/engine/personalRoutineEngine.ts';

export interface BusyTimeManagerModalProps {
  isOpen: boolean;
  initialTab?: 'schedule' | 'preferences';
  selectedDateStr: string;
  editingBlock?: RoutineBlockConfig | null;
  config: PersonalRoutineConfig;
  onSaveConfig: (next: PersonalRoutineConfig) => void;
  onClose: () => void;
}

const CATEGORY_OPTIONS: ReadonlyArray<{ value: RoutineCategory; label: string }> = [
  { value: 'college', label: 'Education / College' },
  { value: 'tuition_coaching', label: 'Coaching / Tuition' },
  { value: 'sleep', label: 'Sleep Schedule' },
  { value: 'commute', label: 'Travel / Commute' },
  { value: 'personal_work', label: 'Personal Commitment' },
  { value: 'family_time', label: 'Family Time' },
  { value: 'meals', label: 'Meals' },
  { value: 'exercise', label: 'Health / Exercise' },
  { value: 'rest', label: 'Rest / Break' },
  { value: 'custom', label: 'Custom' },
];

const WEEKDAYS: ReadonlyArray<{ idx: WeekdayIndex; short: string; label: string }> = [
  { idx: 1, short: 'Mon', label: 'Monday' },
  { idx: 2, short: 'Tue', label: 'Tuesday' },
  { idx: 3, short: 'Wed', label: 'Wednesday' },
  { idx: 4, short: 'Thu', label: 'Thursday' },
  { idx: 5, short: 'Fri', label: 'Friday' },
  { idx: 6, short: 'Sat', label: 'Saturday' },
  { idx: 0, short: 'Sun', label: 'Sunday' },
];

export const BusyTimeManagerModal: React.FC<BusyTimeManagerModalProps> = ({
  isOpen,
  initialTab = 'schedule',
  selectedDateStr,
  editingBlock,
  config,
  onSaveConfig,
  onClose,
}) => {
  const [tab, setTab] = useState<'schedule' | 'preferences'>(initialTab);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<RoutineCategory>('college');
  const [repeatType, setRepeatType] = useState<BusyScheduleRepeatType>('weekdays');
  const [weekdays, setWeekdays] = useState<WeekdayIndex[]>([1, 2, 3, 4, 5, 6]);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('16:00');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [onceDate, setOnceDate] = useState(selectedDateStr);
  const [bufferBefore, setBufferBefore] = useState('0');
  const [bufferAfter, setBufferAfter] = useState('0');
  const [description, setDescription] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [editScope, setEditScope] = useState<RecurringEditScope>('entire_series');
  const [formError, setFormError] = useState<string | null>(null);

  // Availability preferences state
  const [wakeTime, setWakeTime] = useState(config.wakeTime || '07:00');
  const [sleepTime, setSleepTime] = useState(config.sleepTime || '23:00');
  const [prefStart, setPrefStart] = useState(config.preferredStudyStartTime || '19:30');
  const [prefEnd, setPrefEnd] = useState(config.preferredStudyEndTime || '22:00');
  const [maxHours, setMaxHours] = useState(
    String(Math.max(1, Math.round((config.dailyWorkloadLimitMinutes || 240) / 60)))
  );
  const [breakMinutes, setBreakMinutes] = useState(
    String(config.minBreakBetweenDemandingMinutes ?? config.transitionBufferMinutes ?? 10)
  );
  const [availDays, setAvailDays] = useState<WeekdayIndex[]>(
    config.availableWeekdays ?? [0, 1, 2, 3, 4, 5, 6]
  );
  const [examEnabled, setExamEnabled] = useState(Boolean(config.examMode?.enabled));
  const [examName, setExamName] = useState(config.examMode?.examName || '');
  const [examDate, setExamDate] = useState(config.examMode?.examDate || '');
  const [examBoostMins, setExamBoostMins] = useState(
    String(config.examMode?.dailyStudyBoostMinutes ?? 60)
  );
  const [adaptiveDuration, setAdaptiveDuration] = useState(
    Boolean(config.adaptiveDurationEnabled)
  );

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    setFormError(null);
    if (editingBlock) {
      setTitle(editingBlock.title);
      setCategory(editingBlock.category);
      setRepeatType(
        editingBlock.repeatType ||
          (editingBlock.recurrence === 'once'
            ? 'once'
            : editingBlock.recurrence === 'daily'
              ? 'daily'
              : 'weekdays')
      );
      setWeekdays(editingBlock.weekdays ?? [1, 2, 3, 4, 5]);
      setStartTime(editingBlock.startTime);
      setEndTime(editingBlock.endTime);
      setStartDate(editingBlock.startDate || '');
      setEndDate(editingBlock.endDate || '');
      setOnceDate(editingBlock.onceDate || selectedDateStr);
      setBufferBefore(String(editingBlock.bufferBeforeMinutes ?? 0));
      setBufferAfter(String(editingBlock.bufferAfterMinutes ?? 0));
      setDescription(editingBlock.description || '');
      setEnabled(editingBlock.enabled);
      setEditScope(editingBlock.recurrence === 'once' ? 'entire_series' : 'this_only');
    } else {
      setTitle('');
      setCategory('college');
      setRepeatType('weekdays');
      setWeekdays([1, 2, 3, 4, 5, 6]);
      setStartTime('09:00');
      setEndTime('16:00');
      setStartDate('');
      setEndDate('');
      setOnceDate(selectedDateStr);
      setBufferBefore('0');
      setBufferAfter('0');
      setDescription('');
      setEnabled(true);
      setEditScope('entire_series');
    }
    setWakeTime(config.wakeTime || '07:00');
    setSleepTime(config.sleepTime || '23:00');
    setPrefStart(config.preferredStudyStartTime || '19:30');
    setPrefEnd(config.preferredStudyEndTime || '22:00');
    setMaxHours(String(Math.max(1, Math.round((config.dailyWorkloadLimitMinutes || 240) / 60))));
    setBreakMinutes(
      String(config.minBreakBetweenDemandingMinutes ?? config.transitionBufferMinutes ?? 10)
    );
    setAvailDays(config.availableWeekdays ?? [0, 1, 2, 3, 4, 5, 6]);
    setExamEnabled(Boolean(config.examMode?.enabled));
    setExamName(config.examMode?.examName || '');
    setExamDate(config.examMode?.examDate || '');
    setExamBoostMins(String(config.examMode?.dailyStudyBoostMinutes ?? 60));
    setAdaptiveDuration(Boolean(config.adaptiveDurationEnabled));
  }, [isOpen, initialTab, editingBlock, selectedDateStr, config]);

  if (!isOpen) return null;

  const toggleDay = (idx: WeekdayIndex, list: WeekdayIndex[], setter: (v: WeekdayIndex[]) => void) => {
    setter(list.includes(idx) ? list.filter((d) => d !== idx) : [...list, idx]);
  };

  const handleSaveSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Please enter a schedule name.');
      return;
    }
    if ((repeatType === 'weekdays' || repeatType === 'weekly') && weekdays.length === 0) {
      setFormError('Select at least one weekday.');
      return;
    }
    if (repeatType === 'custom_range' && startDate && endDate && endDate < startDate) {
      setFormError('End date cannot be before start date.');
      return;
    }

    const mappedRecurrence: RoutineBlockConfig['recurrence'] =
      repeatType === 'once'
        ? 'once'
        : repeatType === 'daily'
          ? 'daily'
          : 'weekdays';

    const patch: Omit<RoutineBlockConfig, 'id'> = {
      title: title.trim(),
      category,
      protectionType: 'hard_block',
      recurrence: mappedRecurrence,
      repeatType,
      weekdays: mappedRecurrence === 'weekdays' ? weekdays : undefined,
      onceDate: mappedRecurrence === 'once' ? onceDate || selectedDateStr : undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      startTime,
      endTime,
      bufferBeforeMinutes: Math.max(0, Math.min(180, Math.round(Number(bufferBefore) || 0))) || undefined,
      bufferAfterMinutes: Math.max(0, Math.min(180, Math.round(Number(bufferAfter) || 0))) || undefined,
      description: description.trim() || undefined,
      enabled,
    };

    const nowIso = new Date().toISOString();
    if (editingBlock) {
      const next = editRoutineBlockOccurrence(config, {
        blockId: editingBlock.id,
        dateStr: selectedDateStr,
        patch,
        scope: editingBlock.recurrence === 'once' ? 'entire_series' : editScope,
        note: description.trim() || undefined,
      });
      onSaveConfig(next);
    } else {
      const newBlock: RoutineBlockConfig = {
        ...patch,
        id: `busy_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      };
      onSaveConfig({
        ...config,
        blocks: [...config.blocks, newBlock],
        version: (config.version || 1) + 1,
        updatedAt: nowIso,
      });
    }
    onClose();
  };

  const handleSavePreferences = (e: React.FormEvent) => {
    e.preventDefault();
    const hoursNum = Math.max(0.5, Math.min(16, Number(maxHours) || 4));
    const breakNum = Math.max(0, Math.min(60, Math.round(Number(breakMinutes) || 10)));
    onSaveConfig({
      ...config,
      wakeTime,
      sleepTime,
      preferredStudyStartTime: prefStart,
      preferredStudyEndTime: prefEnd,
      availableWeekdays: availDays,
      dailyWorkloadLimitMinutes: Math.round(hoursNum * 60),
      minBreakBetweenDemandingMinutes: breakNum,
      transitionBufferMinutes: breakNum,
      examMode: examEnabled
        ? {
            enabled: true,
            examName: examName.trim() || undefined,
            examDate: examDate || undefined,
            dailyStudyBoostMinutes: Math.max(0, Math.min(240, Math.round(Number(examBoostMins) || 0))),
          }
        : {
            ...config.examMode,
            enabled: false,
          },
      adaptiveDurationEnabled: adaptiveDuration,
      version: (config.version || 1) + 1,
      updatedAt: new Date().toISOString(),
    });
    onClose();
  };

  const handleCancelToday = () => {
    if (!editingBlock) return;
    onSaveConfig(
      cancelRoutineOccurrenceForDate(config, {
        blockId: editingBlock.id,
        dateStr: selectedDateStr,
        note: `Holiday / Cancelled on ${selectedDateStr}`,
      })
    );
    onClose();
  };

  const handleTogglePause = () => {
    if (!editingBlock) return;
    const next = editingBlock.paused
      ? resumeRoutineBlock(config, editingBlock.id)
      : pauseRoutineBlock(config, editingBlock.id);
    onSaveConfig(next);
    onClose();
  };

  const handleDelete = () => {
    if (!editingBlock) return;
    onSaveConfig({
      ...config,
      blocks: config.blocks.filter((b) => b.id !== editingBlock.id),
      version: (config.version || 1) + 1,
      updatedAt: new Date().toISOString(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingBlock ? 'Edit Busy Time' : 'Add Busy Time & Availability'}
        className="w-full max-w-lg rounded-2xl border border-[var(--ff-border)] bg-[var(--ff-card-bg)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--ff-border)]">
          <div className="flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">
              {editingBlock ? `Edit: ${editingBlock.title}` : 'Availability & Busy Time'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[var(--ff-text-muted)] hover:bg-[var(--ff-muted)]/40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode tabs */}
        {!editingBlock && (
          <div className="flex gap-1 px-5 pt-3">
            <button
              type="button"
              onClick={() => setTab('schedule')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                tab === 'schedule'
                  ? 'bg-[var(--ff-accent)] text-white'
                  : 'text-[var(--ff-text-secondary)] hover:bg-[var(--ff-muted)]/40'
              }`}
            >
              <Plus className="w-3.5 h-3.5" /> Add Busy Time
            </button>
            <button
              type="button"
              onClick={() => setTab('preferences')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                tab === 'preferences'
                  ? 'bg-[var(--ff-accent)] text-white'
                  : 'text-[var(--ff-text-secondary)] hover:bg-[var(--ff-muted)]/40'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" /> Availability Preferences
            </button>
          </div>
        )}

        <div className="p-5 overflow-y-auto space-y-4">
          {tab === 'schedule' ? (
            <form onSubmit={handleSaveSchedule} className="space-y-3.5">
              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                  Schedule Name
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., College, Coaching, Night Sleep"
                  className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-3 py-2 text-xs text-[var(--ff-text-primary)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as RoutineCategory)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Repeat
                  </label>
                  <select
                    value={repeatType}
                    onChange={(e) => setRepeatType(e.target.value as BusyScheduleRepeatType)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  >
                    <option value="weekdays">Selected Weekdays</option>
                    <option value="weekly">Weekly Recurring</option>
                    <option value="daily">Daily</option>
                    <option value="custom_range">Custom Date Range</option>
                    <option value="once">One-Time Event</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Start Time
                  </label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    End Time
                  </label>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
              </div>

              {(repeatType === 'weekdays' || repeatType === 'weekly' || repeatType === 'custom_range') && (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1.5">
                    Applicable Days
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((d) => (
                      <button
                        key={d.idx}
                        type="button"
                        onClick={() => toggleDay(d.idx, weekdays, setWeekdays)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
                          weekdays.includes(d.idx)
                            ? 'bg-[var(--ff-accent)] text-white border-[var(--ff-accent)]'
                            : 'bg-[var(--ff-surface-card)] text-[var(--ff-text-secondary)] border-[var(--ff-border)]'
                        }`}
                      >
                        {d.short}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {repeatType === 'once' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={onceDate}
                    onChange={(e) => setOnceDate(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                      Start Date (optional)
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                      End Date (optional)
                    </label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Buffer Before (min)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={180}
                    value={bufferBefore}
                    onChange={(e) => setBufferBefore(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Buffer After (min)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={180}
                    value={bufferAfter}
                    onChange={(e) => setBufferAfter(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                  Description (optional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Room, location, or note"
                  className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-3 py-2 text-xs text-[var(--ff-text-primary)]"
                />
              </div>

              {editingBlock && editingBlock.recurrence !== 'once' && (
                <div className="p-3 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-muted)]/20 space-y-1.5">
                  <span className="block text-[11px] font-semibold text-[var(--ff-text-primary)]">
                    Apply changes to:
                  </span>
                  <div className="flex flex-col gap-1 text-xs">
                    {[
                      { id: 'this_only' as const, label: `This occurrence only (${selectedDateStr})` },
                      { id: 'this_and_future' as const, label: `This and future occurrences (from ${selectedDateStr})` },
                      { id: 'entire_series' as const, label: 'Entire recurring schedule' },
                    ].map((opt) => (
                      <label key={opt.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="editScope"
                          checked={editScope === opt.id}
                          onChange={() => setEditScope(opt.id)}
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-[var(--ff-text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                <span>Active (auto-scheduler will never place tasks inside this block)</span>
              </label>

              {editingBlock && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--ff-border)]">
                  <ThemeButton type="button" variant="secondary" size="sm" onClick={handleCancelToday}>
                    <CalendarOff className="w-3.5 h-3.5 mr-1" />
                    Cancel {selectedDateStr}
                  </ThemeButton>
                  <ThemeButton type="button" variant="secondary" size="sm" onClick={handleTogglePause}>
                    {editingBlock.paused ? (
                      <>
                        <Play className="w-3.5 h-3.5 mr-1" /> Resume
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5 mr-1" /> Pause
                      </>
                    )}
                  </ThemeButton>
                  <ThemeButton type="button" variant="ghost" size="sm" onClick={handleDelete} className="text-rose-500">
                    <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete
                  </ThemeButton>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <ThemeButton type="button" variant="secondary" size="sm" onClick={onClose}>
                  Cancel
                </ThemeButton>
                <ThemeButton type="submit" variant="primary" size="sm">
                  {editingBlock ? 'Save Changes' : 'Add Busy Time'}
                </ThemeButton>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSavePreferences} className="space-y-3.5">
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Optional preferences guide where FocusFlow recommends tasks. Busy blocks are always unavailable; free time is never forced into mandatory study.
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Typical Wake Time
                  </label>
                  <input
                    type="time"
                    value={wakeTime}
                    onChange={(e) => setWakeTime(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Typical Sleep Time
                  </label>
                  <input
                    type="time"
                    value={sleepTime}
                    onChange={(e) => setSleepTime(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Preferred Study/Work Start
                  </label>
                  <input
                    type="time"
                    value={prefStart}
                    onChange={(e) => setPrefStart(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Preferred Study/Work End
                  </label>
                  <input
                    type="time"
                    value={prefEnd}
                    onChange={(e) => setPrefEnd(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Max Productive Hours / Day
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    step={0.5}
                    value={maxHours}
                    onChange={(e) => setMaxHours(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Min Break Between Tasks (min)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={breakMinutes}
                    onChange={(e) => setBreakMinutes(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--ff-text-secondary)] mb-1.5">
                  Available Days
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((d) => (
                    <button
                      key={d.idx}
                      type="button"
                      onClick={() => toggleDay(d.idx, availDays, setAvailDays)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                        availDays.includes(d.idx)
                          ? 'bg-[var(--ff-accent)] text-white border-[var(--ff-accent)]'
                          : 'bg-[var(--ff-surface-card)] text-[var(--ff-text-secondary)] border-[var(--ff-border)]'
                      }`}
                    >
                      {d.short}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-muted)]/20 space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--ff-text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={examEnabled}
                    onChange={(e) => setExamEnabled(e.target.checked)}
                  />
                  <span>Enable Exam Mode (temporary study priority boost)</span>
                </label>
                {examEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <input
                      type="text"
                      value={examName}
                      onChange={(e) => setExamName(e.target.value)}
                      placeholder="Exam name"
                      className="rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-1.5 text-xs text-[var(--ff-text-primary)]"
                    />
                    <input
                      type="date"
                      value={examDate}
                      onChange={(e) => setExamDate(e.target.value)}
                      className="rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-1.5 text-xs text-[var(--ff-text-primary)]"
                    />
                    <input
                      type="number"
                      min={0}
                      max={240}
                      value={examBoostMins}
                      onChange={(e) => setExamBoostMins(e.target.value)}
                      placeholder="+Min/day"
                      className="rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-card)] px-2.5 py-1.5 text-xs text-[var(--ff-text-primary)]"
                    />
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-[var(--ff-text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={adaptiveDuration}
                  onChange={(e) => setAdaptiveDuration(e.target.checked)}
                />
                <span>Use bounded duration estimates from completed sessions (opt-in)</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <ThemeButton type="button" variant="secondary" size="sm" onClick={onClose}>
                  Cancel
                </ThemeButton>
                <ThemeButton type="submit" variant="primary" size="sm">
                  Save Preferences
                </ThemeButton>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
