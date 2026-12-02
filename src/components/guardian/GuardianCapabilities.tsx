import React from 'react';
import { Monitor, Smartphone, Globe, Laptop } from 'lucide-react';
import { ThemeBadge, ThemeCard } from '../ui/ThemePrimitives.tsx';
import { CAPABILITY_STATUS_META } from './capabilityRegistry.ts';
import type { GuardianPlatform, PlatformCapabilityProfile } from './types.ts';

interface GuardianCapabilitiesProps {
  registry: Record<GuardianPlatform, PlatformCapabilityProfile>;
}

const PLATFORM_ICON: Record<GuardianPlatform, React.ComponentType<{ className?: string }>> = {
  pwa: Globe,
  android: Smartphone,
  ios: Smartphone,
  windows: Laptop,
};

export const GuardianCapabilities: React.FC<GuardianCapabilitiesProps> = ({ registry }) => {
  const platforms = Object.values(registry);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--ff-text-primary)' }}>
            Platform Capability Registry
          </h2>
          <p className="text-xs" style={{ color: 'var(--ff-text-secondary)' }}>
            Real-time capability status across the existing PWA and planned native companions. Unsupported controls are never faked.
          </p>
        </div>
        <ThemeBadge tone="accent">
          <Monitor className="w-3 h-3 mr-1" /> Honest Capability Reporting
        </ThemeBadge>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {platforms.map((profile) => {
          const Icon = PLATFORM_ICON[profile.platform];
          return (
            <ThemeCard key={profile.platform} className="p-5 space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      background: 'var(--ff-surface-subtle)',
                      border: '1px solid var(--ff-border-color)',
                      color: 'var(--ff-accent-text)',
                    }}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold" style={{ color: 'var(--ff-text-primary)' }}>
                      {profile.platformLabel}
                    </h3>
                    <p className="text-[11px]" style={{ color: 'var(--ff-text-muted)' }}>
                      {profile.summary}
                    </p>
                  </div>
                </div>
                <ThemeBadge tone={profile.companionInstalled ? 'success' : 'neutral'}>
                  {profile.companionInstalled ? 'Active Host' : 'Companion Not Installed'}
                </ThemeBadge>
              </div>

              <div className="space-y-2">
                {profile.capabilities.map((cap) => {
                  const meta = CAPABILITY_STATUS_META[cap.status];
                  return (
                    <div
                      key={cap.id}
                      className="p-3 rounded-xl border space-y-1"
                      style={{
                        background: 'var(--ff-surface-subtle)',
                        borderColor: 'var(--ff-border-color)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-semibold" style={{ color: 'var(--ff-text-primary)' }}>
                          {cap.label}
                        </span>
                        <ThemeBadge tone={meta.tone}>{meta.label}</ThemeBadge>
                      </div>
                      <p className="text-[11px]" style={{ color: 'var(--ff-text-secondary)' }}>
                        {cap.description}
                      </p>
                      <p className="text-[10px]" style={{ color: 'var(--ff-text-muted)' }}>
                        {cap.requirementNote}
                      </p>
                    </div>
                  );
                })}
              </div>
            </ThemeCard>
          );
        })}
      </div>
    </div>
  );
};

