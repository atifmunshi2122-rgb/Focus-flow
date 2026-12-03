import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Plus, QrCode, ShieldAlert, Smartphone, X } from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  guardianApi,
  type GuardianDeviceStatus,
  type GuardianFamilyBundle,
} from '../../lib/guardianApi.ts';
import type { GuardianPlatform } from './types.ts';

interface GuardianDevicesViewProps {
  isSignedIn: boolean;
  families: GuardianFamilyBundle[];
  onRefresh: () => Promise<void>;
}

const STATUS_BADGE: Record<
  GuardianDeviceStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'accent' }
> = {
  pending: { label: 'Pending', tone: 'warning' },
  paired: { label: 'Paired (Awaiting Heartbeat)', tone: 'accent' },
  connected: { label: 'Connected', tone: 'success' },
  offline: { label: 'Offline', tone: 'neutral' },
  revoked: { label: 'Revoked', tone: 'danger' },
  error: { label: 'Error', tone: 'danger' },
};

function getOrCreateInstallationId(): string {
  try {
    const key = 'ff_guardian_device_pub_id_v1';
    const existing = localStorage.getItem(key);
    if (existing && existing.length >= 8) return existing;
    const next = `pwa_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    localStorage.setItem(key, next);
    return next;
  } catch {
    return `pwa_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export const GuardianDevicesView: React.FC<GuardianDevicesViewProps> = ({
  isSignedIn,
  families,
  onRefresh,
}) => {
  const [selectedFamilyId, setSelectedFamilyId] = useState<string>(families[0]?.family.id || '');
  const [nickname, setNickname] = useState('');
  const [platform, setPlatform] = useState<GuardianPlatform>('android');
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [pairingOutput, setPairingOutput] = useState<{
    sessionId: string;
    pairingToken: string;
    manualCode: string;
    qrDataUrl: string;
    expiresAt: string;
  } | null>(null);

  // Second-device approval form (for explicit user-consented pairing)
  const [approveCodeInput, setApproveCodeInput] = useState('');
  const [approveConsent, setApproveConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const activeBundle =
    families.find((f) => f.family.id === selectedFamilyId) || families[0] || null;
  const canManage =
    activeBundle?.myRole === 'owner' || activeBundle?.myRole === 'guardian';

  useEffect(() => {
    if (!selectedFamilyId && families[0]?.family.id) {
      setSelectedFamilyId(families[0].family.id);
    }
  }, [families, selectedFamilyId]);

  const handleCreatePairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBundle || busy) return;
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await guardianApi.createPairingSession(activeBundle.family.id, {
        deviceNickname: nickname.trim(),
        targetPlatform: platform,
        consentConfirmed,
      });
      const qrPayload = JSON.stringify({
        type: 'focusflow_guardian_pair_v1',
        token: res.pairingToken,
        code: res.manualCode,
      });
      const qrDataUrl = await QRCode.toDataURL(qrPayload, {
        width: 220,
        margin: 1,
      });
      setPairingOutput({
        sessionId: res.session.id,
        pairingToken: res.pairingToken,
        manualCode: res.manualCode,
        qrDataUrl,
        expiresAt: res.session.expiresAt,
      });
      setNickname('');
      setConsentConfirmed(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create pairing token.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelPairing = async (sessionId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await guardianApi.cancelPairingSession(sessionId);
      if (pairingOutput?.sessionId === sessionId) setPairingOutput(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel pairing.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveCurrentDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !approveCodeInput.trim()) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const raw = approveCodeInput.trim();
      const isManual = raw.toUpperCase().startsWith('FG-') || raw.length <= 16;
      const res = await guardianApi.approvePairing({
        manualCode: isManual ? raw : undefined,
        pairingToken: isManual ? undefined : raw,
        devicePublicId: getOrCreateInstallationId(),
        platform: 'pwa',
        osVersion: typeof navigator !== 'undefined' ? navigator.platform || 'Web' : 'Web',
        consentAccepted: approveConsent,
      });
      setApproveCodeInput('');
      setApproveConsent(false);
      setSuccessMsg(`Device "${res.device.nickname}" paired successfully.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (deviceId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await guardianApi.revokeDevice(deviceId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke device.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUsage = async (deviceId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await guardianApi.deleteDeviceUsage(deviceId);
      setSuccessMsg(`Deleted ${res.deletedCount} daily usage record(s) for device.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete usage history.');
    } finally {
      setBusy(false);
    }
  };

  if (!isSignedIn) {
    return (
      <ThemeCard className="p-6">
        <h3 className="text-base font-bold" style={{ color: 'var(--ff-text-primary)' }}>
          Sign In Required for Device Pairing
        </h3>
        <p className="text-xs mt-1" style={{ color: 'var(--ff-text-secondary)' }}>
          Authenticate with your FocusFlow account to pair or manage Guardian devices.
        </p>
      </ThemeCard>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="px-4 py-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="px-4 py-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Add Device (Guardian / Owner) */}
      {activeBundle && canManage && (
        <ThemeCard className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-sm font-bold" style={{ color: 'var(--ff-text-primary)' }}>
              <Plus className="w-4 h-4" style={{ color: 'var(--ff-accent-text)' }} />
              <span>Add Device to {activeBundle.family.name}</span>
            </div>
            <ThemeBadge tone="neutral">10-Minute Single-Use Token</ThemeBadge>
          </div>

          <form onSubmit={handleCreatePairing} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                minLength={2}
                maxLength={48}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Device nickname (e.g. Aarav's Pixel)"
                className="px-3 py-2 rounded-xl border text-xs bg-transparent"
                style={{ borderColor: 'var(--ff-border-color)', color: 'var(--ff-text-primary)' }}
              />
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as GuardianPlatform)}
                className="px-3 py-2 rounded-xl border text-xs bg-transparent"
                style={{ borderColor: 'var(--ff-border-color)', color: 'var(--ff-text-primary)' }}
              >
                <option value="android" className="bg-slate-900">Android Companion</option>
                <option value="ios" className="bg-slate-900">iOS Companion</option>
                <option value="windows" className="bg-slate-900">Windows Companion</option>
                <option value="pwa" className="bg-slate-900">Web / PWA Browser</option>
              </select>
            </div>

            <label
              className="flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer"
              style={{ background: 'var(--ff-surface-subtle)', borderColor: 'var(--ff-border-color)', color: 'var(--ff-text-secondary)' }}
            >
              <input
                type="checkbox"
                checked={consentConfirmed}
                onChange={(e) => setConsentConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I confirm explicit consent will be obtained on the target device. Guardian collects device status and authorized safety telemetry only (never passwords, messages, camera, or mic) and can be revoked anytime.
              </span>
            </label>

            <ThemeButton type="submit" variant="primary" size="sm" disabled={busy || !consentConfirmed}>
              <QrCode className="w-3.5 h-3.5 mr-1.5" /> Generate QR &amp; Pairing Code
            </ThemeButton>
          </form>

          {pairingOutput && (
            <div
              className="p-4 rounded-xl border flex flex-col sm:flex-row items-center gap-4"
              style={{ background: 'var(--ff-surface-subtle)', borderColor: 'var(--ff-accent-border)' }}
            >
              <img
                src={pairingOutput.qrDataUrl}
                alt="Guardian Pairing QR Code"
                className="w-40 h-40 rounded-lg bg-white p-1.5 shrink-0"
              />
              <div className="space-y-2 text-xs min-w-0 flex-1">
                <div className="font-bold" style={{ color: 'var(--ff-text-primary)' }}>
                  Scan QR Code or Enter Manual Code
                </div>
                <div className="text-lg font-mono font-extrabold tracking-wider" style={{ color: 'var(--ff-accent-text)' }}>
                  {pairingOutput.manualCode}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--ff-text-muted)' }}>
                  Expires at {new Date(pairingOutput.expiresAt).toLocaleTimeString()} · Single-use only
                </div>
                <ThemeButton
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleCancelPairing(pairingOutput.sessionId)}
                >
                  <X className="w-3.5 h-3.5 mr-1" /> Cancel Pairing
                </ThemeButton>
              </div>
            </div>
          )}
        </ThemeCard>
      )}

      {/* Pair This Browser / Web PWA Approval */}
      <ThemeCard className="p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold" style={{ color: 'var(--ff-text-primary)' }}>
          <Smartphone className="w-4 h-4" style={{ color: 'var(--ff-accent-text)' }} />
          <span>Approve Web / PWA Pairing on This Browser</span>
        </div>
        <p className="text-[11px]" style={{ color: 'var(--ff-text-muted)' }}>
          This browser form only approves <strong>Web / PWA</strong> pairing sessions. Android Companion sessions must be scanned or entered inside the FocusFlow Guardian Android app.
        </p>
        <form onSubmit={handleApproveCurrentDevice} className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={approveCodeInput}
              onChange={(e) => setApproveCodeInput(e.target.value)}
              placeholder="Enter manual code (FG-XXXX-XXXX) or token"
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border text-xs font-mono bg-transparent"
              style={{ borderColor: 'var(--ff-border-color)', color: 'var(--ff-text-primary)' }}
            />
            <ThemeButton type="submit" variant="secondary" size="sm" disabled={busy || !approveConsent}>
              Approve &amp; Pair
            </ThemeButton>
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--ff-text-secondary)' }}>
            <input
              type="checkbox"
              checked={approveConsent}
              onChange={(e) => setApproveConsent(e.target.checked)}
            />
            <span>I explicitly consent to link this device to the authorized Family Circle.</span>
          </label>
        </form>
      </ThemeCard>

      {/* Paired Devices List */}
      <ThemeCard className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold" style={{ color: 'var(--ff-text-primary)' }}>
            Registered Devices ({activeBundle?.devices.length || 0})
          </h3>
          {activeBundle && activeBundle.pendingPairings.length > 0 && (
            <ThemeBadge tone="warning">{activeBundle.pendingPairings.length} Pending Pairings</ThemeBadge>
          )}
        </div>

        {!activeBundle || activeBundle.devices.length === 0 ? (
          <div className="py-6 text-center text-xs" style={{ color: 'var(--ff-text-muted)' }}>
            No devices paired yet. Create a Family Circle first, then click &ldquo;Generate QR &amp; Pairing Code&rdquo;.
          </div>
        ) : (
          <div className="space-y-2.5">
            {activeBundle.devices.map((d) => {
              const st = STATUS_BADGE[d.status] || STATUS_BADGE.error;
              return (
                <div
                  key={d.id}
                  className="p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3"
                  style={{ background: 'var(--ff-surface-subtle)', borderColor: 'var(--ff-border-color)' }}
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold" style={{ color: 'var(--ff-text-primary)' }}>
                        {d.nickname}
                      </span>
                      <ThemeBadge tone={st.tone}>{st.label}</ThemeBadge>
                      <ThemeBadge tone="neutral">{d.platform.toUpperCase()} · {d.osVersion}</ThemeBadge>
                      {d.platform === 'android' && d.usageAccessStatus && (
                        <ThemeBadge
                          tone={
                            d.usageAccessStatus === 'granted'
                              ? 'success'
                              : d.usageAccessStatus === 'denied'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          Usage Access: {d.usageAccessStatus}
                        </ThemeBadge>
                      )}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--ff-text-muted)' }}>
                      Paired {new Date(d.pairedAt).toLocaleString()} · Last heartbeat:{' '}
                      {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : 'Waiting for first heartbeat'}
                      {d.platform === 'android' && (
                        <>
                          {' '}· Last usage sync:{' '}
                          {d.lastUsageSyncAt ? new Date(d.lastUsageSyncAt).toLocaleString() : 'Waiting for first sync'}
                        </>
                      )}
                    </div>
                    {d.capabilities && d.capabilities.length > 0 && (
                      <div className="text-[10px]" style={{ color: 'var(--ff-text-muted)' }}>
                        Capabilities: {d.capabilities.join(', ')}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {d.platform === 'android' && d.lastUsageSyncAt && (
                      <ThemeButton
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void handleDeleteUsage(d.id)}
                      >
                        Clear Usage
                      </ThemeButton>
                    )}
                    {d.status !== 'revoked' && (
                      <ThemeButton
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void handleRevoke(d.id)}
                      >
                        <ShieldAlert className="w-3.5 h-3.5 mr-1" /> Revoke
                      </ThemeButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};

