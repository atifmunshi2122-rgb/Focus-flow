import React from 'react';
import {
  Activity,
  AppWindow,
  Bell,
  Clock,
  Compass,
  Globe,
  LayoutDashboard,
  Lock,
  MapPin,
  Shield,
  Smartphone,
  Timer,
  Users,
  Video,
} from 'lucide-react';
import { GUARDIAN_SECTIONS } from './capabilityRegistry.ts';
import type { GuardianSectionId } from './types.ts';

interface GuardianNavigationProps {
  activeSection: GuardianSectionId;
  onSelectSection: (section: GuardianSectionId) => void;
}

const SECTION_ICON: Record<GuardianSectionId, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  devices: Smartphone,
  family: Users,
  screen_time: Clock,
  app_insights: Activity,
  live_view: Video,
  app_control: AppWindow,
  web_protection: Globe,
  location: MapPin,
  safe_zones: Compass,
  focus_mode: Timer,
  activity: Activity,
  alerts: Bell,
  permissions: Lock,
};

export const GuardianNavigation: React.FC<GuardianNavigationProps> = ({
  activeSection,
  onSelectSection,
}) => {
  return (
    <nav aria-label="Guardian Sections" className="w-full lg:w-64 shrink-0">
      {/* Mobile & Tablet horizontal pill bar */}
      <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto no-scrollbar pb-2">
        {GUARDIAN_SECTIONS.map((sec) => {
          const Icon = SECTION_ICON[sec.id] || Shield;
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => onSelectSection(sec.id)}
              aria-current={active ? 'page' : undefined}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              style={{
                background: active ? 'var(--ff-accent-soft)' : 'var(--ff-surface-subtle)',
                borderColor: active ? 'var(--ff-accent-border)' : 'var(--ff-border-color)',
                color: active ? 'var(--ff-accent-text)' : 'var(--ff-text-secondary)',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{sec.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Desktop vertical section rail */}
      <div
        className="hidden lg:flex flex-col gap-1 p-2.5 rounded-2xl border"
        style={{
          background: 'var(--ff-surface)',
          borderColor: 'var(--ff-border-color)',
        }}
      >
        <div
          className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider"
          style={{ color: 'var(--ff-text-muted)' }}
        >
          Guardian Modules (13)
        </div>
        {GUARDIAN_SECTIONS.map((sec) => {
          const Icon = SECTION_ICON[sec.id] || Shield;
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => onSelectSection(sec.id)}
              aria-current={active ? 'page' : undefined}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold border text-left cursor-pointer transition-colors"
              style={{
                background: active ? 'var(--ff-accent-soft)' : 'transparent',
                borderColor: active ? 'var(--ff-accent-border)' : 'transparent',
                color: active ? 'var(--ff-accent-text)' : 'var(--ff-text-secondary)',
              }}
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{sec.label}</span>
              </span>
              {sec.requiresNativeCompanion && (
                <span
                  className="text-[9px] px-1.5 py-0.5 rounded font-bold uppercase shrink-0"
                  style={{
                    background: 'var(--ff-surface-subtle)',
                    color: 'var(--ff-text-muted)',
                  }}
                >
                  Native
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};

