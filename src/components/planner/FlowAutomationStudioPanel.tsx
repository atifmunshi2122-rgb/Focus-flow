import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  GitBranch,
  History,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp, type NavTab } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import {
  ACTION_METADATA,
  TRIGGER_METADATA,
  computeRequiredPermissionLevel,
  executeAutomationWorkflow,
  getAutomationTemplates,
  loadFlowAutomationsStore,
  saveFlowAutomationsStore,
  validateAutomationWorkflow,
  type AutomationActionType,
  type AutomationConditionOperator,
  type AutomationTriggerType,
  type FlowAutomationWorkflow,
  type FlowAutomationsStore,
} from '../../lib/flowAutomationEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

type StudioSection = 'active' | 'templates' | 'history' | 'drafts' | 'disabled';

export const FlowAutomationStudioPanel: React.FC = () => {
  const { user, firebaseUser, setCurrentTab, showToast, confirmAction, triggerRefresh } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';

  const [store, setStore] = useState<FlowAutomationsStore>(() => loadFlowAutomationsStore(uid));
  const [section, setSection] = useState<StudioSection>('active');
  const [builderOpen, setBuilderOpen] = useState(false);

  // Builder state
  const [draftName, setDraftName] = useState('');
  const [draftTrigger, setDraftTrigger] = useState<AutomationTriggerType>('focus_session_completed');
  const [draftCondField, setDraftCondField] = useState('durationMinutes');
  const [draftCondOp, setDraftCondOp] = useState<AutomationConditionOperator>('gte');
  const [draftCondVal, setDraftCondVal] = useState('25');
  const [draftAction, setDraftAction] = useState<AutomationActionType>('show_reminder');

  useEffect(() => {
    setStore(loadFlowAutomationsStore(uid));
  }, [uid]);

  const templates = useMemo(() => getAutomationTemplates(uid), [uid]);

  const persistStore = (next: FlowAutomationsStore) => {
    setStore(next);
    saveFlowAutomationsStore(uid, next);
  };

  const activeWorkflows = store.workflows.filter((w) => w.status === 'active');
  const draftWorkflows = store.workflows.filter((w) => w.status === 'draft');
  const disabledWorkflows = store.workflows.filter(
    (w) => w.status === 'paused' || w.status === 'disabled'
  );

  const handleCreateWorkflow = (activateImmediately: boolean) => {
    const now = new Date().toISOString();
    const id = `wf_${Date.now()}`;
    const actions = [
      {
        id: `${id}_act_1`,
        type: draftAction,
        label: ACTION_METADATA[draftAction].label,
        params: { targetTab: draftAction === 'show_bill_reminder' ? 'bills' : 'study' },
      },
    ];
    const parsedVal: string | number | boolean =
      draftCondVal === 'true'
        ? true
        : draftCondVal === 'false'
        ? false
        : !Number.isNaN(Number(draftCondVal)) && draftCondVal.trim() !== ''
        ? Number(draftCondVal)
        : draftCondVal;

    const workflow: FlowAutomationWorkflow = {
      id,
      ownerUid: uid,
      name: draftName.trim() || `${TRIGGER_METADATA[draftTrigger].label} Flow`,
      description: `${TRIGGER_METADATA[draftTrigger].label} → ${ACTION_METADATA[draftAction].label}`,
      status: activateImmediately ? 'active' : 'draft',
      triggerType: draftTrigger,
      triggerMode: TRIGGER_METADATA[draftTrigger].mode,
      conditionCombinator: 'AND',
      conditions: draftCondField.trim()
        ? [
            {
              id: `${id}_cond_1`,
              field: draftCondField.trim(),
              operator: draftCondOp,
              value: parsedVal,
            },
          ]
        : [],
      actions,
      nodes: [
        { id: `${id}_n1`, kind: 'trigger', label: TRIGGER_METADATA[draftTrigger].label, config: { draftTrigger } },
        { id: `${id}_n2`, kind: 'condition', label: `${draftCondField} ${draftCondOp} ${draftCondVal}`, config: {} },
        {
          id: `${id}_n3`,
          kind: ACTION_METADATA[draftAction].level === 3 ? 'approval' : 'action',
          label: ACTION_METADATA[draftAction].label,
          config: { draftAction },
        },
      ],
      edges: [
        { id: `${id}_e1`, fromNodeId: `${id}_n1`, toNodeId: `${id}_n2` },
        { id: `${id}_e2`, fromNodeId: `${id}_n2`, toNodeId: `${id}_n3` },
      ],
      permissionLevel: computeRequiredPermissionLevel(actions),
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    const validation = validateAutomationWorkflow(workflow);
    if (!validation.valid) {
      showToast(validation.errors[0] || 'Invalid workflow', 'error');
      return;
    }

    persistStore({
      ...store,
      workflows: [workflow, ...store.workflows],
    });
    setDraftName('');
    setBuilderOpen(false);
    setSection(activateImmediately ? 'active' : 'drafts');
    showToast(
      activateImmediately ? 'Automation activated' : 'Automation saved as draft',
      'success'
    );
  };

  const handleUseTemplate = (tpl: FlowAutomationWorkflow) => {
    const copy: FlowAutomationWorkflow = {
      ...tpl,
      id: `wf_${Date.now()}`,
      status: 'draft', // Never auto-activate templates without explicit user action
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    persistStore({ ...store, workflows: [copy, ...store.workflows] });
    setSection('drafts');
    showToast(`Template "${tpl.name}" added to Drafts`, 'info');
  };

  const handleToggleStatus = (wfId: string, nextStatus: FlowAutomationWorkflow['status']) => {
    persistStore({
      ...store,
      workflows: store.workflows.map((w) =>
        w.id === wfId
          ? { ...w, status: nextStatus, version: w.version + 1, updatedAt: new Date().toISOString() }
          : w
      ),
    });
  };

  const handleDuplicate = (wf: FlowAutomationWorkflow) => {
    const copy: FlowAutomationWorkflow = {
      ...wf,
      id: `wf_${Date.now()}`,
      name: `${wf.name} (Copy)`,
      status: 'draft',
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    persistStore({ ...store, workflows: [copy, ...store.workflows] });
    setSection('drafts');
    showToast('Workflow duplicated to Drafts', 'info');
  };

  const handleTestRun = async (wf: FlowAutomationWorkflow) => {
    const requiredLevel = computeRequiredPermissionLevel(wf.actions);
    let confirmed = false;
    if (requiredLevel === 3) {
      confirmed = await confirmAction({
        title: `Approve Level 3 Automation: ${wf.name}`,
        message: 'This workflow includes a consequential action (e.g., task completion or RPG evaluation). Confirm execution?',
        confirmLabel: 'Approve & Run',
        tone: 'warning',
      });
      if (!confirmed) {
        showToast('Execution awaiting explicit approval', 'info');
        return;
      }
    }

    const res = await executeAutomationWorkflow(
      store,
      { ...wf, status: 'active' },
      {
        eventId: `manual_test_${Date.now()}`,
        userId: uid,
        type: wf.triggerType,
        payload: {
          status: 'completed',
          durationMinutes: 25,
          completed: true,
          daysRemaining: 3,
        },
        userConfirmed: confirmed,
      },
      {
        onExecuteAction: async (action) => {
          if (action.type === 'open_module' && typeof action.params.targetTab === 'string') {
            setCurrentTab(action.params.targetTab as NavTab);
            return { ok: true, detail: `Navigated to ${action.params.targetTab}` };
          }
          if (action.type === 'create_task_via_service') {
            await api.createTask({
              title: `Automation: ${wf.name}`,
              description: 'Created by verified Flow Automation Studio workflow',
              priority: 'medium',
              dueDate: new Date().toISOString().slice(0, 10),
              estimatedPomodoros: 1,
            });
            triggerRefresh();
            return { ok: true, detail: 'Created task via existing Task service' };
          }
          return { ok: true, detail: `${action.label} executed safely` };
        },
      }
    );
    persistStore(res.store);
    showToast(`Test run: ${res.entry.status} — ${res.entry.detail}`, res.entry.status === 'failed' ? 'error' : 'success');
  };

  const shownList =
    section === 'active'
      ? activeWorkflows
      : section === 'drafts'
      ? draftWorkflows
      : disabledWorkflows;

  return (
    <div className="space-y-4">
      <ThemeCard className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Flow Automation Studio
            </h3>
            <ThemeBadge tone="accent">Deterministic · Zero AI</ThemeBadge>
          </div>
          <p className="text-xs text-[var(--ff-text-muted)] mt-0.5">
            Connect Triggers → Conditions → Actions across FocusFlow modules with idempotency, cycle protection, and approval gates.
          </p>
        </div>
        <ThemeButton variant="primary" size="sm" onClick={() => setBuilderOpen((v) => !v)}>
          <Plus className="w-3.5 h-3.5" />
          <span>{builderOpen ? 'Close Builder' : 'Create Automation'}</span>
        </ThemeButton>
      </ThemeCard>

      {/* Node-Based Visual Builder */}
      {builderOpen && (
        <ThemeCard className="space-y-4 border-[var(--ff-accent-border)]">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-accent-text)]">
              Visual Workflow Builder (Trigger → Condition → Action)
            </h4>
            <ThemeBadge tone={ACTION_METADATA[draftAction].level === 3 ? 'warning' : 'success'}>
              Level {ACTION_METADATA[draftAction].level}{' '}
              {ACTION_METADATA[draftAction].level === 1
                ? 'Informational'
                : ACTION_METADATA[draftAction].level === 2
                ? 'Reversible'
                : 'Confirmation Required'}
            </ThemeBadge>
          </div>

          <ThemeInput
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="Workflow Name (e.g., Focus Completion → Study Reminder)"
            className="text-xs"
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-stretch">
            {/* Node 1: Trigger */}
            <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/50 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-400">
                1. Trigger Node
              </div>
              <select
                value={draftTrigger}
                onChange={(e) => setDraftTrigger(e.target.value as AutomationTriggerType)}
                className="w-full h-9 rounded-lg px-2.5 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                {Object.entries(TRIGGER_METADATA).map(([k, meta]) => (
                  <option key={k} value={k}>
                    [{meta.category}] {meta.label} ({meta.mode})
                  </option>
                ))}
              </select>
            </div>

            {/* Node 2: Condition */}
            <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/50 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                2. Condition Node
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <ThemeInput
                  value={draftCondField}
                  onChange={(e) => setDraftCondField(e.target.value)}
                  placeholder="field"
                  className="text-xs"
                />
                <select
                  value={draftCondOp}
                  onChange={(e) => setDraftCondOp(e.target.value as AutomationConditionOperator)}
                  className="h-9 rounded-lg px-2 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="equals">=</option>
                  <option value="not_equals">!=</option>
                  <option value="gt">&gt;</option>
                  <option value="gte">&gt;=</option>
                  <option value="lt">&lt;</option>
                  <option value="lte">&lt;=</option>
                  <option value="contains">contains</option>
                </select>
                <ThemeInput
                  value={draftCondVal}
                  onChange={(e) => setDraftCondVal(e.target.value)}
                  placeholder="value"
                  className="text-xs"
                />
              </div>
            </div>

            {/* Node 3: Action */}
            <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/50 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                3. Action Node
              </div>
              <select
                value={draftAction}
                onChange={(e) => setDraftAction(e.target.value as AutomationActionType)}
                className="w-full h-9 rounded-lg px-2.5 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                {Object.entries(ACTION_METADATA).map(([k, meta]) => (
                  <option key={k} value={k}>
                    [L{meta.level}] {meta.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <ThemeButton variant="secondary" size="sm" onClick={() => handleCreateWorkflow(false)}>
              Save as Draft
            </ThemeButton>
            <ThemeButton variant="primary" size="sm" onClick={() => handleCreateWorkflow(true)}>
              <CheckCircle2 className="w-3.5 h-3.5" /> Validate &amp; Activate
            </ThemeButton>
          </div>
        </ThemeCard>
      )}

      {/* Left/Top Studio Section Switcher */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: 'active', label: `My Automations (${activeWorkflows.length})` },
            { id: 'templates', label: `Templates (${templates.length})` },
            { id: 'drafts', label: `Drafts (${draftWorkflows.length})` },
            { id: 'disabled', label: `Paused / Disabled (${disabledWorkflows.length})` },
            { id: 'history', label: `Activity History (${store.executions.length})` },
          ] as const
        ).map((tab) => (
          <ThemeButton
            key={tab.id}
            variant={section === tab.id ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setSection(tab.id)}
          >
            <span>{tab.label}</span>
          </ThemeButton>
        ))}
      </div>

      {/* Templates View */}
      {section === 'templates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {templates.map((tpl) => (
            <ThemeCard key={tpl.id} className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-[var(--ff-text-primary)]">{tpl.name}</div>
                  <div className="text-xs text-[var(--ff-text-muted)]">{tpl.description}</div>
                </div>
                <ThemeBadge tone={tpl.permissionLevel === 3 ? 'warning' : 'accent'}>
                  Level {tpl.permissionLevel}
                </ThemeBadge>
              </div>
              <div className="flex justify-end">
                <ThemeButton variant="secondary" size="sm" onClick={() => handleUseTemplate(tpl)}>
                  <Sparkles className="w-3.5 h-3.5" /> Use Template (Draft)
                </ThemeButton>
              </div>
            </ThemeCard>
          ))}
        </div>
      )}

      {/* Activity History View */}
      {section === 'history' && (
        <ThemeCard className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--ff-text-muted)]">
            <History className="w-4 h-4" />
            <span>Bounded Execution Audit Trail (Last {store.executions.length})</span>
          </div>
          {store.executions.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)]">
              No execution history yet. Test or run an active automation to see verified execution logs.
            </p>
          ) : (
            <div className="space-y-2">
              {store.executions.slice(0, 20).map((ex) => (
                <div
                  key={ex.executionId}
                  className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--ff-text-primary)]">{ex.workflowName}</div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">{ex.detail}</div>
                  </div>
                  <ThemeBadge
                    tone={
                      ex.status === 'completed'
                        ? 'success'
                        : ex.status === 'failed'
                        ? 'danger'
                        : ex.status === 'awaiting_approval'
                        ? 'warning'
                        : 'neutral'
                    }
                  >
                    {ex.status}
                  </ThemeBadge>
                </div>
              ))}
            </div>
          )}
        </ThemeCard>
      )}

      {/* Active / Drafts / Disabled Workflows */}
      {(section === 'active' || section === 'drafts' || section === 'disabled') && (
        <div className="space-y-2.5">
          {shownList.length === 0 ? (
            <ThemeCard className="text-xs text-[var(--ff-text-muted)] py-6 text-center">
              No workflows in this section yet. Create one or pick a ready-made template.
            </ThemeCard>
          ) : (
            shownList.map((wf) => (
              <ThemeCard key={wf.id} className="space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[var(--ff-text-primary)]">{wf.name}</span>
                      <ThemeBadge tone={wf.permissionLevel === 3 ? 'warning' : 'accent'}>
                        <ShieldCheck className="w-3 h-3 mr-1 inline" />
                        Level {wf.permissionLevel}
                      </ThemeBadge>
                      <ThemeBadge tone="neutral">v{wf.version}</ThemeBadge>
                    </div>
                    <div className="text-xs text-[var(--ff-text-muted)] mt-0.5">{wf.description}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ThemeButton variant="secondary" size="sm" onClick={() => void handleTestRun(wf)}>
                      <Play className="w-3.5 h-3.5" /> Test
                    </ThemeButton>
                    {wf.status !== 'active' ? (
                      <ThemeButton
                        variant="primary"
                        size="sm"
                        onClick={() => handleToggleStatus(wf.id, 'active')}
                      >
                        Activate
                      </ThemeButton>
                    ) : (
                      <ThemeButton
                        variant="secondary"
                        size="sm"
                        onClick={() => handleToggleStatus(wf.id, 'paused')}
                      >
                        <Pause className="w-3.5 h-3.5" /> Pause
                      </ThemeButton>
                    )}
                    <ThemeButton variant="secondary" size="sm" onClick={() => handleDuplicate(wf)}>
                      <Copy className="w-3.5 h-3.5" />
                    </ThemeButton>
                    <ThemeButton
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        persistStore({
                          ...store,
                          workflows: store.workflows.filter((x) => x.id !== wf.id),
                        })
                      }
                      aria-label={`Delete ${wf.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                    </ThemeButton>
                  </div>
                </div>
              </ThemeCard>
            ))
          )}
        </div>
      )}
    </div>
  );
};
