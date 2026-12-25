import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Download,
  MessageSquare,
  Send,
  Settings,
  ShieldAlert,
  Square,
  Trash2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import {
  ThemeBadge,
  ThemeButton,
  ThemeCard,
  ThemeSegmentedControl,
} from '../../../components/ui/ThemePrimitives.tsx';
import {
  SON_GEMINI_MODULE_LABELS,
  type SonGeminiActivationState,
  type SonGeminiActivityEntry,
  type SonGeminiChatMessage,
  type SonGeminiPendingApproval,
  type SonGeminiPermissions,
  type SonGeminiProviderPreference,
} from '../types/sonGemini.ts';
import { loadActivationState } from '../activation/sonGeminiActivation.ts';
import { loadPermissions } from '../permissions/sonGeminiPermissions.ts';
import {
  clearChatHistory,
  exportActivityLogJson,
  loadActivityLog,
  loadChatHistory,
  saveChatHistory,
} from '../history/sonGeminiActivityLog.ts';
import { SON_GEMINI_TOOL_REGISTRY } from '../tools/sonGeminiToolRegistry.ts';
import {
  executeRegisteredTool,
  runSonGeminiPrompt,
} from '../agent/sonGeminiAgent.ts';
import {
  createProxyGeminiProvider,
  DEFAULT_FREEAI_MODEL_ID,
  EMPTY_PROXY_STATUS,
  fetchProxyProviderStatus,
  getProviderDisplayName,
  getProviderStatusLabel,
  loadProviderPreference,
  type ProxyProviderStatusResponse,
} from '../providers/geminiProvider.ts';
import { SonGeminiControlCenter } from './SonGeminiControlCenter.tsx';

type SonGeminiTab = 'chat' | 'tools' | 'activity' | 'settings';

export const SonGeminiDashboard: React.FC = () => {
  const { firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid ?? null;

  const [activeTab, setActiveTab] = useState<SonGeminiTab>('chat');
  const [activationState, setActivationState] = useState<SonGeminiActivationState>(() =>
    loadActivationState(uid)
  );
  const [permissions, setPermissions] = useState<SonGeminiPermissions>(() =>
    loadPermissions(uid)
  );
  const [providerPref, setProviderPref] = useState<SonGeminiProviderPreference>(() =>
    loadProviderPreference(uid)
  );
  const [messages, setMessages] = useState<SonGeminiChatMessage[]>(() => loadChatHistory(uid));
  const [activityLog, setActivityLog] = useState<SonGeminiActivityEntry[]>(() =>
    loadActivityLog(uid)
  );
  const [promptInput, setPromptInput] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<SonGeminiPendingApproval | null>(null);
  const [activityQuery, setActivityQuery] = useState('');
  const [activityOpFilter, setActivityOpFilter] = useState<'ALL' | 'READ' | 'CREATE' | 'UPDATE' | 'DELETE'>('ALL');
  const abortRef = useRef<AbortController | null>(null);

  const [proxyStatus, setProxyStatus] = useState<ProxyProviderStatusResponse>(EMPTY_PROXY_STATUS);
  const selectedProviderConfigured =
    providerPref.provider === 'freeai'
      ? proxyStatus.freeai.configured
      : proxyStatus.gemini.configured;
  const providerStatus = selectedProviderConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED';
  const activeModel =
    providerPref.provider === 'freeai'
      ? providerPref.freeaiModel || proxyStatus.freeai.model || DEFAULT_FREEAI_MODEL_ID
      : providerPref.geminiModel || proxyStatus.gemini.model || undefined;
  const isActive = activationState.activated && activationState.uid === uid;

  useEffect(() => {
    if (!firebaseUser) return;
    let active = true;
    fetchProxyProviderStatus(() => firebaseUser.getIdToken()).then((s) => {
      if (active) setProxyStatus(s);
    });
    return () => {
      active = false;
    };
  }, [firebaseUser]);

  // Cancel any in-flight work on account switch / logout / deactivation
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
    setPendingApproval(null);
    setActivationState(loadActivationState(uid));
    setPermissions(loadPermissions(uid));
    setProviderPref(loadProviderPreference(uid));
    setMessages(loadChatHistory(uid));
    setActivityLog(loadActivityLog(uid));
  }, [uid]);

  useEffect(() => {
    if (!isActive) {
      abortRef.current?.abort();
      setIsRunning(false);
      setPendingApproval(null);
    }
  }, [isActive]);

  const filteredActivity = useMemo(() => {
    const q = activityQuery.trim().toLowerCase();
    return activityLog.filter((entry) => {
      if (activityOpFilter !== 'ALL' && !entry.operationTypes.includes(activityOpFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        entry.requestSummary.toLowerCase().includes(q) ||
        entry.toolNames.join(' ').toLowerCase().includes(q) ||
        entry.targetModules.join(' ').toLowerCase().includes(q)
      );
    });
  }, [activityLog, activityQuery, activityOpFilter]);

  const handleSendPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = promptInput.trim();
    if (!text) return;
    setPromptInput('');

    const userMsg: SonGeminiChatMessage = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };
    const nextWithUser = [...messages, userMsg];
    setMessages(nextWithUser);
    saveChatHistory(uid, nextWithUser);

    const controller = new AbortController();
    abortRef.current = controller;
    setIsRunning(true);
    try {
      const provider = createProxyGeminiProvider({
        getIdToken: firebaseUser ? () => firebaseUser.getIdToken() : undefined,
        provider: providerPref.provider,
        model: activeModel,
      });
      const response = await runSonGeminiPrompt({
        prompt: text,
        history: messages,
        authenticatedUid: uid,
        activationState,
        permissions,
        signal: controller.signal,
        provider,
      });
      setActivityLog(loadActivityLog(uid));
      if (response.pendingApproval) {
        setPendingApproval(response.pendingApproval);
      }
      const reply: SonGeminiChatMessage = {
        id: `msg_${Date.now()}_a`,
        role: 'assistant',
        content: response.ok
          ? response.text || 'No response text was returned by the AI provider.'
          : response.error || 'Request could not be completed.',
        timestamp: new Date().toISOString(),
        executionSteps: response.steps && response.steps.length > 0 ? response.steps : undefined,
        status: response.ok ? 'SUCCESS' : 'FAILED',
        providerStatus: response.status,
      };
      const updated = [...nextWithUser, reply];
      setMessages(updated);
      saveChatHistory(uid, updated);
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleRunReadTool = async (toolName: string) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setIsRunning(true);
    try {
      const opId = `op_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const outcome = await executeRegisteredTool({
        operationId: opId,
        toolName,
        args: {},
        requestSummary: `Manual tool run: ${toolName}`,
        authenticatedUid: uid,
        activationState,
        permissions,
        signal: controller.signal,
      });
      setActivityLog(loadActivityLog(uid));
      if (outcome.status === 'WAITING_FOR_APPROVAL' && outcome.pendingApproval) {
        setPendingApproval(outcome.pendingApproval);
      } else if (outcome.status === 'SUCCESS') {
        showToast(outcome.result?.summary || `${toolName} succeeded.`, 'success');
      } else {
        showToast(outcome.error || `${toolName} failed.`, 'error');
      }
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleResolveApproval = async (approved: boolean) => {
    if (!pendingApproval) return;
    const req = pendingApproval;
    setPendingApproval(null);
    if (!approved) {
      showToast(`Denied protected action: ${req.toolName}`, 'info');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setIsRunning(true);
    try {
      const outcome = await executeRegisteredTool({
        operationId: `${req.operationId}_approved`,
        toolName: req.toolName,
        args: req.args,
        requestSummary: `Approved: ${req.toolName}`,
        authenticatedUid: uid,
        activationState,
        permissions,
        signal: controller.signal,
        approvalGranted: true,
      });
      setActivityLog(loadActivityLog(uid));
      showToast(
        outcome.status === 'SUCCESS'
          ? outcome.result?.summary || 'Action completed.'
          : outcome.error || 'Action failed.',
        outcome.status === 'SUCCESS' ? 'success' : 'error'
      );
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleExportActivity = () => {
    const json = exportActivityLogJson(uid);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `son-gemini-activity-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-indigo-500/15 p-2.5 text-indigo-700 dark:text-indigo-300">
              <Bot className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold">FocusFlow AI</h2>
              <p className="text-xs opacity-75">
                Powered by Gemini or FreeAI • Typed CRUD Tool Engine • Spark-Compatible
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeBadge tone={isActive ? 'success' : 'neutral'}>
              {isActive ? 'ACTIVATED' : 'DEACTIVATED'}
            </ThemeBadge>
            <ThemeBadge tone={selectedProviderConfigured ? 'success' : 'warning'}>
              {getProviderDisplayName(providerPref.provider)}: {getProviderStatusLabel(providerStatus)}
            </ThemeBadge>
            <ThemeBadge tone="info">
              {SON_GEMINI_TOOL_REGISTRY.length} Registered Tools
            </ThemeBadge>
          </div>
        </div>

        <div className="mt-4">
          <ThemeSegmentedControl<SonGeminiTab>
            ariaLabel="FocusFlow AI Sections"
            value={activeTab}
            onChange={setActiveTab}
            wrap
            options={[
              { id: 'chat', label: 'Agent Chat' },
              { id: 'tools', label: 'Tool Registry' },
              { id: 'activity', label: 'Activity Log' },
              { id: 'settings', label: 'Control Center' },
            ]}
          />
        </div>
      </ThemeCard>

      {!isActive && activeTab !== 'settings' && (
        <ThemeCard className="border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-700 dark:text-amber-300">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                <strong>FocusFlow AI is DEACTIVATED (default OFF).</strong> No API calls or tool executions can occur until verified and activated in Settings / Control Center.
              </span>
            </div>
            <ThemeButton size="sm" variant="primary" onClick={() => setActiveTab('settings')}>
              <Settings className="h-3.5 w-3.5" /> Open Control Center
            </ThemeButton>
          </div>
        </ThemeCard>
      )}

      {pendingApproval && (
        <ThemeCard className="border-rose-500/30 bg-rose-500/10 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-rose-700 dark:text-rose-300">
                Confirmation Required: {pendingApproval.toolName}
              </div>
              <p className="mt-0.5 opacity-80">{pendingApproval.reason}</p>
            </div>
            <div className="flex items-center gap-2">
              <ThemeButton size="sm" variant="danger" onClick={() => handleResolveApproval(true)}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
              </ThemeButton>
              <ThemeButton size="sm" variant="secondary" onClick={() => handleResolveApproval(false)}>
                <XCircle className="h-3.5 w-3.5" /> Deny
              </ThemeButton>
            </div>
          </div>
        </ThemeCard>
      )}

      {activeTab === 'chat' && (
        <ThemeCard className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <MessageSquare className="h-4 w-4 text-indigo-700 dark:text-indigo-300" />
              Agent Conversation
              <span className="text-xs font-normal opacity-70">
                ({getProviderDisplayName(providerPref.provider)}
                {activeModel ? ` • ${activeModel}` : ''})
              </span>
            </div>
            {messages.length > 0 && (
              <ThemeButton
                size="sm"
                variant="secondary"
                onClick={() => {
                  clearChatHistory(uid);
                  setMessages([]);
                  showToast('AI chat history cleared.', 'info');
                }}
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear Chat
              </ThemeButton>
            )}
          </div>

          <div className="max-h-[380px] min-h-[200px] space-y-2.5 overflow-y-auto rounded-xl border border-current/10 p-3">
            {messages.length === 0 ? (
              <div className="py-12 text-center text-xs opacity-70">
                No conversation yet. Activate FocusFlow AI and select Google Gemini or FreeAI in Control Center to start.
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl p-3 text-xs ${
                    m.role === 'user'
                      ? 'ml-auto max-w-[85%] bg-indigo-500/15'
                      : 'mr-auto max-w-[85%] border border-current/10'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-2 font-semibold opacity-75">
                    <span>{m.role === 'user' ? 'You' : 'FocusFlow AI'}</span>
                    <span>{new Date(m.timestamp).toLocaleTimeString()}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{m.content}</p>
                  {m.executionSteps && m.executionSteps.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-current/10 pt-2 text-[11px] opacity-80">
                      {m.executionSteps.map((s) => (
                        <div key={`${m.id}_${s.stepNumber}`}>
                          {s.stepNumber}. {s.label}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSendPrompt} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder={
                isActive
                  ? selectedProviderConfigured
                    ? `Ask FocusFlow AI (${getProviderDisplayName(providerPref.provider)})...`
                    : `Ask FocusFlow AI (configure ${providerPref.provider === 'freeai' ? 'FREEAI_API_KEY' : 'GEMINI_API_KEY'} on server)...`
                  : 'Deactivated — activate in Control Center first'
              }
              disabled={isRunning}
              className="ff-input flex-1 min-w-[200px]"
            />
            {isRunning ? (
              <ThemeButton
                type="button"
                variant="danger"
                onClick={() => abortRef.current?.abort()}
              >
                <Square className="h-4 w-4" /> Cancel
              </ThemeButton>
            ) : (
              <ThemeButton type="submit" variant="primary" disabled={!promptInput.trim()}>
                <Send className="h-4 w-4" /> Send
              </ThemeButton>
            )}
          </form>
        </ThemeCard>
      )}

      {activeTab === 'tools' && (
        <ThemeCard className="p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Wrench className="h-4 w-4 text-indigo-700 dark:text-indigo-300" />
            Registered Typed CRUD Tools ({SON_GEMINI_TOOL_REGISTRY.length})
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {SON_GEMINI_TOOL_REGISTRY.map((tool) => (
              <div key={tool.name} className="rounded-xl border border-current/10 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold">{tool.name}</span>
                  <div className="flex items-center gap-1.5">
                    <ThemeBadge tone="info">{tool.operation}</ThemeBadge>
                    {tool.requiresConfirmation && (
                      <ThemeBadge tone="warning">Confirm</ThemeBadge>
                    )}
                  </div>
                </div>
                <p className="mt-1 opacity-75">{tool.description}</p>
                <div className="mt-2 flex items-center justify-between">
                  <span className="opacity-60">
                    Module: {SON_GEMINI_MODULE_LABELS[tool.module]}
                  </span>
                  {tool.operation === 'READ' && Object.keys(tool.inputSchema.properties).length === 0 && (
                    <ThemeButton
                      size="sm"
                      variant="secondary"
                      disabled={!isActive || isRunning}
                      onClick={() => handleRunReadTool(tool.name)}
                    >
                      Run Read
                    </ThemeButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {activeTab === 'activity' && (
        <ThemeCard className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Activity className="h-4 w-4 text-indigo-700 dark:text-indigo-300" />
              Security & Execution Activity Log ({filteredActivity.length})
            </div>
            <ThemeButton size="sm" variant="secondary" onClick={handleExportActivity}>
              <Download className="h-3.5 w-3.5" /> Export JSON
            </ThemeButton>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={activityQuery}
              onChange={(e) => setActivityQuery(e.target.value)}
              placeholder="Search request, tool, or module..."
              className="ff-input flex-1 min-w-[200px]"
            />
            <select
              value={activityOpFilter}
              onChange={(e) =>
                setActivityOpFilter(e.target.value as typeof activityOpFilter)
              }
              className="ff-input"
            >
              <option value="ALL">All Operations</option>
              <option value="READ">READ</option>
              <option value="CREATE">CREATE</option>
              <option value="UPDATE">UPDATE</option>
              <option value="DELETE">DELETE</option>
            </select>
          </div>
          <div className="space-y-2">
            {filteredActivity.length === 0 ? (
              <div className="rounded-xl border border-current/10 py-8 text-center text-xs opacity-70">
                No agent activity recorded for this account yet.
              </div>
            ) : (
              filteredActivity.map((entry) => (
                <div key={entry.id} className="rounded-xl border border-current/10 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{entry.requestSummary}</span>
                    <ThemeBadge
                      tone={entry.status === 'SUCCESS' ? 'success' : entry.status === 'FAILED' ? 'danger' : 'warning'}
                    >
                      {entry.status}
                    </ThemeBadge>
                  </div>
                  <div className="mt-1 opacity-75">
                    Tools: {entry.toolNames.join(', ') || 'none'} • Ops:{' '}
                    {entry.operationTypes.join(', ') || 'none'} •{' '}
                    {new Date(entry.startedAt).toLocaleString()}
                  </div>
                  {entry.failureReason && (
                    <div className="mt-1 text-rose-700 dark:text-rose-300">
                      {entry.failureReason}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </ThemeCard>
      )}

      {activeTab === 'settings' && (
        <SonGeminiControlCenter
          onStateChange={setActivationState}
          onPermissionsChange={setPermissions}
          onProviderPreferenceChange={setProviderPref}
        />
      )}
    </div>
  );
};
