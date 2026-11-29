import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Plus, Sparkles, Target } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { computeExamReversePlans } from '../../lib/examReversePlanner.ts';
import { triggerHaptic } from '../../lib/haptics.ts';
import type { StudyExam, StudyTopic } from '../../types/study.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface ExamReversePlannerCardProps {
  exams: StudyExam[];
  topics: StudyTopic[];
}

export const ExamReversePlannerCard: React.FC<ExamReversePlannerCardProps> = ({
  exams,
  topics,
}) => {
  const { settings, showToast, triggerRefresh } = useApp();
  const todayStr = useMemo(
    () => getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
    [settings?.timezone]
  );

  const [bufferDays, setBufferDays] = useState<number>(3);
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [pushing, setPushing] = useState(false);

  const plans = useMemo(
    () =>
      computeExamReversePlans({
        exams,
        topics,
        todayStr,
        revisionBufferDays: bufferDays,
      }),
    [exams, topics, todayStr, bufferDays]
  );

  const activePlan =
    plans.find((p) => p.exam.id === selectedExamId) || plans[0] || null;

  if (!activePlan) return null;

  const handlePushQuotaToTasks = async () => {
    if (pushing || activePlan.todaysRecommendedTopics.length === 0) return;
    setPushing(true);
    try {
      let createdCount = 0;
      for (const topic of activePlan.todaysRecommendedTopics) {
        const title = `[${topic.subjectCode}] ${topic.subtopic || topic.topic}`;
        await api.createTask({
          title,
          description: `Reverse-planned for ${activePlan.exam.title} (${activePlan.exam.examDate}) · Unit: ${topic.unit || 'Syllabus'}`,
          priority: topic.priority === 'High' ? 'high' : topic.priority === 'Medium' ? 'medium' : 'low',
          category: 'Learning',
          dueDate: todayStr,
          estimatedPomodoros: 2,
          subjectCode: topic.subjectCode,
          topicId: topic.id,
        });
        createdCount++;
      }
      triggerHaptic('success');
      triggerRefresh();
      showToast(
        `Pushed ${createdCount} syllabus topic${createdCount === 1 ? '' : 's'} to Today's Tasks!`,
        'success'
      );
    } catch {
      showToast('Failed to push topics to Tasks', 'error');
    } finally {
      setPushing(false);
    }
  };

  const statusTone =
    activePlan.status === 'complete'
      ? 'success'
      : activePlan.status === 'on_track'
      ? 'accent'
      : activePlan.status === 'tight'
      ? 'warning'
      : 'danger';

  return (
    <ThemeCard className="p-4 sm:p-5 space-y-4 border-[var(--ff-accent-border)]/70">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-bold text-[var(--ff-text-primary)]">
                Exam Syllabus Reverse-Planner
              </h3>
              <ThemeBadge tone={statusTone}>
                {activePlan.status === 'complete'
                  ? '100% Ready'
                  : `${activePlan.dailyQuota} topic${activePlan.dailyQuota === 1 ? '' : 's'}/day`}
              </ThemeBadge>
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Auto-calculates your daily syllabus quota to finish before revision buffer
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {plans.length > 1 && (
            <select
              value={activePlan.exam.id}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              aria-label="Select exam for reverse plan"
            >
              {plans.map((p) => (
                <option key={p.exam.id} value={p.exam.id}>
                  {p.exam.title} ({p.daysLeft}d)
                </option>
              ))}
            </select>
          )}

          <select
            value={bufferDays}
            onChange={(e) => setBufferDays(Number(e.target.value))}
            className="px-2.5 py-1.5 text-xs rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            aria-label="Revision buffer days"
          >
            <option value={0}>0d buffer</option>
            <option value={3}>3d revision buffer</option>
            <option value={5}>5d revision buffer</option>
            <option value={7}>7d revision buffer</option>
          </select>
        </div>
      </div>

      {/* Deterministic Quota Summary Strip */}
      <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 text-xs">
          {activePlan.remainingTopics.length === 0 ? (
            <p className="font-semibold text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              All {activePlan.totalMatchingTopics} syllabus topics for {activePlan.exam.title} are mastered! Focus on PYQs &amp; revision.
            </p>
          ) : (
            <>
              <p className="text-[var(--ff-text-primary)] font-semibold">
                Finish <span className="font-mono text-[var(--ff-accent-text)] font-extrabold">{activePlan.dailyQuota}</span> topic{activePlan.dailyQuota === 1 ? '' : 's'}/day for the next <span className="font-mono font-bold">{activePlan.effectiveStudyDays}</span> day{activePlan.effectiveStudyDays === 1 ? '' : 's'}
              </p>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                {activePlan.remainingTopics.length} remaining of {activePlan.totalMatchingTopics} topics · {activePlan.daysLeft}d to {activePlan.exam.title} ({activePlan.bufferDays}d pure revision buffer)
              </p>
            </>
          )}
        </div>

        {activePlan.todaysRecommendedTopics.length > 0 && (
          <ThemeButton
            variant="primary"
            size="sm"
            loading={pushing}
            loadingText="Pushing..."
            onClick={() => void handlePushQuotaToTasks()}
            className="shrink-0 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Push {activePlan.todaysRecommendedTopics.length} to Today&apos;s Tasks</span>
          </ThemeButton>
        )}
      </div>

      {/* Today's Recommended Topics */}
      {activePlan.todaysRecommendedTopics.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] flex items-center gap-1.5">
            <Target className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
            <span>Today&apos;s Priority Syllabus Quota ({activePlan.todaysRecommendedTopics.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {activePlan.todaysRecommendedTopics.map((t) => (
              <div
                key={t.id}
                className="px-3 py-2 rounded-xl bg-[var(--ff-surface-muted)]/60 border border-[var(--ff-border-color)] flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-[var(--ff-text-primary)] truncate block">
                    {t.subtopic || t.topic}
                  </span>
                  <span className="text-[10px] text-[var(--ff-text-muted)] font-mono">
                    {t.subjectCode} · {t.unit || 'Unit'}
                  </span>
                </div>
                <ThemeBadge
                  tone={t.priority === 'High' ? 'danger' : t.priority === 'Medium' ? 'warning' : 'neutral'}
                >
                  {t.priority}
                </ThemeBadge>
              </div>
            ))}
          </div>
        </div>
      )}
    </ThemeCard>
  );
};
