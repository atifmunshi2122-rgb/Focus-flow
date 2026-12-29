import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}
if (typeof globalThis.window === 'undefined') {
  (globalThis as unknown as { window: { localStorage: Storage } }).window = {
    localStorage: globalThis.localStorage,
  };
}

import {
  computeWeeklyLifeReview,
  loadWeeklyReviewNotes,
  saveWeeklyReviewNotes,
} from '../src/lib/lifeReviewEngine.ts';

describe('Life Review & Personal Insights Engine', () => {
  it('computes unified 7-domain weekly summary, patterns, and goal alignment deterministically', () => {
    const report = computeWeeklyLifeReview({
      todayStr: '2026-12-29', // Tuesday; weekStart = 2026-12-28
      timezone: 'UTC',
      sessions: [
        {
          id: 's1',
          mode: 'work',
          durationMinutes: 50,
          completed: true,
          startedAt: '2026-12-28T09:00:00.000Z',
        } as never,
        {
          id: 's2',
          mode: 'work',
          durationMinutes: 40,
          completed: true,
          startedAt: '2026-12-29T09:30:00.000Z',
        } as never,
        {
          id: 's3',
          mode: 'work',
          durationMinutes: 30,
          completed: true,
          startedAt: '2026-12-29T10:30:00.000Z',
        } as never,
        {
          id: 's_prev',
          mode: 'work',
          durationMinutes: 60,
          completed: true,
          startedAt: '2026-12-22T09:00:00.000Z',
        } as never,
      ],
      tasks: [
        {
          id: 't1',
          userId: 'u1',
          title: 'Revise Trees',
          description: '',
          estimatedPomodoros: 1,
          completedPomodoros: 1,
          priority: 'high',
          status: 'completed',
          category: 'Study',
          dueDate: '2026-12-29',
          completedAt: '2026-12-29T11:00:00.000Z',
          createdAt: '2026-12-28T08:00:00.000Z',
          updatedAt: '2026-12-29T11:00:00.000Z',
        },
        {
          id: 't2',
          userId: 'u1',
          title: 'Overdue Tax Filing',
          description: '',
          estimatedPomodoros: 1,
          completedPomodoros: 0,
          priority: 'high',
          status: 'todo',
          dueDate: '2026-12-27',
          createdAt: '2026-12-25T08:00:00.000Z',
          updatedAt: '2026-12-25T08:00:00.000Z',
        },
      ],
      studyTopics: [
        {
          id: 'top_1',
          theory: true,
          practice: true,
          updatedAt: '2026-12-29T11:00:00.000Z',
        } as never,
      ],
      studyRevisions: [
        {
          id: 'r1',
          nextRevisionAt: '2026-12-29',
          status: 'due',
        } as never,
      ],
      habits: [
        {
          id: 'h1',
          title: 'Morning Walk',
          frequency: 'daily',
          bestStreakDays: 5,
          completedDates: ['2026-12-28', '2026-12-29'],
        } as never,
      ],
      incomes: [
        { id: 'inc_1', date: '2026-12-28', amountPaise: 500000 } as never,
      ],
      expenses: [
        { id: 'exp_1', date: '2026-12-28', categoryId: 'Food', amountPaise: 45000 } as never,
        { id: 'exp_2', date: '2026-12-29', categoryId: 'Books', amountPaise: 15000 } as never,
      ],
      opportunities: [
        {
          id: 'o1',
          status: 'applied',
          applicationDeadline: '2026-12-31',
        } as never,
      ],
      diaryEntries: [
        { id: 'd1', entryDate: '2026-12-29' } as never,
      ],
      fitnessActivitiesCount: 2,
    });

    assert.equal(report.focus.minutesThisWeek, 120);
    assert.equal(report.focus.minutesPrevWeek, 60);
    assert.equal(report.focus.deltaMinutes, 60);
    assert.equal(report.study.completedTopicsThisWeek, 1);
    assert.equal(report.study.pendingRevisions, 1);
    assert.equal(report.habits.completedSlots, 2);
    assert.equal(report.health.fitnessActivitiesThisWeek, 2);
    assert.equal(report.finance.expenseThisWeekPaise, 60000);
    assert.equal(report.finance.topSpendCategory, 'Food');
    assert.equal(report.career.appliedCount, 1);
    assert.equal(report.personal.diaryEntriesThisWeek, 1);
    assert.equal(report.goalAlignment.alignedTasks, 1);
    assert.equal(report.goalAlignment.unalignedTasks, 1);
    assert.equal(report.goalAlignment.alignmentRatePct, 50);

    assert.ok(report.patterns.some((p) => p.kind === 'peak_window'));
    assert.ok(report.patterns.some((p) => p.kind === 'overdue_tasks'));
    assert.ok(report.patterns.some((p) => p.kind === 'top_spend_category'));
  });

  it('persists weekly reflection notes idempotently per user and weekKey', () => {
    const uid = 'usr_review_test';
    const weekKey = '2026-12-28';
    saveWeeklyReviewNotes(uid, {
      weekKey,
      nextWeekPriorities: '1. Finish OS lab\n2. Daily 60m focus',
      userReflection: 'Morning blocks worked best.',
      updatedAt: '',
    });

    const loaded = loadWeeklyReviewNotes(uid, weekKey);
    assert.equal(loaded.nextWeekPriorities, '1. Finish OS lab\n2. Daily 60m focus');
    assert.equal(loaded.userReflection, 'Morning blocks worked best.');
    assert.ok(loaded.updatedAt);
  });
});
