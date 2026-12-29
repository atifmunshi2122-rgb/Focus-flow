import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildActionableAnalyticsInsights,
  computeExecutiveKpis,
  computePeriodComparison,
  resolveAnalyticsPeriodBounds,
} from '../src/lib/analyticsIntelligenceEngine.ts';

describe('Analytics Intelligence Center', () => {
  it('computes valid equivalent period bounds and handles zero denominators safely', () => {
    const bounds = resolveAnalyticsPeriodBounds('this_month', '2024-03-15'); // leap year previous month Feb 2024
    assert.equal(bounds.currentStart, '2024-03-01');
    assert.equal(bounds.currentEnd, '2024-03-15');
    assert.equal(bounds.previousStart, '2024-02-01');
    assert.equal(bounds.previousEnd, '2024-02-15');

    const zeroPrev = computePeriodComparison(45, 0);
    assert.equal(zeroPrev.delta, 45);
    assert.equal(zeroPrev.pctChange, null);
    assert.equal(zeroPrev.trend, 'up');

    const normal = computePeriodComparison(60, 40);
    assert.equal(normal.pctChange, 50);
  });

  it('excludes incomplete/break focus sessions, archived habits, and incomplete study topics', () => {
    const kpis = computeExecutiveKpis({
      timeframe: 'this_week',
      todayStr: '2026-12-29',
      timezone: 'UTC',
      sessions: [
        { id: 's1', mode: 'work', completed: true, durationMinutes: 50, startedAt: '2026-12-29T09:00:00Z' } as never,
        { id: 's2', mode: 'work', completed: false, durationMinutes: 25, startedAt: '2026-12-29T10:00:00Z' } as never,
        { id: 's3', mode: 'break', completed: true, durationMinutes: 10, startedAt: '2026-12-29T10:30:00Z' } as never,
        { id: 's_prev', mode: 'work', completed: true, durationMinutes: 25, startedAt: '2026-12-27T09:00:00Z' } as never,
      ],
      tasks: [
        {
          id: 't1',
          userId: 'u1',
          title: 'Done Today',
          description: '',
          estimatedPomodoros: 1,
          completedPomodoros: 1,
          priority: 'high',
          status: 'completed',
          dueDate: '2026-12-29',
          completedAt: '2026-12-29T11:00:00Z',
          createdAt: '2026-12-29T08:00:00Z',
          updatedAt: '2026-12-29T11:00:00Z',
        },
        {
          id: 't2',
          userId: 'u1',
          title: 'Overdue',
          description: '',
          estimatedPomodoros: 1,
          completedPomodoros: 0,
          priority: 'high',
          status: 'todo',
          dueDate: '2026-12-27',
          createdAt: '2026-12-25T08:00:00Z',
          updatedAt: '2026-12-25T08:00:00Z',
        },
      ],
      habits: [
        { id: 'h1', title: 'Active', frequency: 'daily', completedDates: ['2026-12-28'] } as never,
        { id: 'h2', title: 'Archived', frequency: 'daily', archived: true, completedDates: [] } as never,
      ],
      studyTopics: [
        { id: 'st1', theory: true, practice: true } as never,
        { id: 'st2', theory: true, practice: false } as never,
      ],
      studyRevisions: [
        { id: 'sr1', nextRevisionAt: '2026-12-29', status: 'due' } as never,
      ],
    });

    assert.equal(kpis.focus.minutes, 50);
    assert.equal(kpis.focus.completedSessions, 1);
    assert.equal(kpis.focus.comparison.delta, 25);
    assert.equal(kpis.tasks.completed, 1);
    assert.equal(kpis.tasks.overdueCount, 1);
    assert.equal(kpis.study.completedTopics, 1);
    assert.equal(kpis.study.progressPct, 50);
    assert.equal(kpis.study.pendingRevisions, 1);
    assert.equal(kpis.habits.activeHabitsCount, 1);
    assert.equal(kpis.habits.eligibleSlots, 2); // Mon 28 + Tue 29
    assert.equal(kpis.habits.completedSlots, 1);
    assert.equal(kpis.habits.adherencePct, 50);

    const insights = buildActionableAnalyticsInsights({ kpis, expenses: [] });
    assert.ok(insights.some((i) => i.targetTab === 'study'));
    assert.ok(insights.some((i) => i.targetTab === 'tasks'));
    assert.ok(insights.every((i) => Boolean(i.dataSource && i.evidenceLabel)));
  });

  it('defaults AnalyticsReportsView to Executive Overview and isolates Finance failure from other domains', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/analytics/AnalyticsReportsView.tsx'),
      'utf8'
    );
    assert.match(src, /useState<[\s\S]*?'overview'[\s\S]*?>\('overview'\)/);
    assert.match(src, /setFinanceFailed\(!fsWrap\.ok\)/);
    assert.doesNotMatch(src, /const isPeriodEmpty =\s*!financeSummary \|\|/);
    assert.match(src, /GraphStudioView/);
    assert.match(src, /FocusFlowWrappedModal/);
    assert.match(src, /MonthlyWrappedCard/);
    assert.match(src, /UnifiedLifeHeatmapCard/);
  });
});
