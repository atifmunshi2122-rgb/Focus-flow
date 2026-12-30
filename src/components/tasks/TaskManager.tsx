import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { syncCoordinator } from '../../lib/syncCoordinator.ts';
import { SubtaskItem, Task, TaskRecurrence } from '../../types/index.ts';
import { StudySubject, StudyTopic } from '../../types/study.ts';
import { getTodayDateString } from '../../lib/dateTime.ts';
import { clientDataCache } from '../../lib/dataCache.ts';
import { SmartSyllabusTaskModal } from '../study/SmartSyllabusTaskModal.tsx';
import { syncStudyProgressFromTask } from '../../lib/study/studyTaskIntegration.ts';
import {
  resolveRecurringOccurrenceKey,
  syncTaskAndStudyLifecycle,
} from '../../lib/crossModuleSync.ts';
import { emitVerifiedProgressionEvent } from '../../features/gamification/progressionDispatcher.ts';
import { dispatchPersistedTopicTransition } from '../../features/gamification/topicProgressionBridge.ts';
import {
  ThemeBadge,
  ThemeButton,
  ThemeCard,
  ThemeInput,
  ThemeModal,
  ThemeSelect,
  ThemeTextarea,
} from '../ui/ThemePrimitives.tsx';
import {
  AnimatedCheckmark,
  AnimatedProgressBar,
  EmptyStateIllustration,
  MotionAccordion,
  SkeletonCrossfade,
  SkeletonList,
  SubtleConfetti,
  ValidationMessage,
  useMotionPreferences,
} from '../ui/MotionPrimitives.tsx';
import {
  MOTION_DURATION,
  MOTION_EASING,
  getSpringTransition,
} from '../../theme/motionTokens.ts';
import {
  Plus,
  Play,
  Trash2,
  Edit2,
  Calendar,
  Flame,
  CheckSquare,
  Search,
  Repeat,
  GripVertical,
  Columns,
  List,
  Clock,
  CalendarDays,
  History,
  X,
  AlertCircle,
  RotateCcw,
  Sparkles,
  ChevronDown,
  LayoutGrid,
  CheckCheck,
  Star,
  FileSpreadsheet,
} from 'lucide-react';
import { UniversalSheetImportModal } from '../common/UniversalSheetImportModal.tsx';
import { getOverdueTasks } from '../../lib/productivityIntelligence.ts';
import { playTaskCompleteSound } from '../../lib/sound.ts';
import { triggerHaptic } from '../../lib/haptics.ts';
import { SwipeableRow } from '../common/SwipeableRow.tsx';
import { triggerMicroConfetti } from '../../lib/microConfetti.ts';
import { parseQuickTaskInput, addDaysIso } from '../../lib/quickTaskParser.ts';

type TaskViewMode =
  | 'list'
  | 'important'
  | 'kanban'
  | 'eisenhower'
  | 'calendar'
  | 'timeline'
  | 'today'
  | 'upcoming'
  | 'completed';

const CATEGORIES = ['General', 'Engineering', 'Finance', 'Personal', 'Design', 'Learning'];

import { ReusableChecklistsCard } from './ReusableChecklistsCard.tsx';

export const TaskManager: React.FC = () => {
  const {
    user,
    firebaseUser,
    refreshKey,
    triggerRefresh,
    showToast,
    settings,
    setActiveTaskId,
    switchTimerMode,
    startTimer,
    isRunning,
    timeLeft,
    totalDuration,
    timerEngine,
    stopwatchElapsed,
    setCurrentTab,
    setTrashModalOpen,
    confirmAction,
    googleSpreadsheetId,
    googleAccessToken,
  } = useApp();
  const activeUid = firebaseUser?.uid || user?.id || 'usr_guest';
  const importantStorageKey = `ff_important_tasks_v1_${activeUid}`;

  const { intensity, isDisabled, profile } = useMotionPreferences();
  const cachedTasks = clientDataCache.getTasks();
  const [tasks, setTasks] = useState<Task[]>(() => cachedTasks || []);
  const [importantMap, setImportantMap] = useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(importantStorageKey);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(importantStorageKey);
      setImportantMap(raw ? JSON.parse(raw) : {});
    } catch {
      setImportantMap({});
    }
  }, [importantStorageKey]);
  const [loading, setLoading] = useState(!cachedTasks);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isStale, setIsStale] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<TaskViewMode>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'all' | Task['priority']>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'manual' | 'study' | 'habit' | 'health' | 'overdue'>('all');
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Task['priority']>('medium');
  const [isImportantDraft, setIsImportantDraft] = useState(false);
  const [status, setStatus] = useState<Task['status']>('todo');
  const [category, setCategory] = useState('General');
  const [recurrence, setRecurrence] = useState<TaskRecurrence>('none');
  const [estimatedPomodoros, setEstimatedPomodoros] = useState('2');
  const [dueDate, setDueDate] = useState('');
  const [subtasks, setSubtasks] = useState<SubtaskItem[]>([]);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [collapsedSubtasks, setCollapsedSubtasks] = useState<Record<string, boolean>>({});
  const [celebratingTaskId, setCelebratingTaskId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [isSubmittingQuick, setIsSubmittingQuick] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBulkRunning, setIsBulkRunning] = useState(false);
  const [syllabusModalOpen, setSyllabusModalOpen] = useState(false);
  const [sheetImportOpen, setSheetImportOpen] = useState(false);
  const [studySubjects, setStudySubjects] = useState<StudySubject[]>(
    () => clientDataCache.getStudySubjects() || []
  );
  const [studyTopics, setStudyTopics] = useState<StudyTopic[]>(
    () => clientDataCache.getStudyTopics() || []
  );

  const loadTasks = () => {
    if (!clientDataCache.getTasks() && tasks.length === 0) {
      setLoading(true);
    }
    setLoadError(null);
    api
      .getTasks()
      .then((taskList) => {
        clientDataCache.setTasks(taskList);
        setTasks(taskList);
        setIsStale(false);
      })
      .catch((err) => {
        console.error('Failed to load tasks:', err);
        const cached = clientDataCache.getTasks();
        if (cached && cached.length > 0) {
          setIsStale(true);
        } else if (tasks.length > 0) {
          setIsStale(true);
        } else {
          setLoadError('Failed to load tasks. Please check your internet connection.');
        }
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadTasks();
    if (studySubjects.length === 0 || studyTopics.length === 0) {
      Promise.all([api.getStudySubjects(), api.getStudyTopics()])
        .then(([subs, tops]) => {
          clientDataCache.setStudySubjects(subs);
          clientDataCache.setStudyTopics(tops);
          setStudySubjects(subs);
          setStudyTopics(tops);
        })
        .catch(() => {});
    }
  }, [refreshKey]);

  const isTaskImportant = (t: Task): boolean => {
    if (t.id in importantMap) return Boolean(importantMap[t.id]);
    return Boolean(t.important);
  };

  const persistImportantFlag = (taskId: string, val: boolean) => {
    setImportantMap((prev) => {
      const next = { ...prev, [taskId]: val };
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(importantStorageKey, JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  const handleToggleImportant = async (task: Task) => {
    const nextVal = !isTaskImportant(task);
    persistImportantFlag(task.id, nextVal);
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, important: nextVal } : t)));
    showToast(nextVal ? `Marked ${task.title} as Important` : 'Removed Important mark', 'info');
    try {
      await api.updateTask(task.id, { important: nextVal });
    } catch {
      // local persistence already saved
    }
  };

  const openCreateModal = () => {
    setEditingTask(null);
    setTitle('');
    setDescription('');
    setPriority('medium');
    setIsImportantDraft(false);
    setStatus('todo');
    setCategory('General');
    setRecurrence('none');
    setEstimatedPomodoros('2');
    setDueDate(getTodayDateString(settings?.timezone));
    setSubtasks([]);
    setNewSubtaskTitle('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (task: Task) => {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description);
    setPriority(task.priority);
    setIsImportantDraft(isTaskImportant(task));
    setStatus(task.status);
    setCategory(task.category || 'General');
    setRecurrence(task.recurrence || 'none');
    setEstimatedPomodoros(String(task.estimatedPomodoros));
    setDueDate(task.dueDate || '');
    setSubtasks(task.subtasks ? [...task.subtasks] : []);
    setNewSubtaskTitle('');
    setFormError(null);
    setModalOpen(true);
  };

  const addDraftSubtask = () => {
    const t = newSubtaskTitle.trim();
    if (!t) return;
    setSubtasks((prev) => [
      ...prev,
      { id: `sub_${Date.now()}_${prev.length}`, title: t, done: false },
    ]);
    setNewSubtaskTitle('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim()) {
      setFormError('Task title is required.');
      return;
    }

    setSaving(true);
    const payload: Partial<Task> = {
      title: title.trim(),
      description,
      priority,
      important: isImportantDraft,
      status,
      category,
      recurrence,
      subtasks,
      estimatedPomodoros: Math.max(1, Number(estimatedPomodoros) || 1),
      dueDate: dueDate || null,
    };

    try {
      let savedTask: Task;
      if (editingTask) {
        savedTask = await api.updateTask(editingTask.id, payload);
        showToast('Task updated successfully', 'success');
      } else {
        savedTask = await api.createTask(payload);
        showToast('Task created successfully', 'success');
      }
      persistImportantFlag(savedTask.id, isImportantDraft);
      await syncCoordinator.syncMutation(
        'Tasks',
        [
          savedTask.id,
          savedTask.title,
          savedTask.priority,
          savedTask.status,
          savedTask.estimatedPomodoros,
          savedTask.completedPomodoros,
          savedTask.dueDate || '',
          savedTask.category || 'General',
          savedTask.recurrence || 'none',
          savedTask.createdAt,
        ],
        editingTask ? 'update' : 'append',
        `Tasks_${editingTask ? 'update' : 'append'}_${savedTask.id}`
      );
      setModalOpen(false);
      triggerRefresh();
      loadTasks();
    } catch {
      setFormError('Failed to save task. Please try again.');
      showToast('Failed to save task', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleTaskStatus = async (task: Task, targetStatus?: Task['status']) => {
    const nextStatus = targetStatus || (task.status === 'completed' ? 'todo' : 'completed');
    try {
      const updated = await api.updateTask(task.id, { status: nextStatus });
      await syncCoordinator.syncMutation(
        'Tasks',
        [
          updated.id,
          updated.title,
          updated.priority,
          updated.status,
          updated.estimatedPomodoros,
          updated.completedPomodoros,
          updated.dueDate || '',
          updated.category || 'General',
          updated.recurrence || 'none',
          updated.createdAt,
        ],
        'update',
        `Tasks_update_${updated.id}`
      );
      triggerRefresh();
      loadTasks();
      if (nextStatus === 'completed') {
        triggerHaptic('success');
        playTaskCompleteSound(settings?.soundEnabled ?? true, settings?.soundVolume);
        triggerMicroConfetti({ particleCount: 28 });
        setCelebratingTaskId(task.id);
        setTimeout(() => setCelebratingTaskId((curr) => (curr === task.id ? null : curr)), 1400);
        const ownerUid = activeUid;
        const occurrenceDate = resolveRecurringOccurrenceKey(updated);
        void emitVerifiedProgressionEvent({
          ownerUid,
          eventType: 'TASK_COMPLETED',
          sourceModule: 'tasks',
          sourceRecordId: updated.id,
          occurredAt: updated.completedAt || updated.updatedAt || new Date().toISOString(),
          evidence: {
            title: updated.title,
            timezone: settings?.timezone,
            occurrenceDate,
            verified: true,
          },
        }).then((report) => {
          const xpRes = report.studyRpg.data;
          if (xpRes?.awarded && xpRes.xpAdded > 0) {
            showToast(
              xpRes.leveledUp
                ? `+${xpRes.xpAdded} XP · Level Up to Lv.${xpRes.newLevel}! 🎉`
                : `+${xpRes.xpAdded} XP earned!`,
              'success'
            );
          }
        });
      }
      // If task is linked to study syllabus, sync progress on both completion and reopen
      if (
        (nextStatus === 'completed' || task.status === 'completed') &&
        (task.topicId || task.subjectCode || (task.subtasks && task.subtasks.length > 0))
      ) {
        void (async () => {
          try {
            const [allTopics, allSubjects] = await Promise.all([
              api.getStudyTopics(),
              api.getStudySubjects(),
            ]);
            await syncTaskAndStudyLifecycle({
              uid: activeUid,
              task: updated,
              previousStatus: task.status,
              allTopics,
              allSubjects,
              topicSaver: (t) => api.saveStudyTopic(t),
              subjectSaver: (s) => api.saveStudySubject(s),
              timezone: settings?.timezone,
            });
          } catch (err) {
            console.error('Failed to sync study progress from task:', err);
          }
        })();
      }
      showToast(
        nextStatus === 'completed'
          ? task.recurrence && task.recurrence !== 'none'
            ? `Completed! Next ${task.recurrence} task scheduled.`
            : 'Task marked as completed!'
          : `Moved to ${nextStatus.replace('_', ' ')}`,
        'info'
      );
    } catch {
      showToast('Failed to update task status', 'error');
    }
  };

  const toggleSubtaskInline = async (task: Task, subId: string) => {
    const isTargetDone = task.subtasks?.find((s) => s.id === subId)?.done;
    const updatedSubs = (task.subtasks || []).map((s) =>
      s.id === subId ? { ...s, done: !s.done } : s
    );
    try {
      await api.updateTask(task.id, { subtasks: updatedSubs });
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, subtasks: updatedSubs } : t)));
      if (!isTargetDone) {
        playTaskCompleteSound(settings?.soundEnabled ?? true, settings?.soundVolume);
        triggerMicroConfetti({ particleCount: 28 });
      }
      // If task has syllabus linkage (or subtasks whose titles may match syllabus topics), sync progress
      if (!isTargetDone) {
        void (async () => {
          try {
            const [allTopics, allSubjects] = await Promise.all([
              api.getStudyTopics(),
              api.getStudySubjects(),
            ]);
            const progressRes = await syncStudyProgressFromTask(
              { ...task, subtasks: updatedSubs },
              allTopics,
              allSubjects,
              (t) => api.saveStudyTopic(t),
              (s) => api.saveStudySubject(s)
            );
            const ownerUid = activeUid;
            for (const tr of progressRes.transitions) {
              void dispatchPersistedTopicTransition({
                uid: ownerUid,
                before: tr.before,
                after: tr.after,
                sourceModule: 'study_os',
                occurredAt: tr.after.updatedAt,
                timezone: settings?.timezone,
              });
            }
          } catch (err) {
            console.error('Failed to sync study progress from subtask:', err);
          }
        })();
      }
    } catch {
      showToast('Failed to update subtask', 'error');
    }
  };

  const handleDelete = async (task: Task) => {
    const confirmed = await confirmAction({
      title: 'Move Task to Trash',
      message: 'Move this task to the Trash Bin? You can restore it anytime later.',
      itemLabel: task.title,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await api.deleteTask(task.id);
      await syncCoordinator.syncMutation(
        'Tasks',
        [task.id],
        'delete',
        `Tasks_delete_${task.id}`
      );
      showToast('Moved task to Trash & synchronized', 'info');
      triggerRefresh();
      loadTasks();
    } catch {
      showToast('Failed to delete task', 'error');
    }
  };

  const parsedQuickPreview = useMemo(() => {
    const tStr = getTodayDateString(settings?.timezone);
    if (!quickTaskTitle.trim()) return null;
    return parseQuickTaskInput(quickTaskTitle, tStr, CATEGORIES);
  }, [quickTaskTitle, settings?.timezone]);

  const handleQuickAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = quickTaskTitle.trim();
    if (!raw || isSubmittingQuick) return;
    setIsSubmittingQuick(true);
    try {
      const todayLocal = getTodayDateString(settings?.timezone);
      const parsed = parseQuickTaskInput(raw, todayLocal, CATEGORIES);
      const created = await api.createTask({
        title: parsed.title,
        description: '',
        status: 'todo',
        priority: parsed.priority,
        important: parsed.important,
        category: parsed.category || (categoryFilter !== 'ALL' ? categoryFilter : 'General'),
        dueDate: parsed.dueDate,
        estimatedPomodoros: parsed.estimatedPomodoros,
        recurrence: 'none',
        subtasks: [],
      });
      if (parsed.important) {
        persistImportantFlag(created.id, true);
      }
      await syncCoordinator.syncMutation(
        'Tasks',
        [
          created.id,
          created.title,
          created.priority,
          created.status,
          created.estimatedPomodoros,
          created.completedPomodoros,
          created.dueDate || '',
          created.category || 'General',
          created.recurrence || 'none',
          created.createdAt,
        ],
        'append',
        `Tasks_append_${created.id}`
      );
      setQuickTaskTitle('');
      showToast(`Quick task added: ${parsed.title}`, 'success');
      triggerRefresh();
      loadTasks();
    } catch {
      showToast('Failed to quick-add task', 'error');
    } finally {
      setIsSubmittingQuick(false);
    }
  };

  const toggleSelectTask = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulkAction = async (action: 'complete' | 'important' | 'today' | 'tomorrow' | 'delete') => {
    if (selectedIds.length === 0 || isBulkRunning) return;
    const targets = tasks.filter((t) => selectedIds.includes(t.id));
    if (targets.length === 0) return;

    if (action === 'delete') {
      const confirmed = await confirmAction({
        title: `Move ${targets.length} Tasks to Trash`,
        message: `Move ${targets.length} selected task(s) to the Trash Bin?`,
        confirmLabel: 'Move to Trash',
        tone: 'danger',
      });
      if (!confirmed) return;
    }

    setIsBulkRunning(true);
    try {
      const targetDate = action === 'today' ? todayStr : addDaysIso(todayStr, 1);
      const nowIso = new Date().toISOString();
      const succeededTasks: Task[] = [];
      const failedIds: string[] = [];

      if (action === 'delete') {
        const results = await Promise.allSettled(targets.map((t) => api.deleteTask(t.id)));
        results.forEach((res, idx) => {
          if (res.status === 'fulfilled') succeededTasks.push(targets[idx]);
          else failedIds.push(targets[idx].id);
        });
      } else if (action === 'important') {
        const results = await Promise.allSettled(
          targets.map((t) => api.updateTask(t.id, { important: true }))
        );
        results.forEach((res, idx) => {
          if (res.status === 'fulfilled') {
            persistImportantFlag(targets[idx].id, true);
            succeededTasks.push(res.value);
          } else {
            failedIds.push(targets[idx].id);
          }
        });
      } else if (action === 'complete') {
        const newlyCompleted = targets.filter((t) => t.status !== 'completed');
        const newlyCompletedIds = new Set(newlyCompleted.map((t) => t.id));
        const results = await Promise.allSettled(
          targets.map((t) =>
            t.status === 'completed'
              ? Promise.resolve(t)
              : api.updateTask(t.id, { status: 'completed' })
          )
        );
        const newlyCompletedPairs: Array<{ before: Task; after: Task }> = [];
        results.forEach((res, idx) => {
          if (res.status === 'fulfilled') {
            succeededTasks.push(res.value);
            if (newlyCompletedIds.has(targets[idx].id)) {
              newlyCompletedPairs.push({ before: targets[idx], after: res.value });
            }
          } else {
            failedIds.push(targets[idx].id);
          }
        });

        for (const pair of newlyCompletedPairs) {
          const occurrenceDate = resolveRecurringOccurrenceKey(pair.after, nowIso);
          void emitVerifiedProgressionEvent({
            ownerUid: activeUid,
            eventType: 'TASK_COMPLETED',
            sourceModule: 'tasks',
            sourceRecordId: pair.after.id,
            occurredAt: pair.after.completedAt || nowIso,
            evidence: {
              title: pair.after.title,
              timezone: settings?.timezone,
              occurrenceDate,
              verified: true,
            },
          });
        }

        const linkedPairs = newlyCompletedPairs.filter(
          (p) =>
            p.after.topicId ||
            p.after.subjectCode ||
            (p.after.subtasks && p.after.subtasks.length > 0)
        );
        if (linkedPairs.length > 0) {
          void (async () => {
            try {
              const [allTopics, allSubjects] = await Promise.all([
                api.getStudyTopics(),
                api.getStudySubjects(),
              ]);
              for (const pair of linkedPairs) {
                await syncTaskAndStudyLifecycle({
                  uid: activeUid,
                  task: pair.after,
                  previousStatus: pair.before.status,
                  allTopics,
                  allSubjects,
                  topicSaver: (tp) => api.saveStudyTopic(tp),
                  subjectSaver: (sb) => api.saveStudySubject(sb),
                  timezone: settings?.timezone,
                });
              }
            } catch (err) {
              console.error('Failed to sync study progress from bulk complete:', err);
            }
          })();
        }
        if (newlyCompletedPairs.length > 0) {
          playTaskCompleteSound(settings?.soundEnabled ?? true, settings?.soundVolume);
        }
      } else {
        const results = await Promise.allSettled(
          targets.map((t) => api.updateTask(t.id, { dueDate: targetDate }))
        );
        results.forEach((res, idx) => {
          if (res.status === 'fulfilled') succeededTasks.push(res.value);
          else failedIds.push(targets[idx].id);
        });
      }

      if (failedIds.length > 0) {
        setSelectedIds(failedIds);
        setSelectionMode(true);
        showToast(
          `${succeededTasks.length}/${targets.length} succeeded · ${failedIds.length} failed (still selected to retry)`,
          succeededTasks.length > 0 ? 'info' : 'error'
        );
      } else {
        setSelectedIds([]);
        setSelectionMode(false);
        const label =
          action === 'delete'
            ? `Moved ${succeededTasks.length} task(s) to Trash`
            : action === 'important'
            ? `Marked ${succeededTasks.length} task(s) as Important`
            : action === 'complete'
            ? `Completed ${succeededTasks.length} task(s)!`
            : `Rescheduled ${succeededTasks.length} task(s) to ${targetDate}`;
        showToast(label, action === 'delete' ? 'info' : 'success');
      }

      if (succeededTasks.length > 0) {
        triggerRefresh();
        loadTasks();
      }
    } catch {
      showToast('Bulk action failed', 'error');
    } finally {
      setIsBulkRunning(false);
    }
  };

  const hasActivePomodoro =
    isRunning ||
    (timerEngine === 'stopwatch'
      ? stopwatchElapsed > 0
      : timeLeft > 0 && timeLeft < totalDuration);

  const handleStartFocusOnTask = async (task: Task) => {
    if (hasActivePomodoro) {
      const confirmed = await confirmAction({
        title: 'Switch Focus Task?',
        message: 'A Pomodoro session is currently running or paused mid-way. Switching now will cancel your active session.',
        confirmLabel: 'Switch & Start',
        cancelLabel: 'Keep Current',
        tone: 'danger',
      });
      if (!confirmed) return;
    }
    setActiveTaskId(task.id);
    switchTimerMode('work');
    startTimer();
    setCurrentTab('focus');
    showToast(`Focus session started for: ${task.title}`, 'success');
  };

  const handleReorderListDrop = async (targetTaskId: string) => {
    if (!draggedTaskId || draggedTaskId === targetTaskId) return;
    const fromIdx = tasks.findIndex((t) => t.id === draggedTaskId);
    const toIdx = tasks.findIndex((t) => t.id === targetTaskId);
    if (fromIdx === -1 || toIdx === -1) return;

    const copy = [...tasks];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);

    const startIdx = Math.min(fromIdx, toIdx);
    const endIdx = Math.max(fromIdx, toIdx);
    const updatedTasks = copy.map((t, idx) =>
      idx >= startIdx && idx <= endIdx ? { ...t, order: idx } : t
    );
    const shifted = updatedTasks.slice(startIdx, endIdx + 1);

    setTasks(updatedTasks);
    setDraggedTaskId(null);

    try {
      await Promise.all(shifted.map((t) => api.updateTask(t.id, { order: t.order })));
    } catch {
      showToast('Failed to save task order. Restoring previous order.', 'error');
      loadTasks();
    }
  };

  const todayStr = getTodayDateString(settings?.timezone);

  const classifyTaskSource = (t: Task): 'manual' | 'study' | 'habit' | 'health' => {
    if (t.topicId || t.subjectCode) return 'study';
    const cat = (t.category || '').toLowerCase();
    if (cat === 'study' || cat === 'learning' || cat === 'engineering') return 'study';
    if (cat === 'habit' || cat === 'habits') return 'habit';
    if (cat === 'health' || cat === 'fitness' || cat === 'wellness') return 'health';
    return 'manual';
  };

  const baseFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (categoryFilter !== 'ALL' && (t.category || 'General') !== categoryFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (sourceFilter === 'overdue') {
        if (t.status === 'completed' || !t.dueDate || t.dueDate >= todayStr) return false;
      } else if (sourceFilter !== 'all') {
        if (classifyTaskSource(t) !== sourceFilter) return false;
      }
      if (q) {
        const hay = `${t.title} ${t.description} ${t.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, searchQuery, categoryFilter, priorityFilter, sourceFilter, todayStr]);

  const [isCarryingForward, setIsCarryingForward] = useState(false);
  const overdueTasks = useMemo(() => getOverdueTasks(tasks, todayStr), [tasks, todayStr]);

  const handleCarryForwardOverdue = async () => {
    if (overdueTasks.length === 0 || isCarryingForward) return;
    setIsCarryingForward(true);
    const count = overdueTasks.length;
    try {
      await Promise.all(
        overdueTasks.map((t) => api.updateTask(t.id, { dueDate: todayStr }))
      );
      await Promise.allSettled(
        overdueTasks.map((t) =>
          syncCoordinator.syncMutation(
            'Tasks',
            [
              t.id,
              t.title,
              t.priority,
              t.status,
              t.estimatedPomodoros,
              t.completedPomodoros,
              todayStr,
              t.category || 'General',
              t.recurrence || 'none',
              t.createdAt,
            ],
            'update',
            `Tasks_update_${t.id}_${todayStr}`
          )
        )
      );
      showToast(`Carried forward ${count} overdue task(s) to today & synchronized`, 'success');
      triggerRefresh();
      await loadTasks();
    } catch (err) {
      console.error('Failed to carry forward overdue tasks:', err);
      showToast('Failed to carry forward overdue tasks', 'error');
    } finally {
      setIsCarryingForward(false);
    }
  };

  const importantCount = useMemo(
    () => baseFiltered.filter((t) => isTaskImportant(t) && t.status !== 'completed').length,
    [baseFiltered, importantMap]
  );

  const visibleTasks = useMemo(() => {
    if (viewMode === 'important') {
      return baseFiltered.filter((t) => isTaskImportant(t) && t.status !== 'completed');
    }
    if (viewMode === 'today') {
      return baseFiltered.filter(
        (t) => t.status !== 'completed' && Boolean(t.dueDate) && (t.dueDate as string) <= todayStr
      );
    }
    if (viewMode === 'upcoming') {
      return baseFiltered
        .filter((t) => t.status !== 'completed' && Boolean(t.dueDate) && (t.dueDate as string) > todayStr)
        .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    }
    if (viewMode === 'completed') {
      return baseFiltered.filter((t) => t.status === 'completed');
    }
    if (viewMode === 'timeline') {
      return [...baseFiltered].sort((a, b) =>
        (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99')
      );
    }
    return baseFiltered.filter((t) => t.status !== 'completed');
  }, [baseFiltered, viewMode, todayStr]);

  const priorityTone: Record<Task['priority'], 'danger' | 'warning' | 'neutral'> = {
    high: 'danger',
    medium: 'warning',
    low: 'neutral',
  };

  const renderTaskCard = (task: Task, allowDrag = false) => {
    const isCompleted = task.status === 'completed';
    const subDone = (task.subtasks || []).filter((s) => s.done).length;
    const subTotal = (task.subtasks || []).length;

    return (
      <motion.div
        key={task.id}
        layout
        initial={isDisabled ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={isDisabled ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
        transition={profile.listLayout}
        className="w-full"
      >
        <SwipeableRow
          rightLabel={isCompleted ? 'Reopen' : 'Done'}
          leftLabel="Trash"
          onSwipeRight={() => void toggleTaskStatus(task)}
          onSwipeLeft={() => void handleDelete(task)}
        >
        <ThemeCard
          variant="3d"
          className={`space-y-3 transition-[background-color,border-color,transform] duration-300 relative overflow-visible ${
            isCompleted ? 'bg-[var(--ff-success-soft)]/20 border-[var(--ff-success)]/30' : ''
          }`}
          draggable={allowDrag}
          onDragStart={() => setDraggedTaskId(task.id)}
          onDragOver={(e) => allowDrag && e.preventDefault()}
          onDrop={() => allowDrag && void handleReorderListDrop(task.id)}
        >
          <SubtleConfetti show={celebratingTaskId === task.id} />
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              {selectionMode && (
                <input
                  type="checkbox"
                  checked={selectedIds.includes(task.id)}
                  onChange={() => toggleSelectTask(task.id)}
                  aria-label={`Select ${task.title}`}
                  className="mt-1 w-4 h-4 rounded accent-[var(--ff-accent)] cursor-pointer shrink-0"
                />
              )}
              {allowDrag && !selectionMode && (
                <span className="mt-1 text-[var(--ff-text-muted)] cursor-grab" title="Drag to reorder">
                  <GripVertical className="w-4 h-4" />
                </span>
              )}
              <button
                type="button"
                onClick={() => void toggleTaskStatus(task)}
                className="mt-0.5 shrink-0 transition-all duration-200 active:scale-95 hover:scale-105 flex items-center justify-center w-5 h-5 rounded-full border"
                style={{
                  borderColor: isCompleted ? 'var(--ff-success)' : 'var(--ff-text-muted)',
                  backgroundColor: isCompleted
                    ? 'color-mix(in oklab, var(--ff-success) 15%, transparent)'
                    : 'transparent',
                }}
                aria-label={isCompleted ? 'Reopen task' : 'Complete task'}
              >
                <AnimatedCheckmark
                  checked={isCompleted}
                  size={13}
                  strokeWidth={3}
                  color="var(--ff-success)"
                />
              </button>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative inline-block max-w-full">
                    <h4
                      className="text-sm font-bold truncate transition-colors duration-200"
                      style={{
                        color: isCompleted ? 'var(--ff-text-muted)' : 'var(--ff-text-primary)',
                      }}
                    >
                      {task.title}
                    </h4>
                    {isCompleted && (
                      <motion.span
                        initial={isDisabled ? { width: '100%' } : { width: '0%' }}
                        animate={{ width: '100%' }}
                        transition={{
                          duration: isDisabled ? 0.01 : MOTION_DURATION.control,
                          ease: MOTION_EASING.decelerate,
                        }}
                        className="absolute left-0 top-1/2 -translate-y-1/2 h-[1.5px] bg-[var(--ff-text-muted)] pointer-events-none"
                      />
                    )}
                  </div>
                  <ThemeBadge tone={priorityTone[task.priority]}>{task.priority}</ThemeBadge>
                  <ThemeBadge tone="neutral">{task.category || 'General'}</ThemeBadge>
                  {task.recurrence && task.recurrence !== 'none' && (
                    <ThemeBadge tone="accent">
                      <Repeat className="w-3 h-3 mr-1" /> {task.recurrence}
                    </ThemeBadge>
                  )}
                </div>

                {task.description && (
                  <p className="text-xs text-[var(--ff-text-secondary)]">{task.description}</p>
                )}

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--ff-text-muted)]">
                  <span className="flex items-center gap-1 font-mono">
                    <Flame className="w-3.5 h-3.5 text-[var(--ff-warning)]" />
                    {task.completedPomodoros} / {task.estimatedPomodoros} pomodoros
                  </span>
                  {task.dueDate && (
                    <span className="flex items-center gap-1 font-mono">
                      <Calendar className="w-3.5 h-3.5" />
                      Due {task.dueDate}
                    </span>
                  )}
                  {subTotal > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedSubtasks((prev) => ({ ...prev, [task.id]: !prev[task.id] }))
                      }
                      className="inline-flex items-center gap-1 font-semibold text-[var(--ff-accent-text)] hover:underline cursor-pointer select-none"
                      aria-expanded={!collapsedSubtasks[task.id]}
                    >
                      <span>Subtasks: {subDone}/{subTotal}</span>
                      <ChevronDown
                        className={`w-3 h-3 transition-transform duration-200 ${
                          !collapsedSubtasks[task.id] ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  )}
                </div>

                {subTotal > 0 && (
                  <MotionAccordion isOpen={!collapsedSubtasks[task.id]}>
                    <div className="space-y-1.5 pt-1.5">
                      {task.subtasks!.map((sub) => (
                        <label
                          key={sub.id}
                          className="flex items-center gap-2 text-xs text-[var(--ff-text-secondary)] cursor-pointer select-none group"
                        >
                          <span
                            className="w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-all duration-150 group-hover:border-[var(--ff-accent)]"
                            style={{
                              borderColor: sub.done ? 'var(--ff-success)' : 'var(--ff-border-color)',
                              backgroundColor: sub.done
                                ? 'color-mix(in oklab, var(--ff-success) 15%, transparent)'
                                : 'transparent',
                            }}
                          >
                            <AnimatedCheckmark
                              checked={sub.done}
                              size={10}
                              strokeWidth={2.5}
                              color="var(--ff-success)"
                            />
                          </span>
                          <input
                            type="checkbox"
                            checked={sub.done}
                            onChange={() => void toggleSubtaskInline(task, sub.id)}
                            className="sr-only"
                          />
                          <span
                            className={`transition-colors duration-150 ${
                              sub.done ? 'line-through text-[var(--ff-text-muted)]' : ''
                            }`}
                          >
                            {sub.title}
                          </span>
                        </label>
                      ))}
                    </div>
                  </MotionAccordion>
                )}

                <AnimatedProgressBar
                  value={task.completedPomodoros}
                  max={Math.max(1, task.estimatedPomodoros)}
                  heightClass="h-1.5"
                  tone={isCompleted ? 'success' : 'accent'}
                  ariaLabel={`${task.title} pomodoro progress`}
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={() => void handleToggleImportant(task)}
                className={`p-2 rounded-lg transition-colors ${
                  isTaskImportant(task)
                    ? 'text-amber-400 bg-amber-500/15 hover:bg-amber-500/25'
                    : 'text-[var(--ff-text-muted)] hover:text-amber-400 hover:bg-[var(--ff-surface-hover)]'
                }`}
                title={isTaskImportant(task) ? 'Remove Important mark' : 'Mark as Important'}
                aria-label={isTaskImportant(task) ? `Unmark ${task.title} as important` : `Mark ${task.title} as important`}
              >
                <Star className={`w-4 h-4 ${isTaskImportant(task) ? 'fill-amber-400' : ''}`} />
              </button>
              {!isCompleted && (
                <ThemeButton
                  variant="secondary"
                  size="xs"
                  onClick={() => handleStartFocusOnTask(task)}
                >
                  <Play className="w-3 h-3 fill-current" /> Focus
                </ThemeButton>
              )}
              <button
                type="button"
                onClick={() => openEditModal(task)}
                className="p-2 text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)] rounded-lg"
                aria-label={`Edit ${task.title}`}
              >
                <Edit2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(task)}
                className="p-2 text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)] hover:bg-[var(--ff-danger-soft)] rounded-lg"
                aria-label={`Move ${task.title} to Trash`}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </ThemeCard>
        </SwipeableRow>
      </motion.div>
    );
  };

  const [moreViewsOpen, setMoreViewsOpen] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);

  return (
    <div className="flex flex-col" style={{ gap: 'var(--ff-section-gap)' }}>
      {/* View Switcher & Primary Toolbar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-1.5 max-w-full">
          {(
            [
              { id: 'list', label: 'List', icon: List },
              { id: 'today', label: 'Today', icon: Clock },
              { id: 'upcoming', label: 'Upcoming', icon: Calendar },
              { id: 'kanban', label: 'Kanban', icon: Columns },
              { id: 'completed', label: 'Completed', icon: History },
            ] as const
          ).map((v) => {
            const Icon = v.icon;
            const active = viewMode === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setViewMode(v.id)}
                className="relative inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold border transition-colors whitespace-nowrap shrink-0"
                style={{
                  borderRadius: 'var(--ff-radius-button)',
                  borderColor: active ? 'var(--ff-accent-border)' : 'var(--ff-border-color)',
                  background: active ? 'var(--ff-accent-soft)' : 'var(--ff-surface-subtle)',
                  color: active ? 'var(--ff-accent-text)' : 'var(--ff-text-secondary)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{v.label}</span>
              </button>
            );
          })}

          <div className="relative">
            <ThemeButton
              variant={(['important', 'eisenhower', 'timeline', 'calendar'] as TaskViewMode[]).includes(viewMode) ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setMoreViewsOpen((v) => !v)}
              aria-expanded={moreViewsOpen}
            >
              <span>More Views</span>
            </ThemeButton>
            {moreViewsOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-44 rounded-xl bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)] shadow-xl p-1.5 z-40 space-y-1">
                {(
                  [
                    { id: 'important', label: `Important${importantCount > 0 ? ` (${importantCount})` : ''}`, icon: Star },
                    { id: 'eisenhower', label: 'Matrix', icon: LayoutGrid },
                    { id: 'timeline', label: 'Timeline', icon: CalendarDays },
                    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
                  ] as const
                ).map((v) => {
                  const Icon = v.icon;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => { setViewMode(v.id); setMoreViewsOpen(false); }}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                        viewMode === v.id ? 'bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]' : 'text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{v.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ThemeButton variant="primary" size="sm" onClick={openCreateModal}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add Task</span>
          </ThemeButton>

          <div className="relative">
            <ThemeButton
              variant="secondary"
              size="sm"
              onClick={() => setMoreActionsOpen((v) => !v)}
              aria-expanded={moreActionsOpen}
            >
              <span>More</span>
            </ThemeButton>
            {moreActionsOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-48 rounded-xl bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)] shadow-xl p-1.5 z-40 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectionMode((prev) => !prev);
                    setSelectedIds([]);
                    setMoreActionsOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{selectionMode ? 'Cancel Select' : 'Bulk Select'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setTrashModalOpen(true); setMoreActionsOpen(false); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Trash</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setSheetImportOpen(true); setMoreActionsOpen(false); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Import Sheet</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setSyllabusModalOpen(true); setMoreActionsOpen(false); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-accent-indigo" />
                  <span>Syllabus to Task</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Stale Cache Notice */}
      {isStale && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-500 text-xs font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Cached tasks: Displaying previously saved tasks while reconnecting.</span>
          </div>
          <button
            onClick={() => loadTasks()}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 transition-colors text-xs font-semibold shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Refresh</span>
          </button>
        </div>
      )}

      {/* Overdue Task Carry-Forward Banner */}
      {overdueTasks.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
            <div className="text-xs">
              <span className="font-bold text-[var(--ff-text-primary)]">
                {overdueTasks.length} Overdue Task{overdueTasks.length > 1 ? 's' : ''}
              </span>
              <span className="text-[var(--ff-text-muted)] ml-1.5 hidden sm:inline">
                Keep your agenda realistic by carrying them forward to today.
              </span>
            </div>
          </div>

          <ThemeButton
            variant="secondary"
            size="xs"
            onClick={handleCarryForwardOverdue}
            disabled={isCarryingForward}
            className="text-xs font-semibold text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/20 shrink-0"
          >
            {isCarryingForward ? 'Updating...' : `Carry Forward All to Today (${overdueTasks.length})`}
          </ThemeButton>
        </div>
      )}

      {/* Quick Inline Task Bar (Deterministic Parser) */}
      <div className="space-y-1.5">
        <form
          onSubmit={handleQuickAddTask}
          className="flex items-center gap-2 p-2 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-card)] focus-within:border-[var(--ff-accent)] focus-within:ring-2 focus-within:ring-[var(--ff-accent-soft)] transition-all"
        >
          <Plus className="w-4 h-4 text-[var(--ff-accent-text)] shrink-0 ml-1.5" />
          <input
            type="text"
            value={quickTaskTitle}
            onChange={(e) => setQuickTaskTitle(e.target.value)}
            placeholder="Quick add: e.g. Finish DBMS lab tomorrow #high @Learning ~3p"
            className="bg-transparent text-xs text-[var(--ff-text-primary)] placeholder-[var(--ff-text-muted)] focus:outline-none flex-1 min-w-0"
          />
          <ThemeButton
            type="submit"
            variant="primary"
            size="xs"
            disabled={!quickTaskTitle.trim() || isSubmittingQuick}
          >
            {isSubmittingQuick ? 'Adding...' : 'Add'}
          </ThemeButton>
        </form>
        {parsedQuickPreview?.hasTokens && (
          <div className="flex flex-wrap items-center gap-1.5 px-2 text-[11px]">
            <span className="text-[var(--ff-text-muted)]">Parsed:</span>
            <span className="font-semibold text-[var(--ff-text-primary)] truncate max-w-[260px]">
              {parsedQuickPreview.title}
            </span>
            {parsedQuickPreview.detectedBadges.map((b) => (
              <ThemeBadge key={b} tone="accent">
                {b}
              </ThemeBadge>
            ))}
          </div>
        )}
      </div>

      {/* Bulk Selection Action Bar */}
      {selectionMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)]">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ff-text-primary)]">
            <span>{selectedIds.length} selected</span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.length === visibleTasks.length ? [] : visibleTasks.map((t) => t.id)
                )
              }
              className="underline text-[var(--ff-accent-text)] hover:opacity-80"
            >
              {selectedIds.length === visibleTasks.length ? 'Clear all' : `Select all (${visibleTasks.length})`}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <ThemeButton
              variant="secondary"
              size="xs"
              disabled={selectedIds.length === 0 || isBulkRunning}
              onClick={() => void handleBulkAction('important')}
            >
              ⭐ Important
            </ThemeButton>
            <ThemeButton
              variant="secondary"
              size="xs"
              disabled={selectedIds.length === 0 || isBulkRunning}
              onClick={() => void handleBulkAction('complete')}
            >
              Complete
            </ThemeButton>
            <ThemeButton
              variant="secondary"
              size="xs"
              disabled={selectedIds.length === 0 || isBulkRunning}
              onClick={() => void handleBulkAction('today')}
            >
              Due Today
            </ThemeButton>
            <ThemeButton
              variant="secondary"
              size="xs"
              disabled={selectedIds.length === 0 || isBulkRunning}
              onClick={() => void handleBulkAction('tomorrow')}
            >
              Tomorrow
            </ThemeButton>
            <ThemeButton
              variant="danger"
              size="xs"
              disabled={selectedIds.length === 0 || isBulkRunning}
              onClick={() => void handleBulkAction('delete')}
            >
              Trash
            </ThemeButton>
          </div>
        </div>
      )}

      {/* Search & Multi-Filter Row */}
      <ThemeCard className="p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div className="md:col-span-6 relative">
          <Search className="w-4 h-4 text-[var(--ff-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tasks by title, description, or category..."
            className="ff-input w-full pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <div className="md:col-span-3">
          <ThemeSelect
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="text-xs"
            aria-label="Filter by category"
          >
            <option value="ALL">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </ThemeSelect>
        </div>
        <div className="md:col-span-3">
          <ThemeSelect
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | Task['priority'])}
            className="text-xs"
            aria-label="Filter by priority"
          >
            <option value="all">All Priorities</option>
            <option value="high">High Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="low">Low Priority</option>
          </ThemeSelect>
        </div>
        <div className="md:col-span-12 flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--ff-border-color)]/60">
          {(
            [
              { id: 'all', label: 'All Sources' },
              { id: 'manual', label: 'Manual' },
              { id: 'study', label: 'Study' },
              { id: 'habit', label: 'Habit' },
              { id: 'health', label: 'Health' },
              { id: 'overdue', label: 'Overdue' },
            ] as const
          ).map((src) => {
            const active = sourceFilter === src.id;
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => setSourceFilter(src.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent-border)] text-[var(--ff-accent-text)]'
                    : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:bg-[var(--ff-surface-hover)]'
                }`}
              >
                {src.label}
              </button>
            );
          })}
        </div>
      </ThemeCard>

      {/* Main View Canvas */}
      <SkeletonCrossfade
        loading={loading && tasks.length === 0}
        skeleton={<SkeletonList rows={4} />}
        contentKey={viewMode}
      >
        {loadError && tasks.length === 0 ? (
          <ThemeCard className="p-8 text-center my-6">
            <div className="max-w-md mx-auto flex flex-col items-center">
              <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mb-4">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-[var(--ff-text-primary)] mb-1">
                Unable to Load Tasks
              </h3>
              <p className="text-sm text-[var(--ff-text-muted)] mb-5">
                {loadError}
              </p>
              <ThemeButton variant="primary" size="sm" onClick={() => loadTasks()}>
                <RotateCcw className="w-4 h-4 mr-2" />
                <span>Retry Connection</span>
              </ThemeButton>
            </div>
          </ThemeCard>
        ) : viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3" style={{ gap: 'var(--ff-grid-gap)' }}>
          {(
            [
              { id: 'todo', label: 'To Do' },
              { id: 'in_progress', label: 'In Progress' },
              { id: 'completed', label: 'Completed' },
            ] as const
          ).map((col) => {
            const colTasks = baseFiltered.filter((t) => t.status === col.id);
            return (
              <ThemeCard
                key={col.id}
                variant="default"
                tilt={false}
                className="space-y-3 min-h-[320px]"
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggedTaskId) {
                    const target = tasks.find((t) => t.id === draggedTaskId);
                    if (target && target.status !== col.id) {
                      void toggleTaskStatus(target, col.id);
                    }
                    setDraggedTaskId(null);
                  }
                }}
              >
                <div className="flex items-center justify-between pb-2 border-b border-[var(--ff-border-color)]">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--ff-text-primary)]">
                    {col.label}
                  </h3>
                  <ThemeBadge tone={col.id === 'completed' ? 'success' : 'accent'}>
                    {colTasks.length}
                  </ThemeBadge>
                </div>
                <div className="space-y-2.5 max-h-[620px] overflow-y-auto pr-1">
                  {colTasks.map((t) => (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={() => setDraggedTaskId(t.id)}
                      className="ff-card ff-card-interactive p-3 space-y-2 cursor-grab transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--ff-text-primary)]">
                          {t.title}
                        </span>
                        <ThemeBadge tone={priorityTone[t.priority]}>{t.priority}</ThemeBadge>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[var(--ff-text-muted)]">
                        <span>{t.category || 'General'}</span>
                        <span>{t.dueDate || 'No date'}</span>
                      </div>
                      <div className="flex flex-wrap gap-1 pt-1">
                        {col.id !== 'todo' && (
                          <button
                            type="button"
                            onClick={() => void toggleTaskStatus(t, 'todo')}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded border border-[var(--ff-border-color)]"
                          >
                            To Do
                          </button>
                        )}
                        {col.id !== 'in_progress' && (
                          <button
                            type="button"
                            onClick={() => void toggleTaskStatus(t, 'in_progress')}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded border border-[var(--ff-border-color)]"
                          >
                            In Progress
                          </button>
                        )}
                        {col.id !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => void toggleTaskStatus(t, 'completed')}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[var(--ff-success-soft)] text-[var(--ff-success)]"
                          >
                            Complete
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </ThemeCard>
            );
          })}
        </div>
      ) : viewMode === 'eisenhower' ? (
        (() => {
          const urgentCutoff = addDaysIso(todayStr, 2);
          const openTasks = baseFiltered.filter((t) => t.status !== 'completed');
          const isUrgent = (t: Task) => Boolean(t.dueDate) && (t.dueDate as string) <= urgentCutoff;
          const isImp = (t: Task) => isTaskImportant(t) || t.priority === 'high';
          const quadrants = [
            {
              id: 'q1',
              title: 'Q1 · Do First',
              subtitle: 'Urgent & Important',
              tone: 'danger' as const,
              items: openTasks.filter((t) => isImp(t) && isUrgent(t)),
              dropUpdate: { priority: 'high' as const, important: true, dueDate: todayStr },
            },
            {
              id: 'q2',
              title: 'Q2 · Schedule',
              subtitle: 'Important, Not Urgent',
              tone: 'accent' as const,
              items: openTasks.filter((t) => isImp(t) && !isUrgent(t)),
              dropUpdate: { priority: 'high' as const, important: true, dueDate: addDaysIso(todayStr, 4) },
            },
            {
              id: 'q3',
              title: 'Q3 · Quick Win / Delegate',
              subtitle: 'Urgent, Not Important',
              tone: 'warning' as const,
              items: openTasks.filter((t) => !isImp(t) && isUrgent(t)),
              dropUpdate: { priority: 'medium' as const, important: false, dueDate: todayStr },
            },
            {
              id: 'q4',
              title: 'Q4 · Later / Backlog',
              subtitle: 'Not Urgent, Not Important',
              tone: 'neutral' as const,
              items: openTasks.filter((t) => !isImp(t) && !isUrgent(t)),
              dropUpdate: { priority: 'low' as const, important: false, dueDate: addDaysIso(todayStr, 7) },
            },
          ];
          return (
            <div className="grid grid-cols-1 md:grid-cols-2" style={{ gap: 'var(--ff-grid-gap)' }}>
              {quadrants.map((q) => (
                <ThemeCard
                  key={q.id}
                  variant="default"
                  tilt={false}
                  className="space-y-3 min-h-[240px]"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (!draggedTaskId) return;
                    const dragged = tasks.find((t) => t.id === draggedTaskId);
                    setDraggedTaskId(null);
                    if (!dragged) return;
                    void api
                      .updateTask(dragged.id, q.dropUpdate)
                      .then(() => {
                        showToast(`Moved ${dragged.title} to ${q.title}`, 'info');
                        triggerRefresh();
                        loadTasks();
                      })
                      .catch(() => showToast('Failed to move task', 'error'));
                  }}
                >
                  <div className="flex items-center justify-between pb-2 border-b border-[var(--ff-border-color)]">
                    <div>
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--ff-text-primary)]">
                        {q.title}
                      </h3>
                      <p className="text-[11px] text-[var(--ff-text-muted)]">{q.subtitle}</p>
                    </div>
                    <ThemeBadge tone={q.tone}>{q.items.length}</ThemeBadge>
                  </div>
                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {q.items.length === 0 ? (
                      <p className="text-xs text-[var(--ff-text-muted)] py-6 text-center">
                        Drop a task here
                      </p>
                    ) : (
                      q.items.map((t) => (
                        <div
                          key={t.id}
                          draggable
                          onDragStart={() => setDraggedTaskId(t.id)}
                          className="ff-card ff-card-interactive p-2.5 flex items-center justify-between gap-2 cursor-grab"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[var(--ff-text-primary)] truncate">
                              {t.title}
                            </p>
                            <p className="text-[10px] text-[var(--ff-text-muted)]">
                              {t.category || 'General'} · {t.dueDate || 'No date'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => void toggleTaskStatus(t, 'completed')}
                              className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[var(--ff-success-soft)] text-[var(--ff-success)]"
                            >
                              Done
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleStartFocusOnTask(t)}
                              className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]"
                            >
                              Focus
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </ThemeCard>
              ))}
            </div>
          );
        })()
      ) : viewMode === 'calendar' ? (
        <ThemeCard className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Current Month Task Schedule (
              {(() => {
                const [cy, cm] = todayStr.split('-').map(Number);
                return new Date(Date.UTC(cy, cm - 1, 1)).toLocaleDateString(undefined, {
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                });
              })()}
              )
            </h3>
            <span className="text-xs text-[var(--ff-text-muted)]">
              Click any dated task below to edit
            </span>
          </div>
          {(() => {
            const [year, monthOneBased] = todayStr.split('-').map(Number);
            const month = monthOneBased - 1;
            const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
            const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
            return (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                {Array.from({ length: daysInMonth }, (_, i) => {
                  const dayNum = i + 1;
                  const iso = `${monthPrefix}-${String(dayNum).padStart(2, '0')}`;
                  const dayTasks = baseFiltered.filter((t) => t.dueDate === iso);
                  const isToday = iso === todayStr;
                  return (
                    <div
                      key={iso}
                      className="p-2 border min-h-[82px] flex flex-col gap-1"
                      style={{
                        borderRadius: 'var(--ff-radius-button)',
                        borderColor: isToday ? 'var(--ff-accent)' : 'var(--ff-border-color)',
                        background: isToday ? 'var(--ff-accent-soft)' : 'var(--ff-surface-subtle)',
                      }}
                    >
                      <span className="text-[11px] font-mono font-bold text-[var(--ff-text-primary)]">
                        {dayNum}
                      </span>
                      {dayTasks.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => openEditModal(t)}
                          className="text-left text-[10px] font-semibold px-1.5 py-0.5 rounded truncate bg-[var(--ff-card-bg)] border border-[var(--ff-border-color)]"
                          style={{
                            textDecoration: t.status === 'completed' ? 'line-through' : 'none',
                          }}
                        >
                          {t.title}
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </ThemeCard>
      ) : visibleTasks.length === 0 ? (
        <ThemeCard>
          <EmptyStateIllustration
            icon={<CheckSquare className="w-7 h-7" />}
            title="No tasks match this view"
            description="Use + Add Task in the toolbar above or adjust your filters to organize deep focus sprints."
          />
        </ThemeCard>
      ) : (
        <div className="space-y-3">
          <AnimatePresence initial={false} mode="popLayout">
            {visibleTasks.map((task) => renderTaskCard(task, viewMode === 'list'))}
          </AnimatePresence>
        </div>
      )}
      </SkeletonCrossfade>

      {/* Task Composer / Editor Modal */}
      <ThemeModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingTask ? 'Edit Task & Checklist' : 'Create New Task'}
        subtitle="Set priority, category, recurrence, and subtasks"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)]">
              Task Title *
            </label>
            <ThemeInput
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Audit Q4 expense categories"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)]">
              Notes / Context
            </label>
            <ThemeTextarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional acceptance criteria or context"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Priority
              </label>
              <ThemeSelect
                value={priority}
                onChange={(e) => setPriority(e.target.value as Task['priority'])}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </ThemeSelect>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Category
              </label>
              <ThemeSelect value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </ThemeSelect>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Recurrence
              </label>
              <ThemeSelect
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value as TaskRecurrence)}
              >
                <option value="none">One-Time</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </ThemeSelect>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Est. Pomodoros
              </label>
              <ThemeInput
                type="number"
                min="1"
                max="50"
                value={estimatedPomodoros}
                onChange={(e) => setEstimatedPomodoros(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Due Date
              </label>
              <ThemeInput
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Workflow Status
              </label>
              <ThemeSelect
                value={status}
                onChange={(e) => setStatus(e.target.value as Task['status'])}
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </ThemeSelect>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-[var(--ff-text-primary)] cursor-pointer select-none p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
            <input
              type="checkbox"
              checked={isImportantDraft}
              onChange={(e) => setIsImportantDraft(e.target.checked)}
              className="w-4 h-4 accent-amber-400 rounded"
            />
            <Star className={`w-3.5 h-3.5 ${isImportantDraft ? 'text-amber-400 fill-amber-400' : 'text-[var(--ff-text-muted)]'}`} />
            <span>Mark as Important (pins to Important tab &amp; Q1/Q2 Matrix)</span>
          </label>

          {/* Subtasks Editor */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block">
              Subtasks / Checklist ({subtasks.length})
            </label>
            <div className="flex gap-2">
              <ThemeInput
                value={newSubtaskTitle}
                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addDraftSubtask();
                  }
                }}
                placeholder="Add checklist step..."
              />
              <ThemeButton type="button" variant="secondary" size="sm" onClick={addDraftSubtask}>
                Add Step
              </ThemeButton>
            </div>
            {subtasks.length > 0 && (
              <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1">
                {subtasks.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[var(--ff-surface-subtle)] text-xs"
                  >
                    <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={s.done}
                        onChange={() =>
                          setSubtasks((prev) =>
                            prev.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x))
                          )
                        }
                      />
                      <span className="truncate">{s.title}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setSubtasks((prev) => prev.filter((x) => x.id !== s.id))}
                      className="text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                      aria-label="Remove subtask"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <ValidationMessage message={formError} tone="error" />
          <div className="flex items-center justify-end gap-2 pt-2">
            <ThemeButton variant="ghost" size="sm" onClick={() => setModalOpen(false)}>
              Cancel
            </ThemeButton>
            <ThemeButton type="submit" variant="primary" size="sm" loading={saving}>
              {editingTask ? 'Save Changes' : 'Create Task'}
            </ThemeButton>
          </div>
        </form>
      </ThemeModal>

      <SmartSyllabusTaskModal
        isOpen={syllabusModalOpen}
        onClose={() => setSyllabusModalOpen(false)}
        subjects={studySubjects}
        topics={studyTopics}
        tasks={tasks}
        onSuccess={(created) => {
          setTasks((prev) => [...created, ...prev]);
          triggerRefresh();
          loadTasks();
        }}
      />

      <UniversalSheetImportModal
        isOpen={sheetImportOpen}
        onClose={() => setSheetImportOpen(false)}
        target="tasks"
        onImported={() => loadTasks()}
      />

      {/* Reusable Exam-Hall & Travel Checklists */}
      <ReusableChecklistsCard />
    </div>
  );
};
