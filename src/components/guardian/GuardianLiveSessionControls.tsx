import React from 'react';
import { Camera, Mic, Monitor, Smartphone, Video } from 'lucide-react';
import type { GuardianDeviceDto } from '../../lib/guardianApi.ts';
import type { GuardianLiveSessionType } from '../../lib/guardianLiveApi.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface GuardianLiveSessionControlsProps {
  devices: GuardianDeviceDto[];
  selectedDeviceId: string;
  onSelectDeviceId: (id: string) => void;
  busy: boolean;
  activeVideoType: GuardianLiveSessionType | null;
  activeMicActive: boolean;
  activeScreenshotPending: boolean;
  onRequestSession: (
    deviceId: string,
    sessionType: GuardianLiveSessionType,
    cameraFacing?: 'front' | 'back'
  ) => void;
}

export const GuardianLiveSessionControls: React.FC<GuardianLiveSessionControlsProps> = ({
  devices,
  selectedDeviceId,
  onSelectDeviceId,
  busy,
  activeVideoType,
  activeMicActive,
  activeScreenshotPending,
  onRequestSession,
}) => {
  if (devices.length === 0) {
    return (
      <ThemeCard variant="inset" className="p-6 text-center">
        <Smartphone className="w-6 h-6 mx-auto mb-2 text-[var(--ff-text-muted)]" />
        <p className="text-xs text-[var(--ff-text-muted)]">
          No devices paired in this Family Circle yet. Pair an Android Companion app first.
        </p>
      </ThemeCard>
    );
  }

  const selected = devices.find((d) => d.id === selectedDeviceId) || devices[0];
  const isAndroid = selected.platform === 'android';
  const isConnected = selected.status === 'connected';
  const isRevoked = selected.status === 'revoked';
  const canRequest = isAndroid && isConnected && !isRevoked;

  const statusNote = !isAndroid
    ? 'Unsupported on PWA/Browser (Android Companion required)'
    : isRevoked
      ? 'Revoked'
      : isConnected
        ? 'Ready (requires explicit per-session device approval)'
        : 'Device offline — open Android Companion';

  return (
    <div className="space-y-4">
      <ThemeCard variant="elevated" className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-[var(--ff-text-primary)]">{selected.nickname}</span>
            <ThemeBadge tone={isRevoked ? 'danger' : isConnected ? 'success' : 'warning'}>
              {selected.status.toUpperCase()}
            </ThemeBadge>
            <ThemeBadge tone="neutral">{selected.platform.toUpperCase()} · {selected.osVersion}</ThemeBadge>
          </div>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            {statusNote} · Last heartbeat:{' '}
            {selected.lastSeenAt ? new Date(selected.lastSeenAt).toLocaleString() : 'Awaiting heartbeat'}
          </p>
        </div>

        {devices.length > 1 && (
          <select
            value={selected.id}
            onChange={(e) => onSelectDeviceId(e.target.value)}
            className="rounded-lg border border-[var(--ff-border-subtle)] bg-[var(--ff-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ff-text-primary)]"
          >
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nickname} ({d.platform.toUpperCase()})
              </option>
            ))}
          </select>
        )}
      </ThemeCard>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <ThemeCard variant="elevated" className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-sm text-[var(--ff-text-primary)]">
              <Monitor className="w-4 h-4 text-emerald-400" />
              <span>Live Screen</span>
            </div>
            <ThemeBadge tone={canRequest ? 'success' : 'neutral'}>
              {!isAndroid ? 'Unsupported' : activeVideoType === 'screen_share' ? 'Active' : 'Ready'}
            </ThemeBadge>
          </div>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Android MediaProjection stream. Requires fresh system consent on every session.
          </p>
          <ThemeButton
            size="sm"
            variant="primary"
            disabled={busy || !canRequest || activeVideoType !== null}
            onClick={() => onRequestSession(selected.id, 'screen_share')}
          >
            Request Screen Share
          </ThemeButton>
        </ThemeCard>

        <ThemeCard variant="elevated" className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-sm text-[var(--ff-text-primary)]">
              <Video className="w-4 h-4 text-emerald-400" />
              <span>Live Camera</span>
            </div>
            <ThemeBadge tone={canRequest ? 'success' : 'neutral'}>
              {!isAndroid ? 'Unsupported' : activeVideoType === 'camera_view' ? 'Active' : 'Ready'}
            </ThemeBadge>
          </div>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Video-only Camera2 stream (480p @ 15 FPS). Microphone stays OFF unless approved separately.
          </p>
          <ThemeButton
            size="sm"
            variant="secondary"
            disabled={busy || !canRequest || activeVideoType !== null}
            onClick={() => onRequestSession(selected.id, 'camera_view', 'back')}
          >
            Request Camera
          </ThemeButton>
        </ThemeCard>

        <ThemeCard variant="elevated" className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-sm text-[var(--ff-text-primary)]">
              <Mic className="w-4 h-4 text-emerald-400" />
              <span>Live Microphone</span>
            </div>
            <ThemeBadge tone={canRequest ? (activeMicActive ? 'success' : 'neutral') : 'neutral'}>
              {!isAndroid ? 'Unsupported' : activeMicActive ? 'Active' : 'Off by Default'}
            </ThemeBadge>
          </div>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Independent WebRTC audio session. Requires separate runtime RECORD_AUDIO &amp; user approval.
          </p>
          <ThemeButton
            size="sm"
            variant="secondary"
            disabled={busy || !canRequest || activeMicActive}
            onClick={() => onRequestSession(selected.id, 'microphone_audio')}
          >
            Request Microphone
          </ThemeButton>
        </ThemeCard>

        <ThemeCard variant="elevated" className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-sm text-[var(--ff-text-primary)]">
              <Camera className="w-4 h-4 text-emerald-400" />
              <span>Take Screenshot</span>
            </div>
            <ThemeBadge tone={canRequest ? (activeScreenshotPending ? 'warning' : 'neutral') : 'neutral'}>
              {!isAndroid ? 'Unsupported' : activeScreenshotPending ? 'Waiting' : 'On-Demand'}
            </ThemeBadge>
          </div>
          <p className="text-xs text-[var(--ff-text-muted)]">
            One-shot approved capture. Never periodic; respects FLAG_SECURE and protected content.
          </p>
          <ThemeButton
            size="sm"
            variant="secondary"
            disabled={busy || !canRequest || activeScreenshotPending}
            onClick={() => onRequestSession(selected.id, 'screenshot')}
          >
            Request Screenshot
          </ThemeButton>
        </ThemeCard>
      </div>
    </div>
  );
};
