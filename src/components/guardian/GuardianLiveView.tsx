import React, { useCallback, useEffect, useState } from 'react';
import { Camera, Download, RefreshCw, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import type { GuardianFamilyBundle } from '../../lib/guardianApi.ts';
import {
  guardianLiveApi,
  type GuardianEphemeralScreenshotDto,
  type GuardianIceServerDto,
  type GuardianLiveSessionDto,
  type GuardianLiveSessionType,
} from '../../lib/guardianLiveApi.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import { GuardianLivePlayer } from './GuardianLivePlayer.tsx';
import { GuardianLiveSessionControls } from './GuardianLiveSessionControls.tsx';
import { GuardianLiveSessionHistory } from './GuardianLiveSessionHistory.tsx';

interface GuardianLiveViewProps {
  families: GuardianFamilyBundle[];
}

export const GuardianLiveView: React.FC<GuardianLiveViewProps> = ({ families }) => {
  const [selectedFamilyId, setSelectedFamilyId] = useState<string>(families[0]?.family.id || '');
  const activeBundle = families.find((f) => f.family.id === selectedFamilyId) || families[0] || null;
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(activeBundle?.devices[0]?.id || '');

  const [sessions, setSessions] = useState<GuardianLiveSessionDto[]>([]);
  const [activeVideoSession, setActiveVideoSession] = useState<GuardianLiveSessionDto | null>(null);
  const [videoIceServers, setVideoIceServers] = useState<GuardianIceServerDto[]>([]);
  const [activeMicSession, setActiveMicSession] = useState<GuardianLiveSessionDto | null>(null);
  const [micIceServers, setMicIceServers] = useState<GuardianIceServerDto[]>([]);
  const [activeScreenshotSession, setActiveScreenshotSession] = useState<GuardianLiveSessionDto | null>(null);
  const [capturedScreenshot, setCapturedScreenshot] = useState<GuardianEphemeralScreenshotDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canManage = activeBundle?.myRole === 'owner' || activeBundle?.myRole === 'guardian';

  useEffect(() => {
    if (activeBundle && !activeBundle.devices.some((d) => d.id === selectedDeviceId)) {
      setSelectedDeviceId(activeBundle.devices[0]?.id || '');
    }
  }, [activeBundle, selectedDeviceId]);

  const loadSessions = useCallback(async () => {
    if (!activeBundle) {
      setSessions([]);
      return;
    }
    try {
      const res = await guardianLiveApi.listSessions(activeBundle.family.id);
      setSessions(res.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Live View sessions.');
    }
  }, [activeBundle?.family.id]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  // Poll pending screenshot session until delivered, blocked, rejected, or expired
  useEffect(() => {
    if (!activeScreenshotSession) return;
    if (
      activeScreenshotSession.status === 'rejected' ||
      activeScreenshotSession.status === 'permission_required' ||
      activeScreenshotSession.status === 'capture_blocked' ||
      activeScreenshotSession.status === 'expired' ||
      activeScreenshotSession.status === 'revoked' ||
      activeScreenshotSession.status === 'failed'
    ) {
      return;
    }
    if (activeScreenshotSession.status === 'ended' && capturedScreenshot) {
      return;
    }

    const timer = window.setInterval(async () => {
      try {
        const res = await guardianLiveApi.getSession(activeScreenshotSession.sessionId);
        setActiveScreenshotSession(res.session);
        if (res.session.status === 'ended' && res.session.terminationReason === 'screenshot_delivered') {
          const shotRes = await guardianLiveApi.getScreenshot(res.session.sessionId);
          setCapturedScreenshot(shotRes.screenshot);
          void loadSessions();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to retrieve screenshot.');
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [activeScreenshotSession, capturedScreenshot, loadSessions]);

  if (!activeBundle) {
    return (
      <ThemeCard variant="inset" className="p-6 text-center">
        <p className="text-sm text-[var(--ff-text-muted)]">
          Create or join a Family Circle and pair an Android device to use Guardian Live View.
        </p>
      </ThemeCard>
    );
  }

  const handleRequestSession = async (
    deviceId: string,
    sessionType: GuardianLiveSessionType,
    cameraFacing?: 'front' | 'back'
  ) => {
    setBusy(true);
    setError(null);
    try {
      const res = await guardianLiveApi.requestSession({
        familyId: activeBundle.family.id,
        deviceId,
        sessionType,
        cameraFacing,
      });
      if (sessionType === 'microphone_audio') {
        setActiveMicSession(res.session);
        setMicIceServers(res.iceServers);
      } else if (sessionType === 'screenshot') {
        setCapturedScreenshot(null);
        setActiveScreenshotSession(res.session);
      } else {
        setActiveVideoSession(res.session);
        setVideoIceServers(res.iceServers);
      }
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request Live View session.');
    } finally {
      setBusy(false);
    }
  };

  const handleEndSession = async (session: GuardianLiveSessionDto | null, kind: 'video' | 'mic') => {
    if (!session) return;
    setBusy(true);
    try {
      const res = await guardianLiveApi.endSession(session.sessionId, 'guardian_ended');
      if (kind === 'mic') setActiveMicSession(res.session);
      else setActiveVideoSession(res.session);
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to end session.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearScreenshot = async () => {
    if (!capturedScreenshot) return;
    setBusy(true);
    try {
      await guardianLiveApi.clearScreenshot(capturedScreenshot.sessionId);
      setCapturedScreenshot(null);
      setActiveScreenshotSession(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear screenshot.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadScreenshot = () => {
    if (!capturedScreenshot) return;
    const ext = capturedScreenshot.mimeType === 'image/png' ? 'png' : 'jpg';
    const link = document.createElement('a');
    link.href = `data:${capturedScreenshot.mimeType};base64,${capturedScreenshot.imageBase64}`;
    link.download = `focusflow-guardian-${capturedScreenshot.deviceNickname.replace(/\s+/g, '_')}-${capturedScreenshot.capturedAt}.${ext}`;
    link.click();
  };

  const handleClearHistory = async () => {
    setBusy(true);
    setError(null);
    try {
      await guardianLiveApi.clearHistory(activeBundle.family.id);
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear history.');
    } finally {
      setBusy(false);
    }
  };

  const isVideoActive =
    activeVideoSession &&
    (activeVideoSession.status === 'requested' ||
      activeVideoSession.status === 'accepted' ||
      activeVideoSession.status === 'connecting' ||
      activeVideoSession.status === 'live');

  const isMicActive =
    activeMicSession &&
    (activeMicSession.status === 'requested' ||
      activeMicSession.status === 'accepted' ||
      activeMicSession.status === 'connecting' ||
      activeMicSession.status === 'live');

  const isScreenshotPending =
    activeScreenshotSession &&
    (activeScreenshotSession.status === 'requested' || activeScreenshotSession.status === 'accepted');

  return (
    <div className="space-y-5">
      <ThemeCard variant="inset" className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs">
          <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-emerald-400" />
          <div>
            <p className="font-semibold text-[var(--ff-text-primary)]">
              Consent-First Encrypted WebRTC Live View
            </p>
            <p className="text-[var(--ff-text-muted)]">
              Screen Share, Camera, Microphone, and Screenshot each require separate explicit device approval. Zero hidden capture or permanent recording.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {families.length > 1 && (
            <select
              value={activeBundle.family.id}
              onChange={(e) => setSelectedFamilyId(e.target.value)}
              className="rounded-lg border border-[var(--ff-border-subtle)] bg-[var(--ff-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ff-text-primary)]"
            >
              {families.map((b) => (
                <option key={b.family.id} value={b.family.id}>
                  {b.family.name}
                </option>
              ))}
            </select>
          )}
          <ThemeButton size="sm" variant="secondary" onClick={() => void loadSessions()}>
            <RefreshCw className="w-3.5 h-3.5 mr-1" />
            Refresh
          </ThemeButton>
        </div>
      </ThemeCard>

      {error && (
        <ThemeCard
          variant="inset"
          className="border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="font-medium text-rose-300">{error}</p>
            {error.toLowerCase().includes('api route not found') && (
              <p className="text-[11px] text-rose-300/80">
                The Guardian Live View backend route is unavailable on this server instance. Restart the local dev server or ensure the latest backend build is deployed.
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <ThemeButton size="sm" variant="secondary" onClick={() => void loadSessions()}>
              <RefreshCw className="w-3.5 h-3.5 mr-1" />
              Retry
            </ThemeButton>
            <ThemeButton size="sm" variant="ghost" onClick={() => setError(null)}>
              Dismiss
            </ThemeButton>
          </div>
        </ThemeCard>
      )}

      {activeVideoSession && (
        <GuardianLivePlayer
          session={activeVideoSession}
          iceServers={videoIceServers}
          onSessionUpdated={(updated) => setActiveVideoSession(updated)}
          onEndSession={() => void handleEndSession(activeVideoSession, 'video')}
        />
      )}

      {activeMicSession && (
        <GuardianLivePlayer
          session={activeMicSession}
          iceServers={micIceServers}
          onSessionUpdated={(updated) => setActiveMicSession(updated)}
          onEndSession={() => void handleEndSession(activeMicSession, 'mic')}
        />
      )}

      {activeScreenshotSession && (
        <ThemeCard variant="elevated" className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-emerald-400" />
              <span className="text-sm font-bold text-[var(--ff-text-primary)]">
                On-Demand Screenshot — {activeScreenshotSession.deviceNickname}
              </span>
            </div>
            <ThemeBadge
              tone={
                capturedScreenshot
                  ? 'success'
                  : activeScreenshotSession.status === 'capture_blocked' ||
                      activeScreenshotSession.status === 'rejected'
                    ? 'danger'
                    : 'warning'
              }
            >
              {capturedScreenshot
                ? 'Delivered'
                : activeScreenshotSession.status === 'capture_blocked'
                  ? 'Capture Blocked (FLAG_SECURE)'
                  : activeScreenshotSession.status.replace(/_/g, ' ')}
            </ThemeBadge>
          </div>

          {capturedScreenshot ? (
            <div className="space-y-3">
              <img
                src={`data:${capturedScreenshot.mimeType};base64,${capturedScreenshot.imageBase64}`}
                alt={`Approved screenshot from ${capturedScreenshot.deviceNickname}`}
                className="max-h-[460px] w-full rounded-xl border border-[var(--ff-border-subtle)] object-contain bg-black"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ff-text-muted)]">
                <span>
                  Captured {new Date(capturedScreenshot.capturedAt).toLocaleString()} · Ephemeral (expires{' '}
                  {new Date(capturedScreenshot.expiresAt).toLocaleTimeString()})
                </span>
                <div className="flex gap-2">
                  <ThemeButton size="sm" variant="primary" onClick={handleDownloadScreenshot}>
                    <Download className="w-3.5 h-3.5 mr-1" />
                    Download
                  </ThemeButton>
                  <ThemeButton size="sm" variant="secondary" onClick={() => void handleClearScreenshot()}>
                    <Trash2 className="w-3.5 h-3.5 mr-1" />
                    Clear Screenshot
                  </ThemeButton>
                </div>
              </div>
            </div>
          ) : activeScreenshotSession.status === 'capture_blocked' ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                Screenshot was blocked by Android protected content / FLAG_SECURE ({activeScreenshotSession.terminationReason || 'protected'}).
              </span>
            </div>
          ) : (
            <p className="text-xs text-[var(--ff-text-muted)]">
              Status: {activeScreenshotSession.status.replace(/_/g, ' ')}. No preview is shown until the Android user explicitly approves and delivers the frame.
            </p>
          )}
        </ThemeCard>
      )}

      <GuardianLiveSessionControls
        devices={activeBundle.devices}
        selectedDeviceId={selectedDeviceId}
        onSelectDeviceId={setSelectedDeviceId}
        busy={busy}
        activeVideoType={isVideoActive ? activeVideoSession.sessionType : null}
        activeMicActive={Boolean(isMicActive)}
        activeScreenshotPending={Boolean(isScreenshotPending)}
        onRequestSession={(deviceId, type, facing) => void handleRequestSession(deviceId, type, facing)}
      />

      <GuardianLiveSessionHistory
        sessions={sessions}
        canClear={Boolean(canManage)}
        busy={busy}
        onClearHistory={() => void handleClearHistory()}
      />
    </div>
  );
};
