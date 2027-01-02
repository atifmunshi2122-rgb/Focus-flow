import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Monitor, RotateCcw, Save, Smartphone, Tablet } from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import { useApp } from '../../context/AppContext.tsx';
import {
  DASHBOARD_DEFAULT_ORDER,
  DASHBOARD_LAYOUT_PRESETS,
  DASHBOARD_WIDGET_LABELS,
  normalizeDashboardLayout,
  resolveDashboardLayoutForViewport,
  setDashboardLayoutForViewport,
} from '../../lib/dashboardIntelligence.ts';
import type {
  DashboardLayoutConfig,
  DashboardLayoutPreset,
  DashboardWidgetId,
  DashboardWidgetSize,
} from '../../types/index.ts';
import type { ViewportTier } from '../../hooks/useViewportTier.ts';

const TIER_META: Array<{ id: ViewportTier; label: string; breakpoint: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'desktop', label: 'Desktop', breakpoint: '≥ 1024px', icon: Monitor },
  { id: 'tablet', label: 'Tablet', breakpoint: '768–1023px', icon: Tablet },
  { id: 'mobile', label: 'Mobile', breakpoint: '< 768px', icon: Smartphone },
];

export const PersonalizationStudioPanel: React.FC<{
  onOpenThemeStudio?: () => void;
}> = ({ onOpenThemeStudio }) => {
  const { settings, updateSettings, showToast } = useApp();
  const [activeTier, setActiveTier] = useState<ViewportTier>('desktop');
  const [draftMap, setDraftMap] = useState<{
    desktop?: DashboardLayoutConfig;
    tablet?: DashboardLayoutConfig;
    mobile?: DashboardLayoutConfig;
  }>(() => ({
    desktop: settings?.dashboardLayoutsByViewport?.desktop,
    tablet: settings?.dashboardLayoutsByViewport?.tablet,
    mobile: settings?.dashboardLayoutsByViewport?.mobile,
  }));
  const [draftThemeMode, setDraftThemeMode] = useState<'light' | 'dark' | 'system'>(
    settings?.theme || 'dark'
  );
  const [draftAccent, setDraftAccent] = useState(
    settings?.themeConfig?.accentColor || '#22d3ee'
  );
  const [draftDensity, setDraftDensity] = useState<'compact' | 'comfortable' | 'spacious'>(
    settings?.themeConfig?.density || 'comfortable'
  );
  const [draftEffects, setDraftEffects] = useState({
    grainEnabled: settings?.visualEffectsPrefs?.grainEnabled ?? true,
    ambientGlowEnabled: settings?.visualEffectsPrefs?.ambientGlowEnabled ?? true,
    glassBlurEnabled: settings?.visualEffectsPrefs?.glassBlurEnabled ?? true,
    holographicBorders: settings?.visualEffectsPrefs?.holographicBorders ?? true,
  });
  const [draftLandingTab, setDraftLandingTab] = useState(
    settings?.navigationPrefs?.defaultLandingTab || 'dashboard'
  );
  const [saving, setSaving] = useState(false);

  const currentLayout: DashboardLayoutConfig = useMemo(
    () =>
      resolveDashboardLayoutForViewport({
        tier: activeTier,
        layoutsByViewport: draftMap,
        legacyLayout: settings?.dashboardLayout ?? null,
      }),
    [activeTier, draftMap, settings?.dashboardLayout]
  );

  const updateTierLayout = (next: DashboardLayoutConfig) => {
    setDraftMap((prev) =>
      setDashboardLayoutForViewport({
        tier: activeTier,
        nextLayout: next,
        currentMap: prev,
      })
    );
  };

  const applyPreset = (preset: DashboardLayoutPreset) => {
    const presetCfg = DASHBOARD_LAYOUT_PRESETS[preset];
    updateTierLayout(
      normalizeDashboardLayout({
        ...presetCfg.config,
        preset,
      })
    );
  };

  const toggleWidget = (id: DashboardWidgetId) => {
    const hidden = new Set(currentLayout.hiddenWidgets);
    if (hidden.has(id)) hidden.delete(id);
    else hidden.add(id);
    updateTierLayout({ ...currentLayout, hiddenWidgets: Array.from(hidden) });
  };

  const moveWidget = (index: number, delta: -1 | 1) => {
    const nextOrder = [...currentLayout.widgetOrder];
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= nextOrder.length) return;
    [nextOrder[index], nextOrder[targetIdx]] = [nextOrder[targetIdx], nextOrder[index]];
    updateTierLayout({ ...currentLayout, widgetOrder: nextOrder });
  };

  const setWidgetSize = (id: DashboardWidgetId, size: DashboardWidgetSize) => {
    updateTierLayout({
      ...currentLayout,
      widgetSizes: { ...currentLayout.widgetSizes, [id]: size },
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateSettings({
        theme: draftThemeMode,
        themeConfig: {
          ...(settings?.themeConfig || ({} as any)),
          colorMode: draftThemeMode,
          accentColor: draftAccent,
          density: draftDensity,
        },
        dashboardLayoutsByViewport: draftMap,
        ...(activeTier === 'desktop' ? { dashboardLayout: currentLayout } : {}),
        visualEffectsPrefs: draftEffects,
        navigationPrefs: {
          ...(settings?.navigationPrefs || {}),
          defaultLandingTab: draftLandingTab,
        },
      });
      showToast('Personalization & device layouts saved', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save personalization', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetTier = () => {
    updateTierLayout(
      normalizeDashboardLayout({
        preset: activeTier === 'mobile' ? 'focus_first' : 'executive',
        widgetOrder: [...DASHBOARD_DEFAULT_ORDER],
        hiddenWidgets: activeTier === 'mobile' ? ['gamification', 'recent_transactions'] : [],
        widgetSizes: {},
      })
    );
    showToast(`Reset ${activeTier} layout draft to default`, 'info');
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[var(--ff-text-primary)]">Personalization Studio</h3>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Customize appearance, density, visual effects, navigation, and independent layouts for Desktop, Tablet, and Mobile.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onOpenThemeStudio && (
              <ThemeButton size="sm" variant="secondary" onClick={onOpenThemeStudio}>
                Full Theme Studio
              </ThemeButton>
            )}
            <ThemeButton size="sm" variant="primary" onClick={() => void handleSave()} disabled={saving}>
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </ThemeButton>
          </div>
        </div>

        {/* Appearance, Accent, Density */}
        <div className="grid sm:grid-cols-3 gap-3 text-xs pt-1">
          <label className="space-y-1 block">
            <span className="text-[var(--ff-text-muted)] font-medium">Theme Mode</span>
            <select
              value={draftThemeMode}
              onChange={(e) => setDraftThemeMode(e.target.value as 'light' | 'dark' | 'system')}
              className="w-full rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] px-2.5 py-2"
            >
              <option value="light">Light Theme</option>
              <option value="dark">Dark Theme</option>
              <option value="system">System Theme</option>
            </select>
          </label>
          <label className="space-y-1 block">
            <span className="text-[var(--ff-text-muted)] font-medium">Interface Density</span>
            <select
              value={draftDensity}
              onChange={(e) => setDraftDensity(e.target.value as 'compact' | 'comfortable' | 'spacious')}
              className="w-full rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] px-2.5 py-2"
            >
              <option value="compact">Compact Layout</option>
              <option value="comfortable">Standard / Comfortable</option>
              <option value="spacious">Spacious Layout</option>
            </select>
          </label>
          <label className="space-y-1 block">
            <span className="text-[var(--ff-text-muted)] font-medium">Custom Accent Color</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={draftAccent}
                onChange={(e) => setDraftAccent(e.target.value)}
                className="h-9 w-12 rounded border border-[var(--ff-border-color)] bg-transparent cursor-pointer"
              />
              <span className="font-mono text-[11px] text-[var(--ff-text-secondary)]">{draftAccent}</span>
            </div>
          </label>
        </div>

        {/* Visual Effects & Default Landing Tab */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          {(
            [
              ['grainEnabled', 'Film Grain Overlay'],
              ['ambientGlowEnabled', 'Ambient Glow'],
              ['glassBlurEnabled', 'Glass Blur Effects'],
              ['holographicBorders', 'Holographic Borders'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center gap-2 p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={draftEffects[key]}
                onChange={(e) =>
                  setDraftEffects((prev) => ({ ...prev, [key]: e.target.checked }))
                }
              />
              <span>{label}</span>
            </label>
          ))}
        </div>

        <label className="block text-xs space-y-1 max-w-xs">
          <span className="text-[var(--ff-text-muted)] font-medium">Default Landing Screen</span>
          <select
            value={draftLandingTab}
            onChange={(e) => setDraftLandingTab(e.target.value)}
            className="w-full rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] px-2.5 py-2"
          >
            <option value="dashboard">Dashboard</option>
            <option value="planner">Smart Planner</option>
            <option value="focus">Focus Timer</option>
            <option value="study">Study OS</option>
            <option value="finance">Finance Overview</option>
          </select>
        </label>
      </ThemeCard>

      {/* Decision 19: Separate Layouts for Desktop, Tablet, and Mobile */}
      <ThemeCard className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Device layout selector">
            {TIER_META.map((t) => {
              const Icon = t.icon;
              const active = activeTier === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTier(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    active
                      ? 'border-[var(--ff-accent)] bg-[var(--ff-accent)]/15 text-[var(--ff-text-primary)]'
                      : 'border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] text-[var(--ff-text-secondary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                  <span className="text-[10px] opacity-70">{t.breakpoint}</span>
                </button>
              );
            })}
          </div>
          <ThemeButton size="sm" variant="secondary" onClick={handleResetTier}>
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset {activeTier}</span>
          </ThemeButton>
        </div>

        <p className="text-[11px] text-[var(--ff-text-muted)]">
          Changes here apply <strong>only to {activeTier}</strong>. Editing Desktop never overwrites Tablet or Mobile.
        </p>

        {/* Presets */}
        <div className="flex flex-wrap gap-2">
          {(['executive', 'focus_first', 'finance_pulse', 'minimal'] as DashboardLayoutPreset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => applyPreset(p)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                currentLayout.preset === p
                  ? 'border-[var(--ff-accent)] text-[var(--ff-accent)] bg-[var(--ff-accent)]/10'
                  : 'border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
              }`}
            >
              {p.replace('_', ' ')}
            </button>
          ))}
        </div>

        {/* Independent Widget Order, Visibility & Size */}
        <div className="space-y-1.5 text-xs">
          {currentLayout.widgetOrder.map((wId, idx) => {
            const isHidden = currentLayout.hiddenWidgets.includes(wId);
            const size = currentLayout.widgetSizes[wId] || 'standard';
            return (
              <div
                key={wId}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)]"
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleWidget(wId)}
                    className="p-1 rounded hover:bg-white/10"
                    aria-label={isHidden ? `Show ${DASHBOARD_WIDGET_LABELS[wId]}` : `Hide ${DASHBOARD_WIDGET_LABELS[wId]}`}
                  >
                    {isHidden ? <EyeOff className="w-3.5 h-3.5 text-[var(--ff-text-muted)]" /> : <Eye className="w-3.5 h-3.5 text-emerald-400" />}
                  </button>
                  <span className={`font-medium ${isHidden ? 'line-through text-[var(--ff-text-muted)]' : 'text-[var(--ff-text-primary)]'}`}>
                    {DASHBOARD_WIDGET_LABELS[wId] || wId}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={size}
                    onChange={(e) => setWidgetSize(wId, e.target.value as DashboardWidgetSize)}
                    className="rounded border border-[var(--ff-border-color)] bg-[var(--ff-surface)] px-1.5 py-1 text-[11px]"
                    aria-label={`Size for ${DASHBOARD_WIDGET_LABELS[wId]}`}
                  >
                    <option value="compact">Compact</option>
                    <option value="standard">Standard</option>
                    <option value="wide">Wide</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => moveWidget(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 rounded hover:bg-white/10 disabled:opacity-30"
                    aria-label={`Move ${DASHBOARD_WIDGET_LABELS[wId]} up`}
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveWidget(idx, 1)}
                    disabled={idx === currentLayout.widgetOrder.length - 1}
                    className="p-1 rounded hover:bg-white/10 disabled:opacity-30"
                    aria-label={`Move ${DASHBOARD_WIDGET_LABELS[wId]} down`}
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Preview */}
        <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-elevated)] space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[var(--ff-text-primary)]">Live {activeTier} Layout Preview</span>
            <ThemeBadge tone="accent">{draftThemeMode} · {draftDensity}</ThemeBadge>
          </div>
          <div
            className={`grid gap-1.5 mx-auto transition-all ${
              activeTier === 'mobile'
                ? 'grid-cols-1 max-w-[260px]'
                : activeTier === 'tablet'
                  ? 'grid-cols-2 max-w-[460px]'
                  : 'grid-cols-4 w-full'
            }`}
          >
            {currentLayout.widgetOrder
              .filter((id) => !currentLayout.hiddenWidgets.includes(id))
              .map((id) => {
                const sz = currentLayout.widgetSizes[id] || 'standard';
                const colClass =
                  activeTier === 'mobile'
                    ? 'col-span-1'
                    : activeTier === 'tablet'
                      ? sz === 'wide'
                        ? 'col-span-2'
                        : 'col-span-1'
                      : sz === 'wide'
                        ? 'col-span-4'
                        : sz === 'standard'
                          ? 'col-span-2'
                          : 'col-span-1';
                return (
                  <div
                    key={id}
                    className={`${colClass} p-2 rounded-lg text-[10px] font-medium border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] truncate`}
                    style={{ borderColor: `${draftAccent}44` }}
                  >
                    {DASHBOARD_WIDGET_LABELS[id] || id}
                  </div>
                );
              })}
          </div>
        </div>
      </ThemeCard>
    </div>
  );
};
