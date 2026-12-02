import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import type { GuardianFamilyBundle } from '../../lib/guardianApi.ts';
import {
  guardianLiveApi,
  type GuardianIceServerDto,
  type GuardianLiveSessionDto,
  type GuardianLiveSessionType,
} from '../../lib/guardianLiveApi.ts';
import { ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import { GuardianLivePlayer } from './GuardianLivePlayer.tsx';
import { GuardianLiveSessionControls } from './GuardianLiveSessionControls.tsx';
import { GuardianLiveSessionHistory } from './GuardianLiveSessionHistory.tsx';

interface GuardianLiveViewProps {
  families: GuardianFamilyBundle[];
}

export const GuardianLiveView: React.FC<GuardianLiveViewProps> = ({ families }) => {
  const [selectedFamilyId, setSelectedFamilyId] = useState<string>(families[0]?.family.id || '');
  const [sessions, setSessions] = useState<GuardianLiveSessionDto[]>([]);
  const [activeSession, setActiveSession] = useState<GuardianLiveSessionDto | null>(null);
  const [activeIceServers, setActiveIceServers] = useState<GuardianIceServerDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeBundle = families.find((f) => f.family.id === selectedFamilyId) || families[0] || null;
  const canManage = activeBundle?.myRole === 'owner' || activeBundle?.myRole === 'guardian';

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
      setActiveSession(res.session);
      setActiveIceServers(res.iceServers);
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request Live View session.');
    } finally {
      setBusy(false);
    }
  };

  const handleEndActiveSession = async () => {
    if (!activeSession) return;
    setBusy(true);
    try {
      const res = await guardianLiveApi.endSession(activeSession.sessionId, 'guardian_ended');
      setActiveSession(res.session);
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to end session.');
    } finally {
      setBusy(false);
    }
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

  const isActiveLive =
    activeSession &&
    (activeSession.status === 'requested' ||
      activeSession.status === 'accepted' ||
      activeSession.status === 'connecting' ||
      activeSession.status === 'live');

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
              Every Screen Share or Camera View requires explicit on-device acceptance and Android system permission. Video-only, zero recording.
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
        <ThemeCard variant="inset" className="border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </ThemeCard>
      )}

      {activeSession && (
        <GuardianLivePlayer
          session={activeSession}
          iceServers={activeIceServers}
          onSessionUpdated={(updated) => setActiveSession(updated)}
          onEndSession={() => void handleEndActiveSession()}
        />
      )}

      <GuardianLiveSessionControls
        devices={activeBundle.devices}
        busy={busy}
        activeDeviceId={isActiveLive ? activeSession.deviceId : null}
        onRequestSession={(deviceId, type, facing) => void handleRequestSession(deviceId, type, facing)}
        onEndActiveSession={() => void handleEndActiveSession()}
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
