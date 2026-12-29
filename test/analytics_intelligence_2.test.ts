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
  METRIC_DEFINITIONS,
  REPORT_TEMPLATES,
  buildCustomReportPreview,
  computeDomainDataCoverage,
  computePersonalBaselines,
  deleteTimelineAnnotation,
  loadTimelineAnnotations,
  saveTimelineAnnotation,
} from '../src/lib/analyticsIntelligence2Engine.ts';

describe('Analytics Intelligence 2.0', () => {
  it('computes personal weekly baselines, rolling average, and historical best with date range', () => {
    const baselines = computePersonalBaselines({
      todayStr: '2026-12-29',
      timezone: 'UTC',
      sessions: [
        { id: 's1', mode: 'work', completed: true, durationMinutes: 60, startedAt: '2026-12-29T09:00:00Z' } as never,
        { id: 's2', mode: 'work', completed: true, durationMinutes: 120, startedAt: '2026-12-21T09:00:00Z' } as never,
        { id: 's3', mode: 'work', completed: true, durationMinutes: 80, startedAt: '2026-12-14T09:00:00Z' } as never,
      ],
      tasks: [],
      habits: [],
    });

    const focus = baselines.find((b) => b.id === 'baseline_focus')!;
    assert.equal(focus.currentWeekValue, 60);
    assert.equal(focus.rollingWeeklyAverage, 100);
    assert.equal(focus.bestWeekValue, 120);
    assert.equal(focus.bestWeekRange, '2026-12-21 → 2026-12-27');
    assert.equal(focus.weeksObserved, 3);
    assert.equal(focus.deltaFromAverage, -40);
  });

  it('creates, edits, deletes, and isolates timeline annotations by UID', () => {
    saveTimelineAnnotation('usr_ann_a', {
      id: 'a1',
      title: 'End-Sem Exams',
      startDate: '2026-12-10',
      endDate: '2026-12-18',
      category: 'Academic',
    });
    saveTimelineAnnotation('usr_ann_a', {
      id: 'a2',
      title: 'Project Demo',
      startDate: '2026-12-10',
      category: 'Project',
    });

    assert.equal(loadTimelineAnnotations('usr_ann_a').length, 2);
    assert.equal(loadTimelineAnnotations('usr_ann_b').length, 0);

    // Edit a1
    saveTimelineAnnotation('usr_ann_a', {
      id: 'a1',
      title: 'End-Sem Exams (Updated)',
      startDate: '2026-12-10',
      endDate: '2026-12-19',
      category: 'Academic',
    });
    assert.equal(loadTimelineAnnotations('usr_ann_a').find((a) => a.id === 'a1')?.title, 'End-Sem Exams (Updated)');

    // Delete a2
    const afterDelete = deleteTimelineAnnotation('usr_ann_a', 'a2');
    assert.equal(afterDelete.length, 1);
  });

  it('evaluates independent domain coverage and excludes unavailable sources from custom report previews', () => {
    const coverage = computeDomainDataCoverage({
      sessions: [
        { id: 's1', mode: 'work', completed: true, durationMinutes: 30, startedAt: '2026-12-29T09:00:00Z' } as never,
      ],
      tasks: [],
      habits: [],
      incomes: [],
      expenses: [],
      studyTopics: [],
      studyRevisions: [],
      studyExams: [],
      financeUnavailable: true,
      monthlyBudgetConfigured: false,
    });

    const fin = coverage.find((c) => c.domain === 'finance')!;
    const foc = coverage.find((c) => c.domain === 'focus')!;
    assert.equal(fin.status, 'source_unavailable');
    assert.equal(foc.status, 'partial');

    const preview = buildCustomReportPreview(
      {
        templateId: 'monthly_life',
        ...REPORT_TEMPLATES.monthly_life,
      },
      'THIS MONTH',
      coverage,
      2
    );
    assert.ok(!preview.includedDomains.includes('finance'));
    assert.equal(preview.excludedDomains.length, 1);
    assert.equal(preview.excludedDomains[0].domain, 'finance');
    assert.equal(preview.annotationsCount, 2);
  });

  it('documents all 7 required metrics in METRIC_DEFINITIONS', () => {
    const required = [
      'focus_time',
      'task_completion_rate',
      'study_readiness',
      'habit_adherence',
      'budget_utilization',
      'savings_progress',
      'cross_domain_correlation',
    ] as const;

    for (const id of required) {
      const def = METRIC_DEFINITIONS[id];
      assert.ok(def.formula && def.dataSource && def.inclusionRules && def.exclusionRules);
    }
  });
});
