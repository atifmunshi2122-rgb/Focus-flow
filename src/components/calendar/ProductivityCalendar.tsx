import React, { useState, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { clientDataCache } from '../../lib/dataCache.ts';
import {
  Task,
  Bill,
  FocusSession,
  IncomeTransaction,
  ExpenseTransaction,
  Habit,
  TimeBlock,
} from '../../types/index.ts';
import {
  DEFAULT_TIMEZONE,
  getTodayDateString,
  getDaysInMonth,
  getStartOfWeek,
  formatDateInTimezone,
} from '../../lib/dateTime.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { ThemeButton, ThemeBadge } from '../ui/ThemePrimitives.tsx';
import { useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { getSpringTransition, MOTION_DURATION } from '../../theme/motionTokens.ts';
import { GoogleCalendarSyncPanel } from './GoogleCalendarSyncPanel.tsx';
import { googleCalendarClient } from '../../lib/googleCalendarService.ts';
import type { GoogleCalendarEntry } from '../../types/calendar.ts';
import {
  autoScheduleTasksIntoFreeSlots,
  buildIcsCalendarContent,
  downloadIcsFile,
} from '../../lib/calendarExport.ts';
import { BusyTimeManagerModal } from './BusyTimeManagerModal.tsx';
import {
  analyzeScheduleFeasibility,
  detectTaskConflictsWithBusySchedule,
  loadPersonalRoutineConfig,
  resolvePersonalRoutineForDate,
  savePersonalRoutineConfig,
  type PersonalRoutineConfig,
  type ResolvedRoutineInterval,
  type RoutineBlockConfig,
} from '../../features/dailyMissionEngine/engine/personalRoutineEngine.ts';
import {
  formatMinuteToTime,
  loadCollegeScheduleConfig,
  parseTimeToMinute,
  type CollegeScheduleConfig,
} from '../../features/dailyMissionEngine/engine/collegeScheduleEngine.ts';
import { computeFreeTimeWindows } from '../../features/dailyMissionEngine/engine/calendarMissionAllocator.ts';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  CheckCircle2,
  Circle,
  X,
  CreditCard,
  CheckSquare,
  Plus,
  Receipt,
  Flame,
  Layers,
  Target,
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  Check,
  AlertTriangle,
  RotateCcw,
  FileSpreadsheet,
} from 'lucide-react';
import { UniversalSheetImportModal } from '../common/UniversalSheetImportModal.tsx';
import { type QuickActionType } from '../common/QuickActionModal.tsx';

export interface ProductivityCalendarProps {
  onOpenQuickAction?: (
    initialType?: QuickActionType | string,
    initialDate?: string,
    context?: 'global' | 'finance' | 'calendar'
  ) => void;
}

interface DaySummary {
  date: string; // YYYY-MM-DD
  dayNumber: number;
  isToday: boolean;
  isCurrentMonth: boolean;
  tasks: Task[];
  bills: Bill[];
  sessions: FocusSession[];
  incomes: IncomeTransaction[];
  expenses: ExpenseTransaction[];
  habits: Habit[];
  focusMinutes: number;
  incomePaise: number;
  expensePaise: number;
}

export const ProductivityCalendar: React.FC<ProductivityCalendarProps> = ({ onOpenQuickAction }) => {
  const { user, currency, settings, refreshKey, triggerRefresh, showToast } = useApp();
  const uid = user?.id || 'guest';
  const { intensity, isDisabled } = useMotionPreferences();
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(tz), [tz]);

  // Current viewed month and week navigation state
  const [viewYearMonth, setViewYearMonth] = useState(() => {
    const y = parseInt(todayStr.slice(0, 4), 10);
    const m = parseInt(todayStr.slice(5, 7), 10);
    return { year: y, month: m };
  });
  const currentYear = viewYearMonth.year;
  const currentMonth = viewYearMonth.month;

  const [activeWeekStart, setActiveWeekStart] = useState(() => getStartOfWeek(todayStr, tz));
  const [activeDayStr, setActiveDayStr] = useState<string>(todayStr);
  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day'>('month');
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);

  // Data state
  const cachedTasks = clientDataCache.getTasks();
  const cachedBills = clientDataCache.getBills();
  const cachedSessions = clientDataCache.getFocusSessions();
  const cachedIncomes = clientDataCache.getIncomes();
  const cachedExpenses = clientDataCache.getExpenses();
  const cachedHabits = clientDataCache.getHabits();
  const hasCachedCalendar = Boolean(
    cachedTasks || cachedBills || cachedSessions || cachedIncomes || cachedExpenses || cachedHabits
  );

  const [tasks, setTasks] = useState<Task[]>(() => (cachedTasks ? cachedTasks.filter((item) => !item.deletedAt) : []));
  const [bills, setBills] = useState<Bill[]>(() => (cachedBills ? cachedBills.filter((item) => !item.deletedAt) : []));
  const [sessions, setSessions] = useState<FocusSession[]>(() => cachedSessions || []);
  const [incomes, setIncomes] = useState<IncomeTransaction[]>(() => (cachedIncomes ? cachedIncomes.filter((item) => !item.deletedAt) : []));
  const [expenses, setExpenses] = useState<ExpenseTransaction[]>(() => (cachedExpenses ? cachedExpenses.filter((item) => !item.deletedAt) : []));
  const [habits, setHabits] = useState<Habit[]>(() => (cachedHabits ? cachedHabits.filter((item) => !item.deletedAt) : []));
  const [loading, setLoading] = useState(!hasCachedCalendar);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isStale, setIsStale] = useState<boolean>(false);
  const [googleEvents, setGoogleEvents] = useState<GoogleCalendarEntry[]>([]);
  const [showGoogleEvents, setShowGoogleEvents] = useState<boolean>(true);
  const [autoScheduling, setAutoScheduling] = useState<boolean>(false);
  const [sheetImportOpen, setSheetImportOpen] = useState<boolean>(false);
  const [timeBlocks, setTimeBlocks] = useState<TimeBlock[]>([]);
  const [routineConfig, setRoutineConfig] = useState<PersonalRoutineConfig>(() =>
    loadPersonalRoutineConfig(uid, tz)
  );
  const [collegeConfig, setCollegeConfig] = useState<CollegeScheduleConfig>(() =>
    loadCollegeScheduleConfig(uid)
  );
  const [busyModalOpen, setBusyModalOpen] = useState<boolean>(false);
  const [busyModalTab, setBusyModalTab] = useState<'schedule' | 'preferences'>('schedule');
  const [editingBusyBlock, setEditingBusyBlock] = useState<RoutineBlockConfig | null>(null);
  const [busyModalDateStr, setBusyModalDateStr] = useState<string>(todayStr);
  const [feasibilityWarning, setFeasibilityWarning] = useState<string | null>(null);

  useEffect(() => {
    setRoutineConfig(loadPersonalRoutineConfig(uid, tz));
    setCollegeConfig(loadCollegeScheduleConfig(uid));
  }, [uid, tz]);

  const handleSaveRoutineConfig = (next: PersonalRoutineConfig) => {
    const saved = savePersonalRoutineConfig(uid, next);
    setRoutineConfig(saved);
    showToast('Availability & busy time schedule updated.', 'success');
  };

  const openAddBusyModal = (dateStr: string = todayStr, tab: 'schedule' | 'preferences' = 'schedule') => {
    setEditingBusyBlock(null);
    setBusyModalDateStr(dateStr);
    setBusyModalTab(tab);
    setBusyModalOpen(true);
  };

  const openEditBusyBlock = (interval: ResolvedRoutineInterval, dateStr: string) => {
    if (interval.source !== 'personal_routine') {
      showToast(`"${interval.title}" comes from your College Schedule.`, 'info');
      return;
    }
    const raw = routineConfig.blocks.find((b) => b.id === interval.sourceBlockId) || null;
    if (!raw) return;
    setEditingBusyBlock(raw);
    setBusyModalDateStr(dateStr);
    setBusyModalTab('schedule');
    setBusyModalOpen(true);
  };

  const getBusyIntervalsForDate = (dateStr: string): ResolvedRoutineInterval[] => {
    const noon = new Date(`${dateStr}T12:00:00Z`);
    const resolved = resolvePersonalRoutineForDate(routineConfig, collegeConfig, noon, uid);
    return resolved.intervals.filter((i) => !i.allowsMissionsNow);
  };

  const handleAutoFillToday = async () => {
    setAutoScheduling(true);
    setFeasibilityWarning(null);
    try {
      const targetDate = viewMode === 'day' ? activeDayStr : todayStr;
      const existingBlocks = await api.getTimeBlocks(targetDate).catch(() => []);
      const safeBlocks = Array.isArray(existingBlocks) ? existingBlocks : [];
      const busyIntervals = getBusyIntervalsForDate(targetDate);
      const workStartMinute = parseTimeToMinute(
        routineConfig.preferredStudyStartTime || routineConfig.wakeTime || '07:00',
        7 * 60
      );
      const workEndMinute = parseTimeToMinute(
        routineConfig.preferredStudyEndTime || routineConfig.sleepTime || '22:00',
        22 * 60
      );
      const bufferMinutes =
        routineConfig.minBreakBetweenDemandingMinutes ?? routineConfig.transitionBufferMinutes ?? 10;
      const dailyCap = routineConfig.dailyWorkloadLimitMinutes || undefined;

      const freeWindows = computeFreeTimeWindows({
        intervals: [
          ...busyIntervals.map((b) => ({
            intervalId: b.id,
            startMinute: b.startMinute,
            endMinute: b.endMinute,
            kind: 'hard_block' as const,
          })),
          ...safeBlocks
            .filter((tb) => !tb.deletedAt)
            .map((tb) => ({
              intervalId: tb.id,
              startMinute: tb.startMinute,
              endMinute: tb.endMinute,
              kind: 'hard_block' as const,
            })),
        ],
        workStartMinute,
        workEndMinute: workEndMinute > workStartMinute ? workEndMinute : 1320,
      });
      const availableMinutes = freeWindows.reduce((sum, w) => sum + w.durationMinutes, 0);
      const pendingTasks = tasks.filter(
        (t) => !t.deletedAt && t.status !== 'completed' && !safeBlocks.some((b) => !b.deletedAt && b.taskId === t.id)
      );
      const requiredMinutes = pendingTasks.reduce(
        (sum, t) => sum + Math.max(25, Math.min(120, (t.estimatedPomodoros || 1) * 25)),
        0
      );
      const feasibility = analyzeScheduleFeasibility({
        requiredMinutes,
        availableMinutes,
        dailyCapMinutes: dailyCap,
      });

      const slots = autoScheduleTasksIntoFreeSlots({
        date: targetDate,
        tasks,
        existingBlocks: safeBlocks,
        busyIntervals: busyIntervals.map((b) => ({
          id: b.id,
          title: b.title,
          startMinute: b.startMinute,
          endMinute: b.endMinute,
        })),
        workStartMinute,
        workEndMinute: workEndMinute > workStartMinute ? workEndMinute : 1320,
        bufferMinutes,
        dailyMaxProductiveMinutes: dailyCap,
      });

      if (!feasibility.feasible) {
        setFeasibilityWarning(
          `${feasibility.explanation} Try extending your deadline, raising your daily cap, or adjusting preferred hours.`
        );
      }

      if (slots.length === 0) {
        showToast(
          feasibility.feasible
            ? 'No free slots or unscheduled tasks available for this day.'
            : feasibility.explanation,
          feasibility.feasible ? 'info' : 'error'
        );
        return;
      }
      await Promise.all(
        slots.map((slot) =>
          api.createTimeBlock({
            date: slot.date,
            title: slot.task.title,
            category: slot.task.category === 'Study' ? 'study' : 'deep_work',
            startMinute: slot.startMinute,
            endMinute: slot.endMinute,
            taskId: slot.task.id,
            notes: '[Auto]',
          })
        )
      );
      showToast(`Auto-scheduled ${slots.length} priority task(s) into free slots around busy time!`, 'success');
      triggerRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to auto-schedule tasks', 'error');
    } finally {
      setAutoScheduling(false);
    }
  };

  const handleExportIcs = async () => {
    try {
      const blocks = await api.getTimeBlocks().catch(() => []);
      const ics = buildIcsCalendarContent({
        tasks,
        bills,
        timeBlocks: Array.isArray(blocks) ? blocks : [],
      });
      downloadIcsFile(`focusflow-schedule-${todayStr}.ics`, ics);
      showToast('Exported schedule as .ics (ready for Apple/Google Calendar)', 'success');
    } catch {
      showToast('Failed to export .ics calendar', 'error');
    }
  };

  const fetchCalendarData = () => {
    if (!hasCachedCalendar && tasks.length === 0) {
      setLoading(true);
    }
    setLoadError(null);

    Promise.all([
      api.getTasks(),
      api.getBills(),
      api.getFocusSessions(),
      api.getIncomes(),
      api.getExpenses(),
      api.getHabits().catch(() => []),
      api.getStudyExams().catch(() => []),
      api.getStudyRevisions().catch(() => []),
      api.getSubscriptions().catch(() => []),
      api.getTimeBlocks().catch(() => []),
    ])
      .then(([t, b, s, inc, exp, h, studyExams, studyRevs, subs, tb]) => {
        setTimeBlocks(Array.isArray(tb) ? tb.filter((item) => !item.deletedAt) : []);
        setRoutineConfig(loadPersonalRoutineConfig(uid, tz));
        setCollegeConfig(loadCollegeScheduleConfig(uid));
        const examCalendarTasks: Task[] = (Array.isArray(studyExams) ? studyExams : [])
          .filter((ex) => ex.examDate)
          .map((ex) => ({
            id: `cal_exam_${ex.id}`,
            userId: ex.userId,
            title: `📝 Exam: ${ex.title}`,
            description: '',
            category: 'Study',
            priority: 'high',
            status: 'todo',
            estimatedPomodoros: 1,
            completedPomodoros: 0,
            dueDate: ex.examDate.slice(0, 10),
            createdAt: ex.createdAt,
            updatedAt: ex.updatedAt,
          }));
        const revCalendarTasks: Task[] = (Array.isArray(studyRevs) ? studyRevs : [])
          .filter((rv) => (rv as any).nextRevisionDate || (rv as any).scheduledDate)
          .map((rv) => {
            const revDate = String((rv as any).nextRevisionDate || (rv as any).scheduledDate).slice(0, 10);
            return {
              id: `cal_rev_${rv.id}`,
              userId: rv.userId,
              title: `🔁 Revision: ${(rv as any).topicName || (rv as any).title || 'Study Revision'}`,
              description: '',
              category: 'Study',
              priority: 'medium',
              status: (rv as any).status === 'completed' ? 'completed' : 'todo',
              estimatedPomodoros: 1,
              completedPomodoros: 0,
              dueDate: revDate,
              createdAt: rv.createdAt,
              updatedAt: rv.updatedAt,
            };
          });
        const subRenewalBills: Bill[] = (Array.isArray(subs) ? subs : [])
          .filter((sub) => sub.status === 'active' && sub.nextRenewalDate)
          .map((sub) => ({
            id: `cal_sub_${sub.id}`,
            userId: sub.userId,
            recurringExpenseId: null,
            name: `💳 Renewal: ${sub.name}`,
            amountPaise: sub.amountPaise,
            categoryId: sub.categoryId || 'subscriptions',
            categoryName: sub.categoryName || 'Subscriptions',
            dueDate: sub.nextRenewalDate.slice(0, 10),
            periodKey: sub.nextRenewalDate.slice(0, 7),
            status: 'UNPAID',
            paymentDate: null,
            notes: `Subscription (${sub.billingCycle})`,
            createdAt: sub.createdAt,
            updatedAt: sub.updatedAt,
          }));
        setTasks([...t.filter((item) => !item.deletedAt), ...examCalendarTasks, ...revCalendarTasks]);
        clientDataCache.setTasks(t);
        setBills([...b.filter((item) => !item.deletedAt), ...subRenewalBills]);
        clientDataCache.setBills(b);
        setSessions(s);
        clientDataCache.setFocusSessions(s);
        setIncomes(inc.filter((item) => !item.deletedAt));
        clientDataCache.setIncomes(inc);
        setExpenses(exp.filter((item) => !item.deletedAt));
        clientDataCache.setExpenses(exp);
        setHabits(h.filter((item) => !item.deletedAt));
        clientDataCache.setHabits(h);
        setIsStale(false);
        googleCalendarClient.getEvents().then(setGoogleEvents).catch(() => []);
      })
      .catch((err) => {
        console.error('Failed to load calendar events:', err);
        if (hasCachedCalendar || tasks.length > 0 || bills.length > 0) {
          setIsStale(true);
        } else {
          setLoadError('Failed to load calendar events. Please check your network connection.');
        }
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchCalendarData();
  }, [refreshKey]);

  // Calendar month grid calculation (deterministic, leap-year safe)
  const monthDays = useMemo(() => {
    const daysInMonth = getDaysInMonth(currentYear, currentMonth);
    const firstDayDate = `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`;
    // Day of week: 0 = Sunday, 1 = Monday ... 6 = Saturday
    // Convert to Monday = 0, ... Sunday = 6 for standard ISO work week
    const firstDayOfWeek = (new Date(`${firstDayDate}T12:00:00Z`).getUTCDay() + 6) % 7;

    const days: DaySummary[] = [];

    // Previous month padding
    const prevMonth = currentMonth === 1 ? 12 : currentMonth - 1;
    const prevYear = currentMonth === 1 ? currentYear - 1 : currentYear;
    const prevMonthDays = getDaysInMonth(prevYear, prevMonth);

    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const dayNum = prevMonthDays - i;
      const dateStr = `${prevYear}-${String(prevMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      days.push(buildDaySummary(dateStr, dayNum, false, todayStr, tz, tasks, bills, sessions, incomes, expenses, habits));
    }

    // Current month days
    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const dateStr = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      days.push(buildDaySummary(dateStr, dayNum, true, todayStr, tz, tasks, bills, sessions, incomes, expenses, habits));
    }

    // Next month padding to fill out 35 or 42 cells (exact grid)
    const totalSlots = days.length <= 35 ? 35 : 42;
    const nextMonth = currentMonth === 12 ? 1 : currentMonth + 1;
    const nextYear = currentMonth === 12 ? currentYear + 1 : currentYear;
    let nextDayNum = 1;

    while (days.length < totalSlots) {
      const dateStr = `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(nextDayNum).padStart(2, '0')}`;
      days.push(buildDaySummary(dateStr, nextDayNum, false, todayStr, tz, tasks, bills, sessions, incomes, expenses, habits));
      nextDayNum++;
    }

    return days;
  }, [currentYear, currentMonth, todayStr, tz, tasks, bills, sessions, incomes, expenses, habits]);

  // Week view slice based on activeWeekStart
  const weekDays = useMemo(() => {
    const days: DaySummary[] = [];
    const baseDate = new Date(`${activeWeekStart}T12:00:00Z`);

    for (let i = 0; i < 7; i++) {
      const d = new Date(baseDate);
      d.setUTCDate(baseDate.getUTCDate() + i);
      const dateStr = formatDateInTimezone(d, tz);
      const dayNum = d.getUTCDate();
      const isCurrentMonth = d.getUTCMonth() + 1 === currentMonth;
      days.push(buildDaySummary(dateStr, dayNum, isCurrentMonth, todayStr, tz, tasks, bills, sessions, incomes, expenses, habits));
    }
    return days;
  }, [activeWeekStart, currentMonth, todayStr, tz, tasks, bills, sessions, incomes, expenses, habits]);

  const displayedDays = viewMode === 'month' ? monthDays : weekDays;

  const selectedDayGoogleEvents = useMemo(() => {
    if (!selectedDateStr || !showGoogleEvents) return [];
    return googleEvents.filter((ge) => (ge.start.date || ge.start.dateTime?.slice(0, 10)) === selectedDateStr);
  }, [selectedDateStr, showGoogleEvents, googleEvents]);

  // Selected day derived dynamically from live state so additions and edits update immediately
  const selectedDay = useMemo(() => {
    if (!selectedDateStr) return null;
    const inMonth = monthDays.find((d) => d.date === selectedDateStr);
    if (inMonth) return inMonth;
    const inWeek = weekDays.find((d) => d.date === selectedDateStr);
    if (inWeek) return inWeek;
    const dayNum = parseInt(selectedDateStr.slice(8, 10), 10) || 1;
    return buildDaySummary(
      selectedDateStr,
      dayNum,
      true,
      todayStr,
      tz,
      tasks,
      bills,
      sessions,
      incomes,
      expenses,
      habits
    );
  }, [selectedDateStr, monthDays, weekDays, todayStr, tz, tasks, bills, sessions, incomes, expenses, habits]);

  // Active day conflicts for warning banner
  const activeCheckDate = viewMode === 'day' ? activeDayStr : todayStr;
  const activeConflicts = useMemo(
    () =>
      detectTaskConflictsWithBusySchedule({
        dateStr: activeCheckDate,
        timeBlocks,
        routineConfig,
        collegeConfig,
        uid,
      }),
    [activeCheckDate, timeBlocks, routineConfig, collegeConfig, uid]
  );

  // Month & Week & Day navigation handlers (atomic, prevents desync)
  const handlePrev = () => {
    if (viewMode === 'day') {
      const d = new Date(`${activeDayStr}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      const nextStr = d.toISOString().slice(0, 10);
      setActiveDayStr(nextStr);
      setViewYearMonth({
        year: parseInt(nextStr.slice(0, 4), 10),
        month: parseInt(nextStr.slice(5, 7), 10),
      });
      setActiveWeekStart(getStartOfWeek(nextStr, tz));
    } else if (viewMode === 'week') {
      const d = new Date(`${activeWeekStart}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 7);
      const newWeekStart = formatDateInTimezone(d, tz);
      setActiveWeekStart(newWeekStart);

      // Keep month in sync with the new week's midpoint
      const mid = new Date(`${newWeekStart}T12:00:00Z`);
      mid.setUTCDate(mid.getUTCDate() + 3);
      setViewYearMonth({ year: mid.getUTCFullYear(), month: mid.getUTCMonth() + 1 });
    } else {
      setViewYearMonth(({ year, month }) => {
        if (month === 1) {
          return { year: year - 1, month: 12 };
        }
        return { year, month: month - 1 };
      });
    }
  };

  const handleNext = () => {
    if (viewMode === 'day') {
      const d = new Date(`${activeDayStr}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      const nextStr = d.toISOString().slice(0, 10);
      setActiveDayStr(nextStr);
      setViewYearMonth({
        year: parseInt(nextStr.slice(0, 4), 10),
        month: parseInt(nextStr.slice(5, 7), 10),
      });
      setActiveWeekStart(getStartOfWeek(nextStr, tz));
    } else if (viewMode === 'week') {
      const d = new Date(`${activeWeekStart}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 7);
      const newWeekStart = formatDateInTimezone(d, tz);
      setActiveWeekStart(newWeekStart);

      // Keep month in sync with the new week's midpoint
      const mid = new Date(`${newWeekStart}T12:00:00Z`);
      mid.setUTCDate(mid.getUTCDate() + 3);
      setViewYearMonth({ year: mid.getUTCFullYear(), month: mid.getUTCMonth() + 1 });
    } else {
      setViewYearMonth(({ year, month }) => {
        if (month === 12) {
          return { year: year + 1, month: 1 };
        }
        return { year, month: month + 1 };
      });
    }
  };

  const handleToday = () => {
    const y = parseInt(todayStr.slice(0, 4), 10);
    const m = parseInt(todayStr.slice(5, 7), 10);
    setViewYearMonth({ year: y, month: m });
    setActiveWeekStart(getStartOfWeek(todayStr, tz));
    setActiveDayStr(todayStr);
  };

  const handleToggleTaskStatus = async (task: Task) => {
    const nextStatus: 'todo' | 'completed' = task.status === 'completed' ? 'todo' : 'completed';
    // Optimistic local state update
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? {
              ...t,
              status: nextStatus,
              completedAt: nextStatus === 'completed' ? new Date().toISOString() : null,
            }
          : t
      )
    );
    try {
      await api.updateTask(task.id, {
        status: nextStatus,
        completedAt: nextStatus === 'completed' ? new Date().toISOString() : null,
      });
      triggerRefresh();
    } catch {
      showToast('Failed to update task', 'error');
      // Revert if error
      setTasks((prev) => prev.map((t) => (t.id === task.id ? task : t)));
    }
  };

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  // Week range label (e.g. "Nov 9 – 15, 2026" or "Nov 30 – Dec 6, 2026")
  const weekRangeLabel = useMemo(() => {
    if (weekDays.length < 7) return '';
    const first = weekDays[0];
    const last = weekDays[6];
    const d1 = new Date(`${first.date}T12:00:00Z`);
    const d2 = new Date(`${last.date}T12:00:00Z`);
    const m1 = monthNames[d1.getUTCMonth()].slice(0, 3);
    const m2 = monthNames[d2.getUTCMonth()].slice(0, 3);
    if (m1 === m2) {
      return `${m1} ${d1.getUTCDate()} – ${d2.getUTCDate()}, ${d2.getUTCFullYear()}`;
    }
    return `${m1} ${d1.getUTCDate()} – ${m2} ${d2.getUTCDate()}, ${d2.getUTCFullYear()}`;
  }, [weekDays]);

  const activeDayLabel = useMemo(() => {
    const d = new Date(`${activeDayStr}T12:00:00Z`);
    return d.toLocaleDateString('en-US', {
      timeZone: 'UTC',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }, [activeDayStr]);

  const activeDayBusyBlocks = useMemo(
    () => getBusyIntervalsForDate(activeDayStr),
    [activeDayStr, routineConfig, collegeConfig, uid]
  );

  const activeDayFreeWindows = useMemo(() => {
    const start = parseTimeToMinute(
      routineConfig.preferredStudyStartTime || routineConfig.wakeTime || '07:00',
      7 * 60
    );
    const end = parseTimeToMinute(
      routineConfig.preferredStudyEndTime || routineConfig.sleepTime || '22:00',
      22 * 60
    );
    const dayBlocks = timeBlocks.filter((tb) => !tb.deletedAt && tb.date === activeDayStr);
    return computeFreeTimeWindows({
      intervals: [
        ...activeDayBusyBlocks.map((b) => ({
          intervalId: b.id,
          startMinute: b.startMinute,
          endMinute: b.endMinute,
          kind: 'hard_block' as const,
        })),
        ...dayBlocks.map((tb) => ({
          intervalId: tb.id,
          startMinute: tb.startMinute,
          endMinute: tb.endMinute,
          kind: 'hard_block' as const,
        })),
      ],
      workStartMinute: start,
      workEndMinute: end > start ? end : 1320,
    });
  }, [activeDayStr, activeDayBusyBlocks, timeBlocks, routineConfig]);

  const activeDayTimeBlocks = useMemo(
    () =>
      timeBlocks
        .filter((tb) => !tb.deletedAt && tb.date === activeDayStr)
        .sort((a, b) => a.startMinute - b.startMinute),
    [timeBlocks, activeDayStr]
  );

  const activeDayTasks = useMemo(
    () => tasks.filter((t) => !t.deletedAt && (t.dueDate?.slice(0, 10) === activeDayStr || (activeDayStr === todayStr && t.dueDate && t.dueDate.slice(0, 10) < todayStr && t.status !== 'completed'))),
    [tasks, activeDayStr, todayStr]
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Google Calendar Two-Way Sync Header Panel */}
      <GoogleCalendarSyncPanel
        onSyncComplete={fetchCalendarData}
        showEventsToggle={true}
        showEvents={showGoogleEvents}
        onToggleShowEvents={setShowGoogleEvents}
      />

      {/* Top Controls Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 flex items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--ff-accent-soft)', color: 'var(--ff-accent-text)' }}
          >
            <CalendarIcon className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--ff-text-primary)]">
              Productivity Calendar
            </h1>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Unified schedule of busy times, tasks, bills, focus cycles, and cashflows
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ThemeButton
            variant="primary"
            size="sm"
            onClick={() => openAddBusyModal(viewMode === 'day' ? activeDayStr : todayStr, 'schedule')}
            title="Define College, Coaching, Sleep, Commute or personal busy blocks"
          >
            <Clock className="w-3.5 h-3.5 mr-1" />
            <span>Add Busy Time</span>
          </ThemeButton>
          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={() => void handleAutoFillToday()}
            disabled={autoScheduling}
            title="Auto-schedule uncompleted tasks into free time slots around busy blocks"
          >
            <Layers className="w-3.5 h-3.5 mr-1" />
            <span>{autoScheduling ? 'Scheduling...' : 'Auto-Fill Today'}</span>
          </ThemeButton>
          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={() => setSheetImportOpen(true)}
            title="Import class routine or schedule from Google Sheet / CSV"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 mr-1 text-emerald-500" />
            <span>Import Sheet</span>
          </ThemeButton>
          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={() => void handleExportIcs()}
            title="Export tasks, bills & time blocks to .ics"
          >
            <CalendarIcon className="w-3.5 h-3.5 mr-1" />
            <span>Export .ics</span>
          </ThemeButton>
          <div className="flex items-center bg-[var(--ff-card-bg)] border ff-divider rounded-lg p-0.5">
            <button
              onClick={() => setViewMode('month')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'month'
                  ? 'bg-[var(--ff-accent)] text-white shadow-xs'
                  : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
              }`}
            >
              Month
            </button>
            <button
              onClick={() => {
                setViewMode('week');
                if (!activeWeekStart) {
                  setActiveWeekStart(getStartOfWeek(todayStr, tz));
                }
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'week'
                  ? 'bg-[var(--ff-accent)] text-white shadow-xs'
                  : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
              }`}
            >
              Week
            </button>
            <button
              onClick={() => setViewMode('day')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'day'
                  ? 'bg-[var(--ff-accent)] text-white shadow-xs'
                  : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
              }`}
            >
              Day
            </button>
          </div>

          <div className="flex items-center gap-1 bg-[var(--ff-card-bg)] border ff-divider rounded-lg p-1">
            <ThemeButton
              variant="ghost"
              size="sm"
              onClick={handlePrev}
              aria-label={viewMode === 'day' ? 'Previous day' : viewMode === 'week' ? 'Previous week' : 'Previous month'}
              className="p-1.5"
            >
              <ChevronLeft className="w-4 h-4" />
            </ThemeButton>
            <span className="text-xs font-bold font-mono px-2 min-w-[140px] text-center text-[var(--ff-text-primary)] select-none">
              {viewMode === 'day'
                ? activeDayLabel
                : viewMode === 'week'
                  ? weekRangeLabel
                  : `${monthNames[currentMonth - 1]} ${currentYear}`}
            </span>
            <ThemeButton
              variant="ghost"
              size="sm"
              onClick={handleNext}
              aria-label={viewMode === 'day' ? 'Next day' : viewMode === 'week' ? 'Next week' : 'Next month'}
              className="p-1.5"
            >
              <ChevronRight className="w-4 h-4" />
            </ThemeButton>
          </div>

          <ThemeButton variant="secondary" size="sm" onClick={handleToday}>
            Today
          </ThemeButton>
        </div>
      </div>

      {/* Busy Time Conflict Warning Banner */}
      {activeConflicts.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="font-semibold">
                {activeConflicts.length} task conflict(s) detected on {activeCheckDate}:
              </span>
              <p className="text-[11px] opacity-90">
                {activeConflicts[0].reason}
                {activeConflicts[0].recommendedSlot
                  ? ` Recommended free slot: ${formatMinuteToTime(activeConflicts[0].recommendedSlot.startMinute)}–${formatMinuteToTime(activeConflicts[0].recommendedSlot.endMinute)}.`
                  : ' No open slot fits today without adjusting busy time or deadline.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openAddBusyModal(activeCheckDate, 'schedule')}
            className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 font-semibold shrink-0 cursor-pointer"
          >
            Manage Busy Time
          </button>
        </div>
      )}

      {/* Feasibility Warning Banner (when auto-fill cannot fit all tasks) */}
      {feasibilityWarning && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{feasibilityWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeasibilityWarning(null)}
            className="p-1 rounded hover:bg-rose-500/20 cursor-pointer"
            aria-label="Dismiss warning"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Stale Cache Notice */}
      {isStale && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-500 text-xs font-medium">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Cached calendar metrics: Displaying previously saved schedule while reconnecting.</span>
          </div>
          <button
            onClick={() => fetchCalendarData()}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 transition-colors text-xs font-semibold shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Refresh</span>
          </button>
        </div>
      )}

      {/* Network Failure State when no cached data exists */}
      {loadError && tasks.length === 0 && bills.length === 0 ? (
        <div className="p-8 text-center my-6 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-card-bg)]">
          <div className="max-w-md mx-auto flex flex-col items-center">
            <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-[var(--ff-text-primary)] mb-1">
              Unable to Load Calendar Events
            </h3>
            <p className="text-sm text-[var(--ff-text-muted)] mb-5">
              {loadError}
            </p>
            <ThemeButton variant="primary" size="sm" onClick={() => fetchCalendarData()}>
              <RotateCcw className="w-4 h-4 mr-2" />
              <span>Retry Connection</span>
            </ThemeButton>
          </div>
        </div>
      ) : viewMode === 'day' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Day Timeline Column */}
          <div className="lg:col-span-2 rounded-2xl border border-[var(--ff-border)] bg-[var(--ff-card-bg)] p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Day Timeline — {activeDayLabel}
                </h2>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  Click any busy block to edit, cancel for this date, pause, or delete.
                </p>
              </div>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => openAddBusyModal(activeDayStr, 'preferences')}
              >
                Preferences
              </ThemeButton>
            </div>

            {/* Busy Blocks */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Busy Blocks ({activeDayBusyBlocks.length})
              </h3>
              {activeDayBusyBlocks.length === 0 ? (
                <p className="text-xs text-[var(--ff-text-muted)] italic">
                  No busy blocks active on this day.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {activeDayBusyBlocks.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => openEditBusyBlock(b, activeDayStr)}
                      className="w-full text-left flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-purple-500/30 bg-purple-500/10 hover:bg-purple-500/20 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-purple-700 dark:text-purple-300 truncate">
                          {b.title}
                        </div>
                        <div className="text-[10px] text-purple-600/80 dark:text-purple-300/80 capitalize">
                          {b.category.replace('_', ' ')} • {b.source === 'college_schedule' ? 'College Schedule' : 'Click to manage'}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono font-bold text-purple-700 dark:text-purple-300 shrink-0">
                        {formatMinuteToTime(b.startMinute)}–{formatMinuteToTime(b.endMinute)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Scheduled TimeBlocks (Manual vs Auto-scheduled) */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[var(--ff-accent-text)]">
                Scheduled Tasks ({activeDayTimeBlocks.length})
              </h3>
              {activeDayTimeBlocks.length === 0 ? (
                <p className="text-xs text-[var(--ff-text-muted)] italic">
                  No time blocks scheduled yet. Use Auto-Fill Today or add a task.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {activeDayTimeBlocks.map((tb) => {
                    const isAuto = (tb.notes || '').includes('[Auto]');
                    const hasConflict = activeConflicts.some((c) => c.timeBlockId === tb.id);
                    return (
                      <div
                        key={tb.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                          hasConflict
                            ? 'border-amber-500/50 bg-amber-500/10'
                            : isAuto
                              ? 'border-sky-500/30 bg-sky-500/10'
                              : 'border-[var(--ff-border)] bg-[var(--ff-surface-card)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className={`text-xs font-semibold truncate ${tb.completed ? 'line-through opacity-70' : 'text-[var(--ff-text-primary)]'}`}>
                              {tb.title}
                            </span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded font-mono uppercase bg-[var(--ff-muted)]/60 text-[var(--ff-text-secondary)]">
                              {isAuto ? 'Auto' : 'Manual'}
                            </span>
                            {hasConflict && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded font-mono uppercase bg-amber-500/20 text-amber-600 dark:text-amber-400">
                                Conflict
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="text-[11px] font-mono text-[var(--ff-text-secondary)] shrink-0">
                          {formatMinuteToTime(tb.startMinute)}–{formatMinuteToTime(tb.endMinute)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Free Windows */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Available Free Windows ({activeDayFreeWindows.length})
              </h3>
              {activeDayFreeWindows.length === 0 ? (
                <p className="text-xs text-[var(--ff-text-muted)] italic">
                  No open windows inside your preferred hours for this day.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {activeDayFreeWindows.map((w, idx) => (
                    <span
                      key={idx}
                      className="text-[11px] font-mono px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    >
                      {formatMinuteToTime(w.startMinute)}–{formatMinuteToTime(w.endMinute)} ({w.durationMinutes}m)
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Summary Sidebar for Day View */}
          <div className="rounded-2xl border border-[var(--ff-border)] bg-[var(--ff-card-bg)] p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-secondary)]">
              Tasks Due / Overdue ({activeDayTasks.length})
            </h3>
            {activeDayTasks.length === 0 ? (
              <p className="text-xs text-[var(--ff-text-muted)] italic">No tasks due on this day.</p>
            ) : (
              <div className="space-y-2">
                {activeDayTasks.map((t) => {
                  const isDone = t.status === 'completed';
                  const isOverdue = !isDone && Boolean(t.dueDate && t.dueDate.slice(0, 10) < todayStr);
                  return (
                    <div
                      key={t.id}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border ${
                        isDone
                          ? 'border-emerald-500/20 bg-emerald-500/5'
                          : isOverdue
                            ? 'border-rose-500/30 bg-rose-500/10'
                            : 'border-[var(--ff-border)] bg-[var(--ff-surface-card)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleTaskStatus(t)}
                        className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                      >
                        {isDone ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-[var(--ff-text-muted)] shrink-0" />
                        )}
                        <span className={`text-xs truncate ${isDone ? 'line-through opacity-70' : 'text-[var(--ff-text-primary)]'}`}>
                          {t.title}
                        </span>
                      </button>
                      {isOverdue && (
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-600 dark:text-rose-400 shrink-0">
                          Overdue
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Weekday Header */}
          <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center text-[11px] sm:text-xs font-semibold text-[var(--ff-text-muted)] uppercase tracking-wider py-1">
            {[
              ['M', 'Mon'],
              ['T', 'Tue'],
              ['W', 'Wed'],
              ['T', 'Thu'],
              ['F', 'Fri'],
              ['S', 'Sat'],
              ['S', 'Sun'],
            ].map(([short, full], i) => (
              <div key={i}>
                <span className="sm:hidden">{short}</span>
                <span className="hidden sm:inline">{full}</span>
              </div>
            ))}
          </div>

          {/* Calendar Grid */}
          <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {displayedDays.map((day) => {
          const netPaise = day.incomePaise - day.expensePaise;
          const dayGoogleEvents = showGoogleEvents
            ? googleEvents.filter((ge) => (ge.start.date || ge.start.dateTime?.slice(0, 10)) === day.date)
            : [];
          const dayBusyBlocks = getBusyIntervalsForDate(day.date).filter((b) => b.category !== 'sleep');

          return (
            <button
              key={day.date}
              onClick={() => setSelectedDateStr(day.date)}
              className={`flex flex-col text-left p-1 sm:p-2.5 ${
                viewMode === 'week' ? 'min-h-[120px] sm:min-h-[220px]' : 'min-h-[68px] sm:min-h-[112px]'
              } rounded-lg sm:rounded-xl border transition-all duration-150 relative group overflow-hidden ${
                day.isToday
                  ? 'border-[var(--ff-accent)] bg-[var(--ff-accent-soft)]/20 shadow-xs ring-1 ring-[var(--ff-accent)]'
                  : day.isCurrentMonth
                  ? 'bg-[var(--ff-card-bg)] border-[var(--ff-border)] hover:border-[var(--ff-accent)] hover:shadow-xs'
                  : 'bg-[var(--ff-card-bg)]/40 border-[var(--ff-border)]/50 opacity-40 hover:opacity-75'
              }`}
            >
              {/* Day Header */}
              <div className="flex items-center justify-between w-full mb-1 sm:mb-1.5">
                <span
                  className={`text-[11px] sm:text-xs font-bold font-mono rounded-md px-1 sm:px-1.5 py-0.5 ${
                    day.isToday
                      ? 'bg-[var(--ff-accent)] text-white'
                      : 'text-[var(--ff-text-primary)]'
                  }`}
                >
                  {day.dayNumber}
                </span>

                <div className="flex items-center gap-1">
                  {day.focusMinutes > 0 && (
                    <span className="hidden sm:flex items-center gap-0.5 text-[10px] font-mono text-[var(--ff-accent-text)] font-semibold">
                      <Clock className="w-2.5 h-2.5" />
                      {day.focusMinutes}m
                    </span>
                  )}
                  {/* Subtle hover plus badge */}
                  <span
                    title={`Click to open ${day.date}`}
                    className="hidden sm:inline opacity-0 group-hover:opacity-100 p-0.5 rounded text-[var(--ff-text-muted)] group-hover:text-[var(--ff-accent-text)] transition-opacity"
                  >
                    <Plus className="w-3 h-3" />
                  </span>
                </div>
              </div>

              {/* Mobile Compact Indicator Dots (< 640px) */}
              <div className="flex sm:hidden flex-wrap items-center gap-1 mt-auto pt-1">
                {dayBusyBlocks.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-purple-500" title={`${dayBusyBlocks.length} busy block(s)`} />
                )}
                {day.bills.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-rose-500" title={`${day.bills.length} bill(s)`} />
                )}
                {day.tasks.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-indigo-400" title={`${day.tasks.length} task(s)`} />
                )}
                {dayGoogleEvents.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-sky-400" title={`${dayGoogleEvents.length} Google event(s)`} />
                )}
                {day.focusMinutes > 0 && (
                  <span className="w-2 h-2 rounded-full bg-emerald-400" title={`${day.focusMinutes}m focus`} />
                )}
                {(day.incomePaise > 0 || day.expensePaise > 0) && (
                  <span
                    className={`w-2 h-2 rounded-full ${netPaise >= 0 ? 'bg-emerald-500' : 'bg-amber-400'}`}
                    title="Cashflow recorded"
                  />
                )}
              </div>

              {/* Desktop Event Indicators (>= 640px) */}
              <div className="hidden sm:flex flex-col gap-1 w-full flex-1 overflow-hidden">
                {/* Busy Blocks (clickable to edit/cancel/pause/delete) */}
                {dayBusyBlocks.slice(0, viewMode === 'week' ? 3 : 1).map((bb) => (
                  <div
                    key={bb.id}
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditBusyBlock(bb, day.date);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.stopPropagation();
                        openEditBusyBlock(bb, day.date);
                      }
                    }}
                    title={`${bb.title} (${formatMinuteToTime(bb.startMinute)}–${formatMinuteToTime(bb.endMinute)}) — Click to manage`}
                    className="flex items-center justify-between gap-1 text-[10px] px-1.5 py-0.5 rounded truncate bg-purple-500/12 text-purple-700 dark:text-purple-300 font-medium hover:bg-purple-500/25 transition-colors"
                  >
                    <span className="truncate">{bb.title}</span>
                    <span className="font-mono text-[9px] opacity-80 shrink-0">
                      {formatMinuteToTime(bb.startMinute)}
                    </span>
                  </div>
                ))}

                {/* Bills Due */}
                {day.bills.slice(0, viewMode === 'week' ? 3 : 2).map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between text-[10px] px-1.5 py-0.5 rounded truncate font-medium"
                    style={{
                      backgroundColor: b.status === 'PAID' ? 'var(--ff-success-soft)' : 'var(--ff-danger-soft)',
                      color: b.status === 'PAID' ? 'var(--ff-success)' : 'var(--ff-danger)',
                    }}
                  >
                    <span className="truncate">{b.name}</span>
                    <span className="font-mono font-bold shrink-0 ml-1">
                      {formatCurrency(b.amountPaise, currency)}
                    </span>
                  </div>
                ))}
                {day.bills.length > (viewMode === 'week' ? 3 : 2) && (
                  <span className="text-[9px] text-[var(--ff-text-muted)] font-mono pl-1">
                    +{day.bills.length - (viewMode === 'week' ? 3 : 2)} more bills
                  </span>
                )}

                {/* Tasks Due */}
                {day.tasks.slice(0, viewMode === 'week' ? 3 : 2).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded truncate bg-[var(--ff-muted)]/60 text-[var(--ff-text-secondary)] font-medium"
                  >
                    <CheckCircle2
                      className={`w-2.5 h-2.5 shrink-0 ${
                        t.status === 'completed' ? 'text-[var(--ff-success)]' : 'text-[var(--ff-text-muted)]'
                      }`}
                    />
                    <span className={`truncate ${t.status === 'completed' ? 'line-through opacity-70' : ''}`}>
                      {t.title}
                    </span>
                  </div>
                ))}
                {day.tasks.length > (viewMode === 'week' ? 3 : 2) && (
                  <span className="text-[9px] text-[var(--ff-text-muted)] font-mono pl-1">
                    +{day.tasks.length - (viewMode === 'week' ? 3 : 2)} more tasks
                  </span>
                )}

                {/* Google Calendar Events */}
                {showGoogleEvents &&
                  dayGoogleEvents.slice(0, viewMode === 'week' ? 3 : 2).map((ge) => (
                    <div
                      key={ge.id}
                      className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded truncate bg-blue-500/10 text-blue-600 dark:text-blue-400 font-medium"
                      title={`${ge.summary || '(Untitled Event)'} ${
                        ge.managePolicy === 'focusflow_managed' ? '(FocusFlow)' : '(Google Read-Only)'
                      }`}
                    >
                      <CalendarIcon className="w-2.5 h-2.5 shrink-0 text-blue-500" />
                      <span className="truncate">{ge.summary || '(Untitled Event)'}</span>
                    </div>
                  ))}
                {showGoogleEvents && dayGoogleEvents.length > (viewMode === 'week' ? 3 : 2) && (
                  <span className="text-[9px] text-[var(--ff-text-muted)] font-mono pl-1">
                    +{dayGoogleEvents.length - (viewMode === 'week' ? 3 : 2)} more Google events
                  </span>
                )}
              </div>

              {/* Net Cashflow indicator */}
              {(day.incomePaise > 0 || day.expensePaise > 0) && (
                <div
                  className={`mt-1 text-[9px] font-mono font-bold text-right w-full ${
                    netPaise >= 0 ? 'text-[var(--ff-success)]' : 'text-[var(--ff-danger)]'
                  }`}
                >
                  {netPaise >= 0 ? '+' : '-'}
                  {formatCurrency(Math.abs(netPaise), currency)}
                </div>
              )}
            </button>
          );
        })}
      </div>
      </>
      )}

      {/* Day Details Central Hub Modal */}
      <AnimatePresence>
        {selectedDay && (
          <motion.div
            key="calendar-day-modal"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            initial={isDisabled ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={isDisabled ? undefined : { opacity: 0 }}
            transition={{ duration: MOTION_DURATION.overlay }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedDateStr(null);
            }}
          >
            <motion.div
              className="w-full max-w-xl bg-[var(--ff-card-bg)] border ff-divider rounded-2xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden"
              role="dialog"
              aria-modal="true"
              initial={isDisabled ? false : { opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={isDisabled ? undefined : { opacity: 0, scale: 0.95, y: 12 }}
              transition={getSpringTransition(intensity, isDisabled)}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b ff-divider bg-[var(--ff-surface-card)]">
                <div>
                  <h3 className="text-base font-bold text-[var(--ff-text-primary)]">
                    {new Date(`${selectedDay.date}T12:00:00Z`).toLocaleDateString('en-US', {
                      timeZone: tz,
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </h3>
                  <p className="text-xs text-[var(--ff-text-muted)] font-mono">
                    {selectedDay.date} {selectedDay.isToday && '• Today'}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedDateStr(null)}
                  className="p-1.5 rounded-lg text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-muted)] transition-colors"
                  aria-label="Close dialog"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Content */}
              <div className="p-6 overflow-y-auto flex flex-col gap-5">
                {/* === CONTEXTUAL QUICK ADD BAR === */}
                <div className="p-3.5 rounded-xl bg-[var(--ff-surface-muted)]/70 border border-[var(--ff-border-color)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[var(--ff-text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                      <Plus className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                      <span>Add to this Day</span>
                    </span>
                    <span className="text-[10px] text-[var(--ff-text-muted)] font-mono">
                      Prefills {selectedDay.date}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('expense', selectedDay.date, 'calendar')}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--ff-surface-card)] hover:bg-[var(--ff-danger-soft)] text-[var(--ff-text-primary)] hover:text-[var(--ff-danger)] border border-[var(--ff-border-color)] transition-all text-xs font-bold shadow-xs active:scale-95"
                    >
                      <Receipt className="w-3.5 h-3.5 text-[var(--ff-danger)]" />
                      <span>+ Expense</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('income', selectedDay.date, 'calendar')}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--ff-surface-card)] hover:bg-[var(--ff-success-soft)] text-[var(--ff-text-primary)] hover:text-[var(--ff-success)] border border-[var(--ff-border-color)] transition-all text-xs font-bold shadow-xs active:scale-95"
                    >
                      <CreditCard className="w-3.5 h-3.5 text-[var(--ff-success)]" />
                      <span>+ Income</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('task', selectedDay.date, 'calendar')}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--ff-surface-card)] hover:bg-[var(--ff-accent-soft)] text-[var(--ff-text-primary)] hover:text-[var(--ff-accent-text)] border border-[var(--ff-border-color)] transition-all text-xs font-bold shadow-xs active:scale-95"
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                      <span>+ Task</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('bill', selectedDay.date, 'calendar')}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--ff-surface-card)] hover:bg-[var(--ff-warning-soft)] text-[var(--ff-text-primary)] hover:text-[var(--ff-warning)] border border-[var(--ff-border-color)] transition-all text-xs font-bold shadow-xs active:scale-95"
                    >
                      <CalendarIcon className="w-3.5 h-3.5 text-[var(--ff-warning)]" />
                      <span>+ Bill</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[var(--ff-border-color)]/60">
                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('habit', selectedDay.date, 'calendar')}
                      className="flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-card)] hover:bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] border border-[var(--ff-border-color)] transition-all text-[11px] font-medium"
                    >
                      <Flame className="w-3 h-3 text-orange-500" />
                      <span>+ Habit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('envelope', selectedDay.date, 'calendar')}
                      className="flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-card)] hover:bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] border border-[var(--ff-border-color)] transition-all text-[11px] font-medium"
                    >
                      <Layers className="w-3 h-3 text-indigo-400" />
                      <span>+ Budget</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('goal', selectedDay.date, 'calendar')}
                      className="flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-card)] hover:bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] border border-[var(--ff-border-color)] transition-all text-[11px] font-medium"
                    >
                      <Target className="w-3 h-3 text-emerald-400" />
                      <span>+ Savings</span>
                    </button>
                  </div>
                </div>

                {/* Daily KPI Stats Summary Banner */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-xl bg-[var(--ff-surface-card)] border ff-divider text-center">
                    <span className="text-[10px] uppercase font-bold text-[var(--ff-text-muted)] block">
                      Focus Time
                    </span>
                    <span className="text-sm font-bold font-mono text-[var(--ff-accent-text)]">
                      {selectedDay.focusMinutes} mins
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--ff-surface-card)] border ff-divider text-center">
                    <span className="text-[10px] uppercase font-bold text-[var(--ff-text-muted)] block">
                      Income
                    </span>
                    <span className="text-sm font-bold font-mono text-[var(--ff-success)]">
                      {formatCurrency(selectedDay.incomePaise, currency)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--ff-surface-card)] border ff-divider text-center">
                    <span className="text-[10px] uppercase font-bold text-[var(--ff-text-muted)] block">
                      Expenses
                    </span>
                    <span className="text-sm font-bold font-mono text-[var(--ff-danger)]">
                      {formatCurrency(selectedDay.expensePaise, currency)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--ff-surface-card)] border ff-divider text-center">
                    <span className="text-[10px] uppercase font-bold text-[var(--ff-text-muted)] block">
                      Net Flow
                    </span>
                    <span
                      className={`text-sm font-bold font-mono ${
                        selectedDay.incomePaise - selectedDay.expensePaise >= 0
                          ? 'text-[var(--ff-success)]'
                          : 'text-[var(--ff-danger)]'
                      }`}
                    >
                      {selectedDay.incomePaise - selectedDay.expensePaise >= 0 ? '+' : '-'}
                      {formatCurrency(Math.abs(selectedDay.incomePaise - selectedDay.expensePaise), currency)}
                    </span>
                  </div>
                </div>

                {/* === EXPENSES SECTION === */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-secondary)] uppercase tracking-wider">
                    <span className="flex items-center gap-1.5 text-[var(--ff-danger)]">
                      <Receipt className="w-3.5 h-3.5" />
                      <span>Expenses Incurred ({selectedDay.expenses.length})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('expense', selectedDay.date, 'calendar')}
                      className="text-[11px] font-semibold text-[var(--ff-accent-text)] hover:underline flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" /> Add
                    </button>
                  </div>
                  {selectedDay.expenses.length === 0 ? (
                    <div className="p-3.5 rounded-xl border ff-divider bg-[var(--ff-muted)]/15 text-center">
                      <p className="text-xs text-[var(--ff-text-muted)]">No expenses recorded on this day.</p>
                      <button
                        type="button"
                        onClick={() => onOpenQuickAction?.('expense', selectedDay.date, 'calendar')}
                        className="mt-1.5 text-xs text-[var(--ff-accent-text)] font-semibold hover:underline"
                      >
                        + Add Expense
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {selectedDay.expenses.map((e) => (
                        <div
                          key={e.id}
                          className="flex items-center justify-between p-3 rounded-xl border ff-divider bg-[var(--ff-surface-subtle)]"
                        >
                          <div className="min-w-0 pr-2">
                            <p className="text-xs font-bold text-[var(--ff-text-primary)] truncate">
                              {e.description || e.categoryName || 'Expense'}
                            </p>
                            <div className="flex items-center gap-2 mt-0.5 text-[10px] text-[var(--ff-text-muted)]">
                              <span>{e.categoryName || e.categoryId}</span>
                              {e.paymentMethod && (
                                <>
                                  <span>•</span>
                                  <span className="uppercase font-mono">{e.paymentMethod.replace('_', ' ')}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <span className="font-mono font-bold text-xs text-[var(--ff-danger)] shrink-0">
                            -{formatCurrency(e.amountPaise, currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* === INCOME SECTION === */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-secondary)] uppercase tracking-wider">
                    <span className="flex items-center gap-1.5 text-[var(--ff-success)]">
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Income Credited ({selectedDay.incomes.length})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('income', selectedDay.date, 'calendar')}
                      className="text-[11px] font-semibold text-[var(--ff-accent-text)] hover:underline flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" /> Add
                    </button>
                  </div>
                  {selectedDay.incomes.length === 0 ? (
                    <div className="p-3.5 rounded-xl border ff-divider bg-[var(--ff-muted)]/15 text-center">
                      <p className="text-xs text-[var(--ff-text-muted)]">No income credited on this day.</p>
                      <button
                        type="button"
                        onClick={() => onOpenQuickAction?.('income', selectedDay.date, 'calendar')}
                        className="mt-1.5 text-xs text-[var(--ff-accent-text)] font-semibold hover:underline"
                      >
                        + Add Income
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {selectedDay.incomes.map((inc) => (
                        <div
                          key={inc.id}
                          className="flex items-center justify-between p-3 rounded-xl border ff-divider bg-[var(--ff-surface-subtle)]"
                        >
                          <div>
                            <p className="text-xs font-bold text-[var(--ff-text-primary)]">
                              {inc.source}
                            </p>
                            <span className="text-[10px] text-[var(--ff-text-muted)]">
                              {inc.category}
                            </span>
                          </div>
                          <span className="font-mono font-bold text-xs text-[var(--ff-success)]">
                            +{formatCurrency(inc.amountPaise, currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* === TASKS SECTION === */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-secondary)] uppercase tracking-wider">
                    <span className="flex items-center gap-1.5 text-[var(--ff-accent-text)]">
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>Tasks Due ({selectedDay.tasks.length})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('task', selectedDay.date, 'calendar')}
                      className="text-[11px] font-semibold text-[var(--ff-accent-text)] hover:underline flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" /> Add
                    </button>
                  </div>
                  {selectedDay.tasks.length === 0 ? (
                    <div className="p-3.5 rounded-xl border ff-divider bg-[var(--ff-muted)]/15 text-center">
                      <p className="text-xs text-[var(--ff-text-muted)]">No tasks scheduled for this day.</p>
                      <button
                        type="button"
                        onClick={() => onOpenQuickAction?.('task', selectedDay.date, 'calendar')}
                        className="mt-1.5 text-xs text-[var(--ff-accent-text)] font-semibold hover:underline"
                      >
                        + Add Task
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {selectedDay.tasks.map((t) => {
                        const isDone = t.status === 'completed';
                        return (
                          <div
                            key={t.id}
                            className="flex items-center justify-between p-3 rounded-xl border ff-divider bg-[var(--ff-surface-subtle)] gap-2"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => handleToggleTaskStatus(t)}
                                title={isDone ? 'Mark as incomplete' : 'Mark as complete'}
                                className="p-0.5 rounded text-[var(--ff-text-muted)] hover:text-[var(--ff-accent-text)] transition-colors"
                              >
                                {isDone ? (
                                  <CheckCircle2 className="w-4 h-4 text-[var(--ff-success)]" />
                                ) : (
                                  <Circle className="w-4 h-4 text-[var(--ff-text-muted)] hover:text-[var(--ff-accent)]" />
                                )}
                              </button>
                              <p className={`text-xs font-medium truncate ${isDone ? 'line-through opacity-70' : ''}`}>
                                {t.title}
                              </p>
                            </div>
                            <ThemeBadge tone={t.priority === 'high' ? 'danger' : t.priority === 'medium' ? 'warning' : 'neutral'}>
                              {t.priority}
                            </ThemeBadge>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* === BILLS SECTION === */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-secondary)] uppercase tracking-wider">
                    <span className="flex items-center gap-1.5 text-[var(--ff-warning)]">
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Bills Scheduled ({selectedDay.bills.length})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenQuickAction?.('bill', selectedDay.date, 'calendar')}
                      className="text-[11px] font-semibold text-[var(--ff-accent-text)] hover:underline flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" /> Add
                    </button>
                  </div>
                  {selectedDay.bills.length === 0 ? (
                    <div className="p-3.5 rounded-xl border ff-divider bg-[var(--ff-muted)]/15 text-center">
                      <p className="text-xs text-[var(--ff-text-muted)]">No bills scheduled for this day.</p>
                      <button
                        type="button"
                        onClick={() => onOpenQuickAction?.('bill', selectedDay.date, 'calendar')}
                        className="mt-1.5 text-xs text-[var(--ff-accent-text)] font-semibold hover:underline"
                      >
                        + Add Bill
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {selectedDay.bills.map((b) => (
                        <div
                          key={b.id}
                          className="flex items-center justify-between p-3 rounded-xl border ff-divider bg-[var(--ff-surface-subtle)]"
                        >
                          <div>
                            <p className="text-xs font-bold text-[var(--ff-text-primary)]">{b.name}</p>
                            <span className="text-[10px] text-[var(--ff-text-muted)] uppercase">
                              Status: <strong>{b.status}</strong>
                            </span>
                          </div>
                          <span className="font-mono font-bold text-xs text-[var(--ff-text-primary)]">
                            {formatCurrency(b.amountPaise, currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* === HABITS COMPLETED === */}
                {selectedDay.habits.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[var(--ff-text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-orange-500" />
                      <span>Habits Completed ({selectedDay.habits.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selectedDay.habits.map((h) => (
                        <div
                          key={h.id}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border ff-divider bg-[var(--ff-surface-subtle)] text-xs font-medium"
                        >
                          <Check className="w-3.5 h-3.5 text-[var(--ff-success)]" />
                          <span>{h.title}</span>
                          <span className="text-[10px] text-[var(--ff-text-muted)]">({h.category})</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* === FOCUS SESSIONS === */}
                {selectedDay.sessions.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[var(--ff-text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                      <span>Focus Sessions ({selectedDay.sessions.length})</span>
                    </div>
                    <div className="flex flex-col gap-2">
                      {selectedDay.sessions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between p-2.5 rounded-xl border ff-divider bg-[var(--ff-surface-subtle)] text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <Clock className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                            <span className="font-medium capitalize">{s.mode} Session</span>
                          </div>
                          <span className="font-mono font-bold text-[var(--ff-accent-text)]">
                            {Math.round(s.durationSeconds / 60)} mins
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* === GOOGLE CALENDAR EVENTS === */}
                {showGoogleEvents && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[var(--ff-text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                      <CalendarIcon className="w-3.5 h-3.5 text-blue-500" />
                      <span>Google Calendar ({selectedDayGoogleEvents.length})</span>
                    </div>

                    {selectedDayGoogleEvents.length === 0 ? (
                      <div className="p-3 text-center rounded-xl border border-dashed ff-divider text-xs text-[var(--ff-text-muted)]">
                        No Google Calendar events scheduled for this date
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {selectedDayGoogleEvents.map((ge) => (
                          <div
                            key={ge.id}
                            className="flex items-start justify-between p-2.5 rounded-xl border ff-divider bg-[var(--ff-surface-subtle)] text-xs"
                          >
                            <div className="flex flex-col gap-1 min-w-0 pr-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-medium text-[var(--ff-text-primary)]">
                                  {ge.summary || '(Untitled Event)'}
                                </span>
                                <span
                                  className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-semibold ${
                                    ge.managePolicy === 'focusflow_managed'
                                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                      : 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                                  }`}
                                >
                                  {ge.managePolicy === 'focusflow_managed' ? 'FocusFlow' : 'Google Read-Only'}
                                </span>
                              </div>
                              {ge.description && (
                                <p className="text-[11px] text-[var(--ff-text-muted)] line-clamp-2">
                                  {ge.description}
                                </p>
                              )}
                              {ge.start.dateTime && (
                                <span className="text-[10px] text-[var(--ff-text-muted)] font-mono">
                                  {new Date(ge.start.dateTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  {ge.end.dateTime && ` - ${new Date(ge.end.dateTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                                </span>
                              )}
                            </div>
                            {ge.htmlLink && (
                              <a
                                href={ge.htmlLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-medium text-blue-500 hover:text-blue-600 dark:hover:text-blue-400 shrink-0 mt-0.5"
                              >
                                View ↗
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-4 border-t ff-divider flex justify-end bg-[var(--ff-surface-card)]">
                <ThemeButton variant="secondary" size="sm" onClick={() => setSelectedDateStr(null)}>
                  Close
                </ThemeButton>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <UniversalSheetImportModal
        isOpen={sheetImportOpen}
        onClose={() => setSheetImportOpen(false)}
        target="timeblocks"
        onImported={() => fetchCalendarData()}
      />

      <BusyTimeManagerModal
        isOpen={busyModalOpen}
        initialTab={busyModalTab}
        selectedDateStr={busyModalDateStr}
        editingBlock={editingBusyBlock}
        config={routineConfig}
        onSaveConfig={handleSaveRoutineConfig}
        onClose={() => setBusyModalOpen(false)}
      />
    </div>
  );
};

function buildDaySummary(
  dateStr: string,
  dayNumber: number,
  isCurrentMonth: boolean,
  todayStr: string,
  tz: string,
  tasks: Task[],
  bills: Bill[],
  sessions: FocusSession[],
  incomes: IncomeTransaction[],
  expenses: ExpenseTransaction[],
  habits: Habit[]
): DaySummary {
  const dayTasks = tasks.filter((t) => t.dueDate === dateStr || t.dueDate?.slice(0, 10) === dateStr);
  const dayBills = bills.filter((b) => b.dueDate === dateStr || b.dueDate?.slice(0, 10) === dateStr);
  const daySessions = sessions.filter((s) => {
    if (!s.completed) return false;
    const sessionDate = formatDateInTimezone(s.startedAt, tz);
    return sessionDate === dateStr;
  });
  const focusMinutes = Math.round(
    daySessions.reduce((acc, s) => acc + (s.durationSeconds || 0), 0) / 60
  );
  const dayIncomes = incomes.filter((i) => i.date === dateStr || i.date?.slice(0, 10) === dateStr);
  const dayExpenses = expenses.filter((e) => e.date === dateStr || e.date?.slice(0, 10) === dateStr);
  const dayHabits = habits.filter((h) => h.completedDates?.includes(dateStr));

  const incomePaise = dayIncomes.reduce((acc, i) => acc + i.amountPaise, 0);
  const expensePaise = dayExpenses.reduce((acc, e) => acc + e.amountPaise, 0);

  return {
    date: dateStr,
    dayNumber,
    isToday: dateStr === todayStr,
    isCurrentMonth,
    tasks: dayTasks,
    bills: dayBills,
    sessions: daySessions,
    incomes: dayIncomes,
    expenses: dayExpenses,
    habits: dayHabits,
    focusMinutes,
    incomePaise,
    expensePaise,
  };
}
