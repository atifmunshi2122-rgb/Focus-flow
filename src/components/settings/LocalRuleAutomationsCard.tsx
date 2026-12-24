import React, { useState } from 'react';
import { Plus, Trash2, Zap } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  DEFAULT_LOCAL_RULES,
  loadLocalRules,
  saveLocalRules,
  type LocalAutomationRule,
  type RuleActionType,
  type RuleTriggerType,
} from '../../lib/localRuleEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

const TRIGGER_LABELS: Record<RuleTriggerType, string> = {
  pomodoros_reached: 'Pomodoros Today ≥',
  envelope_pct_reached: 'Envelope Usage % ≥',
  distraction_minutes_reached: 'Distraction Min ≥',
};

const ACTION_LABELS: Record<RuleActionType, string> = {
  habit_auto_check_prompt: 'Auto-Check Habit Prompt',
  impulse_cooling_alert: 'Impulse Cooling Alert',
  guilt_jar_penalty: 'Guilt-Jar Penalty (₹)',
};

export const LocalRuleAutomationsCard: React.FC = () => {
  const { user, firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const [rules, setRules] = useState<LocalAutomationRule[]>(() => loadLocalRules(uid));

  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<RuleTriggerType>('pomodoros_reached');
  const [threshold, setThreshold] = useState('4');
  const [actionType, setActionType] = useState<RuleActionType>('habit_auto_check_prompt');
  const [actionValue, setActionValue] = useState('');

  const persist = (next: LocalAutomationRule[]) => {
    setRules(next);
    saveLocalRules(uid, next);
  };

  const handleToggle = (id: string) => {
    persist(rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)));
  };

  const handleDelete = (id: string) => {
    persist(rules.filter((r) => r.id !== id));
    showToast('Rule removed', 'info');
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(threshold);
    if (!Number.isFinite(num) || num <= 0) {
      showToast('Enter a positive threshold value', 'error');
      return;
    }
    const label =
      name.trim() || `${TRIGGER_LABELS[triggerType]} ${num} → ${ACTION_LABELS[actionType]}`;
    const newRule: LocalAutomationRule = {
      id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: label,
      enabled: true,
      triggerType,
      threshold: num,
      actionType,
      actionValue: actionValue.trim() || undefined,
    };
    persist([newRule, ...rules]);
    setName('');
    setActionValue('');
    showToast('Local automation rule saved', 'success');
  };

  const handleResetDefaults = () => {
    persist(DEFAULT_LOCAL_RULES);
    showToast('Default rules restored', 'info');
  };

  return (
    <ThemeCard className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-amber-500/15 text-amber-400">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Rule-Based Automations (If-This-Then-That)
            </h3>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              100% deterministic local rules — zero AI, zero cloud quota.
            </p>
          </div>
        </div>
        <ThemeButton variant="ghost" size="sm" onClick={handleResetDefaults}>
          Reset Defaults
        </ThemeButton>
      </div>

      {/* Add Rule Form */}
      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <ThemeInput
          placeholder="Rule name (optional)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <select
          value={triggerType}
          onChange={(e) => setTriggerType(e.target.value as RuleTriggerType)}
          className="h-10 rounded-xl px-3 text-xs bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
          aria-label="Trigger condition"
        >
          {Object.entries(TRIGGER_LABELS).map(([k, lbl]) => (
            <option key={k} value={k}>
              {lbl}
            </option>
          ))}
        </select>
        <ThemeInput
          type="number"
          min="1"
          placeholder="Threshold"
          value={threshold}
          onChange={(e) => setThreshold(e.target.value)}
        />
        <select
          value={actionType}
          onChange={(e) => setActionType(e.target.value as RuleActionType)}
          className="h-10 rounded-xl px-3 text-xs bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
          aria-label="Rule action"
        >
          {Object.entries(ACTION_LABELS).map(([k, lbl]) => (
            <option key={k} value={k}>
              {lbl}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <ThemeInput
            placeholder="Value (e.g. 50)"
            value={actionValue}
            onChange={(e) => setActionValue(e.target.value)}
            className="min-w-0 flex-1"
          />
          <ThemeButton type="submit" variant="primary" size="sm" className="shrink-0">
            <Plus className="w-4 h-4" />
          </ThemeButton>
        </div>
      </form>

      {/* Active Rules List */}
      <div className="divide-y divide-[var(--ff-border-color)]/60 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/30">
        {rules.map((rule) => (
          <div key={rule.id} className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`font-semibold ${
                    rule.enabled ? 'text-[var(--ff-text-primary)]' : 'text-[var(--ff-text-muted)] line-through'
                  }`}
                >
                  {rule.name}
                </span>
                <ThemeBadge tone={rule.enabled ? 'success' : 'neutral'}>
                  {rule.enabled ? 'Active' : 'Paused'}
                </ThemeBadge>
              </div>
              <p className="text-[11px] text-[var(--ff-text-muted)] font-mono">
                IF {TRIGGER_LABELS[rule.triggerType]} {rule.threshold} THEN {ACTION_LABELS[rule.actionType]}
                {rule.actionValue ? ` (${rule.actionValue})` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <ThemeButton variant="secondary" size="sm" onClick={() => handleToggle(rule.id)}>
                {rule.enabled ? 'Pause' : 'Enable'}
              </ThemeButton>
              <button
                type="button"
                onClick={() => handleDelete(rule.id)}
                className="p-1.5 rounded-lg text-[var(--ff-text-muted)] hover:text-rose-400 hover:bg-rose-500/10"
                aria-label={`Delete ${rule.name}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </ThemeCard>
  );
};
