import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AppWindow,
  Bell,
  Clock,
  Compass,
  Globe,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  guardianApi,
  type GuardianFamilyUsageResponse,
  type GuardianWorkspaceResponse,
} from '../../lib/guardianApi.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  buildGuardianCapabilityRegistry,
  detectPwaRuntimeSignals,
  GUARDIAN_SECTIONS,
} from './capabilityRegistry.ts';
import { GuardianAppInsightsView } from './GuardianAppInsightsView.tsx';
import { GuardianDevicesView } from './GuardianDevicesView.tsx';
import { GuardianEmptyState } from './GuardianEmptyState.tsx';
import { GuardianFamilyView } from './GuardianFamilyView.tsx';
import { GuardianLiveView } from './GuardianLiveView.tsx';
import { GuardianNavigation } from './GuardianNavigation.tsx';
import { GuardianOverview } from './GuardianOverview.tsx';
import { GuardianScreenTimeView } from './GuardianScreenTimeView.tsx';
import type {
  GuardianDeviceRecord,
  GuardianFamilyMemberRecord,
  GuardianSectionId,
} from './types.ts';

export const GuardianModuleView: React.FC = () => {
  const { firebaseUser } = useApp();
  const isSignedIn = Boolean(firebaseUser?.uid);
  const currentUid = firebaseUser?.uid || '';

  const [activeSection, setActiveSection] = useState<GuardianSectionId>('overview');
  const [workspace, setWorkspace] = useState<GuardianWorkspaceResponse>({
    families: [],
    incomingInvitations: [],
  });
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedFamilyId, setSelectedFamilyId] = useState<string>('');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [usageData, setUsageData] = useState<GuardianFamilyUsageResponse | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!isSignedIn) {
      setWorkspace({ families: [], incomingInvitations: [] });
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const data = await guardianApi.getWorkspace();
      setWorkspace(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load Guardian workspace.');
    } finally {
      setLoading(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const activeFamilyId = selectedFamilyId || workspace.families[0]?.family.id || '';

  const loadUsage = useCallback(async () => {
    if (!isSignedIn || !activeFamilyId) {
      setUsageData(null);
      return;
    }
    setUsageLoading(true);
    setUsageError(null);
    try {
      const data = await guardianApi.getFamilyUsage(activeFamilyId, {
        deviceId: selectedDeviceId || undefined,
        days: 7,
      });
      setUsageData(data);
    } catch (err) {
      setUsageError(err instanceof Error ? err.message : 'Unable to load usage insights.');
    } finally {
      setUsageLoading(false);
    }
  }, [isSignedIn, activeFamilyId, selectedDeviceId]);

  useEffect(() => {
    if (activeSection === 'screen_time' || activeSection === 'app_insights') {
      void loadUsage();
    }
  }, [activeSection, loadUsage]);

  const registry = useMemo(
    () => buildGuardianCapabilityRegistry(detectPwaRuntimeSignals()),
    []
  );

  const devices: GuardianDeviceRecord[] = useMemo(
    () =>
      workspace.families.flatMap((f) =>
        f.devices.map((d) => ({
          id: d.id,
          nickname: d.nickname,
          platform: d.platform,
          osVersion: d.osVersion,
          online: d.status === 'connected',
          lastSyncAt: d.lastSeenAt,
        }))
      ),
    [workspace.families]
  );

  const familyMembers: GuardianFamilyMemberRecord[] = useMemo(
    () =>
      workspace.families.flatMap((f) =>
        f.members.map((m) => ({
          id: m.id,
          displayName: m.displayName,
          role: m.role === 'owner' || m.role === 'guardian' ? 'parent' : 'child',
          linkedDevicesCount: f.devices.filter((d) => d.ownerUid === m.userId && d.status !== 'revoked').length,
          verifiedAt: m.joinedAt,
        }))
      ),
    [workspace.families]
  );

  const auditEvents = useMemo(
    () => workspace.families.flatMap((f) => f.auditEvents).slice(0, 30),
    [workspace.families]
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
          <GuardianDevicesView
            isSignedIn={isSignedIn}
            families={workspace.families}
            onRefresh={loadWorkspace}
          />
        );

      case 'family':
        return (
          <GuardianFamilyView
            isSignedIn={isSignedIn}
            currentUid={currentUid}
            families={workspace.families}
            incomingInvitations={workspace.incomingInvitations}
            onRefresh={loadWorkspace}
          />
        );

      case 'screen_time':
        return (
          <GuardianScreenTimeView
            families={workspace.families}
            selectedFamilyId={activeFamilyId}
            onSelectFamilyId={(id) => {
              setSelectedFamilyId(id);
              setSelectedDeviceId('');
            }}
            selectedDeviceId={selectedDeviceId}
            onSelectDeviceId={setSelectedDeviceId}
            usage={usageData}
            loading={usageLoading}
            error={usageError}
            onRefresh={() => void loadUsage()}
          />
        );

      case 'app_insights':
        return (
          <GuardianAppInsightsView
            families={workspace.families}
            usage={usageData}
            loading={usageLoading}
            onRefresh={() => void loadUsage()}
          />
        );

      case 'live_view':
        return <GuardianLiveView families={workspace.families} />;

      case 'app_control':
        return (
          <GuardianEmptyState
            icon={AppWindow}
            title="No App Restriction Policies Active"
            badgeText="Stage 4 Foundation (Policy Engine Pending)"
            description="App limits, bedtime schedules, and enforcement rules are not active yet. Once Stage 4 Policy Engine is implemented, policies created here will sync to paired Android companions and report whether each rule is synced, enforced, or unsupported by the device OS."
          />
        );

      case 'web_protection':
        return (
          <GuardianEmptyState
            icon={Globe}
            title="No Website Protection Policies Configured"
            badgeText="Stage 4 Policy Engine"
            description="Website allowlists, blocklists, and supported category filters sync to paired native companions once Stage 4 policy synchronization is enabled."
          />
        );

      case 'location':
        return (
          <GuardianEmptyState
            icon={MapPin}
            title="Location Sharing Is Off"
            badgeText="Stage 5 · Opt-In Only"
            description="Location sharing is strictly opt-in and never runs covertly. Stale coordinates are never shown as live location."
          />
        );

      case 'safe_zones':
        return (
          <GuardianEmptyState
            icon={Compass}
            title="No Safe Zones Configured"
            badgeText="Stage 5 · Native Geofencing"
            description="Opt-in geofence entry and exit alerts require a paired Android or iOS companion with explicit location authorization."
          />
        );

      case 'focus_mode':
        return (
          <GuardianEmptyState
            icon={Timer}
            title="Guardian Focus Mode Ready for Pairing"
            badgeText="Stage 4 · Study OS Integration"
            description="Focus Mode schedules will coordinate with your existing FocusFlow Study OS and Task Manager schedules across paired companion devices."
          />
        );

      case 'activity':
        return auditEvents.length === 0 ? (
          <GuardianEmptyState
            icon={Activity}
            title="Activity Timeline Is Empty"
            badgeText="Transparent Audit Log"
            description="All family creations, invitations, device registrations, and revocations appear here chronologically."
          />
        ) : (
          <ThemeCard className="p-5 space-y-3">
            <h3 className="text-sm font-bold" style={{ color: 'var(--ff-text-primary)' }}>
              Guardian Audit Timeline ({auditEvents.length})
            </h3>
            <div className="space-y-2">
              {auditEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl border text-xs flex items-center justify-between gap-3"
                  style={{ background: 'var(--ff-surface-subtle)', borderColor: 'var(--ff-border-color)' }}
                >
                  <div>
                    <div className="font-semibold" style={{ color: 'var(--ff-text-primary)' }}>
                      {ev.summary}
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--ff-text-muted)' }}>
                      {ev.action} · {new Date(ev.createdAt).toLocaleString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </ThemeCard>
        );

      case 'alerts':
        return (
          <GuardianEmptyState
            icon={Bell}
            title={
              workspace.incomingInvitations.length > 0
                ? `${workspace.incomingInvitations.length} Pending Family Invitation(s)`
                : 'No Guardian Alerts'
            }
            badgeText="Web Push Integrated"
            description={
              workspace.incomingInvitations.length > 0
                ? 'Open Family Circle to accept or decline your pending invitation.'
                : 'Device offline warnings, permission expiration notices, and safe-zone alerts will route through FocusFlow Web Push.'
            }
            actionLabel={workspace.incomingInvitations.length > 0 ? 'View Invitations' : undefined}
            onAction={
              workspace.incomingInvitations.length > 0
                ? () => setActiveSection('family')
                : undefined
            }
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
            <ThemeBadge tone="accent">Guardian · Stage 2</ThemeBadge>
          </div>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ff-text-secondary)' }}>
            {activeMeta.description}
          </p>
        </div>
        {isSignedIn && (
          <ThemeButton variant="secondary" size="sm" disabled={loading} onClick={() => void loadWorkspace()}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </ThemeButton>
        )}
      </div>

      {loadError && (
        <div className="px-4 py-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300">
          {loadError}
        </div>
      )}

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
