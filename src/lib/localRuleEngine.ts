export type RuleTriggerType =
  | 'pomodoros_reached'
  | 'envelope_pct_reached'
  | 'distraction_minutes_reached';

export type RuleActionType =
  | 'impulse_cooling_alert'
  | 'habit_auto_check_prompt'
  | 'guilt_jar_penalty';

export interface LocalAutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  triggerType: RuleTriggerType;
  threshold: number;
  actionType: RuleActionType;
  actionValue?: string;
}

export interface LocalRuleEvalContext {
  completedPomodorosToday: number;
  maxEnvelopeUsagePct: number;
  maxEnvelopeName?: string;
  distractionMinutesToday: number;
}

export interface TriggeredRuleAction {
  ruleId: string;
  ruleName: string;
  actionType: RuleActionType;
  message: string;
}

export const DEFAULT_LOCAL_RULES: LocalAutomationRule[] = [
  {
    id: 'rule_pomo_habit',
    name: '4 Pomodoros → Auto-Check Study Habit',
    enabled: true,
    triggerType: 'pomodoros_reached',
    threshold: 4,
    actionType: 'habit_auto_check_prompt',
    actionValue: 'Deep Study',
  },
  {
    id: 'rule_env_cooling',
    name: 'Envelope ≥ 85% → Impulse Cooling Alert',
    enabled: true,
    triggerType: 'envelope_pct_reached',
    threshold: 85,
    actionType: 'impulse_cooling_alert',
  },
  {
    id: 'rule_distraction_jar',
    name: 'Distraction > 45m → ₹50 Guilt-Jar Entry',
    enabled: true,
    triggerType: 'distraction_minutes_reached',
    threshold: 45,
    actionType: 'guilt_jar_penalty',
    actionValue: '50',
  },
];

export function evaluateLocalRules(
  rules: LocalAutomationRule[],
  ctx: LocalRuleEvalContext
): TriggeredRuleAction[] {
  const triggered: TriggeredRuleAction[] = [];

  for (const rule of rules) {
    if (!rule.enabled) continue;

    if (rule.triggerType === 'pomodoros_reached' && ctx.completedPomodorosToday >= rule.threshold) {
      triggered.push({
        ruleId: rule.id,
        ruleName: rule.name,
        actionType: rule.actionType,
        message: `${ctx.completedPomodorosToday} Pomodoros completed — ready to auto-check linked habit (${rule.actionValue || 'Focus'}).`,
      });
    } else if (rule.triggerType === 'envelope_pct_reached' && ctx.maxEnvelopeUsagePct >= rule.threshold) {
      triggered.push({
        ruleId: rule.id,
        ruleName: rule.name,
        actionType: rule.actionType,
        message: `Impulse Cooling Alert: ${ctx.maxEnvelopeName || 'Budget envelope'} reached ${Math.round(ctx.maxEnvelopeUsagePct)}% (≥ ${rule.threshold}%).`,
      });
    } else if (
      rule.triggerType === 'distraction_minutes_reached' &&
      ctx.distractionMinutesToday >= rule.threshold
    ) {
      triggered.push({
        ruleId: rule.id,
        ruleName: rule.name,
        actionType: rule.actionType,
        message: `Distraction limit (${rule.threshold}m) crossed (${ctx.distractionMinutesToday}m) — ₹${rule.actionValue || '50'} Guilt-Jar rule triggered.`,
      });
    }
  }

  return triggered;
}

export function loadLocalRules(uid: string): LocalAutomationRule[] {
  if (typeof window === 'undefined') return DEFAULT_LOCAL_RULES;
  try {
    const raw = window.localStorage.getItem(`ff_local_ifttt_rules_v1_${uid}`);
    if (!raw) return DEFAULT_LOCAL_RULES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_LOCAL_RULES;
  } catch {
    return DEFAULT_LOCAL_RULES;
  }
}

export function saveLocalRules(uid: string, rules: LocalAutomationRule[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`ff_local_ifttt_rules_v1_${uid}`, JSON.stringify(rules));
  } catch {
    // ignore storage errors
  }
}
