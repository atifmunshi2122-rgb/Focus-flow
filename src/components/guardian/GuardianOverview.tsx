import React from 'react';
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  Lock,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import { GuardianCapabilities } from './GuardianCapabilities.tsx';
import { GUARDIAN_SECTIONS } from './capabilityRegistry.ts';
import type {
  GuardianDeviceRecord,
  GuardianFamilyMemberRecord,
  GuardianPlatform,
  GuardianSectionId,
  PlatformCapabilityProfile,
} from './types.ts';

interface GuardianOverviewProps {
  devices: GuardianDeviceRecord[];
  familyMembers: GuardianFamilyMemberRecord[];
  registry: Record<GuardianPlatform, PlatformCapabilityProfile>;
  onSelectSection: (section: GuardianSectionId) => void;
}

export const GuardianOverview: React.FC<GuardianOverviewProps> = ({
  devices,
  familyMembers,
  registry,
  onSelectSection,
}) => {
  const onlineDevicesCount = devices.filter((d) => d.online).length;
  const pwaSupportedCount = registry.pwa.capabilities.filter((c) => c.status === 'supported').length;

  return (
    <div className="space-y-6">
      {/* Introduction Banner */}
      <ThemeCard className="p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <ThemeBadge tone="accent">Stage 1 · PWA Foundation</ThemeBadge>
              <ThemeBadge tone="success">Consent-First &amp; Privacy-Safe</ThemeBadge>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold" style={{ color: 'var(--ff-text-primary)' }}>
              FocusFlow Guardian
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--ff-text-secondary)' }}>
              Privacy-first personal device management and family safety command center. Built inside FocusFlow with explicit device pairing, transparent permissions, and zero hidden surveillance.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <ThemeButton variant="primary" size="sm" onClick={() => onSelectSection('devices')}>
              Pair a Device
            </ThemeButton>
            <ThemeButton variant="secondary" size="sm" onClick={() => onSelectSection('permissions')}>
              Privacy Controls
            </ThemeButton>
          </div>
        </div>
      </ThemeCard>

      {/* Honest Zero-Fabrication Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <ThemeCard className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--ff-text-muted)' }}>
            <span>Paired Devices</span>
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="text-2xl font-bold font-mono" style={{ color: 'var(--ff-text-primary)' }}>
            {devices.length}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--ff-text-secondary)' }}>
            {devices.length === 0
              ? 'No companion devices paired yet'
              : `${onlineDevicesCount} online`}
          </div>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--ff-text-muted)' }}>
            <span>Family Circle</span>
            <Users className="w-4 h-4" />
          </div>
          <div className="text-2xl font-bold font-mono" style={{ color: 'var(--ff-text-primary)' }}>
            {familyMembers.length}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--ff-text-secondary)' }}>
            {familyMembers.length === 0
              ? 'No family members linked yet'
              : `${familyMembers.length} verified member${familyMembers.length === 1 ? '' : 's'}`}
          </div>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--ff-text-muted)' }}>
            <span>PWA Capabilities Ready</span>
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="text-2xl font-bold font-mono" style={{ color: 'var(--ff-accent-text)' }}>
            {pwaSupportedCount} / {registry.pwa.capabilities.length}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--ff-text-secondary)' }}>
            Web dashboard ready; native controls require companions
          </div>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--ff-text-muted)' }}>
            <span>Browser Alerts</span>
            <Bell className="w-4 h-4" />
          </div>
          <div className="text-sm font-bold pt-1" style={{ color: 'var(--ff-text-primary)' }}>
            {registry.pwa.capabilities.find((c) => c.id === 'pwa_web_push')?.status === 'supported'
              ? 'Push Ready'
              : 'Permission Required'}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--ff-text-secondary)' }}>
            Reuses existing FocusFlow Web Push
          </div>
        </ThemeCard>
      </div>

      {/* Setup Guidance + Privacy Guarantees */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="p-5 space-y-3">
          <h3 className="text-sm font-bold" style={{ color: 'var(--ff-text-primary)' }}>
            Setup Guidance (Stage 1 → Native Stages)
          </h3>
          <ol className="space-y-2 text-xs" style={{ color: 'var(--ff-text-secondary)' }}>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>
                <strong>Stage 1 (Active):</strong> Guardian PWA workspace, capability registry, and privacy controls are live without altering Finance, Study OS, or PWA offline caching.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--ff-accent-text)' }} />
              <span>
                <strong>Stage 2 (Next):</strong> Backend pairing tokens, Family Circle invites, and strict Firestore tenant rules.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Smartphone className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--ff-text-muted)' }} />
              <span>
                <strong>Stages 3, 6 &amp; 7:</strong> Native Android (Kotlin), iOS (Swift FamilyControls), and Windows companions for OS-supported screen time and policy enforcement.
              </span>
            </li>
          </ol>
        </ThemeCard>

        <ThemeCard className="p-5 space-y-3">
          <h3 className="text-sm font-bold" style={{ color: 'var(--ff-text-primary)' }}>
            Quick Navigation
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {GUARDIAN_SECTIONS.filter((s) => s.id !== 'overview').map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => onSelectSection(sec.id)}
                className="flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium cursor-pointer transition-colors"
                style={{
                  background: 'var(--ff-surface-subtle)',
                  borderColor: 'var(--ff-border-color)',
                  color: 'var(--ff-text-primary)',
                }}
              >
                <span className="truncate">{sec.shortLabel}</span>
                <ArrowRight className="w-3 h-3 shrink-0 opacity-60" />
              </button>
            ))}
          </div>
        </ThemeCard>
      </div>

      {/* Capability Registry */}
      <GuardianCapabilities registry={registry} />
    </div>
  );
};

