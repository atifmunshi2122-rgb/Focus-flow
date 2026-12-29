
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
  executeAutomationWorkflow,
  getAutomationTemplates,
  loadFlowAutomationsStore,
  validateAutomationWorkflow,
  type FlowAutomationWorkflow,
} from '../src/lib/flowAutomationEngine.ts';
import {
  loadSavedScenarios,
  saveScenarioDefinition,
  simulateFinanceScenario,
  simulateHabitScenario,
  simulateScheduleScenario,
  simulateStudyPlanScenario,
} from '../src/lib/whatIfSimulatorEngine.ts';

describe('Flow Automation Studio Engine', () => {
  it('templates always start as draft and never auto-activate', () => {
    const tpls = getAutomationTemplates('usr_1');
    assert.ok(tpls.length >= 5);
    for (const t of tpls) {
      assert.equal(t.status, 'draft');
      assert.equal(validateAutomationWorkflow(t).valid, true);
    }
  });

  it('rejects cyclic node graphs and unallowlisted actions/triggers', () => {
    const base = getAutomationTemplates('usr_1')[0];
    const cyclic: FlowAutomationWorkflow = {
      ...base,
      edges: [
        { id: 'e1', fromNodeId: base.nodes[0].id, toNodeId: base.nodes[1].id },
        { id: 'e2', fromNodeId: base.nodes[1].id, toNodeId: base.nodes[0].id },
      ],
    };
    const res = validateAutomationWorkflow(cyclic);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('cycle')));

    const badAction: FlowAutomationWorkflow = {
      ...base,
      actions: [{ id: 'x', type: 'delete_everything' as never, label: 'Bad', params: {} }],
    };
    assert.equal(validateAutomationWorkflow(badAction).valid, false);
  });

  it('enforces ownership, idempotency, loop prevention, and Level 3 approval gates', async () => {
    const wf: FlowAutomationWorkflow = {
      ...getAutomationTemplates('usr_owner')[1], // Focus Completion Flow (Level 3)
      status: 'active',
    };
    let store = loadFlowAutomationsStore('usr_owner');
    let executedCount = 0;
    const handlers = {
      onExecuteAction: () => {
        executedCount += 1;
        return { ok: true, detail: 'Executed' };
      },
    };

    // 1. Cross-owner blocked
    const wrongOwner = await executeAutomationWorkflow(
      store,
      wf,
      {
        eventId: 'ev_1',
        userId: 'usr_attacker',
        type: 'focus_session_completed',
        payload: { durationMinutes: 25 },
        userConfirmed: true,
      },
      handlers
    );
    assert.equal(wrongOwner.entry.status, 'failed');
    assert.equal(executedCount, 0);

    // 2. Self-trigger loop blocked
    const looped = await executeAutomationWorkflow(
      store,
      wf,
      {
        eventId: 'ev_loop',
        userId: 'usr_owner',
        type: 'focus_session_completed',
        payload: { durationMinutes: 25 },
        sourceAutomationId: wf.id,
        userConfirmed: true,
      },
      handlers
    );
    assert.equal(looped.entry.status, 'cancelled');
    assert.equal(executedCount, 0);

    // 3. Level 3 without confirmation -> awaiting_approval
    const unconfirmed = await executeAutomationWorkflow(
      store,
      wf,
      {
        eventId: 'ev_2',
        userId: 'usr_owner',
        type: 'focus_session_completed',
        payload: { durationMinutes: 30 },
        userConfirmed: false,
      },
      handlers
    );
    assert.equal(unconfirmed.entry.status, 'awaiting_approval');
    assert.equal(executedCount, 0);

    // 4. Level 3 with confirmation -> completed (2 actions)
    const confirmed = await executeAutomationWorkflow(
      store,
      wf,
      {
        eventId: 'ev_2',
        userId: 'usr_owner',
        type: 'focus_session_completed',
        payload: { durationMinutes: 30 },
        userConfirmed: true,
      },
      handlers
    );
    assert.equal(confirmed.entry.status, 'completed');
    assert.equal(executedCount, 2);
    store = confirmed.store;

    // 5. Duplicate event skipped (idempotent)
    const dup = await executeAutomationWorkflow(
      store,
      wf,
      {
        eventId: 'ev_2',
        userId: 'usr_owner',
        type: 'focus_session_completed',
        payload: { durationMinutes: 30 },
        userConfirmed: true,
      },
      handlers
    );
    assert.equal(dup.entry.status, 'skipped');
    assert.equal(executedCount, 2);
  });
});

describe('Isolated What-If Simulator Engine', () => {
  it('simulates Study scenarios deterministically and never fabricates missing durations', () => {
    const missing = simulateStudyPlanScenario({
      remainingTopicsCount: 24,
      pendingRevisionsCount: 3,
      estimatedMinutesPerTopic: null,
      dailyStudyMinutes: 120,
      studyDaysPerWeek: 5,
      todayStr: '2026-12-29',
    });
    assert.equal(missing.confidenceLabel, 'requires_user_input');
    assert.equal(missing.estimatedCompletionDate, null);

    const a = simulateStudyPlanScenario({
      remainingTopicsCount: 24,
      pendingRevisionsCount: 0,
      estimatedMinutesPerTopic: 60,
      dailyStudyMinutes: 60,
      studyDaysPerWeek: 5,
      examDate: '2027-01-15',
      todayStr: '2026-12-29',
    });
    const b = simulateStudyPlanScenario({
      remainingTopicsCount: 24,
      pendingRevisionsCount: 0,
      estimatedMinutesPerTopic: 60,
      dailyStudyMinutes: 120,
      studyDaysPerWeek: 6,
      examDate: '2027-01-15',
      todayStr: '2026-12-29',
    });

    assert.equal(a.isHypothetical, true);
    assert.ok(a.estimatedDaysNeeded! > b.estimatedDaysNeeded!);
    assert.equal(a.isAchievableBeforeExam, false);
    assert.equal(b.isAchievableBeforeExam, true);
  });

  it('detects schedule overload, habit feasibility, and finance projections hypothetically', () => {
    const sched = simulateScheduleScenario({
      baselineBusyMinutesPerDay: 480,
      extraBusyMinutesPerDay: 120,
      targetWorkMinutesPerDay: 360,
      focusSessionMinutes: 25,
      restMinutesPerDay: 120,
    });
    assert.equal(sched.overloaded, true);
    assert.equal(sched.overloadMinutes, 120);

    const habitBad = simulateHabitScenario({
      targetDaysPerWeek: 6,
      plannedRestDaysPerWeek: 2,
      simulatedMissedDaysPerMonth: 2,
    });
    assert.equal(habitBad.isTargetFeasible, false);

    const fin = simulateFinanceScenario({
      monthlyIncomePaise: 500000,
      baselineMonthlyExpensePaise: 400000,
      monthlyBudgetPaise: 450000,
      spendingAdjustmentPct: -20,
      plannedExtraExpensePaise: 0,
      savingsTargetPaise: 150000,
    });
    assert.equal(fin.isHypothetical, true);
    assert.equal(fin.projectedExpensePaise, 320000);
    assert.equal(fin.projectedBalancePaise, 180000);
    assert.equal(fin.meetsSavingsTarget, true);
  });

  it('saves scenario definitions strictly scoped by UID without altering real data', () => {
    saveScenarioDefinition('usr_sim_a', {
      id: 'scn_1',
      name: 'Exam Sprint',
      category: 'study',
      params: { dailyStudyMinutes: 120 },
    });
    assert.equal(loadSavedScenarios('usr_sim_a').length, 1);
    assert.equal(loadSavedScenarios('usr_sim_b').length, 0);
  });
});
