import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  Copy,
  Download,
  HardDrive,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { ThemeButton } from '../ui/ThemePrimitives.tsx';
import { getFirebaseIdToken } from '../../lib/firebase.ts';
import {
  clearLocalWellbeingHistoryFull,
  estimateWellbeingStorageBytes,
  loadBlockerConfig,
  loadCustomSiteRules,
  loadPrivacySettings,
  loadWellbeingEvents,
  normalizeWellbeingDomain,
  savePrivacySettings,
  type WellbeingPrivacySettings,
} from '../../lib/digitalWellbeingEngine.ts';
import {
  deleteCloudWellbeingHistory,
  disconnectWellbeingDevice,
  flushWellbeingSyncQueue,
  getOrCreateWellbeingDeviceId,
  getWellbeingSyncStatus,
  pushWellbeingConfigToCloud,
} from '../../lib/wellbeingCloudSync.ts';
import {
  createPairingChallenge,
  listPairedDevices,
  verifyPairingChallenge,
} from '../../lib/wellbeing/devicePairing.ts';
import { useApp } from '../../context/AppContext.tsx';

interface WellbeingPrivacyCenterProps {
  uid: string | null;
  todayStr: string;
}

export const WellbeingPrivacyCenter: React.FC<WellbeingPrivacyCenterProps> = ({
  uid,
  todayStr,
}) => {
  const { showToast, confirmAction, isAuthenticated } = useApp();
  const [privacy, setPrivacy] = useState<WellbeingPrivacySettings>(() => loadPrivacySettings(uid));

  useEffect(() => {
    setPrivacy(loadPrivacySettings(uid));
    const onUpdated = () => setPrivacy(loadPrivacySettings(uid));
    window.addEventListener('ff:wellbeing-updated', onUpdated);
    return () => window.removeEventListener('ff:wellbeing-updated', onUpdated);
  }, [uid]);
  const [excludeInput, setExcludeInput] = useState('');
  const [isDeletingCloud, setIsDeletingCloud] = useState(false);
  const [isFlushing, setIsFlushing] = useState(false);
  const [connectCode, setConnectCode] = useState<string | null>(null);
  const [customCodeInput, setCustomCodeInput] = useState('');
  const [linkedCodeDevices, setLinkedCodeDevices] = useState<
    Array<{ deviceId: string; deviceLabel: string; lastSyncAt: string | null; createdAt: string }>
  >([]);
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectSaving, setConnectSaving] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const loadConnectCode = useCallback(async () => {
    if (!isAuthenticated || !uid || uid === 'guest' || uid.startsWith('usr_guest')) {
      setConnectCode(null);
      setLinkedCodeDevices([]);
      return;
    }
    setConnectLoading(true);
    setConnectError(null);
    try {
      const token = await getFirebaseIdToken();
      if (!token) return;
      const res = await fetch('/api/wellbeing/connect-code', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setConnectCode(data.code || null);
        setLinkedCodeDevices(Array.isArray(data.devices) ? data.devices : []);
      } else {
        setConnectError(data.error || 'Could not load connection code.');
      }
    } catch {
      setConnectError('Network error loading connection code.');
    } finally {
      setConnectLoading(false);
    }
  }, [isAuthenticated, uid]);

  useEffect(() => {
    void loadConnectCode();
  }, [loadConnectCode]);

  const handleCopyCode = async () => {
    if (!connectCode) return;
    try {
      await navigator.clipboard.writeText(connectCode);
      setCopiedCode(true);
      showToast(`Copied code ${connectCode}`, 'success');
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      showToast('Copy failed — select and copy manually', 'info');
    }
  };

  const handleSaveCustomCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = customCodeInput.trim();
    if (!raw) return;
    setConnectSaving(true);
    setConnectError(null);
    try {
      const token = await getFirebaseIdToken();
      if (!token) {
        setConnectError('Please sign in again to customize your code.');
        return;
      }
      const res = await fetch('/api/wellbeing/connect-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ customCode: raw }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && data.code) {
        setConnectCode(data.code);
        setCustomCodeInput('');
        showToast(`Custom connection code saved: ${data.code}`, 'success');
      } else {
        setConnectError(data.error || 'Could not save custom code.');
      }
    } catch {
      setConnectError('Network error saving custom code.');
    } finally {
      setConnectSaving(false);
    }
  };

  const handleRegenerateCode = async () => {
    setConnectSaving(true);
    setConnectError(null);
    try {
      const token = await getFirebaseIdToken();
      if (!token) return;
      const res = await fetch('/api/wellbeing/connect-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ regenerate: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && data.code) {
        setConnectCode(data.code);
        showToast(`Generated new code: ${data.code}`, 'info');
      } else {
        setConnectError(data.error || 'Could not regenerate code.');
      }
    } catch {
      setConnectError('Network error regenerating code.');
    } finally {
      setConnectSaving(false);
    }
  };

  const handleRevokeCodeDevice = async (deviceId: string) => {
    const token = await getFirebaseIdToken();
    if (!token) return;
    try {
      const res = await fetch(`/api/wellbeing/connect-code/devices/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setLinkedCodeDevices((prev) => prev.filter((d) => d.deviceId !== deviceId));
        showToast('Revoked linked browser access', 'info');
      } else {
        showToast('Failed to revoke device', 'error');
      }
    } catch {
      showToast('Network error revoking device', 'error');
    }
  };

  const syncStatus = useMemo(() => getWellbeingSyncStatus(uid), [uid, privacy, isFlushing]);
  const storageKb = useMemo(() => (estimateWellbeingStorageBytes(uid) / 1024).toFixed(1), [uid, privacy]);

  const updatePrivacy = (patch: Partial<WellbeingPrivacySettings>, msg?: string) => {
    const next = savePrivacySettings(uid, { ...privacy, ...patch });
    setPrivacy(next);
    void pushWellbeingConfigToCloud(uid);
    if (msg) showToast(msg, 'info');
  };

  const handleAddExcluded = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeWellbeingDomain(excludeInput);
    if (!clean) return;
    updatePrivacy(
      { excludedDomains: [clean, ...privacy.excludedDomains] },
      `Excluded ${clean} from tracking`
    );
    setExcludeInput('');
  };

  const handleExportJson = () => {
    const payload = {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      privacySettings: privacy,
      blockerConfig: loadBlockerConfig(uid),
      customRules: loadCustomSiteRules(uid),
      events: loadWellbeingEvents(uid),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `focusflow-wellbeing-export-${todayStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported Digital Wellbeing data as JSON', 'success');
  };

  const handleDeleteLocal = async () => {
    const ok = await confirmAction({
      title: '1. Clear Local Tracking History on This Device?',
      message:
        'Clears web localStorage, IndexedDB wellbeing stores, pending sync outbox, and requests extension history deletion. Your preferences and cloud data remain intact.',
      confirmLabel: 'Clear Local History',
      tone: 'danger',
    });
    if (!ok) return;
    const res = await clearLocalWellbeingHistoryFull(uid);
    if (res.extensionAcknowledged) {
      showToast(
        `Cleared ${res.webClearedCount} web record(s) + extension history (gen ${res.deletionGeneration})`,
        'success'
      );
    } else {
      showToast(
        `Cleared ${res.webClearedCount} web record(s); browser extension did not acknowledge (partial local deletion)`,
        'info'
      );
    }
  };

  const handleDeleteCloud = async () => {
    const ok = await confirmAction({
      title: '2. Delete Cloud Digital Wellbeing History?',
      message:
        'Permanently deletes all Digital Wellbeing daily summaries, domain stats, and event batches from Firebase. Finance, Study, Tasks, Habits, and SheetHub are never touched.',
      confirmLabel: 'Delete Cloud Data',
      tone: 'danger',
    });
    if (!ok) return;
    setIsDeletingCloud(true);
    try {
      const res = await deleteCloudWellbeingHistory(uid, todayStr);
      if (res.confirmed) {
        showToast(
          `Firebase confirmed deletion of ${res.deletedDocs} cloud record(s) (gen ${res.deletionGeneration})`,
          'success'
        );
      } else {
        showToast(res.error || 'Cloud deletion could not be confirmed by Firebase', 'error');
      }
    } finally {
      setIsDeletingCloud(false);
    }
  };

  const handleDisconnectDevice = async () => {
    const ok = await confirmAction({
      title: '3. Disconnect This Device?',
      message:
        'Unlinks this browser/device from your FocusFlow UID and stops cloud sync from this device. Your existing cloud history stays safe.',
      confirmLabel: 'Disconnect Device',
      tone: 'danger',
    });
    if (!ok) return;
    const res = await disconnectWellbeingDevice(uid);
    if (res.ok) {
      showToast('Device disconnected from Digital Wellbeing sync', 'info');
    } else {
      showToast(res.error || 'Could not disconnect device', 'error');
    }
  };

  const handlePairCurrentDevice = () => {
    if (!uid || uid === 'guest' || uid.startsWith('usr_guest')) {
      showToast('Sign in to FocusFlow to pair this device', 'info');
      return;
    }
    const challenge = createPairingChallenge(uid);
    const devId = getOrCreateWellbeingDeviceId();
    const res = verifyPairingChallenge({
      ownerUid: uid,
      code: challenge.code,
      deviceId: devId,
      browserProfileId: `profile_${devId}`,
      platform: typeof navigator !== 'undefined' && /Edg\//.test(navigator.userAgent) ? 'edge' : 'chrome',
    });
    if (res.ok) {
      showToast(`Paired device ${devId} to your FocusFlow account`, 'success');
    } else {
      showToast(res.error || 'Pairing failed', 'error');
    }
  };

  const pairedDevices = uid ? listPairedDevices(uid) : [];

  const handleFlushQueue = async () => {
    setIsFlushing(true);
    try {
      const res = await flushWellbeingSyncQueue(uid);
      showToast(
        res.remaining === 0
          ? `Sync complete (${res.succeeded} confirmed)`
          : `Synced ${res.succeeded}, ${res.remaining} pending retry`,
        res.failed > 0 ? 'info' : 'success'
      );
    } finally {
      setIsFlushing(false);
    }
  };

  return (
    <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>Digital Wellbeing Privacy Center</span>
        </div>
        <span className="text-[10px] text-[var(--ff-text-muted)]">
          Domain aggregates only · Never uploads URLs, forms, or passwords
        </span>
      </div>

      {/* Sync & Device Diagnostics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="p-2.5 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
          <div className="text-[10px] text-[var(--ff-text-muted)] flex items-center gap-1">
            <Smartphone className="w-3 h-3" /> Device ID
          </div>
          <div className="font-mono font-semibold text-[var(--ff-text-primary)] truncate mt-0.5">
            {syncStatus.deviceId}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
          <div className="text-[10px] text-[var(--ff-text-muted)] flex items-center gap-1">
            <HardDrive className="w-3 h-3" /> Local Storage
          </div>
          <div className="font-mono font-semibold text-[var(--ff-text-primary)] mt-0.5">
            {storageKb} KB
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
          <div className="text-[10px] text-[var(--ff-text-muted)] flex items-center gap-1">
            {syncStatus.cloudEnabled ? <Cloud className="w-3 h-3 text-indigo-400" /> : <CloudOff className="w-3 h-3" />}
            Pending Sync
          </div>
          <div className="font-mono font-semibold text-[var(--ff-text-primary)] mt-0.5">
            {syncStatus.pendingCount} item{syncStatus.pendingCount === 1 ? '' : 's'}
          </div>
        </div>
        <div className="p-2.5 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
          <div className="text-[10px] text-[var(--ff-text-muted)]">Last Sync</div>
          <div className="font-mono font-semibold text-[var(--ff-text-primary)] truncate mt-0.5">
            {syncStatus.lastSuccessfulSyncAt
              ? new Date(syncStatus.lastSuccessfulSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : 'Not synced'}
          </div>
        </div>
      </div>

      {/* Privacy Toggles */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
          <div>
            <div className="font-semibold text-[var(--ff-text-primary)]">Enable Activity Tracking</div>
            <div className="text-[11px] text-[var(--ff-text-muted)]">Pause or resume all Digital Wellbeing tracking on this device.</div>
          </div>
          <button
            type="button"
            onClick={() => updatePrivacy({ trackingEnabled: !privacy.trackingEnabled }, privacy.trackingEnabled ? 'Tracking paused' : 'Tracking enabled')}
            className={`px-3 py-1 rounded-lg font-bold ${privacy.trackingEnabled ? 'bg-emerald-500 text-white' : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)]'}`}
          >
            {privacy.trackingEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
          <div>
            <div className="font-semibold text-[var(--ff-text-primary)]">Opt-In YouTube Title Classification</div>
            <div className="text-[11px] text-[var(--ff-text-muted)]">Disabled by default. When ON, matches local lecture keywords (e.g. DBMS, GATE) on YouTube titles.</div>
          </div>
          <button
            type="button"
            onClick={() => updatePrivacy({ captureTitles: !privacy.captureTitles }, privacy.captureTitles ? 'Title capture disabled' : 'Title classification enabled')}
            className={`px-3 py-1 rounded-lg font-bold ${privacy.captureTitles ? 'bg-indigo-500 text-white' : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)]'}`}
          >
            {privacy.captureTitles ? 'Opted-In' : 'OFF'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
          <div>
            <div className="font-semibold text-[var(--ff-text-primary)]">Firebase Cloud Sync</div>
            <div className="text-[11px] text-[var(--ff-text-muted)]">Sync domain aggregates &amp; rules to your authenticated FocusFlow account.</div>
          </div>
          <button
            type="button"
            onClick={() => updatePrivacy({ cloudSyncEnabled: !privacy.cloudSyncEnabled }, privacy.cloudSyncEnabled ? 'Cloud sync paused (local-only)' : 'Cloud sync enabled')}
            className={`px-3 py-1 rounded-lg font-bold ${privacy.cloudSyncEnabled ? 'bg-indigo-500 text-white' : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)]'}`}
          >
            {privacy.cloudSyncEnabled ? 'ON' : 'Local Only'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
          <div>
            <div className="font-semibold text-[var(--ff-text-primary)]">Local History Retention</div>
            <div className="text-[11px] text-[var(--ff-text-muted)]">Automatically prune older local extension logs.</div>
          </div>
          <select
            value={privacy.localRetentionDays}
            onChange={(e) => updatePrivacy({ localRetentionDays: Number(e.target.value) as 7 | 14 | 30 | 90 })}
            className="px-2.5 py-1 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] font-mono"
          >
            <option value={7}>7 days</option>
            <option value={14}>14 days</option>
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
          </select>
        </div>
      </div>

      {/* Excluded Domains */}
      <div className="space-y-2">
        <div className="font-semibold text-[var(--ff-text-primary)]">Never-Track Domains (Private Exclusion List)</div>
        <form onSubmit={handleAddExcluded} className="flex gap-2">
          <input
            type="text"
            value={excludeInput}
            onChange={(e) => setExcludeInput(e.target.value)}
            placeholder="e.g. mybank.com, mail.google.com"
            className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] focus:outline-none"
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Exclude
          </button>
        </form>
        {privacy.excludedDomains.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {privacy.excludedDomains.map((d) => (
              <span
                key={d}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] font-mono text-[11px]"
              >
                {d}
                <button
                  type="button"
                  onClick={() => updatePrivacy({ excludedDomains: privacy.excludedDomains.filter((x) => x !== d) })}
                  aria-label={`Remove ${d} from excluded domains`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Reusable + Customizable Extension Connection Code (Cross-Account Linking) */}
      {isAuthenticated && uid && !uid.startsWith('usr_guest') && (
        <div className="p-3 rounded-xl bg-[var(--ff-surface-card)] border border-indigo-500/30 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                <span>Extension Connection Code (Cross-Account)</span>
              </div>
              <div className="text-[11px] text-[var(--ff-text-muted)]">
                Enter this reusable code in Chrome Extension on another Google profile to sync Digital Wellbeing &amp; Focus Shield to this account.
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/30 font-mono font-bold tracking-wider text-indigo-300 text-xs">
                {connectLoading ? 'Loading...' : connectCode || '—'}
              </span>
              <ThemeButton variant="secondary" size="xs" onClick={() => void handleCopyCode()} disabled={!connectCode}>
                {copiedCode ? <Check className="w-3 h-3 mr-1 text-emerald-400" /> : <Copy className="w-3 h-3 mr-1" />}
                {copiedCode ? 'Copied' : 'Copy'}
              </ThemeButton>
              <ThemeButton variant="ghost" size="xs" loading={connectSaving} onClick={() => void handleRegenerateCode()}>
                <RefreshCw className="w-3 h-3 mr-1" /> New
              </ThemeButton>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveCustomCode(e)} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={customCodeInput}
              onChange={(e) => setCustomCodeInput(e.target.value.toUpperCase())}
              placeholder="Custom code (e.g. ATIF2122)"
              maxLength={20}
              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] font-mono uppercase placeholder:normal-case text-[var(--ff-text-primary)] focus:outline-none"
            />
            <ThemeButton variant="secondary" size="xs" type="submit" loading={connectSaving} disabled={customCodeInput.trim().length < 6}>
              Save Custom Code
            </ThemeButton>
          </form>

          {connectError && (
            <div className="text-[11px] text-rose-400 font-medium">{connectError}</div>
          )}

          {linkedCodeDevices.length > 0 && (
            <div className="pt-1.5 border-t border-[var(--ff-border-color)] space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                Linked External Browsers ({linkedCodeDevices.length})
              </div>
              {linkedCodeDevices.map((dev) => (
                <div
                  key={dev.deviceId}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--ff-text-primary)] truncate">{dev.deviceLabel}</div>
                    <div className="text-[10px] text-[var(--ff-text-muted)] font-mono">
                      {dev.lastSyncAt
                        ? `Last sync ${new Date(dev.lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                        : 'Linked · waiting for first sync'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRevokeCodeDevice(dev.deviceId)}
                    className="px-2 py-1 rounded-md text-[10px] font-semibold text-rose-400 hover:bg-rose-500/10 flex items-center gap-1"
                  >
                    <Unlink className="w-3 h-3" /> Revoke
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Devices & Explicit UID Pairing (D2) */}
      <div className="p-2.5 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-[var(--ff-text-primary)]">Devices &amp; Account Pairing</div>
            <div className="text-[11px] text-[var(--ff-text-muted)]">
              Explicitly pair this browser/companion to your FocusFlow UID ({pairedDevices.length} paired)
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <ThemeButton variant="secondary" size="xs" onClick={handlePairCurrentDevice}>
              Pair This Device
            </ThemeButton>
            {pairedDevices.length > 0 && (
              <ThemeButton variant="ghost" size="xs" onClick={() => void handleDisconnectDevice()}>
                Disconnect Device
              </ThemeButton>
            )}
          </div>
        </div>
      </div>

      {/* Export & Destructive Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--ff-border-color)]">
        <div className="flex flex-wrap items-center gap-1.5">
          <ThemeButton variant="secondary" size="xs" onClick={handleExportJson}>
            <Download className="w-3.5 h-3.5 mr-1" /> Export JSON
          </ThemeButton>
          {isAuthenticated && (
            <ThemeButton variant="ghost" size="xs" loading={isFlushing} onClick={() => void handleFlushQueue()}>
              <RefreshCw className="w-3.5 h-3.5 mr-1" /> Flush Queue
            </ThemeButton>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <ThemeButton variant="ghost" size="xs" onClick={() => void handleDeleteLocal()}>
            <Trash2 className="w-3.5 h-3.5 mr-1 text-rose-400" />
            <span className="text-rose-400">Clear Local</span>
          </ThemeButton>
          {isAuthenticated && (
            <ThemeButton variant="ghost" size="xs" loading={isDeletingCloud} onClick={() => void handleDeleteCloud()}>
              <Trash2 className="w-3.5 h-3.5 mr-1 text-rose-400" />
              <span className="text-rose-400">Delete Cloud</span>
            </ThemeButton>
          )}
        </div>
      </div>
    </div>
  );
};
