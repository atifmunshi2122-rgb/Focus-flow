import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  KeyRound,
  Lock,
  Power,
  ShieldCheck,
  ShieldOff,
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
  type SonGeminiModuleId,
  type SonGeminiPermissions,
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
  fetchProxyProviderStatus,
  getProviderStatusLabel,
  type ProxyProviderStatusResponse,
} from '../providers/geminiProvider.ts';

interface SonGeminiControlCenterProps {
  onStateChange?: (state: SonGeminiActivationState) => void;
  onPermissionsChange?: (perms: SonGeminiPermissions) => void;
}

export const SonGeminiControlCenter: React.FC<SonGeminiControlCenterProps> = ({
  onStateChange,
  onPermissionsChange,
}) => {
  const { firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid ?? null;

  const [activationState, setActivationState] = useState<SonGeminiActivationState>(() =>
    loadActivationState(uid)
  );
  const [permissions, setPermissions] = useState<SonGeminiPermissions>(() =>
    loadPermissions(uid)
  );
  const [codeInput, setCodeInput] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [proxyStatus, setProxyStatus] = useState<ProxyProviderStatusResponse>({
    configured: false,
    status: 'NOT_CONFIGURED',
    keySlotsConfigured: 0,
    model: '',
  });

  const providerStatus = proxyStatus.status;

  useEffect(() => {
    let active = true;
    fetchProxyProviderStatus(
      firebaseUser ? () => firebaseUser.getIdToken() : undefined
    ).then((s) => {
      if (active) setProxyStatus(s);
    });
    return () => {
      active = false;
    };
  }, [firebaseUser]);

  useEffect(() => {
    const nextState = loadActivationState(uid);
    const nextPerms = loadPermissions(uid);
    setActivationState(nextState);
    setPermissions(nextPerms);
    setCodeInput('');
    onStateChange?.(nextState);
    onPermissionsChange?.(nextPerms);
  }, [uid]);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) {
      showToast('Please sign in with Firebase to activate Son Gemini AI.', 'error');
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
        showToast('Son Gemini AI activated for your account.', 'success');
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
      showToast('Son Gemini AI deactivated.', 'info');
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

  return (
    <div className="space-y-4">
      <ThemeCard className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-indigo-500/15 p-2.5 text-indigo-700 dark:text-indigo-300">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold">Son Gemini AI Control Center</h3>
              <p className="text-xs opacity-75">
                Independent application agent with typed CRUD tools. Default status is OFF for every account.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeBadge tone={isActive ? 'success' : 'neutral'}>
              {isActive ? 'ACTIVATED' : 'DEACTIVATED'}
            </ThemeBadge>
            <ThemeBadge tone={proxyStatus.configured ? 'success' : 'warning'}>
              API: {getProviderStatusLabel(providerStatus)}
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
            <div className="font-medium opacity-70">Gemini Provider Status</div>
            <div className={`mt-1 font-semibold ${proxyStatus.configured ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
              {getProviderStatusLabel(providerStatus)}
              {proxyStatus.configured && proxyStatus.keySlotsConfigured > 0
                ? ` (${proxyStatus.keySlotsConfigured} server key slot${proxyStatus.keySlotsConfigured === 1 ? '' : 's'})`
                : ''}
            </div>
            <p className="mt-1 opacity-75">
              {proxyStatus.configured
                ? `Connected via server-side proxy (${proxyStatus.model || 'gemini-2.5-flash'}). Keys stay strictly on the server.`
                : 'No API key is embedded in the frontend. Add GEMINI_API_KEY (and optional GEMINI_API_KEY_2 / GEMINI_API_KEY_3) in Vercel Environment Variables.'}
            </p>
          </div>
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
                {isVerifying ? 'Verifying...' : 'Activate Son Gemini AI'}
              </ThemeButton>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs opacity-75">
                Deactivating immediately halts tool execution and blocks all agent requests while preserving your FocusFlow data.
              </span>
              <ThemeButton type="button" variant="danger" onClick={handleDeactivate}>
                <Power className="h-4 w-4" />
                Deactivate Son Gemini AI
              </ThemeButton>
            </div>
          )}
          {!uid && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              Sign in with Firebase Authentication first. Guest mode cannot activate Son Gemini AI.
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
          Control which operations Son Gemini AI is permitted to execute when activated. The agent cannot grant itself permissions.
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
