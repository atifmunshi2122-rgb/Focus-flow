import React from 'react';
import { Trash2 } from 'lucide-react';
import type { GuardianLiveSessionDto } from '../../lib/guardianLiveApi.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface GuardianLiveSessionHistoryProps {
  sessions: GuardianLiveSessionDto[];
  canClear: boolean;
  busy: boolean;
  onClearHistory: () => void;
}

export const GuardianLiveSessionHistory: React.FC<GuardianLiveSessionHistoryProps> = ({
  sessions,
  canClear,
  busy,
  onClearHistory,
}) => {
  return (
    <ThemeCard variant="elevated" className="p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
            Live View Audit History ({sessions.length})
          </h3>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Metadata only — zero video frames or screenshots are ever stored.
          </p>
        </div>
        {canClear && sessions.length > 0 && (
          <ThemeButton size="sm" variant="secondary" disabled={busy} onClick={onClearHistory}>
            <Trash2 className="w-3.5 h-3.5 mr-1" />
            Clear History
          </ThemeButton>
        )}
      </div>

      {sessions.length === 0 ? (
        <p className="py-4 text-center text-xs text-[var(--ff-text-muted)]">
          No Live View sessions recorded yet.
        </p>
      ) : (
        <div className="divide-y divide-[var(--ff-border-subtle)]">
          {sessions.map((s) => {
            const startMs = Date.parse(s.connectedAt || s.acceptedAt || s.requestedAt);
            const endMs = s.endedAt ? Date.parse(s.endedAt) : NaN;
            const durationSec =
              Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
                ? Math.round((endMs - startMs) / 1000)
                : null;

            return (
              <div key={s.sessionId} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--ff-text-primary)]">
                      {s.sessionType === 'screen_share' ? 'Screen Share' : 'Camera View'} · {s.deviceNickname}
                    </span>
                    <ThemeBadge
                      tone={
                        s.status === 'live'
                          ? 'success'
                          : s.status === 'rejected' || s.status === 'revoked' || s.status === 'failed'
                            ? 'danger'
                            : 'neutral'
                      }
                    >
                      {s.status}
                    </ThemeBadge>
                  </div>
                  <p className="text-[11px] text-[var(--ff-text-muted)]">
                    Requested by {s.requesterName} · {new Date(s.requestedAt).toLocaleString()}
                    {s.endedAt ? ` → Ended ${new Date(s.endedAt).toLocaleTimeString()}` : ''}
                    {durationSec !== null ? ` · ${durationSec}s` : ''}
                    {s.terminationReason ? ` · ${s.terminationReason}` : ''}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ThemeCard>
  );
};
