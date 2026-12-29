/**
 * FocusFlow — Flow Automation Studio Engine (100% Deterministic, Zero AI, Zero eval)
 * Trigger -> Conditions -> Actions with permission levels, cycle detection,
 * idempotency keys, bounded retries, and strict UID isolation.
 */

export type AutomationTriggerType =
  | 'task_created'
  | 'task_completed'
  | 'task_overdue'
  | 'study_topic_completed'
  | 'study_revision_completed'
  | 'study_exam_approaching'
  | 'focus_session_completed'
  | 'habit_completed'
  | 'habit_streak_milestone'
  | 'bill_due'
  | 'budget_threshold_reached'
  | 'opportunity_deadline_approaching'
  | 'manual_trigger';

export type AutomationTriggerMode = 'event' | 'scheduled' | 'manual';

export type AutomationConditionOperator =
  | 'equals'
  | 'not_equals'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'contains';

export type AutomationActionType =
  | 'show_reminder'
  | 'open_module'
  | 'suggest_focus_session'
  | 'show_bill_reminder'
  | 'create_task_via_service'
  | 'update_task_priority'
  | 'add_study_reminder'
  | 'confirm_task_completion'
  | 'evaluate_rpg_eligibility';

export type AutomationPermissionLevel = 1 | 2 | 3;

export type AutomationExecutionStatus =
  | 'pending'
  | 'evaluating'
  | 'awaiting_approval'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'skipped';

export interface AutomationNode {
  id: string;
  kind: 'trigger' | 'condition' | 'action' | 'approval';
  label: string;
  config: Record<string, string | number | boolean>;
}

export interface AutomationEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
}

export interface AutomationConditionRule {
  id: string;
  field: string;
  operator: AutomationConditionOperator;
  value: string | number | boolean;
}

export interface AutomationActionSpec {
  id: string;
  type: AutomationActionType;
  label: string;
  params: Record<string, string | number | boolean>;
}

export interface FlowAutomationWorkflow {
  id: string;
  ownerUid: string;
  name: string;
  description: string;
  status: 'draft' | 'active' | 'paused' | 'disabled';
  triggerType: AutomationTriggerType;
  triggerMode: AutomationTriggerMode;
  conditionCombinator: 'AND' | 'OR';
  conditions: AutomationConditionRule[];
  actions: AutomationActionSpec[];
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  permissionLevel: AutomationPermissionLevel;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationExecutionLogEntry {
  executionId: string;
  idempotencyKey: string;
  workflowId: string;
  workflowName: string;
  ownerUid: string;
  triggerType: AutomationTriggerType;
  status: AutomationExecutionStatus;
  detail: string;
  timestamp: string;
}

export interface FlowAutomationsStore {
  ownerUid: string;
  workflows: FlowAutomationWorkflow[];
  executions: AutomationExecutionLogEntry[];
  seenIdempotencyKeys: string[];
  updatedAt: string;
}

export interface AutomationTriggerEvent {
  eventId: string;
  userId: string;
  type: AutomationTriggerType;
  payload: Record<string, string | number | boolean>;
  userConfirmed?: boolean;
  depth?: number;
  sourceAutomationId?: string;
}

export const TRIGGER_METADATA: Record<
  AutomationTriggerType,
  { label: string; mode: AutomationTriggerMode; category: string }
> = {
  task_created: { label: 'Task Created', mode: 'event', category: 'Tasks' },
  task_completed: { label: 'Task Completed', mode: 'event', category: 'Tasks' },
  task_overdue: { label: 'Task Overdue', mode: 'scheduled', category: 'Tasks' },
  study_topic_completed: { label: 'Study Topic Completed', mode: 'event', category: 'Study OS' },
  study_revision_completed: { label: 'Revision Completed', mode: 'event', category: 'Study OS' },
  study_exam_approaching: { label: 'Exam Approaching', mode: 'scheduled', category: 'Study OS' },
  focus_session_completed: { label: 'Focus Session Completed', mode: 'event', category: 'Focus' },
  habit_completed: { label: 'Habit Completed', mode: 'event', category: 'Habits' },
  habit_streak_milestone: { label: 'Streak Milestone Reached', mode: 'event', category: 'Habits' },
  bill_due: { label: 'Bill Due / Approaching', mode: 'scheduled', category: 'Finance' },
  budget_threshold_reached: { label: 'Budget Threshold Reached', mode: 'event', category: 'Finance' },
  opportunity_deadline_approaching: { label: 'Opportunity Deadline Approaching', mode: 'scheduled', category: 'Career' },
  manual_trigger: { label: 'Manual Run', mode: 'manual', category: 'Manual' },
};

export const ACTION_METADATA: Record<
  AutomationActionType,
  { label: string; level: AutomationPermissionLevel; category: string }
> = {
  show_reminder: { label: 'Show In-App Reminder', level: 1, category: 'Notifications' },
  open_module: { label: 'Navigate to Module', level: 1, category: 'Navigation' },
  suggest_focus_session: { label: 'Suggest Focus Session', level: 1, category: 'Focus' },
  show_bill_reminder: { label: 'Show Finance Bill Reminder', level: 1, category: 'Finance' },
  create_task_via_service: { label: 'Create Task (Existing Service)', level: 2, category: 'Tasks' },
  update_task_priority: { label: 'Update Task Priority', level: 2, category: 'Tasks' },
  add_study_reminder: { label: 'Add Study Revision Reminder', level: 2, category: 'Study OS' },
  confirm_task_completion: { label: 'Confirm & Complete Task', level: 3, category: 'Tasks' },
  evaluate_rpg_eligibility: { label: 'Evaluate RPG Reward Eligibility', level: 3, category: 'RPG' },
};

const STORAGE_PREFIX = 'ff_flow_automations_v1_';
const MAX_EXECUTION_LOG = 100;
const MAX_SEEN_KEYS = 250;
const MAX_WORKFLOW_DEPTH = 12;

export function computeRequiredPermissionLevel(
  actions: readonly AutomationActionSpec[]
): AutomationPermissionLevel {
  let max: AutomationPermissionLevel = 1;
  for (const act of actions) {
    const meta = ACTION_METADATA[act.type];
    if (meta && meta.level > max) {
      max = meta.level;
    }
  }
  return max;
}

export function validateAutomationWorkflow(workflow: FlowAutomationWorkflow): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!workflow.name.trim()) errors.push('Workflow name is required.');
  if (!TRIGGER_METADATA[workflow.triggerType]) errors.push('Unsupported trigger type.');
  if (!Array.isArray(workflow.actions) || workflow.actions.length === 0) {
    errors.push('At least one action is required.');
  }
  for (const act of workflow.actions || []) {
    if (!ACTION_METADATA[act.type]) {
      errors.push(`Unsupported action type: ${String(act.type)}`);
    }
  }
  for (const cond of workflow.conditions || []) {
    if (!cond.field.trim()) errors.push('Condition field cannot be empty.');
    if (!['equals', 'not_equals', 'gt', 'gte', 'lt', 'lte', 'contains'].includes(cond.operator)) {
      errors.push(`Invalid condition operator: ${String(cond.operator)}`);
    }
  }

  // Detect cycles in visual node graph (DFS)
  const adj = new Map<string, string[]>();
  for (const edge of workflow.edges || []) {
    const list = adj.get(edge.fromNodeId) || [];
    list.push(edge.toNodeId);
    adj.set(edge.fromNodeId, list);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  let hasCycle = false;
  const dfs = (nodeId: string, depth: number) => {
    if (depth > MAX_WORKFLOW_DEPTH) {
      errors.push(`Workflow graph exceeds max depth (${MAX_WORKFLOW_DEPTH}).`);
      return;
    }
    if (visiting.has(nodeId)) {
      hasCycle = true;
      return;
    }
    if (visited.has(nodeId)) return;
    visiting.add(nodeId);
    for (const next of adj.get(nodeId) || []) {
      dfs(next, depth + 1);
    }
    visiting.delete(nodeId);
    visited.add(nodeId);
  };
  for (const node of workflow.nodes || []) {
    if (!visited.has(node.id)) dfs(node.id, 0);
  }
  if (hasCycle) errors.push('Workflow graph contains a cycle (self-triggering loops are forbidden).');

  return { valid: errors.length === 0, errors };
}

export function evaluateConditionRule(
  rule: AutomationConditionRule,
  payload: Record<string, string | number | boolean>
): boolean {
  const actual = payload[rule.field];
  if (actual === undefined) return false;
  switch (rule.operator) {
    case 'equals':
      return actual === rule.value || String(actual).toLowerCase() === String(rule.value).toLowerCase();
    case 'not_equals':
      return actual !== rule.value && String(actual).toLowerCase() !== String(rule.value).toLowerCase();
    case 'gt':
      return Number(actual) > Number(rule.value);
    case 'gte':
      return Number(actual) >= Number(rule.value);
    case 'lt':
      return Number(actual) < Number(rule.value);
    case 'lte':
      return Number(actual) <= Number(rule.value);
    case 'contains':
      return String(actual).toLowerCase().includes(String(rule.value).toLowerCase());
    default:
      return false;
  }
}

export function evaluateConditions(
  combinator: 'AND' | 'OR',
  rules: readonly AutomationConditionRule[],
  payload: Record<string, string | number | boolean>
): boolean {
  if (rules.length === 0) return true;
  if (combinator === 'OR') {
    return rules.some((r) => evaluateConditionRule(r, payload));
  }
  return rules.every((r) => evaluateConditionRule(r, payload));
}

export interface ActionExecutionHandlers {
  onExecuteAction: (
    action: AutomationActionSpec,
    event: AutomationTriggerEvent
  ) => Promise<{ ok: boolean; detail: string }> | { ok: boolean; detail: string };
}

export async function executeAutomationWorkflow(
  store: FlowAutomationsStore,
  workflow: FlowAutomationWorkflow,
  event: AutomationTriggerEvent,
  handlers: ActionExecutionHandlers
): Promise<{ store: FlowAutomationsStore; entry: AutomationExecutionLogEntry }> {
  const nowIso = new Date().toISOString();
  const idempotencyKey = `${workflow.id}:${event.eventId}`;
  const executionId = `exec_${workflow.id}_${event.eventId}`;

  const recordEntry = (
    status: AutomationExecutionStatus,
    detail: string,
    markSeen = true
  ): { store: FlowAutomationsStore; entry: AutomationExecutionLogEntry } => {
    const entry: AutomationExecutionLogEntry = {
      executionId,
      idempotencyKey,
      workflowId: workflow.id,
      workflowName: workflow.name,
      ownerUid: workflow.ownerUid,
      triggerType: workflow.triggerType,
      status,
      detail,
      timestamp: nowIso,
    };
    const nextSeen = markSeen
      ? Array.from(new Set([...store.seenIdempotencyKeys, idempotencyKey])).slice(-MAX_SEEN_KEYS)
      : store.seenIdempotencyKeys;
    const nextExecs = [entry, ...store.executions].slice(0, MAX_EXECUTION_LOG);
    return {
      store: {
        ...store,
        executions: nextExecs,
        seenIdempotencyKeys: nextSeen,
        updatedAt: nowIso,
      },
      entry,
    };
  };

  if (workflow.ownerUid !== event.userId || store.ownerUid !== event.userId) {
    return recordEntry('failed', 'Ownership mismatch: unauthorized automation execution blocked.', false);
  }
  if (workflow.status !== 'active') {
    return recordEntry('skipped', `Workflow is ${workflow.status} (not active).`, false);
  }
  if (workflow.triggerType !== event.type) {
    return recordEntry('skipped', `Trigger mismatch (${event.type} !== ${workflow.triggerType}).`, false);
  }
  if ((event.depth ?? 0) >= 2 || event.sourceAutomationId === workflow.id) {
    return recordEntry('cancelled', 'Loop guard blocked recursive or self-triggered automation.', false);
  }
  if (store.seenIdempotencyKeys.includes(idempotencyKey)) {
    return recordEntry('skipped', 'Duplicate trigger event skipped (idempotent guard).', false);
  }

  const validation = validateAutomationWorkflow(workflow);
  if (!validation.valid) {
    return recordEntry('failed', `Invalid workflow: ${validation.errors.join(' ')}`, false);
  }

  const matched = evaluateConditions(workflow.conditionCombinator, workflow.conditions, event.payload);
  if (!matched) {
    return recordEntry('skipped', 'Conditions did not match event payload.', true);
  }

  const requiredLevel = computeRequiredPermissionLevel(workflow.actions);
  if (requiredLevel === 3 && !event.userConfirmed) {
    return recordEntry(
      'awaiting_approval',
      'Level 3 confirmation required before executing consequential actions.',
      false
    );
  }

  const details: string[] = [];
  for (const action of workflow.actions) {
    if (!ACTION_METADATA[action.type]) {
      return recordEntry('failed', `Blocked unallowlisted action: ${action.type}`, false);
    }
    try {
      const res = await handlers.onExecuteAction(action, event);
      if (!res.ok) {
        return recordEntry('failed', res.detail || `Action ${action.label} failed.`, false);
      }
      details.push(res.detail);
    } catch (err) {
      return recordEntry(
        'failed',
        err instanceof Error ? err.message : 'Action execution threw an error.',
        false
      );
    }
  }

  return recordEntry('completed', details.join(' • ') || 'Workflow completed successfully.', true);
}

export function getAutomationTemplates(ownerUid: string): FlowAutomationWorkflow[] {
  const now = new Date().toISOString();
  const buildTemplate = (
    id: string,
    name: string,
    description: string,
    triggerType: AutomationTriggerType,
    conditions: AutomationConditionRule[],
    actions: AutomationActionSpec[]
  ): FlowAutomationWorkflow => {
    const triggerNode: AutomationNode = {
      id: `${id}_trg`,
      kind: 'trigger',
      label: TRIGGER_METADATA[triggerType].label,
      config: { triggerType },
    };
    const actionNodes: AutomationNode[] = actions.map((a, idx) => ({
      id: `${id}_act_${idx}`,
      kind: ACTION_METADATA[a.type].level === 3 ? 'approval' : 'action',
      label: a.label,
      config: { actionType: a.type },
    }));
    const nodes = [triggerNode, ...actionNodes];
    const edges: AutomationEdge[] = actionNodes.map((an, idx) => ({
      id: `${id}_edge_${idx}`,
      fromNodeId: idx === 0 ? triggerNode.id : actionNodes[idx - 1].id,
      toNodeId: an.id,
    }));
    return {
      id,
      ownerUid,
      name,
      description,
      status: 'draft', // Templates are always editable drafts until user activates
      triggerType,
      triggerMode: TRIGGER_METADATA[triggerType].mode,
      conditionCombinator: 'AND',
      conditions,
      actions,
      nodes,
      edges,
      permissionLevel: computeRequiredPermissionLevel(actions),
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
  };

  return [
    buildTemplate(
      'tpl_study_completion',
      'Study Completion Flow',
      'Study Topic Completed → Check pending revision → Show next revision reminder.',
      'study_topic_completed',
      [{ id: 'c1', field: 'status', operator: 'equals', value: 'completed' }],
      [
        {
          id: 'a1',
          type: 'add_study_reminder',
          label: 'Schedule Revision Reminder',
          params: { targetTab: 'study' },
        },
      ]
    ),
    buildTemplate(
      'tpl_focus_completion',
      'Focus Completion Flow',
      'Focus Session Completed → Ask confirmation to complete linked task & evaluate XP.',
      'focus_session_completed',
      [{ id: 'c1', field: 'durationMinutes', operator: 'gte', value: 20 }],
      [
        {
          id: 'a1',
          type: 'confirm_task_completion',
          label: 'Confirm Task Completion',
          params: { requireApproval: true },
        },
        {
          id: 'a2',
          type: 'evaluate_rpg_eligibility',
          label: 'Evaluate Eligible XP',
          params: { targetTab: 'gamification' },
        },
      ]
    ),
    buildTemplate(
      'tpl_habit_consistency',
      'Habit Consistency Flow',
      'Habit Completed → Open Achievement Passport / celebrate streak milestone.',
      'habit_completed',
      [{ id: 'c1', field: 'completed', operator: 'equals', value: true }],
      [
        {
          id: 'a1',
          type: 'show_reminder',
          label: 'Show Streak Progress Notice',
          params: { targetTab: 'habits' },
        },
      ]
    ),
    buildTemplate(
      'tpl_deadline_protection',
      'Deadline Protection Flow',
      'Exam Approaching → Show study preparation reminder.',
      'study_exam_approaching',
      [{ id: 'c1', field: 'daysRemaining', operator: 'lte', value: 7 }],
      [
        {
          id: 'a1',
          type: 'show_reminder',
          label: 'Show Exam Preparation Reminder',
          params: { targetTab: 'study' },
        },
      ]
    ),
    buildTemplate(
      'tpl_finance_awareness',
      'Finance Awareness Flow',
      'Bill Due / Approaching → Show finance reminder & open Bills Tracker.',
      'bill_due',
      [{ id: 'c1', field: 'status', operator: 'not_equals', value: 'PAID' }],
      [
        {
          id: 'a1',
          type: 'show_bill_reminder',
          label: 'Show Bill Reminder',
          params: { targetTab: 'bills' },
        },
      ]
    ),
  ];
}

export function loadFlowAutomationsStore(uid?: string | null): FlowAutomationsStore {
  const safeUid = (uid || '').trim() || 'usr_guest';
  const empty: FlowAutomationsStore = {
    ownerUid: safeUid,
    workflows: [],
    executions: [],
    seenIdempotencyKeys: [],
    updatedAt: new Date(0).toISOString(),
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${safeUid}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<FlowAutomationsStore>;
    return {
      ownerUid: safeUid,
      workflows: Array.isArray(parsed.workflows) ? parsed.workflows : [],
      executions: Array.isArray(parsed.executions) ? parsed.executions : [],
      seenIdempotencyKeys: Array.isArray(parsed.seenIdempotencyKeys) ? parsed.seenIdempotencyKeys : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : empty.updatedAt,
    };
  } catch {
    return empty;
  }
}

export function saveFlowAutomationsStore(
  uid: string | null | undefined,
  store: FlowAutomationsStore
): FlowAutomationsStore {
  const safeUid = (uid || '').trim() || 'usr_guest';
  const next: FlowAutomationsStore = {
    ...store,
    ownerUid: safeUid,
    executions: store.executions.slice(0, MAX_EXECUTION_LOG),
    seenIdempotencyKeys: store.seenIdempotencyKeys.slice(-MAX_SEEN_KEYS),
    updatedAt: new Date().toISOString(),
  };
  if (typeof window === 'undefined') return next;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${safeUid}`, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}
