import React, { useMemo, useState } from 'react';
import { CalendarClock, FlaskConical, Flame, GraduationCap, Save, Wallet } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import type { CurrencyCode, ExpenseTransaction, Habit, IncomeTransaction } from '../../types/index.ts';
import { clientDataCache } from '../../lib/dataCache.ts';
import { formatCurrency, toPaise } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  loadSavedScenarios,
  saveScenarioDefinition,
  simulateFinanceScenario,
  simulateHabitScenario,
  simulateScheduleScenario,
  simulateStudyPlanScenario,
  type ScenarioCategory,
} from '../../lib/whatIfSimulatorEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

interface WhatIfSimulatorPanelProps {
  habits: Habit[];
  incomes: IncomeTransaction[];
  expenses: ExpenseTransaction[];
  currency: CurrencyCode;
}

export const WhatIfSimulatorPanel: React.FC<WhatIfSimulatorPanelProps> = ({
  habits,
  incomes,
  expenses,
  currency,
}) => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE);

  const [category, setCategory] = useState<ScenarioCategory | 'saved'>('study');
  const [savedScenarios, setSavedScenarios] = useState(() => loadSavedScenarios(uid));

  // Study baseline from read-only cache
  const studyTopics = clientDataCache.getStudyTopics() || [];
  const studyRevisions = clientDataCache.getStudyRevisions() || [];
  const remainingTopicsDefault = Math.max(
    0,
    studyTopics.filter((t) => !t.deletedAt && (!t.theory || !t.practice)).length
  );
  const pendingRevisionsDefault = studyRevisions.filter(
    (r) => !r.deletedAt && r.status !== 'mastered' && r.nextRevisionAt <= todayStr
  ).length;

  // Scenario A & B Study params
  const [minsPerTopic, setMinsPerTopic] = useState('45');
  const [studyMinsA, setStudyMinsA] = useState('60');
  const [studyDaysA, setStudyDaysA] = useState('5');
  const [studyMinsB, setStudyMinsB] = useState('120');
  const [studyDaysB, setStudyDaysB] = useState('6');
  const [examDate, setExamDate] = useState('');

  // Schedule params
  const [busyMins, setBusyMins] = useState('240');
  const [extraBusyMins, setExtraBusyMins] = useState('60');
  const [targetWorkMins, setTargetWorkMins] = useState('300');
  const [restMins, setRestMins] = useState('90');

  // Habit params
  const [habitTargetDays, setHabitTargetDays] = useState('5');
  const [habitRestDays, setHabitRestDays] = useState('2');
  const [habitMissedMonth, setHabitMissedMonth] = useState('2');

  // Finance params
  const monthPrefix = todayStr.slice(0, 7);
  const monthIncomePaise = incomes
    .filter((i) => !i.deletedAt && i.date.startsWith(monthPrefix))
    .reduce((s, i) => s + (i.amountPaise || 0), 0);
  const monthExpensePaise = expenses
    .filter((e) => !e.deletedAt && e.date.startsWith(monthPrefix))
    .reduce((s, e) => s + (e.amountPaise || 0), 0);
  const [spendAdjPct, setSpendAdjPct] = useState('-15');
  const [extraSpendRupees, setExtraSpendRupees] = useState('0');
  const [savingsTargetRupees, setSavingsTargetRupees] = useState('5000');

  const studyResA = useMemo(
    () =>
      simulateStudyPlanScenario({
        remainingTopicsCount: remainingTopicsDefault,
        pendingRevisionsCount: pendingRevisionsDefault,
        estimatedMinutesPerTopic: Number(minsPerTopic) > 0 ? Number(minsPerTopic) : null,
        dailyStudyMinutes: Number(studyMinsA) || 0,
        studyDaysPerWeek: Number(studyDaysA) || 0,
        examDate: examDate || undefined,
        todayStr,
      }),
    [remainingTopicsDefault, pendingRevisionsDefault, minsPerTopic, studyMinsA, studyDaysA, examDate, todayStr]
  );

  const studyResB = useMemo(
    () =>
      simulateStudyPlanScenario({
        remainingTopicsCount: remainingTopicsDefault,
        pendingRevisionsCount: pendingRevisionsDefault,
        estimatedMinutesPerTopic: Number(minsPerTopic) > 0 ? Number(minsPerTopic) : null,
        dailyStudyMinutes: Number(studyMinsB) || 0,
        studyDaysPerWeek: Number(studyDaysB) || 0,
        examDate: examDate || undefined,
        todayStr,
      }),
    [remainingTopicsDefault, pendingRevisionsDefault, minsPerTopic, studyMinsB, studyDaysB, examDate, todayStr]
  );

  const scheduleRes = useMemo(
    () =>
      simulateScheduleScenario({
        baselineBusyMinutesPerDay: Number(busyMins) || 0,
        extraBusyMinutesPerDay: Number(extraBusyMins) || 0,
        targetWorkMinutesPerDay: Number(targetWorkMins) || 0,
        focusSessionMinutes: settings?.pomodoroWorkDuration || 25,
        restMinutesPerDay: Number(restMins) || 0,
      }),
    [busyMins, extraBusyMins, targetWorkMins, restMins, settings?.pomodoroWorkDuration]
  );

  const habitRes = useMemo(
    () =>
      simulateHabitScenario({
        targetDaysPerWeek: Number(habitTargetDays) || 0,
        plannedRestDaysPerWeek: Number(habitRestDays) || 0,
        simulatedMissedDaysPerMonth: Number(habitMissedMonth) || 0,
      }),
    [habitTargetDays, habitRestDays, habitMissedMonth]
  );

  const financeRes = useMemo(
    () =>
      simulateFinanceScenario({
        monthlyIncomePaise: monthIncomePaise,
        baselineMonthlyExpensePaise: monthExpensePaise,
        monthlyBudgetPaise: settings?.monthlyBudgetPaise || 0,
        spendingAdjustmentPct: Number(spendAdjPct) || 0,
        plannedExtraExpensePaise: toPaise(Number(extraSpendRupees) || 0),
        savingsTargetPaise: toPaise(Number(savingsTargetRupees) || 0),
      }),
    [monthIncomePaise, monthExpensePaise, settings?.monthlyBudgetPaise, spendAdjPct, extraSpendRupees, savingsTargetRupees]
  );

  const handleSaveCurrentScenario = () => {
    const activeCat: ScenarioCategory = category === 'saved' ? 'study' : category;
    const next = saveScenarioDefinition(uid, {
      id: `scn_${Date.now()}`,
      name: `${activeCat.toUpperCase()} Scenario (${todayStr})`,
      category: activeCat,
      params:
        activeCat === 'study'
          ? { minsPerTopic, studyMinsA, studyDaysA, studyMinsB, studyDaysB, examDate }
          : activeCat === 'schedule'
          ? { busyMins, extraBusyMins, targetWorkMins, restMins }
          : activeCat === 'habit'
          ? { habitTargetDays, habitRestDays, habitMissedMonth }
          : { spendAdjPct, extraSpendRupees, savingsTargetRupees },
    });
    setSavedScenarios(next);
    showToast('Scenario assumptions saved (real user data untouched)', 'success');
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Isolated What-If Simulator
            </h3>
            <ThemeBadge tone="warning">Hypothetical · Read-Only Baseline</ThemeBadge>
          </div>
          <p className="text-xs text-[var(--ff-text-muted)] mt-0.5">
            Explore study, schedule, habit, and finance scenarios in memory without changing any real FocusFlow data.
          </p>
        </div>
        <ThemeButton variant="secondary" size="sm" onClick={handleSaveCurrentScenario}>
          <Save className="w-3.5 h-3.5" /> Save Scenario
        </ThemeButton>
      </ThemeCard>

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: 'study', label: 'Study Scenarios', icon: GraduationCap },
            { id: 'schedule', label: 'Schedule Scenarios', icon: CalendarClock },
            { id: 'habit', label: `Habit Scenarios (${habits.length})`, icon: Flame },
            { id: 'finance', label: 'Finance Scenarios', icon: Wallet },
            { id: 'saved', label: `Saved (${savedScenarios.length})`, icon: Save },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <ThemeButton
              key={t.id}
              variant={category === t.id ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setCategory(t.id)}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </ThemeButton>
          );
        })}
      </div>

      {category === 'study' && (
        <div className="space-y-3">
          <ThemeCard className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Est. Mins / Topic</span>
              <ThemeInput type="number" min="5" value={minsPerTopic} onChange={(e) => setMinsPerTopic(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Target Exam Date (Optional)</span>
              <ThemeInput type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Scenario A: Mins/Day &amp; Days/Wk</span>
              <div className="flex gap-1.5">
                <ThemeInput type="number" value={studyMinsA} onChange={(e) => setStudyMinsA(e.target.value)} />
                <ThemeInput type="number" min="1" max="7" value={studyDaysA} onChange={(e) => setStudyDaysA(e.target.value)} />
              </div>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Scenario B: Mins/Day &amp; Days/Wk</span>
              <div className="flex gap-1.5">
                <ThemeInput type="number" value={studyMinsB} onChange={(e) => setStudyMinsB(e.target.value)} />
                <ThemeInput type="number" min="1" max="7" value={studyDaysB} onChange={(e) => setStudyDaysB(e.target.value)} />
              </div>
            </label>
          </ThemeCard>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[
              { title: 'Scenario A', res: studyResA },
              { title: 'Scenario B', res: studyResB },
            ].map((item) => (
              <ThemeCard key={item.title} className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[var(--ff-text-primary)]">{item.title}</span>
                  <ThemeBadge tone="neutral">{item.res.confidenceLabel.replace(/_/g, ' ')}</ThemeBadge>
                </div>
                <div className="text-xs space-y-1 text-[var(--ff-text-secondary)]">
                  <div>Weekly Capacity: <strong>{item.res.weeklyCapacityMinutes} min</strong></div>
                  <div>Est. Days Needed: <strong>{item.res.estimatedDaysNeeded ?? 'Needs input'}</strong></div>
                  <div>Est. Completion: <strong>{item.res.estimatedCompletionDate ?? '—'}</strong></div>
                  {item.res.isAchievableBeforeExam !== null && (
                    <div>
                      Exam Target:{' '}
                      <strong className={item.res.isAchievableBeforeExam ? 'text-emerald-400' : 'text-rose-400'}>
                        {item.res.isAchievableBeforeExam ? 'Achievable under assumptions' : 'Exceeds exam date'}
                      </strong>
                    </div>
                  )}
                </div>
                <ul className="text-[11px] text-[var(--ff-text-muted)] list-disc pl-4 space-y-0.5">
                  {item.res.assumptions.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </ThemeCard>
            ))}
          </div>
        </div>
      )}

      {category === 'schedule' && (
        <ThemeCard className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Baseline Busy (min/day)</span>
              <ThemeInput type="number" value={busyMins} onChange={(e) => setBusyMins(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Extra Busy (min/day)</span>
              <ThemeInput type="number" value={extraBusyMins} onChange={(e) => setExtraBusyMins(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Target Work (min/day)</span>
              <ThemeInput type="number" value={targetWorkMins} onChange={(e) => setTargetWorkMins(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Rest (min/day)</span>
              <ThemeInput type="number" value={restMins} onChange={(e) => setRestMins(e.target.value)} />
            </label>
          </div>
          <div className="text-xs space-y-1">
            <div>Available Window: <strong>{scheduleRes.availableMinutesAfterBusyAndRest} min/day</strong></div>
            <div>Feasible Focus Sessions: <strong>{scheduleRes.feasibleFocusSessionsPerDay}</strong></div>
            <div>
              Status:{' '}
              <strong className={scheduleRes.overloaded ? 'text-rose-400' : 'text-emerald-400'}>
                {scheduleRes.overloaded ? `Overloaded by ${scheduleRes.overloadMinutes} min` : 'Realistic'}
              </strong>
            </div>
          </div>
        </ThemeCard>
      )}

      {category === 'habit' && (
        <ThemeCard className="space-y-3">
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Target Days/Wk</span>
              <ThemeInput type="number" min="0" max="7" value={habitTargetDays} onChange={(e) => setHabitTargetDays(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Rest Days/Wk</span>
              <ThemeInput type="number" min="0" max="7" value={habitRestDays} onChange={(e) => setHabitRestDays(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Simulated Missed/Mo</span>
              <ThemeInput type="number" min="0" max="30" value={habitMissedMonth} onChange={(e) => setHabitMissedMonth(e.target.value)} />
            </label>
          </div>
          <div className="text-xs space-y-1">
            <div>Expected Completions (30d): <strong>{habitRes.expectedCompletionsPerMonth}</strong></div>
            <div>Planned Consistency: <strong>{habitRes.plannedConsistencyPct}%</strong></div>
            <div>Feasible: <strong>{habitRes.isTargetFeasible ? 'Yes' : 'Target + Rest > 7 days'}</strong></div>
          </div>
        </ThemeCard>
      )}

      {category === 'finance' && (
        <ThemeCard className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Spending Adjustment (%)</span>
              <ThemeInput type="number" value={spendAdjPct} onChange={(e) => setSpendAdjPct(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Planned Extra Expense</span>
              <ThemeInput type="number" value={extraSpendRupees} onChange={(e) => setExtraSpendRupees(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--ff-text-muted)]">Savings Target</span>
              <ThemeInput type="number" value={savingsTargetRupees} onChange={(e) => setSavingsTargetRupees(e.target.value)} />
            </label>
          </div>
          <div className="text-xs space-y-1">
            <div>Hypothetical Expense: <strong>{formatCurrency(financeRes.projectedExpensePaise, currency)}</strong></div>
            <div>Hypothetical Balance: <strong>{formatCurrency(financeRes.projectedBalancePaise, currency)}</strong></div>
            <div>
              Savings Target:{' '}
              <strong className={financeRes.meetsSavingsTarget ? 'text-emerald-400' : 'text-amber-400'}>
                {financeRes.meetsSavingsTarget
                  ? 'Met under assumptions'
                  : `Shortfall of ${formatCurrency(financeRes.shortfallPaise, currency)}`}
              </strong>
            </div>
          </div>
        </ThemeCard>
      )}

      {category === 'saved' && (
        <ThemeCard className="space-y-2">
          {savedScenarios.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)]">
              No saved scenarios yet. Configure any scenario and click &ldquo;Save Scenario&rdquo;.
            </p>
          ) : (
            savedScenarios.map((scn) => (
              <div
                key={scn.id}
                className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-bold text-[var(--ff-text-primary)]">{scn.name}</div>
                  <div className="text-[11px] text-[var(--ff-text-muted)]">
                    Category: {scn.category} • Saved {new Date(scn.updatedAt).toLocaleString()}
                  </div>
                </div>
                <ThemeBadge tone="neutral">Hypothetical</ThemeBadge>
              </div>
            ))
          )}
        </ThemeCard>
      )}
    </div>
  );
};
