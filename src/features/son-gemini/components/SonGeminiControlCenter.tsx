import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  KeyRound,
  Lock,
  Power,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Wifi,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import {
  ThemeBadge,
  ThemeButton,
  ThemeCard,
} from '../../../components/ui/ThemePrimitives.tsx';
import {
  ALL_SON_GEMINI_MODULES,
  SON_GEMINI_MODULE_LABELS,
  type SonGeminiActivationState,
  type SonGeminiConnectionTestResult,
  type SonGeminiModelInfo,
  type SonGeminiModuleId,
  type SonGeminiPermissions,
  type SonGeminiProviderId,
  type SonGeminiProviderPreference,
} from '../types/sonGemini.ts';
import {
  attemptActivation,
  deactivateSonGemini,
  loadActivationState,
} from '../activation/sonGeminiActivation.ts';
import {
  loadPermissions,
  savePermissions,
} from '../permissions/sonGeminiPermissions.ts';
import {
  DEFAULT_FREEAI_MODEL_ID,
  EMPTY_PROXY_STATUS,
  fetchProviderModels,
  fetchProxyProviderStatus,
  getProviderDisplayName,
  getProviderStatusLabel,
  loadProviderPreference,
  saveProviderPreference,
  testProviderConnection,
  type ProxyProviderStatusResponse,
} from '../providers/geminiProvider.ts';

interface SonGeminiControlCenterProps {
  onStateChange?: (state: SonGeminiActivationState) => void;
  onPermissionsChange?: (perms: SonGeminiPermissions) => void;
  onProviderPreferenceChange?: (pref: SonGeminiProviderPreference) => void;
}

const SUGGESTED_FREEAI_MODELS: SonGeminiModelInfo[] = [
  { id: 'auto/coding:free', name: 'auto/coding:free (Default)' },
  { id: 'auto/chat:free', name: 'auto/chat:free' },
  { id: 'auto/reasoning:free', name: 'auto/reasoning:free' },
];

export const SonGeminiControlCenter: React.FC<SonGeminiControlCenterProps> = ({
  onStateChange,
  onPermissionsChange,
  onProviderPreferenceChange,
}) => {
  const { firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid ?? null;

  const [activationState, setActivationState] = useState<SonGeminiActivationState>(() =>
    loadActivationState(uid)
  );
  const [permissions, setPermissions] = useState<SonGeminiPermissions>(() =>
    loadPermissions(uid)
  );
  const [providerPref, setProviderPref] = useState<SonGeminiProviderPreference>(() =>
    loadProviderPreference(uid)
  );
  const [codeInput, setCodeInput] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [proxyStatus, setProxyStatus] = useState<ProxyProviderStatusResponse>(EMPTY_PROXY_STATUS);
  const [availableModels, setAvailableModels] = useState<SonGeminiModelInfo[]>(SUGGESTED_FREEAI_MODELS);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [connectionResult, setConnectionResult] = useState<SonGeminiConnectionTestResult | null>(null);

  const selectedProviderConfigured =
    providerPref.provider === 'freeai'
      ? proxyStatus.freeai.configured
      : proxyStatus.gemini.configured;
  const providerStatus = selectedProviderConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED';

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

  useEffect(() => {
    const nextState = loadActivationState(uid);
    const nextPerms = loadPermissions(uid);
    const nextPref = loadProviderPreference(uid);
    setActivationState(nextState);
    setPermissions(nextPerms);
    setProviderPref(nextPref);
    setCodeInput('');
    setConnectionResult(null);
    setModelsError(null);
    onStateChange?.(nextState);
    onPermissionsChange?.(nextPerms);
    onProviderPreferenceChange?.(nextPref);
  }, [uid]);

  const updateProviderPref = (patch: Partial<SonGeminiProviderPreference>) => {
    const next: SonGeminiProviderPreference = {
      ...providerPref,
      ...patch,
    };
    setProviderPref(next);
    saveProviderPreference(uid, next);
    onProviderPreferenceChange?.(next);
    setConnectionResult(null);
  };

  const handleSelectProvider = (provider: SonGeminiProviderId) => {
    updateProviderPref({ provider });
    showToast(`Active AI provider switched to ${getProviderDisplayName(provider)}.`, 'info');
  };

  const handleRefreshModels = async () => {
    if (!firebaseUser) {
      showToast('Sign in with Firebase before loading provider models.', 'error');
      return;
    }
    setIsLoadingModels(true);
    setModelsError(null);
    try {
      const res = await fetchProviderModels(providerPref.provider, () =>
        firebaseUser.getIdToken()
      );
      if (!res.ok) {
        setModelsError(res.error || 'Could not load models from server.');
        showToast(res.error || 'Failed to refresh models.', 'error');
        return;
      }
      if (providerPref.provider === 'freeai') {
        const merged = [...res.models];
        if (!merged.some((m) => m.id === DEFAULT_FREEAI_MODEL_ID)) {
          merged.unshift({ id: DEFAULT_FREEAI_MODEL_ID, name: `${DEFAULT_FREEAI_MODEL_ID} (Default)` });
        }
        setAvailableModels(merged);
      }
      showToast(`Loaded ${res.models.length} model(s) for ${getProviderDisplayName(providerPref.provider)}.`, 'success');
    } finally {
      setIsLoadingModels(false);
    }
  };

  const handleTestConnection = async () => {
    if (!firebaseUser) {
      showToast('Sign in with Firebase to test AI provider connection.', 'error');
      return;
    }
    setIsTestingConnection(true);
    setConnectionResult(null);
    try {
      const activeModel =
        providerPref.provider === 'freeai'
          ? providerPref.freeaiModel || proxyStatus.freeai.model || DEFAULT_FREEAI_MODEL_ID
          : providerPref.geminiModel || proxyStatus.gemini.model || undefined;
      const result = await testProviderConnection({
        provider: providerPref.provider,
        model: activeModel,
        getIdToken: () => firebaseUser.getIdToken(),
      });
      setConnectionResult(result);
      showToast(
        result.ok
          ? `${getProviderDisplayName(providerPref.provider)} connection verified (${result.latencyMs ?? 0}ms).`
          : result.error || 'Provider connection test failed.',
        result.ok ? 'success' : 'error'
      );
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) {
      showToast('Please sign in with Firebase to activate FocusFlow AI.', 'error');
      return;
    }
    const submitted = codeInput.trim();
    // Clear input immediately so the code never lingers in UI state
    setCodeInput('');
    setIsVerifying(true);
    try {
      const next = await attemptActivation({ uid, code: submitted });
      setActivationState(next);
      onStateChange?.(next);
      if (next.activated) {
        showToast('FocusFlow AI activated for your account.', 'success');
      } else {
        showToast(next.lastError || 'Activation failed.', 'error');
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const handleDeactivate = async () => {
    const next = await deactivateSonGemini({ uid });
    setActivationState(next);
    onStateChange?.(next);
    if (next.syncError) {
      showToast(next.syncError, 'info');
    } else {
      showToast('FocusFlow AI deactivated.', 'info');
    }
  };

  const toggleModuleOp = (
    moduleId: SonGeminiModuleId,
    op: 'read' | 'create' | 'update' | 'delete'
  ) => {
    const next: SonGeminiPermissions = {
      ...permissions,
      modules: {
        ...permissions.modules,
        [moduleId]: {
          ...permissions.modules[moduleId],
          [op]: !permissions.modules[moduleId][op],
        },
      },
    };
    setPermissions(next);
    savePermissions(uid, next);
    onPermissionsChange?.(next);
  };

  const toggleAutonomy = (key: keyof SonGeminiPermissions['autonomy']) => {
    const next: SonGeminiPermissions = {
      ...permissions,
      autonomy: {
        ...permissions.autonomy,
        [key]: !permissions.autonomy[key],
      },
    };
    setPermissions(next);
    savePermissions(uid, next);
    onPermissionsChange?.(next);
  };

  const isActive = activationState.activated && activationState.uid === uid;
  const activeModelDisplay =
    providerPref.provider === 'freeai'
      ? providerPref.freeaiModel || proxyStatus.freeai.model || DEFAULT_FREEAI_MODEL_ID
      : providerPref.geminiModel || proxyStatus.gemini.model || 'gemini-3.5-flash-lite';

  return (
    <div className="space-y-4">
      <ThemeCard className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-indigo-500/15 p-2.5 text-indigo-700 dark:text-indigo-300">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold">FocusFlow AI Control Center</h3>
              <p className="text-xs opacity-75">
                Powered by Gemini or FreeAI • Independent application agent with typed CRUD tools. Default status is OFF for every account.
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
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-current/10 p-3 text-xs">
            <div className="font-medium opacity-70">Firebase Activation State</div>
            <div className="mt-1 flex items-center gap-1.5 font-semibold">
              {isActive ? (
                <>
                  <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-300" />
                  <span className="text-emerald-700 dark:text-emerald-300">Verified & Active</span>
                </>
              ) : (
                <>
                  <ShieldOff className="h-4 w-4 text-rose-700 dark:text-rose-300" />
                  <span className="text-rose-700 dark:text-rose-300">Deactivated (Default OFF)</span>
                </>
              )}
            </div>
            {activationState.activatedAt && isActive && (
              <div className="mt-1 opacity-70">
                Last activated: {new Date(activationState.activatedAt).toLocaleString()}
              </div>
            )}
            {activationState.lastError && !isActive && (
              <div className="mt-1 text-rose-700 dark:text-rose-300">
                {activationState.lastError}
              </div>
            )}
            {activationState.syncError && (
              <div className="mt-1 text-amber-700 dark:text-amber-300">
                {activationState.syncError}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-current/10 p-3 text-xs">
            <div className="font-medium opacity-70">Server Provider Readiness</div>
            <div className="mt-1.5 space-y-1">
              <div className="flex items-center justify-between">
                <span>Google Gemini</span>
                <span
                  className={`font-semibold ${
                    proxyStatus.gemini.configured
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {proxyStatus.gemini.configured
                    ? `Configured (${proxyStatus.gemini.keySlotsConfigured} key slot${proxyStatus.gemini.keySlotsConfigured === 1 ? '' : 's'})`
                    : 'Not Configured'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>FreeAI</span>
                <span
                  className={`font-semibold ${
                    proxyStatus.freeai.configured
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {proxyStatus.freeai.configured ? 'Configured (Server Key)' : 'Not Configured'}
                </span>
              </div>
            </div>
            <p className="mt-1.5 opacity-70">
              Providers never silently switch on failure. All API keys stay strictly on the server.
            </p>
          </div>
        </div>

        {/* Provider Selector, Model Selector & Connection Test */}
        <div className="mt-4 rounded-xl border border-current/10 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Cpu className="h-4 w-4 text-indigo-700 dark:text-indigo-300" />
              AI Provider & Model Configuration
            </div>
            <ThemeBadge tone="info">Active Model: {activeModelDisplay}</ThemeBadge>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => handleSelectProvider('gemini')}
              className={`rounded-xl border p-3 text-left text-xs transition ${
                providerPref.provider === 'gemini'
                  ? 'border-indigo-500 bg-indigo-500/10'
                  : 'border-current/10 hover:border-current/25'
              }`}
            >
              <div className="flex items-center justify-between font-semibold">
                <span>Google Gemini</span>
                <ThemeBadge tone={proxyStatus.gemini.configured ? 'success' : 'neutral'}>
                  {proxyStatus.gemini.configured ? 'Ready' : 'No Key'}
                </ThemeBadge>
              </div>
              <p className="mt-1 opacity-75">
                Existing Google Gemini provider ({proxyStatus.gemini.model || 'gemini-3.5-flash-lite'}). Fully preserved.
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleSelectProvider('freeai')}
              className={`rounded-xl border p-3 text-left text-xs transition ${
                providerPref.provider === 'freeai'
                  ? 'border-cyan-500 bg-cyan-500/10'
                  : 'border-current/10 hover:border-current/25'
              }`}
            >
              <div className="flex items-center justify-between font-semibold">
                <span>FreeAI (OpenAI-Compatible)</span>
                <ThemeBadge tone={proxyStatus.freeai.configured ? 'success' : 'neutral'}>
                  {proxyStatus.freeai.configured ? 'Ready' : 'No Key'}
                </ThemeBadge>
              </div>
              <p className="mt-1 opacity-75">
                Server-proxied FreeAI gateway (default model: <code>auto/coding:free</code>).
              </p>
            </button>
          </div>

          {providerPref.provider === 'freeai' && (
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex-1 min-w-[220px] text-xs">
                  <span className="mb-1 block font-medium">FreeAI Model</span>
                  <select
                    aria-label="FreeAI Model"
                    value={providerPref.freeaiModel || DEFAULT_FREEAI_MODEL_ID}
                    onChange={(e) => updateProviderPref({ freeaiModel: e.target.value })}
                    className="ff-input w-full"
                  >
                    {availableModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name || m.id}
                      </option>
                    ))}
                  </select>
                </label>
                <ThemeButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={isLoadingModels || !firebaseUser}
                  onClick={handleRefreshModels}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoadingModels ? 'animate-spin' : ''}`} />
                  {isLoadingModels ? 'Refreshing...' : 'Refresh Models'}
                </ThemeButton>
              </div>

              {modelsError && (
                <div className="text-xs text-rose-700 dark:text-rose-300">{modelsError}</div>
              )}

              <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <strong>External AI Privacy Notice (FreeAI):</strong> Requests sent via FreeAI are processed by third-party free-tier upstream model providers that may log or train on prompts and tool context. Avoid sending passwords, government IDs, or private financial secrets when using FreeAI.
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs opacity-75">
              Verify server-side connectivity for <strong>{getProviderDisplayName(providerPref.provider)}</strong> without enabling the agent automatically.
            </span>
            <ThemeButton
              type="button"
              size="sm"
              variant="secondary"
              disabled={isTestingConnection || !firebaseUser}
              onClick={handleTestConnection}
            >
              <Wifi className="h-3.5 w-3.5" />
              {isTestingConnection ? 'Testing...' : 'Test Connection'}
            </ThemeButton>
          </div>

          {connectionResult && (
            <div
              className={`rounded-xl border p-3 text-xs ${
                connectionResult.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                {connectionResult.ok ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <XCircle className="h-4 w-4" />
                )}
                <span>
                  {getProviderDisplayName(connectionResult.provider)} Connection{' '}
                  {connectionResult.ok ? 'Verified' : 'Failed'}
                </span>
              </div>
              <div className="mt-1.5 grid gap-1 sm:grid-cols-2 opacity-90">
                <div>Configured Model: <code>{connectionResult.configuredModel || '—'}</code></div>
                <div>Returned Model: <code>{connectionResult.returnedModel || '—'}</code></div>
                {typeof connectionResult.modelsCount === 'number' && (
                  <div>Available Models: {connectionResult.modelsCount}</div>
                )}
                {typeof connectionResult.latencyMs === 'number' && (
                  <div>Latency: {connectionResult.latencyMs}ms</div>
                )}
              </div>
              {connectionResult.error && (
                <div className="mt-1.5 font-medium">{connectionResult.error}</div>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 border-t border-current/10 pt-4">
          {!isActive ? (
            <form onSubmit={handleActivate} className="flex flex-wrap items-end gap-3">
              <label className="flex-1 min-w-[200px] text-xs">
                <span className="mb-1 flex items-center gap-1 font-medium">
                  <KeyRound className="h-3.5 w-3.5" /> 6-Digit Firebase Activation Code
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  autoComplete="one-time-code"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit code"
                  className="ff-input w-full"
                />
              </label>
              <ThemeButton
                type="submit"
                variant="primary"
                disabled={isVerifying || codeInput.length !== 6 || !uid}
              >
                <Power className="h-4 w-4" />
                {isVerifying ? 'Verifying...' : 'Activate FocusFlow AI'}
              </ThemeButton>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs opacity-75">
                Deactivating immediately halts tool execution and blocks all agent requests while preserving your FocusFlow data.
              </span>
              <ThemeButton type="button" variant="danger" onClick={handleDeactivate}>
                <Power className="h-4 w-4" />
                Deactivate FocusFlow AI
              </ThemeButton>
            </div>
          )}
          {!uid && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              Sign in with Firebase Authentication first. Guest mode cannot activate FocusFlow AI.
            </p>
          )}
        </div>

        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>Security Notice:</strong> The activation code is never stored in source code or client state. Verification uses the proposed rules in <code>firestore.rules.son-gemini-proposed</code> (not applied automatically). Because Firestore Rules cannot rate-limit attempts, treat a 6-digit code as a convenience gate alongside Firebase Auth and App Check, not strong authentication.
          </div>
        </div>
      </ThemeCard>

      <ThemeCard className="p-5">
        <div className="mb-3 flex items-center gap-2">
          <Lock className="h-4 w-4 text-indigo-700 dark:text-indigo-300" />
          <h4 className="text-sm font-semibold">Autonomy & Safety Policy</h4>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 text-xs">
          {(
            [
              ['allowRoutineAutonomousActions', 'Allow routine autonomous actions (read, create tasks/memories)'],
              ['requireConfirmationForDestructive', 'Require explicit confirmation for destructive or bulk actions'],
              ['allowArchiveOperations', 'Allow archive operations (preview required)'],
              ['allowBackupOperations', 'Allow backup operations (explicit trigger)'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-current/10 p-2.5"
            >
              <input
                type="checkbox"
                checked={permissions.autonomy[key]}
                onChange={() => toggleAutonomy(key)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </ThemeCard>

      <ThemeCard className="p-5">
        <h4 className="mb-1 text-sm font-semibold">Module-Level Tool Permissions</h4>
        <p className="mb-3 text-xs opacity-75">
          Control which operations FocusFlow AI is permitted to execute when activated. The agent cannot grant itself permissions.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-current/10 opacity-75">
                <th className="py-2 pr-3 font-medium">Module</th>
                <th className="px-2 py-2 text-center font-medium">Read</th>
                <th className="px-2 py-2 text-center font-medium">Create</th>
                <th className="px-2 py-2 text-center font-medium">Update</th>
                <th className="px-2 py-2 text-center font-medium">Delete</th>
              </tr>
            </thead>
            <tbody>
              {ALL_SON_GEMINI_MODULES.map((mod) => {
                const rule = permissions.modules[mod];
                return (
                  <tr key={mod} className="border-b border-current/5">
                    <td className="py-2 pr-3 font-medium">{SON_GEMINI_MODULE_LABELS[mod]}</td>
                    {(['read', 'create', 'update', 'delete'] as const).map((op) => (
                      <td key={op} className="px-2 py-2 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${SON_GEMINI_MODULE_LABELS[mod]} ${op}`}
                          checked={rule[op]}
                          onChange={() => toggleModuleOp(mod, op)}
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ThemeCard>
    </div>
  );
};
