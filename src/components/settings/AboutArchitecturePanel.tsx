import React, { useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertCircle, Shield, ExternalLink } from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  APP_CREDITS,
  ARCHITECTURE_LAYERS,
  LEGAL_AND_SUPPORT_LINKS,
  RELEASE_NOTES,
} from '../../config/releaseNotes.ts';
import { auth } from '../../lib/firebase.ts';

declare const __APP_VERSION__: string | undefined;
declare const __VERCEL_ENV__: string | undefined;

interface IntegrationStatusItem {
  connected: boolean;
  detail: string;
  provider?: string;
}

interface SystemInfoPayload {
  appName: string;
  version: string;
  deploymentSha: string;
  environment: string;
  runtime: string;
  timestamp: string;
  healthStatus: string;
  readinessStatus: string;
  integrations: Record<string, IntegrationStatusItem>;
}

const INTEGRATION_LABELS: Record<string, string> = {
  firestoreAdmin: 'Firestore Admin SDK',
  fcmPush: 'FCM Push Delivery',
  emailDelivery: 'Email Notification Service',
  sharedRateLimit: 'Distributed Rate Limiter',
  googleCalendarOAuth: 'Google Calendar OAuth',
  googleSheetsTwoWay: 'Google Sheets Two-Way Sync',
};

export const AboutArchitecturePanel: React.FC = () => {
  const [info, setInfo] = useState<SystemInfoPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const appVersion =
    typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.1.0';
  const buildEnv =
    typeof __VERCEL_ENV__ !== 'undefined' ? __VERCEL_ENV__ : 'local';

  const loadSystemInfo = async () => {
    setLoading(true);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      if (auth.currentUser) {
        const token = await auth.currentUser.getIdToken().catch(() => null);
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch('/api/system/info', { headers });
      if (!res.ok) {
        throw new Error(`Status ${res.status}`);
      }
      const data = (await res.json()) as SystemInfoPayload;
      setInfo(data);
    } catch (err) {
      setInfo(null);
      setError(
        err instanceof Error
          ? `Live connectivity check unavailable (${err.message}).`
          : 'Live connectivity check unavailable.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSystemInfo();
  }, []);

  return (
    <div className="space-y-4">
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-[var(--ff-text-primary)]">
              FocusFlow &amp; Finance
            </h3>
            <p className="text-xs text-[var(--ff-text-secondary)] mt-1 max-w-2xl">
              Unified executive productivity, personal &amp; student finance OS, study command center,
              and verified RPG progression with privacy-first multi-channel notifications and conflict-aware sync.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeBadge tone="accent">v{info?.version || appVersion}</ThemeBadge>
            <ThemeBadge tone="neutral">{info?.environment || buildEnv}</ThemeBadge>
            {info?.deploymentSha && info.deploymentSha !== 'unknown' && (
              <ThemeBadge tone="neutral">SHA {info.deploymentSha}</ThemeBadge>
            )}
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)]">
            <div className="text-[var(--ff-text-muted)]">Canonical Version</div>
            <div className="font-mono font-bold text-[var(--ff-text-primary)] mt-0.5">
              {info?.version || appVersion}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)]">
            <div className="text-[var(--ff-text-muted)]">Build / Runtime</div>
            <div className="font-mono font-bold text-[var(--ff-text-primary)] mt-0.5">
              {info?.runtime || 'Browser SPA'}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)]">
            <div className="text-[var(--ff-text-muted)]">Backend Readiness</div>
            <div className="font-bold text-[var(--ff-text-primary)] mt-0.5">
              {info ? info.readinessStatus : loading ? 'Checking...' : 'Unavailable'}
            </div>
          </div>
        </div>
      </ThemeCard>

      {/* What's New & Release Notes */}
      <ThemeCard className="p-5 space-y-3">
        <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">What&apos;s New &amp; Release Notes</h4>
        <div className="space-y-3">
          {RELEASE_NOTES.map((rel) => (
            <div
              key={rel.version}
              className="p-3.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[var(--ff-text-primary)]">
                  v{rel.version} — {rel.title}
                </div>
                <span className="text-[11px] font-mono text-[var(--ff-text-muted)]">{rel.date}</span>
              </div>
              <ul className="list-disc pl-5 space-y-1 text-xs text-[var(--ff-text-secondary)]">
                {rel.highlights.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </ThemeCard>

      {/* Architecture Overview & Real Connectivity Status */}
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Architecture &amp; Live Connectivity Status
            </h4>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Honest non-secret status reported directly by the backend. No keys, tokens, or credentials are exposed.
            </p>
          </div>
          <ThemeButton size="sm" variant="secondary" onClick={() => void loadSystemInfo()} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Status</span>
          </ThemeButton>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
            {Object.entries(info.integrations).map(([key, st]) => (
              <div
                key={key}
                className="flex items-start justify-between gap-2 p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)]"
              >
                <div>
                  <div className="font-semibold text-[var(--ff-text-primary)]">
                    {INTEGRATION_LABELS[key] || key}
                  </div>
                  <div className="text-[11px] text-[var(--ff-text-muted)] mt-0.5">{st.detail}</div>
                </div>
                <ThemeBadge tone={st.connected ? 'success' : 'warning'}>
                  {st.connected ? (
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Active
                    </span>
                  ) : (
                    'Unconfigured'
                  )}
                </ThemeBadge>
              </div>
            ))}
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
          {ARCHITECTURE_LAYERS.map((layer) => (
            <div
              key={layer.name}
              className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-elevated)]"
            >
              <div className="font-semibold text-[var(--ff-text-primary)]">{layer.name}</div>
              <div className="text-[11px] text-[var(--ff-text-secondary)] mt-0.5">{layer.detail}</div>
            </div>
          ))}
        </div>
      </ThemeCard>

      {/* Credits, Support & Legal Links */}
      <ThemeCard className="p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2 font-bold text-[var(--ff-text-primary)]">
          <Shield className="w-4 h-4 text-[var(--ff-accent)]" />
          <span>Credits, Support &amp; Documentation</span>
        </div>
        <div className="text-[var(--ff-text-secondary)] space-y-1">
          {APP_CREDITS.map((credit) => (
            <div key={credit}>• {credit}</div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-2">
          {LEGAL_AND_SUPPORT_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] text-[var(--ff-text-primary)] hover:border-[var(--ff-accent)] transition-colors"
            >
              <span>{link.label}</span>
              <ExternalLink className="w-3 h-3 opacity-70" />
            </a>
          ))}
        </div>
      </ThemeCard>
    </div>
  );
};
