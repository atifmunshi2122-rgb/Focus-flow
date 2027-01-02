import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  LogOut,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  UserX,
} from 'lucide-react';
import {
  GoogleAuthProvider,
  EmailAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';
import { auth } from '../../lib/firebase.ts';
import { useApp } from '../../context/AppContext.tsx';
import { DataRightsCenterPanel } from '../legal/DataRightsCenterPanel.tsx';

interface PrivacySettingsState {
  profileVisibility: 'public' | 'squadmates' | 'private';
  allowDmsFrom: 'everyone' | 'squadmates' | 'friends' | 'nobody';
  showOnlineStatus: boolean;
  showStudyProgress: boolean;
  showActivity: 'public' | 'squadmates' | 'private';
  showPersonalInfo: boolean;
  allowFriendRequests: boolean;
  allowRoomInvites: boolean;
}

interface BlockedEntry {
  blockedUid: string;
  reason?: string;
  createdAt: string;
}

interface SessionEntry {
  sessionId: string;
  deviceLabel: string;
  platform: string;
  authMethod: string;
  ipPrefix: string;
  lastActiveAt: string;
  revokedAt?: string | null;
}

interface SecurityEventEntry {
  id: string;
  eventType: string;
  summary: string;
  severity: 'info' | 'warning' | 'critical';
  createdAt: string;
}

async function authedFetch(url: string, init: RequestInit = {}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (auth.currentUser) {
    const token = await auth.currentUser.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data;
}

async function clearClientStorageAfterAccountDeletion() {
  try {
    window.localStorage.clear();
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.clear();
  } catch {
    // ignore
  }
  const idbNames = [
    'focusflow_system_popup_db',
    'focusflow_learning_hub_db',
    'focusflow_personal_memory_os_db',
    'focusflow_memory_coordinator_db',
    'ff_offline_doc_vault_db',
    'focusflow_offline_sync_v1',
  ];
  if (typeof indexedDB !== 'undefined') {
    for (const dbName of idbNames) {
      try {
        indexedDB.deleteDatabase(dbName);
      } catch {
        // ignore
      }
    }
  }
}

export const PrivacySecurityCenter: React.FC<{ onOpenDataExport?: () => void }> = ({
  onOpenDataExport,
}) => {
  const { user, firebaseUser, showToast } = useApp();
  const isSignedIn = Boolean(firebaseUser?.uid);
  const [privacy, setPrivacy] = useState<PrivacySettingsState>({
    profileVisibility: 'squadmates',
    allowDmsFrom: 'squadmates',
    showOnlineStatus: true,
    showStudyProgress: true,
    showActivity: 'squadmates',
    showPersonalInfo: false,
    allowFriendRequests: true,
    allowRoomInvites: true,
  });
  const [blocked, setBlocked] = useState<BlockedEntry[]>([]);
  const [sessions, setSessions] = useState<SessionEntry[]>([]);
  const [events, setEvents] = useState<SecurityEventEntry[]>([]);
  const [blockUidInput, setBlockUidInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [focusFlowIdInfo, setFocusFlowIdInfo] = useState<{ focusFlowId: string | null; status: string | null }>({
    focusFlowId: user?.focusFlowId ?? null,
    status: user?.focusFlowIdStatus ?? null,
  });

  // Permanent deletion modal state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthenticatedAt, setReauthenticatedAt] = useState<number>(0);
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(async () => {
    if (!isSignedIn) return;
    setLoading(true);
    setErrMsg(null);
    try {
      const [pRes, bRes, sRes, eRes, fRes] = await Promise.all([
        authedFetch('/api/privacy-security/privacy'),
        authedFetch('/api/privacy-security/blocked'),
        authedFetch('/api/privacy-security/sessions'),
        authedFetch('/api/privacy-security/events'),
        authedFetch('/api/auth/focusflow-id/me').catch(() => null),
      ]);
      setPrivacy(pRes as PrivacySettingsState);
      setBlocked((bRes as { blockedUsers: BlockedEntry[] }).blockedUsers || []);
      setSessions((sRes as { sessions: SessionEntry[] }).sessions || []);
      setEvents((eRes as { events: SecurityEventEntry[] }).events || []);
      if (fRes) setFocusFlowIdInfo(fRes as { focusFlowId: string | null; status: string | null });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to load Privacy & Security settings.');
    } finally {
      setLoading(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const updatePrivacy = async (patch: Partial<PrivacySettingsState>) => {
    const prev = privacy;
    const optimistic = { ...privacy, ...patch };
    setPrivacy(optimistic);
    try {
      const updated = (await authedFetch('/api/privacy-security/privacy', {
        method: 'PUT',
        body: JSON.stringify(patch),
      })) as PrivacySettingsState;
      setPrivacy(updated);
      showToast('Privacy settings updated', 'success');
    } catch (err) {
      setPrivacy(prev);
      showToast(err instanceof Error ? err.message : 'Failed to update privacy settings', 'error');
    }
  };

  const handleBlockUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockUidInput.trim()) return;
    try {
      await authedFetch('/api/privacy-security/blocked', {
        method: 'POST',
        body: JSON.stringify({ targetUid: blockUidInput.trim() }),
      });
      setBlockUidInput('');
      await loadAll();
      showToast('User blocked', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to block user', 'error');
    }
  };

  const handleUnblock = async (targetUid: string) => {
    try {
      await authedFetch(`/api/privacy-security/blocked/${encodeURIComponent(targetUid)}`, {
        method: 'DELETE',
      });
      await loadAll();
      showToast('User unblocked', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to unblock user', 'error');
    }
  };

  const handleRevokeAllSessions = async () => {
    try {
      await authedFetch('/api/privacy-security/sessions/revoke-all', { method: 'POST' });
      showToast('All active sessions revoked', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to revoke sessions', 'error');
    }
  };

  const handleRotateFocusFlowId = async () => {
    try {
      const res = (await authedFetch('/api/auth/focusflow-id/rotate', { method: 'POST' })) as {
        focusFlowId: string;
        status: string;
      };
      setFocusFlowIdInfo({ focusFlowId: res.focusFlowId, status: res.status });
      showToast(`Rotated FocusFlow ID: ${res.focusFlowId}`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to rotate FocusFlow ID', 'error');
    }
  };

  const handleRevokeFocusFlowId = async () => {
    try {
      await authedFetch('/api/auth/focusflow-id/revoke', { method: 'POST' });
      setFocusFlowIdInfo((prev) => ({ ...prev, status: 'revoked' }));
      showToast('FocusFlow ID revoked. Google Login remains active.', 'info');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to revoke FocusFlow ID', 'error');
    }
  };

  const handlePasswordReset = async () => {
    if (!firebaseUser?.email) return;
    try {
      await sendPasswordResetEmail(auth, firebaseUser.email);
      await authedFetch('/api/privacy-security/events/password-activity', {
        method: 'POST',
        body: JSON.stringify({ action: 'password_reset_requested' }),
      }).catch(() => {});
      showToast('Password reset email sent', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send password reset email', 'error');
    }
  };

  const handleReauthenticateForDelete = async () => {
    if (!auth.currentUser) return;
    try {
      const usesGoogle = auth.currentUser.providerData.some((p) => p.providerId === 'google.com');
      if (usesGoogle) {
        await reauthenticateWithPopup(auth.currentUser, new GoogleAuthProvider());
      } else if (auth.currentUser.email && reauthPassword) {
        const cred = EmailAuthProvider.credential(auth.currentUser.email, reauthPassword);
        await reauthenticateWithCredential(auth.currentUser, cred);
      } else {
        throw new Error('Enter your password to reauthenticate.');
      }
      // Force-refresh ID token so the server receives an updated cryptographic auth_time claim
      await auth.currentUser.getIdToken(true);
      setReauthenticatedAt(Date.now());
      showToast('Reauthentication confirmed', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reauthentication failed', 'error');
    }
  };

  const handlePermanentDelete = async () => {
    if (confirmPhrase !== 'DELETE PERMANENTLY') {
      showToast('Type DELETE PERMANENTLY to confirm.', 'error');
      return;
    }
    setDeleting(true);
    try {
      await authedFetch('/api/account/delete-permanently', {
        method: 'POST',
        body: JSON.stringify({
          confirmationPhrase: confirmPhrase,
        }),
      });
      await clearClientStorageAfterAccountDeletion();
      await signOut(auth).catch(() => {});
      window.location.href = '/';
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Account deletion failed. Please retry.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const usesGoogle = Boolean(firebaseUser?.providerData?.some((p) => p.providerId === 'google.com'));

  if (!isSignedIn) {
    return (
      <ThemeCard className="p-5 text-xs text-[var(--ff-text-secondary)]">
        Sign in to manage server-enforced Privacy &amp; Security controls, active sessions,
        blocked users, FocusFlow ID protection, and permanent account deletion.
      </ThemeCard>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-[var(--ff-text-primary)] inline-flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--ff-accent)]" />
            <span>Privacy &amp; Security Center</span>
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            All controls below are enforced server-side and persisted to Firestore.
          </p>
        </div>
        <ThemeButton size="sm" variant="secondary" onClick={() => void loadAll()} disabled={loading}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </ThemeButton>
      </div>

      {errMsg && (
        <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-300">
          {errMsg}
        </div>
      )}

      {/* Privacy Controls */}
      <ThemeCard className="p-4 space-y-3 text-xs">
        <div className="font-bold text-[var(--ff-text-primary)]">Privacy &amp; Visibility</div>
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="space-y-1 block">
            <span className="text-[var(--ff-text-muted)]">Profile Visibility</span>
            <select
              value={privacy.profileVisibility}
              onChange={(e) =>
                void updatePrivacy({
                  profileVisibility: e.target.value as PrivacySettingsState['profileVisibility'],
                })
              }
              className="w-full rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] px-2.5 py-2"
            >
              <option value="public">Public</option>
              <option value="squadmates">Squadmates Only</option>
              <option value="private">Private</option>
            </select>
          </label>
          <label className="space-y-1 block">
            <span className="text-[var(--ff-text-muted)]">Who Can Message Me</span>
            <select
              value={privacy.allowDmsFrom}
              onChange={(e) =>
                void updatePrivacy({
                  allowDmsFrom: e.target.value as PrivacySettingsState['allowDmsFrom'],
                })
              }
              className="w-full rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] px-2.5 py-2"
            >
              <option value="everyone">Everyone</option>
              <option value="squadmates">Squadmates</option>
              <option value="friends">Friends Only</option>
              <option value="nobody">Nobody</option>
            </select>
          </label>
          <label className="space-y-1 block">
            <span className="text-[var(--ff-text-muted)]">Activity Visibility</span>
            <select
              value={privacy.showActivity}
              onChange={(e) =>
                void updatePrivacy({
                  showActivity: e.target.value as PrivacySettingsState['showActivity'],
                })
              }
              className="w-full rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] px-2.5 py-2"
            >
              <option value="public">Public</option>
              <option value="squadmates">Squadmates Only</option>
              <option value="private">Private</option>
            </select>
          </label>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {(
            [
              ['showOnlineStatus', 'Show Online Status'],
              ['showStudyProgress', 'Show Study Progress'],
              ['showPersonalInfo', 'Show Personal Info'],
              ['allowFriendRequests', 'Allow Friend Requests'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center gap-2 p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean(privacy[key])}
                onChange={(e) => void updatePrivacy({ [key]: e.target.checked })}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>

        {onOpenDataExport && (
          <div className="pt-1">
            <ThemeButton size="sm" variant="secondary" onClick={onOpenDataExport}>
              Export My Data (Backup Center)
            </ThemeButton>
          </div>
        )}
      </ThemeCard>

      {/* Blocked Users */}
      <ThemeCard className="p-4 space-y-3 text-xs">
        <div className="font-bold text-[var(--ff-text-primary)] inline-flex items-center gap-1.5">
          <UserX className="w-4 h-4 text-amber-400" />
          <span>Blocked Users ({blocked.length})</span>
        </div>
        <form onSubmit={handleBlockUser} className="flex flex-wrap gap-2">
          <ThemeInput
            value={blockUidInput}
            onChange={(e) => setBlockUidInput(e.target.value)}
            placeholder="User ID to block..."
            className="flex-1 min-w-[180px]"
          />
          <ThemeButton type="submit" size="sm" variant="secondary">
            Block User
          </ThemeButton>
        </form>
        {blocked.length === 0 ? (
          <div className="text-[var(--ff-text-muted)]">No blocked users.</div>
        ) : (
          <div className="space-y-1.5">
            {blocked.map((b) => (
              <div
                key={b.blockedUid}
                className="flex items-center justify-between p-2 rounded-lg bg-[var(--ff-surface-subtle)]"
              >
                <span className="font-mono">{b.blockedUid}</span>
                <ThemeButton size="sm" variant="secondary" onClick={() => void handleUnblock(b.blockedUid)}>
                  Unblock
                </ThemeButton>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>

      {/* Account Protection: Google, Password, FocusFlow ID */}
      <ThemeCard className="p-4 space-y-3 text-xs">
        <div className="font-bold text-[var(--ff-text-primary)] inline-flex items-center gap-1.5">
          <KeyRound className="w-4 h-4 text-[var(--ff-accent)]" />
          <span>Authentication &amp; FocusFlow ID Protection</span>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Google Sign-In</span>
              <ThemeBadge tone={usesGoogle ? 'success' : 'neutral'}>
                {usesGoogle ? 'Connected' : 'Not Connected'}
              </ThemeBadge>
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Google Login remains completely independent of FocusFlow ID login lockouts.
            </p>
            <ThemeButton size="sm" variant="secondary" onClick={() => void handlePasswordReset()}>
              Send Password Reset Email
            </ThemeButton>
          </div>
          <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold">FocusFlow ID</span>
              <ThemeBadge tone={focusFlowIdInfo.status === 'active' ? 'success' : 'warning'}>
                {focusFlowIdInfo.status || 'Not Provisioned'}
              </ThemeBadge>
            </div>
            <div className="font-mono font-bold text-[var(--ff-text-primary)]">
              {focusFlowIdInfo.focusFlowId || '—'}
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Protected by persistent progressive lockout: 4 fails → 2m, then 1 attempt → 5m → 15m → 30m → 1h.
            </p>
            <div className="flex flex-wrap gap-2">
              <ThemeButton size="sm" variant="secondary" onClick={() => void handleRotateFocusFlowId()}>
                Rotate ID
              </ThemeButton>
              <ThemeButton size="sm" variant="secondary" onClick={() => void handleRevokeFocusFlowId()}>
                Revoke ID
              </ThemeButton>
            </div>
          </div>
        </div>
      </ThemeCard>

      {/* Active Sessions */}
      <ThemeCard className="p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-[var(--ff-text-primary)]">Active Sessions &amp; Devices</span>
          <ThemeButton size="sm" variant="secondary" onClick={() => void handleRevokeAllSessions()}>
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out All Devices</span>
          </ThemeButton>
        </div>
        {sessions.length === 0 ? (
          <div className="text-[var(--ff-text-muted)]">No tracked sessions yet.</div>
        ) : (
          <div className="space-y-1.5">
            {sessions.slice(0, 10).map((s) => (
              <div
                key={s.sessionId}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--ff-surface-subtle)]"
              >
                <div>
                  <div className="font-semibold text-[var(--ff-text-primary)]">
                    {s.deviceLabel} ({s.platform}) · {s.authMethod}
                  </div>
                  <div className="text-[11px] text-[var(--ff-text-muted)]">
                    IP {s.ipPrefix} · Active {s.lastActiveAt.slice(0, 16).replace('T', ' ')} UTC
                  </div>
                </div>
                <ThemeBadge tone={s.revokedAt ? 'warning' : 'success'}>
                  {s.revokedAt ? 'Revoked' : 'Active'}
                </ThemeBadge>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>

      {/* Immutable Security Activity Log */}
      <ThemeCard className="p-4 space-y-3 text-xs">
        <div className="font-bold text-[var(--ff-text-primary)]">Security Activity Log</div>
        {events.length === 0 ? (
          <div className="text-[var(--ff-text-muted)]">No security events recorded yet.</div>
        ) : (
          <div className="space-y-1.5 max-h-60 overflow-y-auto">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-subtle)]"
              >
                <div>
                  <span className="font-semibold text-[var(--ff-text-primary)]">{ev.summary}</span>
                  <div className="text-[10px] text-[var(--ff-text-muted)]">
                    {ev.eventType} · {ev.createdAt.slice(0, 19).replace('T', ' ')} UTC
                  </div>
                </div>
                <ThemeBadge
                  tone={ev.severity === 'critical' ? 'danger' : ev.severity === 'warning' ? 'warning' : 'neutral'}
                >
                  {ev.severity}
                </ThemeBadge>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>

      {/* Decisions 22, 26, 27, 28, 32–37: Privacy & Data Rights Center, Consent Log, Guardian Dashboard & Virtual Coins Policy */}
      <DataRightsCenterPanel onOpenDataExport={onOpenDataExport} />

      {/* Decision 1: Complete Permanent Account Deletion */}
      <ThemeCard className="p-4 border border-rose-500/40 bg-rose-500/5 space-y-3 text-xs">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="font-bold text-rose-300">Permanent Account Deletion (Irreversible)</h4>
            <p className="text-[var(--ff-text-secondary)]">
              There is <strong>no 30-day recovery or grace period</strong>. Your Firebase Auth account,
              personal profile, private finance/fitness/study data, settings, files, notification tokens,
              and sessions are permanently deleted immediately. Shared records (Couple Vaults, Study Squads,
              shared transaction history) are preserved for other members with your identity replaced by{' '}
              <strong>&ldquo;Deleted User&rdquo;</strong>.
            </p>
          </div>
        </div>
        {!deleteOpen ? (
          <ThemeButton size="sm" variant="secondary" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
            <span className="text-rose-300">Delete Account Permanently</span>
          </ThemeButton>
        ) : (
          <div className="p-3.5 rounded-xl border border-rose-500/40 bg-[var(--ff-surface)] space-y-3">
            <div className="flex items-center gap-2 text-rose-300 font-semibold">
              <AlertTriangle className="w-4 h-4" />
              <span>Step 1: Reauthenticate</span>
            </div>
            {!usesGoogle && (
              <ThemeInput
                type="password"
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="Enter your account password"
              />
            )}
            <div className="flex items-center gap-2">
              <ThemeButton size="sm" variant="secondary" onClick={() => void handleReauthenticateForDelete()}>
                {usesGoogle ? 'Reauthenticate with Google' : 'Confirm Password'}
              </ThemeButton>
              {reauthenticatedAt > 0 && <ThemeBadge tone="success">Verified</ThemeBadge>}
            </div>

            <div className="space-y-1">
              <label className="text-rose-200 font-semibold block">
                Step 2: Type <code>DELETE PERMANENTLY</code> to confirm
              </label>
              <ThemeInput
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                placeholder="DELETE PERMANENTLY"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <ThemeButton
                size="sm"
                variant="primary"
                disabled={deleting || confirmPhrase !== 'DELETE PERMANENTLY' || reauthenticatedAt === 0}
                onClick={() => void handlePermanentDelete()}
              >
                {deleting ? 'Deleting permanently...' : 'Confirm Permanent Deletion'}
              </ThemeButton>
              <ThemeButton
                size="sm"
                variant="secondary"
                onClick={() => {
                  setDeleteOpen(false);
                  setConfirmPhrase('');
                  setReauthPassword('');
                }}
              >
                Cancel
              </ThemeButton>
            </div>
          </div>
        )}
      </ThemeCard>
    </div>
  );
};
