import React from 'react';
import { Monitor, Smartphone, Video } from 'lucide-react';
import type { GuardianDeviceDto } from '../../lib/guardianApi.ts';
import type { GuardianLiveSessionType } from '../../lib/guardianLiveApi.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface GuardianLiveSessionControlsProps {
  devices: GuardianDeviceDto[];
  busy: boolean;
  activeDeviceId: string | null;
  onRequestSession: (deviceId: string, sessionType: GuardianLiveSessionType, cameraFacing?: 'front' | 'back') => void;
  onEndActiveSession: () => void;
}

export const GuardianLiveSessionControls: React.FC<GuardianLiveSessionControlsProps> = ({
  devices,
  busy,
  activeDeviceId,
  onRequestSession,
  onEndActiveSession,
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

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {devices.map((device) => {
        const isAndroid = device.platform === 'android';
        const isConnected = device.status === 'connected';
        const isRevoked = device.status === 'revoked';
        const canStartLive = isAndroid && isConnected && !isRevoked;
        const isHostingActive = activeDeviceId === device.id;

        return (
          <ThemeCard key={device.id} variant="elevated" className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{device.nickname}</h4>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  {device.platform.toUpperCase()} · {device.osVersion}
                </p>
              </div>
              <ThemeBadge
                tone={
                  isRevoked
                    ? 'danger'
                    : isConnected
                      ? 'success'
                      : 'warning'
                }
              >
                {device.status.toUpperCase()}
              </ThemeBadge>
            </div>

            <div className="text-[11px] space-y-1 text-[var(--ff-text-muted)]">
              <p>
                Last heartbeat:{' '}
                {device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Awaiting heartbeat'}
              </p>
              <p>
                Screen Share &amp; Camera:{' '}
                {!isAndroid
                  ? 'Unsupported on PWA/Browser (Android Companion required)'
                  : isRevoked
                    ? 'Revoked'
                    : isConnected
                      ? 'Ready (requires per-session consent on device)'
                      : 'Device offline — open Android Companion'}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <ThemeButton
                size="sm"
                variant="primary"
                disabled={busy || !canStartLive || isHostingActive}
                onClick={() => onRequestSession(device.id, 'screen_share')}
              >
                <Monitor className="w-3.5 h-3.5 mr-1.5" />
                Request Screen Share
              </ThemeButton>

              <ThemeButton
                size="sm"
                variant="secondary"
                disabled={busy || !canStartLive || isHostingActive}
                onClick={() => onRequestSession(device.id, 'camera_view', 'back')}
              >
                <Video className="w-3.5 h-3.5 mr-1.5" />
                Request Camera
              </ThemeButton>

              {isHostingActive && (
                <ThemeButton size="sm" variant="danger" disabled={busy} onClick={onEndActiveSession}>
                  End Session
                </ThemeButton>
              )}
            </div>
          </ThemeCard>
        );
      })}
    </div>
  );
};
