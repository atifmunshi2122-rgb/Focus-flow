import React, { useMemo, useState } from 'react';
import {
  Activity,
  AppWindow,
  Bell,
  Clock,
  Compass,
  Globe,
  Lock,
  MapPin,
  ShieldCheck,
  Smartphone,
  Timer,
  Users,
} from 'lucide-react';
import { ThemeBadge, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  buildGuardianCapabilityRegistry,
  detectPwaRuntimeSignals,
  GUARDIAN_SECTIONS,
} from './capabilityRegistry.ts';
import { GuardianEmptyState } from './GuardianEmptyState.tsx';
import { GuardianNavigation } from './GuardianNavigation.tsx';
import { GuardianOverview } from './GuardianOverview.tsx';
import type {
  GuardianDeviceRecord,
  GuardianFamilyMemberRecord,
  GuardianSectionId,
} from './types.ts';

export const GuardianModuleView: React.FC = () => {
  const [activeSection, setActiveSection] = useState<GuardianSectionId>('overview');

  // Stage 1: zero-fabrication state (populated by Stage 2+ pairing & native sync)
  const devices: GuardianDeviceRecord[] = [];
  const familyMembers: GuardianFamilyMemberRecord[] = [];

  const registry = useMemo(
    () => buildGuardianCapabilityRegistry(detectPwaRuntimeSignals()),
    []
  );

  const activeMeta = useMemo(
    () => GUARDIAN_SECTIONS.find((s) => s.id === activeSection) || GUARDIAN_SECTIONS[0],
    [activeSection]
  );

  const renderSection = () => {
    switch (activeSection) {
      case 'overview':
        return (
          <GuardianOverview
            devices={devices}
            familyMembers={familyMembers}
            registry={registry}
            onSelectSection={setActiveSection}
          />
        );

      case 'devices':
        return (
          <GuardianEmptyState
            icon={Smartphone}
            title="No Devices Paired Yet"
            badgeText="Device Registry · Stage 1 UI"
            description="No Android, iOS, or Windows companion devices are registered to this account yet. Pairing tokens, QR registration, and session revocation will activate in Stage 2."
            guidance={[
              'Devices are identified by cryptographic device IDs, never by device name alone.',
              'Every paired device displays transparent sync status and can be unlinked at any time.',
              'Supported targets: Android Companion, iOS Companion, and Windows Companion.',
            ]}
          />
        );

      case 'family':
        return (
          <GuardianEmptyState
            icon={Users}
            title="Family Circle Is Empty"
            badgeText="Consent-Based Roles"
            description="Create a family group or manage personal devices with explicit pairing and consent. No user can view another person's device simply by knowing their email or device ID."
            guidance={[
              'Supports Parent/Guardian, Child/Member, and Personal device roles.',
              'Financial data in FocusFlow Finance always remains strictly isolated from family members.',
              'Backend invite acceptance and role authorization will be wired in Stage 2.',
            ]}
          />
        );

      case 'screen_time':
        return (
          <GuardianEmptyState
            icon={Clock}
            title="No Screen Time Data Available"
            badgeText="Native Companion Required"
            description="Screen-time totals and charts require an authorized native companion (Android UsageStatsManager, iOS DeviceActivity, or Windows companion). The PWA never invents placeholder statistics."
            guidance={[
              'Android: requires Usage Access onboarding.',
              'iOS: requires FamilyControls & DeviceActivity entitlements.',
              'Windows: distinguishes measured foreground usage from estimated usage.',
            ]}
          />
        );

      case 'app_insights':
        return (
          <GuardianEmptyState
            icon={Activity}
            title="No App Insights Collected"
            badgeText="Unsupported in Browser"
            description="Web browsers cannot inspect other installed native applications. Connect a paired native companion app to view per-app usage rankings and category breakdowns."
          />
        );

      case 'app_control':
        return (
          <GuardianEmptyState
            icon={AppWindow}
            title="No App Restriction Policies Active"
            badgeText="Platform-Authorized Policies"
            description="App limits, bedtime schedules, and temporary exceptions are enforced only through supported OS APIs on paired native companions, distinguishing saved vs enforced status."
          />
        );

      case 'web_protection':
        return (
          <GuardianEmptyState
            icon={Globe}
            title="No Website Protection Policies Configured"
            badgeText="Allowlist & Blocklist Policies"
            description="Website allowlists, blocklists, and supported category filters sync to paired native companions once Stage 4 policy synchronization is enabled."
          />
        );

      case 'location':
        return (
          <GuardianEmptyState
            icon={MapPin}
            title="Location Sharing Is Off"
            badgeText={
              registry.pwa.capabilities.find((c) => c.id === 'pwa_location')?.status === 'supported'
                ? 'Browser Permission Granted'
                : 'Permission Required'
            }
            description="Location sharing is strictly opt-in and never runs covertly. Stale coordinates are never shown as live location."
            guidance={[
              'Requires explicit user permission before collecting any location.',
              'Paired native devices will also report battery level and permission status.',
            ]}
          />
        );

      case 'safe_zones':
        return (
          <GuardianEmptyState
            icon={Compass}
            title="No Safe Zones Configured"
            badgeText="Native Geofencing"
            description="Opt-in geofence entry and exit alerts require a paired Android or iOS companion with explicit location authorization."
          />
        );

      case 'focus_mode':
        return (
          <GuardianEmptyState
            icon={Timer}
            title="Guardian Focus Mode Ready for Pairing"
            badgeText="Study OS & Tasks Integration"
            description="Focus Mode schedules will coordinate with your existing FocusFlow Study OS and Task Manager schedules across paired companion devices."
          />
        );

      case 'activity':
        return (
          <GuardianEmptyState
            icon={Activity}
            title="Activity Timeline Is Empty"
            badgeText="Transparent Audit Log"
            description="All device registrations, policy updates, permission changes, and pairing revocations will appear here chronologically once devices are connected."
          />
        );

      case 'alerts':
        return (
          <GuardianEmptyState
            icon={Bell}
            title="No Guardian Alerts"
            badgeText="Web Push Integrated"
            description="Device offline warnings, permission expiration notices, and safe-zone alerts will route through FocusFlow's existing notification & Web Push pipeline."
          />
        );

      case 'permissions':
        return (
          <ThemeCard className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5" style={{ color: 'var(--ff-accent-text)' }} />
              <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--ff-text-primary)' }}>
                Permissions, Consent &amp; Privacy Commitments
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {[
                'No hidden camera, microphone, or covert screen recording.',
                'No password, keystroke, or private message collection.',
                'Explicit QR/token pairing and single-click session revocation.',
                'Strict separation: Finance data is never exposed to family members.',
                'User-controlled data retention limits and complete data deletion.',
                'Transparent monitoring indicators on all companion platforms.',
              ].map((rule) => (
                <div
                  key={rule}
                  className="p-3 rounded-xl border flex items-start gap-2"
                  style={{
                    background: 'var(--ff-surface-subtle)',
                    borderColor: 'var(--ff-border-color)',
                    color: 'var(--ff-text-secondary)',
                  }}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                  <span>{rule}</span>
                </div>
              ))}
            </div>
          </ThemeCard>
        );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold" style={{ color: 'var(--ff-text-primary)' }}>
              {activeMeta.label}
            </h1>
            <ThemeBadge tone="accent">Guardian</ThemeBadge>
          </div>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ff-text-secondary)' }}>
            {activeMeta.description}
          </p>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-5 items-start">
        <GuardianNavigation
          activeSection={activeSection}
          onSelectSection={setActiveSection}
        />
        <div className="flex-1 min-w-0 w-full">{renderSection()}</div>
      </div>
    </div>
  );
};

export default GuardianModuleView;

