import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  Flame,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Utensils,
  Wallet,
} from 'lucide-react';
import {
  INDIAN_MEAL_PRESETS,
  computeDailyNutritionSummary,
  countWeeklyTreats,
  defaultFoodControlChecklist,
  type FitnessStore,
  type FoodControlChecklist,
  type IndianMealPreset,
  type MealLogEntry,
  type MealSlot,
} from '../../lib/fitnessEngine.ts';
import { api } from '../../lib/api.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface NutritionBudgetTabProps {
  store: FitnessStore;
  todayStr: string;
  userLabel?: string;
  targetCalories: number;
  targetProteinGrams: number;
  onUpdateStore: (updater: (prev: FitnessStore) => FitnessStore) => void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onFinanceSynced?: () => void;
}

const SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  snack: 'Evening Snack',
  dinner: 'Dinner',
  late_night: 'Late Night',
};

const CHECKLIST_ITEMS: Array<{
  key: keyof FoodControlChecklist;
  label: string;
  hint: string;
}> = [
  {
    key: 'proteinFirst',
    label: 'Protein-first rule',
    hint: 'Ate egg / fish / chicken / dal before finishing rice or roti',
  },
  {
    key: 'oilDrained',
    label: 'Drained extra hotel oil',
    hint: 'Spooned off floating oil from curry/tarka (~150-250 kcal saved)',
  },
  {
    key: 'noJunkSnack',
    label: 'Skipped chips, biscuits & fried snacks',
    hint: 'Swapped with chola, muri, sattu, curd, or fruit',
  },
  {
    key: 'healthyLateSnack',
    label: 'Healthy late-night study snack',
    hint: 'Avoided 2 AM junk binge during late-night study',
  },
];

const BUDGET_QUICK_PRESETS = [100, 120, 150, 200, 300];

export const NutritionBudgetTab: React.FC<NutritionBudgetTabProps> = ({
  store,
  todayStr,
  userLabel,
  targetCalories,
  targetProteinGrams,
  onUpdateStore,
  onShowToast,
  onFinanceSynced,
}) => {
  const [slotFilter, setSlotFilter] = useState<'all' | MealSlot | 'treat'>('all');
  const [budgetDraft, setBudgetDraft] = useState<string>(String(store.dailyFoodBudgetInr));
  const [editingBudgetInline, setEditingBudgetInline] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customPortion, setCustomPortion] = useState('');
  const [customSlot, setCustomSlot] = useState<MealSlot>('lunch');
  const [customCost, setCustomCost] = useState('45');
  const [customCalories, setCustomCalories] = useState('400');
  const [customProtein, setCustomProtein] = useState('18');
  const [customIsTreat, setCustomIsTreat] = useState(false);

  // Keep draft synced when switching user accounts or updating budget
  useEffect(() => {
    setBudgetDraft(String(store.dailyFoodBudgetInr));
  }, [store.dailyFoodBudgetInr]);

  const handleSaveCustomBudget = (rawValue?: number) => {
    const parsed = rawValue !== undefined ? rawValue : Math.round(Number(budgetDraft));
    if (!Number.isFinite(parsed) || parsed < 10) {
      onShowToast('Enter a valid daily budget (at least ₹10).', 'error');
      setBudgetDraft(String(store.dailyFoodBudgetInr));
      return;
    }
    onUpdateStore((s) => ({ ...s, dailyFoodBudgetInr: parsed }));
    setBudgetDraft(String(parsed));
    setEditingBudgetInline(false);
    onShowToast(
      `Daily food budget saved: ₹${parsed}/day${userLabel ? ` (${userLabel})` : ''}`,
      'success'
    );
  };

  const summary = useMemo(
    () => computeDailyNutritionSummary(store.mealLogs, todayStr, store.dailyFoodBudgetInr),
    [store.mealLogs, todayStr, store.dailyFoodBudgetInr]
  );

  const weeklyTreatsUsed = useMemo(
    () => countWeeklyTreats(store.mealLogs, todayStr),
    [store.mealLogs, todayStr]
  );

  const todayMeals = useMemo(
    () => store.mealLogs.filter((m) => m.date === todayStr),
    [store.mealLogs, todayStr]
  );

  const checklist: FoodControlChecklist = store.foodControlByDate[todayStr] || defaultFoodControlChecklist();
  const checklistDoneCount = Object.values(checklist).filter(Boolean).length;

  const filteredPresets = useMemo(() => {
    if (slotFilter === 'all') return INDIAN_MEAL_PRESETS;
    if (slotFilter === 'treat') return INDIAN_MEAL_PRESETS.filter((p) => p.isTreat);
    return INDIAN_MEAL_PRESETS.filter((p) => !p.isTreat && p.slot === slotFilter);
  }, [slotFilter]);

  const budgetPct = Math.min(
    100,
    Math.round((summary.totalCostInr / Math.max(1, store.dailyFoodBudgetInr)) * 100)
  );
  const caloriePct = Math.min(
    100,
    Math.round((summary.totalCalories / Math.max(1200, targetCalories)) * 100)
  );
  const proteinPct = Math.min(
    100,
    Math.round((summary.totalProteinGrams / Math.max(40, targetProteinGrams)) * 100)
  );

  const logMealEntry = async (entry: Omit<MealLogEntry, 'id' | 'date' | 'createdAt'>) => {
    let syncedToFinance = false;
    if (store.autoSyncMealsToFinance && entry.costInr > 0) {
      try {
        await api.createExpense({
          type: 'variable',
          categoryId: 'cat_food',
          categoryName: 'Food & Dining',
          amountPaise: Math.round(entry.costInr * 100),
          description: `${SLOT_LABELS[entry.slot]}: ${entry.name}`,
          paymentMethod: 'upi_bank',
          notes: `Logged from Fitness Diet & Budget (${entry.calories} kcal, ${entry.proteinGrams}g protein)`,
          date: todayStr,
        });
        syncedToFinance = true;
        onFinanceSynced?.();
      } catch {
        // Keep meal log even if finance API fails offline
      }
    }

    const created: MealLogEntry = {
      ...entry,
      id: `meal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      date: todayStr,
      syncedToFinance,
      createdAt: new Date().toISOString(),
    };

    onUpdateStore((prev) => ({
      ...prev,
      mealLogs: [created, ...prev.mealLogs],
    }));

    if (entry.isTreat) {
      const nextCount = weeklyTreatsUsed + 1;
      onShowToast(
        nextCount <= store.weeklyTreatLimit
          ? `Logged Weekly Treat (${nextCount}/${store.weeklyTreatLimit}) — enjoy guilt-free!`
          : `Logged Treat (${nextCount}/${store.weeklyTreatLimit} this week). Balance next meal with protein + water!`,
        nextCount <= store.weeklyTreatLimit ? 'success' : 'info'
      );
    } else {
      onShowToast(
        `Logged ${entry.name} (₹${entry.costInr} • ${entry.proteinGrams}g protein)${
          syncedToFinance ? ' + synced to Finance' : ''
        }`,
        'success'
      );
    }
  };

  const handleQuickPreset = (preset: IndianMealPreset) => {
    void logMealEntry({
      slot: preset.slot,
      name: preset.name,
      portion: preset.portion,
      costInr: preset.costInr,
      calories: preset.calories,
      proteinGrams: preset.proteinGrams,
      isTreat: preset.isTreat,
    });
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) {
      onShowToast('Enter a meal name first.', 'error');
      return;
    }
    void logMealEntry({
      slot: customSlot,
      name: customName.trim(),
      portion: customPortion.trim() || '1 serving',
      costInr: Math.max(0, Math.round(Number(customCost) || 0)),
      calories: Math.max(0, Math.round(Number(customCalories) || 0)),
      proteinGrams: Math.max(0, Math.round(Number(customProtein) || 0)),
      isTreat: customIsTreat,
    });
    setCustomName('');
    setCustomPortion('');
    setCustomIsTreat(false);
  };

  const handleDeleteMeal = (mealId: string) => {
    onUpdateStore((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.filter((m) => m.id !== mealId),
    }));
    onShowToast('Removed meal entry.', 'info');
  };

  const handleToggleChecklist = (key: keyof FoodControlChecklist) => {
    onUpdateStore((prev) => {
      const curr = prev.foodControlByDate[todayStr] || defaultFoodControlChecklist();
      return {
        ...prev,
        foodControlByDate: {
          ...prev.foodControlByDate,
          [todayStr]: {
            ...curr,
            [key]: !curr[key],
          },
        },
      };
    });
  };

  return (
    <div className="space-y-5">
      {/* Top 4 Nutrition + Budget KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <ThemeCard className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Daily Food Budget</span>
            <button
              type="button"
              onClick={() => setEditingBudgetInline((v) => !v)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
              title="Set your custom daily food budget"
            >
              <Pencil className="w-2.5 h-2.5" />
              <span>{editingBudgetInline ? 'Done' : 'Custom'}</span>
            </button>
          </div>
          {editingBudgetInline ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveCustomBudget();
              }}
              className="flex items-center gap-1.5"
            >
              <span className="text-sm font-mono text-emerald-400">₹</span>
              <input
                type="number"
                min={10}
                step={1}
                autoFocus
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(e.target.value)}
                placeholder="Custom ₹"
                className="w-full px-2 py-1 text-sm font-mono rounded-lg bg-[var(--ff-surface-muted)] border border-emerald-500/50 text-[var(--ff-text-primary)] focus:outline-none"
              />
              <button
                type="submit"
                className="p-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold hover:opacity-90 shrink-0"
                aria-label="Save custom daily budget"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-xl font-bold font-mono ${
                  summary.isOverBudget ? 'text-rose-400' : 'text-[var(--ff-text-primary)]'
                }`}
              >
                ₹{summary.totalCostInr}
              </span>
              <span className="text-xs text-[var(--ff-text-muted)] font-mono">
                / ₹{store.dailyFoodBudgetInr}
              </span>
            </div>
          )}
          <div className="w-full h-1.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
            <div
              className={`h-full transition-all ${summary.isOverBudget ? 'bg-rose-500' : 'bg-emerald-500'}`}
              style={{ width: `${budgetPct}%` }}
            />
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            {summary.isOverBudget
              ? `₹${Math.abs(summary.remainingBudgetInr)} over budget`
              : `₹${summary.remainingBudgetInr} left today`}
          </div>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Protein Logged</span>
            <Sparkles className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-xl font-bold font-mono text-sky-400">
            {summary.totalProteinGrams}g{' '}
            <span className="text-xs text-[var(--ff-text-muted)]">/ {targetProteinGrams}g</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
            <div className="h-full bg-sky-500 transition-all" style={{ width: `${proteinPct}%` }} />
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">{proteinPct}% of daily target</div>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Approx. Calories</span>
            <Flame className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl font-bold font-mono text-amber-400">
            {summary.totalCalories}{' '}
            <span className="text-xs text-[var(--ff-text-muted)]">/ {targetCalories}</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
            <div className="h-full bg-amber-500 transition-all" style={{ width: `${caloriePct}%` }} />
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">{summary.mealCount} meals logged today</div>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Weekly Treat Guard</span>
            <Utensils className="w-4 h-4 text-purple-400" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xl font-bold font-mono text-[var(--ff-text-primary)]">
              {weeklyTreatsUsed} / {store.weeklyTreatLimit}
            </span>
            <ThemeBadge tone={weeklyTreatsUsed <= store.weeklyTreatLimit ? 'success' : 'warning'}>
              {weeklyTreatsUsed === 0
                ? 'Available'
                : weeklyTreatsUsed <= store.weeklyTreatLimit
                  ? 'On Plan'
                  : 'Limit Hit'}
            </ThemeBadge>
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            Biryani / heavy chicken (rolling 7d)
          </div>
        </ThemeCard>
      </div>

      {/* Budget & Finance Sync Controls + Daily Food Control Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <ThemeCard className="lg:col-span-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Daily Food-Control Checklist ({checklistDoneCount}/4)
              </h2>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Built for oily hotel/flat meals &amp; late-night exam study — consistency beats perfection.
              </p>
            </div>
            <ThemeBadge tone={checklistDoneCount === 4 ? 'success' : 'accent'}>
              {checklistDoneCount === 4 ? 'All Habits Hit!' : `${Math.round((checklistDoneCount / 4) * 100)}% Today`}
            </ThemeBadge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {CHECKLIST_ITEMS.map((item) => {
              const checked = checklist[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleToggleChecklist(item.key)}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-all ${
                    checked
                      ? 'bg-emerald-500/10 border-emerald-500/40 text-[var(--ff-text-primary)]'
                      : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:border-[var(--ff-accent)]'
                  }`}
                >
                  {checked ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-4 h-4 text-[var(--ff-text-muted)] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className={`text-xs font-semibold ${checked ? 'line-through opacity-80' : ''}`}>
                      {item.label}
                    </div>
                    <div className="text-[10px] text-[var(--ff-text-muted)] mt-0.5">{item.hint}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </ThemeCard>

        <ThemeCard className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-emerald-400" /> Custom Budget &amp; Finance
            </h3>
            {userLabel && (
              <span className="text-[10px] font-semibold text-[var(--ff-text-muted)] truncate max-w-[110px]">
                {userLabel}
              </span>
            )}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveCustomBudget();
            }}
            className="space-y-2 text-xs"
          >
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--ff-text-muted)]">My Daily Budget (₹)</span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={10}
                    step={1}
                    value={budgetDraft}
                    onChange={(e) => setBudgetDraft(e.target.value)}
                    onBlur={() => {
                      if (budgetDraft.trim() && Number(budgetDraft) !== store.dailyFoodBudgetInr) {
                        handleSaveCustomBudget();
                      }
                    }}
                    placeholder="Any ₹"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 font-bold hover:bg-emerald-500/30 shrink-0"
                    title="Save custom budget"
                  >
                    Save
                  </button>
                </div>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--ff-text-muted)]">Treats / Week</span>
                <input
                  type="number"
                  min={0}
                  max={7}
                  value={store.weeklyTreatLimit}
                  onChange={(e) =>
                    onUpdateStore((s) => ({
                      ...s,
                      weeklyTreatLimit: Math.max(0, Math.min(7, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {BUDGET_QUICK_PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => handleSaveCustomBudget(amt)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold border transition-colors ${
                    store.dailyFoodBudgetInr === amt
                      ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                      : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
                  }`}
                >
                  ₹{amt}
                </button>
              ))}
            </div>
          </form>
          <label className="flex items-start gap-2 text-xs cursor-pointer p-2.5 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)]">
            <input
              type="checkbox"
              checked={store.autoSyncMealsToFinance}
              onChange={(e) =>
                onUpdateStore((s) => ({ ...s, autoSyncMealsToFinance: e.target.checked }))
              }
              className="mt-0.5"
            />
            <span>
              <strong className="text-[var(--ff-text-primary)] block">Auto-log to Finance Expenses</strong>
              <span className="text-[10px] text-[var(--ff-text-muted)]">
                Automatically records each logged meal cost under Food &amp; Dining.
              </span>
            </span>
          </label>
        </ThemeCard>
      </div>

      {/* 1-Tap Indian Budget Meal Presets */}
      <ThemeCard className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">
              1-Tap Indian Flat &amp; Hotel Meal Presets
            </h2>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Affordable local staples (no forced vegetables) — tap any meal to log cost, calories &amp; protein.
            </p>
          </div>
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'breakfast', label: 'Breakfast' },
                { id: 'lunch', label: 'Lunch' },
                { id: 'snack', label: 'Snack' },
                { id: 'dinner', label: 'Dinner' },
                { id: 'late_night', label: 'Late Night' },
                { id: 'treat', label: 'Treat' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSlotFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  slotFilter === tab.id
                    ? 'bg-[var(--ff-accent)] text-white'
                    : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {filteredPresets.map((preset) => (
            <div
              key={preset.id}
              className={`p-3 rounded-xl border flex flex-col justify-between gap-2 ${
                preset.isTreat
                  ? 'bg-purple-500/5 border-purple-500/30'
                  : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                    {SLOT_LABELS[preset.slot]}
                  </span>
                  <ThemeBadge tone={preset.isTreat ? 'warning' : 'neutral'}>{preset.tag}</ThemeBadge>
                </div>
                <div className="text-xs font-bold text-[var(--ff-text-primary)]">{preset.name}</div>
                <div className="text-[11px] text-[var(--ff-text-muted)]">{preset.portion}</div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--ff-border-color)]/60">
                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <span className="font-bold text-emerald-400">₹{preset.costInr}</span>
                  <span className="text-amber-400">{preset.calories} kcal</span>
                  <span className="text-sky-400">{preset.proteinGrams}g P</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleQuickPreset(preset)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ff-accent-soft)] border border-[var(--ff-accent-border)] text-[var(--ff-accent-text)] text-[11px] font-bold hover:opacity-90"
                >
                  <Plus className="w-3 h-3" /> Log
                </button>
              </div>
            </div>
          ))}
        </div>
      </ThemeCard>

      {/* Custom Meal Logger + Today's Meal History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ThemeCard className="space-y-3">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Log Custom Outside / Flat Meal</h3>
          <form onSubmit={handleCustomSubmit} className="space-y-2.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="e.g. Egg Roll, Dal Bhat, Chicken..."
                className="sm:col-span-2 px-3 py-2 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              />
              <select
                value={customSlot}
                onChange={(e) => setCustomSlot(e.target.value as MealSlot)}
                className="px-2.5 py-2 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                {Object.entries(SLOT_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-[var(--ff-text-muted)]">Cost (₹)</span>
                <input
                  type="number"
                  min={0}
                  value={customCost}
                  onChange={(e) => setCustomCost(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-[var(--ff-text-muted)]">Calories (kcal)</span>
                <input
                  type="number"
                  min={0}
                  value={customCalories}
                  onChange={(e) => setCustomCalories(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-[var(--ff-text-muted)]">Protein (g)</span>
                <input
                  type="number"
                  min={0}
                  value={customProtein}
                  onChange={(e) => setCustomProtein(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-[var(--ff-text-secondary)]">
                <input
                  type="checkbox"
                  checked={customIsTreat}
                  onChange={(e) => setCustomIsTreat(e.target.checked)}
                />
                <span>Count as Weekly Treat (Biryani / Heavy Meal)</span>
              </label>
              <ThemeButton type="submit" size="sm" variant="primary">
                <Plus className="w-3.5 h-3.5 mr-1" /> Add Meal
              </ThemeButton>
            </div>
          </form>
        </ThemeCard>

        <ThemeCard className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Today&apos;s Meals ({todayMeals.length})
            </h3>
            <span className="text-xs font-mono text-emerald-400 font-bold">₹{summary.totalCostInr} spent</span>
          </div>
          {todayMeals.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)] py-6 text-center">
              No meals logged today yet. Tap any preset above to log in 1 second.
            </p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {todayMeals.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-semibold text-[var(--ff-text-primary)] truncate">
                        {m.name}
                      </span>
                      {m.isTreat && <ThemeBadge tone="warning">Treat</ThemeBadge>}
                      {m.syncedToFinance && <ThemeBadge tone="success">₹ Synced</ThemeBadge>}
                    </div>
                    <div className="text-[10px] text-[var(--ff-text-muted)] font-mono mt-0.5">
                      {SLOT_LABELS[m.slot]} • ₹{m.costInr} • {m.calories} kcal • {m.proteinGrams}g P
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteMeal(m.id)}
                    className="p-1.5 rounded-lg text-[var(--ff-text-muted)] hover:text-rose-400 shrink-0"
                    aria-label={`Remove ${m.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </ThemeCard>
      </div>
    </div>
  );
};
