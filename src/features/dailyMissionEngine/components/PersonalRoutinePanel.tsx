import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  Moon,
  Plus,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  formatMinuteToTime,
  type WeekdayIndex,
} from '../engine/collegeScheduleEngine.ts';
import {
  activateQuickBusyOverride,
  cancelQuickBusyOverride,
  createQuickBusyOverride,
  type PersonalRoutineConfig,
  type QuickBusyDurationPreset,
  type QuickBusyReason,
  type RoutineBlockConfig,
  type RoutineCategory,
  type RoutineExceptionType,
  type RoutineProtectionType,
  type RoutineRecurrence,
  type UnifiedAvailabilityDashboard,
} from '../engine/personalRoutineEngine.ts';

interface PersonalRoutinePanelProps {
  config: PersonalRoutineConfig;
  dashboard: UnifiedAvailabilityDashboard;
  onUpdateConfig: (next: PersonalRoutineConfig) => void;
}

const CATEGORY_LABELS: Record<RoutineCategory, string> = {
  college: 'College',
  tuition_coaching: 'Tuition / Coaching',
  sleep: 'Sleep',
  meals: 'Meals',
  commute: 'Commute',
  family_time: 'Family Time',
  personal_work: 'Personal Work',
  exercise: 'Exercise',
  rest: 'Rest',
  custom: 'Custom Activity',
};

const PROTECTION_LABELS: Record<RoutineProtectionType, string> = {
  hard_block: 'Hard Block (No Missions / Focus / Notifications)',
  protected_flexible: 'Protected Flexible (Blocked unless approved)',
  available_window: 'Available Window (Eligible for Missions)',
};

const WEEKDAYS: ReadonlyArray<{ idx: WeekdayIndex; short: string }> = [
  { idx: 1, short: 'Mon' },
  { idx: 2, short: 'Tue' },
  { idx: 3, short: 'Wed' },
  { idx: 4, short: 'Thu' },
  { idx: 5, short: 'Fri' },
  { idx: 6, short: 'Sat' },
  { idx: 0, short: 'Sun' },
];

const BUSY_PRESET_LABELS: Record<QuickBusyDurationPreset, string> = {
  '15m': '15 min',
  '30m': '30 min',
  '1h': '1 hour',
  '2h': '2 hours',
  custom: 'Custom (min)',
  rest_of_day: 'Rest of Day',
  until_time: 'Until Time',
};

const BUSY_REASON_LABELS: Record<QuickBusyReason, string> = {
  personal_work: 'Personal Work',
  travel: 'Travel',
  family_time: 'Family Time',
  unexpected_event: 'Unexpected Event',
  other: 'Other',
};

export const QuickBusyControlBar: React.FC<{
  config: PersonalRoutineConfig;
  dashboard: UnifiedAvailabilityDashboard;
  onUpdateConfig: (next: PersonalRoutineConfig) => void;
}> = ({ config, dashboard, onUpdateConfig }) => {
  const [preset, setPreset] = useState<QuickBusyDurationPreset>('30m');
  const [customMinutes, setCustomMinutes] = useState('45');
  const [untilTime, setUntilTime] = useState('18:00');
  const [busyReason, setBusyReason] = useState<QuickBusyReason | ''>('');

  const handleActivate = () => {
    const ov = createQuickBusyOverride({
      preset,
      customMinutes: Number(customMinutes) || 45,
      untilTimeHHmm: untilTime,
      reason: busyReason || undefined,
      timezone: config.timezone,
    });
    onUpdateConfig(activateQuickBusyOverride(config, ov));
  };

  const handleCancel = () => {
    onUpdateConfig(
      cancelQuickBusyOverride(config, dashboard.activeQuickBusyOverride?.id)
    );
  };

  return (
    <section
      aria-label="Quick Busy Mode"
      className={`rounded-2xl border p-3.5 text-xs space-y-2.5 ${
        dashboard.isQuickBusyActive
          ? 'border-amber-400/45 bg-amber-500/12 text-amber-100'
          : 'border-white/10 bg-slate-950/70 text-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-amber-300 shrink-0" />
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider">
            Quick Busy Mode
          </span>
          <span className="text-[11px] opacity-90">{dashboard.reason}</span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px]">
          {dashboard.isQuickBusyActive && (
            <span className="rounded bg-amber-400/20 px-2 py-0.5 font-bold text-amber-200">
              {dashboard.quickBusyRemainingMinutes}m left
            </span>
          )}
          <span>Next available: {dashboard.nextAvailableAtLabel ?? 'Tomorrow'}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Quick Busy duration"
          value={preset}
          onChange={(e) => setPreset(e.target.value as QuickBusyDurationPreset)}
          className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1 text-xs text-white"
        >
          {(Object.keys(BUSY_PRESET_LABELS) as QuickBusyDurationPreset[]).map((p) => (
            <option key={p} value={p}>
              {BUSY_PRESET_LABELS[p]}
            </option>
          ))}
        </select>

        {preset === 'custom' && (
          <input
            type="number"
            min={1}
            max={720}
            aria-label="Custom busy minutes"
            value={customMinutes}
            onChange={(e) => setCustomMinutes(e.target.value)}
            className="w-20 rounded-lg border border-white/12 bg-slate-900 px-2 py-1 text-xs text-white"
          />
        )}

        {preset === 'until_time' && (
          <input
            type="time"
            aria-label="Busy until time"
            value={untilTime}
            onChange={(e) => setUntilTime(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1 text-xs text-white"
          />
        )}

        <select
          aria-label="Quick Busy reason"
          value={busyReason}
          onChange={(e) => setBusyReason(e.target.value as QuickBusyReason | '')}
          className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1 text-xs text-white"
        >
          <option value="">Reason (optional)</option>
          {(Object.keys(BUSY_REASON_LABELS) as QuickBusyReason[]).map((r) => (
            <option key={r} value={r}>
              {BUSY_REASON_LABELS[r]}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={handleActivate}
          className="cursor-pointer rounded-lg bg-amber-400 px-3 py-1 font-mono text-[11px] font-bold uppercase text-slate-950 hover:bg-amber-300"
        >
          Quick Busy
        </button>

        {dashboard.isQuickBusyActive && (
          <button
            type="button"
            onClick={handleCancel}
            className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 font-mono text-[11px] font-bold uppercase text-rose-100 hover:bg-rose-500/25"
          >
            <XCircle className="h-3.5 w-3.5" /> Cancel Override
          </button>
        )}
      </div>
    </section>
  );
};

export const PersonalRoutinePanel: React.FC<PersonalRoutinePanelProps> = ({
  config,
  dashboard,
  onUpdateConfig,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<RoutineCategory>('tuition_coaching');
  const [protectionType, setProtectionType] =
    useState<RoutineProtectionType>('hard_block');
  const [recurrence, setRecurrence] = useState<RoutineRecurrence>('weekdays');
  const [selectedWeekdays, setSelectedWeekdays] = useState<WeekdayIndex[]>([
    1, 2, 3, 4, 5,
  ]);
  const [startTime, setStartTime] = useState('17:30');
  const [endTime, setEndTime] = useState('19:00');
  const [onceDate, setOnceDate] = useState('');

  const [excDate, setExcDate] = useState('');
  const [excType, setExcType] = useState<RoutineExceptionType>('skip_block');
  const [excTargetId, setExcTargetId] = useState('');
  const [excNote, setExcNote] = useState('');

  const commit = (patch: Partial<PersonalRoutineConfig>) => {
    onUpdateConfig({
      ...config,
      ...patch,
      version: (config.version || 1) + 1,
      updatedAt: new Date().toISOString(),
    });
  };

  const toggleWeekday = (day: WeekdayIndex) => {
    setSelectedWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleAddBlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const nextBlock: RoutineBlockConfig = {
      id: `rt_${Date.now().toString(36)}`,
      title: title.trim(),
      category,
      protectionType,
      recurrence,
      weekdays: recurrence === 'weekdays' ? selectedWeekdays : undefined,
      onceDate: recurrence === 'once' ? onceDate || dashboard.dateStr : undefined,
      startTime,
      endTime,
      enabled: true,
    };
    commit({ blocks: [...config.blocks, nextBlock] });
    setTitle('');
  };

  const handleAddException = (e: React.FormEvent) => {
    e.preventDefault();
    if (!excDate) return;
    commit({
      exceptions: [
        ...config.exceptions,
        {
          id: `rtexc_${Date.now().toString(36)}`,
          date: excDate,
          type: excType,
          targetBlockId: excTargetId || undefined,
          note: excNote.trim() || undefined,
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    setExcDate('');
    setExcNote('');
  };

  return (
    <div className="space-y-5">
      <QuickBusyControlBar
        config={config}
        dashboard={dashboard}
        onUpdateConfig={onUpdateConfig}
      />

      {/* Daily Availability Dashboard */}
      <section className="rounded-2xl border border-cyan-400/25 bg-slate-950/75 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-cyan-300" />
            <div>
              <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.18em] text-cyan-100">
                Daily Availability Dashboard ({dashboard.dateStr})
              </h2>
              <p className="text-xs text-slate-400">
                Unified protected blocks across Sleep, Personal Routine, Tuition, and College Schedule.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => commit({ enabled: !config.enabled })}
            className={`cursor-pointer rounded-xl px-3.5 py-2 font-mono text-xs font-bold uppercase ${
              config.enabled
                ? 'bg-cyan-500 text-slate-950'
                : 'border border-white/15 bg-slate-900 text-slate-300'
            }`}
          >
            {config.enabled ? 'Routine Protection: Active' : 'Routine Protection: Off'}
          </button>
        </div>

        {/* Status Banner */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            dashboard.isSleepActive
              ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-100'
              : dashboard.canAssignNewMission
                ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100'
                : 'border-amber-400/40 bg-amber-500/10 text-amber-100'
          }`}
        >
          <span className="flex items-center gap-2">
            {dashboard.isSleepActive ? (
              <Moon className="h-4 w-4 text-indigo-300" />
            ) : (
              <CalendarClock className="h-4 w-4 text-cyan-300" />
            )}
            <span>{dashboard.reason}</span>
          </span>
          <span className="font-mono text-[11px] font-bold">
            Next available: {dashboard.nextAvailableAtLabel ?? 'Tomorrow'}
          </span>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl border border-white/8 bg-slate-900/70 px-3 py-2">
            <div className="font-mono text-[9px] uppercase text-slate-400">Protected Blocks</div>
            <div className="font-mono text-lg font-bold text-white">
              {dashboard.protectedBlocks.length}
            </div>
          </div>
          <div className="rounded-xl border border-white/8 bg-slate-900/70 px-3 py-2">
            <div className="font-mono text-[9px] uppercase text-slate-400">Available Windows</div>
            <div className="font-mono text-lg font-bold text-emerald-300">
              {dashboard.availableWindows.length}
            </div>
          </div>
          <div className="rounded-xl border border-white/8 bg-slate-900/70 px-3 py-2">
            <div className="font-mono text-[9px] uppercase text-slate-400">Total Available</div>
            <div className="font-mono text-lg font-bold text-cyan-300">
              {dashboard.totalAvailableMinutes}m
            </div>
          </div>
          <div className="rounded-xl border border-white/8 bg-slate-900/70 px-3 py-2">
            <div className="font-mono text-[9px] uppercase text-slate-400">Pending vs Available</div>
            <div
              className={`font-mono text-lg font-bold ${
                dashboard.workloadFitsAvailableTime ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {dashboard.pendingWorkloadMinutes}m / {dashboard.totalAvailableMinutes}m
            </div>
          </div>
        </div>

        {/* Schedule Conflicts */}
        {dashboard.conflicts.length > 0 && (
          <div className="space-y-1.5">
            {dashboard.conflicts.map((c) => (
              <div
                key={c.id}
                className="flex items-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-100"
              >
                <AlertTriangle className="h-4 w-4 text-rose-300 shrink-0" />
                <span>{c.reason}</span>
              </div>
            ))}
          </div>
        )}

        {/* Today's Protected Blocks & Available Windows */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3 space-y-2">
            <div className="font-mono text-[10px] font-bold uppercase text-rose-200">
              Today&apos;s Protected Blocks
            </div>
            {dashboard.protectedBlocks.length > 0 ? (
              dashboard.protectedBlocks.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between rounded-lg border border-white/8 bg-slate-950/60 px-2.5 py-1.5 text-xs"
                >
                  <span>
                    <strong className="text-white">{b.title}</strong>{' '}
                    <span className="text-[10px] text-slate-400">
                      ({CATEGORY_LABELS[b.category]} · {b.protectionType.replace('_', ' ')})
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-rose-200">
                    {formatMinuteToTime(b.startMinute)}–{formatMinuteToTime(b.endMinute)}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-400">No protected blocks active today.</p>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3 space-y-2">
            <div className="font-mono text-[10px] font-bold uppercase text-emerald-200">
              Available Mission Windows
            </div>
            {dashboard.availableWindows.length > 0 ? (
              dashboard.availableWindows.map((w, idx) => (
                <div
                  key={`${w.startMinute}-${idx}`}
                  className="flex items-center justify-between rounded-lg border border-emerald-400/20 bg-emerald-500/8 px-2.5 py-1.5 text-xs"
                >
                  <span className="font-mono text-emerald-100">
                    {formatMinuteToTime(w.startMinute)}–{formatMinuteToTime(w.endMinute)}
                  </span>
                  <span className="font-mono text-[11px] text-emerald-300">
                    {w.durationMinutes} min
                  </span>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-400">No remaining available windows today.</p>
            )}
          </div>
        </div>
      </section>

      {/* Personal Routine Builder */}
      <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">
            Personal Routine Builder
          </h3>
          <div className="flex items-center gap-3 text-xs text-slate-300">
            <label className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] text-slate-400">Daily Cap (m)</span>
              <input
                type="number"
                min={30}
                max={720}
                value={config.dailyWorkloadLimitMinutes}
                onChange={(e) =>
                  commit({
                    dailyWorkloadLimitMinutes: Math.max(30, Number(e.target.value) || 240),
                  })
                }
                className="w-20 rounded border border-white/12 bg-slate-900 px-2 py-1 text-xs text-white"
              />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] text-slate-400">Buffer (m)</span>
              <input
                type="number"
                min={0}
                max={60}
                value={config.transitionBufferMinutes}
                onChange={(e) =>
                  commit({
                    transitionBufferMinutes: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-16 rounded border border-white/12 bg-slate-900 px-2 py-1 text-xs text-white"
              />
            </label>
          </div>
        </div>

        <div className="space-y-2">
          {config.blocks.map((blk) => (
            <div
              key={blk.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] text-cyan-200">
                  {blk.startTime}–{blk.endTime}
                </span>
                <span className="font-semibold text-white">{blk.title}</span>
                <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                  {CATEGORY_LABELS[blk.category]}
                </span>
                <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] text-indigo-200">
                  {blk.protectionType.replace('_', ' ')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {blk.protectionType === 'protected_flexible' && (
                  <button
                    type="button"
                    onClick={() =>
                      commit({
                        blocks: config.blocks.map((b) =>
                          b.id === blk.id
                            ? { ...b, userApprovedException: !b.userApprovedException }
                            : b
                        ),
                      })
                    }
                    className={`cursor-pointer rounded-lg px-2 py-1 font-mono text-[10px] font-bold ${
                      blk.userApprovedException
                        ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                        : 'bg-slate-800 text-slate-300 border border-white/10'
                    }`}
                  >
                    {blk.userApprovedException ? 'Exception Approved' : 'Protected'}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Delete ${blk.title}`}
                  onClick={() =>
                    commit({ blocks: config.blocks.filter((b) => b.id !== blk.id) })
                  }
                  className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddBlock} className="space-y-2 border-t border-white/8 pt-3">
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Routine title (e.g. Physics Tuition)"
              className="sm:col-span-2 rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as RoutineCategory)}
              className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            >
              {(Object.keys(CATEGORY_LABELS) as RoutineCategory[]).map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
            <select
              value={protectionType}
              onChange={(e) => setProtectionType(e.target.value as RoutineProtectionType)}
              className="sm:col-span-2 rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            >
              {(Object.keys(PROTECTION_LABELS) as RoutineProtectionType[]).map((p) => (
                <option key={p} value={p}>
                  {PROTECTION_LABELS[p]}
                </option>
              ))}
            </select>
            <select
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value as RoutineRecurrence)}
              className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            >
              <option value="weekdays">Weekdays</option>
              <option value="daily">Daily</option>
              <option value="once">One-Time</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            />
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            />
            {recurrence === 'once' && (
              <input
                type="date"
                value={onceDate}
                onChange={(e) => setOnceDate(e.target.value)}
                className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
              />
            )}
            {recurrence === 'weekdays' && (
              <div className="flex flex-wrap gap-1">
                {WEEKDAYS.map((d) => (
                  <button
                    key={d.idx}
                    type="button"
                    onClick={() => toggleWeekday(d.idx)}
                    className={`cursor-pointer rounded px-2 py-1 font-mono text-[10px] font-bold ${
                      selectedWeekdays.includes(d.idx)
                        ? 'bg-cyan-500 text-slate-950'
                        : 'border border-white/10 bg-slate-900 text-slate-400'
                    }`}
                  >
                    {d.short}
                  </button>
                ))}
              </div>
            )}
            <button
              type="submit"
              className="ml-auto cursor-pointer inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-950 hover:bg-cyan-400"
            >
              <Plus className="h-3.5 w-3.5" /> Add Routine Block
            </button>
          </div>
        </form>
      </section>

      {/* One-Day Exceptions */}
      <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
        <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">
          One-Day Routine Exceptions (Preserves Recurring Schedule)
        </h3>
        <form onSubmit={handleAddException} className="flex flex-wrap gap-2">
          <input
            type="date"
            value={excDate}
            onChange={(e) => setExcDate(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          />
          <select
            value={excType}
            onChange={(e) => setExcType(e.target.value as RoutineExceptionType)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          >
            <option value="skip_block">Skip Block for Day</option>
            <option value="allow_flexible_block">Allow Flexible Block Today</option>
            <option value="holiday_mode">Holiday Mode</option>
          </select>
          <select
            value={excTargetId}
            onChange={(e) => setExcTargetId(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          >
            <option value="">Select target block</option>
            {config.blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={excNote}
            onChange={(e) => setExcNote(e.target.value)}
            placeholder="Note (optional)"
            className="flex-1 rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
          />
          <button
            type="submit"
            className="cursor-pointer rounded-lg bg-amber-400 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-950"
          >
            Add Exception
          </button>
        </form>
      </section>
    </div>
  );
};

export default PersonalRoutinePanel;
