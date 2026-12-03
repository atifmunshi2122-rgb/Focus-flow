import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Briefcase,
  ChevronDown,
  ChevronUp,
  Chrome,
  Clock,
  Cloud,
  Coffee,
  Download,
  FileText,
  Flame,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  clearTodayWellbeingEvents,
  computeDailyWellbeingSummary,
  computeHourlyActivity24h,
  computeMultiRangeWellbeing,
  formatWellbeingDuration,
  loadBlockerConfig,
  loadCustomSiteRules,
  loadExtensionSnapshot,
  loadWellbeingEvents,
  normalizeWellbeingDomain,
  openPrintableWellbeingPdfReport,
  removeCustomSiteRule,
  saveBlockerConfig,
  shiftWellbeingDateStr,
  upsertCustomSiteRule,
  type CanonicalCategory,
  type ExtensionSyncSnapshot,
} from '../../lib/digitalWellbeingEngine.ts';
import {
  pushWellbeingConfigToCloud,
  pushWellbeingDayToCloud,
  resetWellbeingDayInCloud,
} from '../../lib/wellbeingCloudSync.ts';
import { createBridgeEnvelope, isAllowedWellbeingOrigin } from '../../lib/wellbeing/protocol.ts';
import { WellbeingPrivacyCenter } from './WellbeingPrivacyCenter.tsx';
import { useApp } from '../../context/AppContext.tsx';

interface DigitalWellbeingCardProps {
  uid: string | null;
  todayStr: string;
  focusMinutesToday: number;
}

export const DigitalWellbeingCard: React.FC<DigitalWellbeingCardProps> = ({
  uid,
  todayStr,
  focusMinutesToday,
}) => {
  const { showToast, confirmAction, isAuthenticated, user } = useApp();
  const [tick, setTick] = useState(0);
  const [showSetupGuide, setShowSetupGuide] = useState(false);
  const [activePanel, setActivePanel] = useState<'graphs' | 'blocker' | 'rules' | 'privacy'>('graphs');
  const [rangeMode, setRangeMode] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [selectedDateStr, setSelectedDateStr] = useState<string>(todayStr);
  const yesterdayStr = useMemo(() => shiftWellbeingDateStr(todayStr, -1), [todayStr]);

  useEffect(() => {
    setSelectedDateStr(todayStr);
  }, [todayStr]);

  // Custom rule form state
  const [ruleDomain, setRuleDomain] = useState('');
  const [ruleCategory, setRuleCategory] = useState<CanonicalCategory>('social');
  const [ruleLimitMin, setRuleLimitMin] = useState('15');

  // Blocklist & Allowlist input state
  const [blockDomainInput, setBlockDomainInput] = useState('');
  const [allowDomainInput, setAllowDomainInput] = useState('');

  useEffect(() => {
    const onUpdate = () => setTick((n) => n + 1);
    window.addEventListener('ff:wellbeing-updated', onUpdate);
    return () => window.removeEventListener('ff:wellbeing-updated', onUpdate);
  }, []);

  const events = useMemo(() => loadWellbeingEvents(uid), [uid, tick]);
  const customRules = useMemo(() => loadCustomSiteRules(uid), [uid, tick]);
  const blockerConfig = useMemo(() => loadBlockerConfig(uid), [uid, tick]);

  const snapshotsByDate = useMemo(() => {
    const map: Record<string, ExtensionSyncSnapshot | null> = {};
    for (let offset = -29; offset <= 0; offset++) {
      const dStr = shiftWellbeingDateStr(todayStr, offset);
      map[dStr] = loadExtensionSnapshot(uid, dStr);
    }
    return map;
  }, [uid, todayStr, tick]);

  const extensionSnapshot = useMemo(
    () => snapshotsByDate[selectedDateStr] ?? loadExtensionSnapshot(uid, selectedDateStr),
    [snapshotsByDate, uid, selectedDateStr]
  );

  const selectedFocusMinutes = selectedDateStr === todayStr ? focusMinutesToday : 0;

  const summary = useMemo(
    () =>
      computeDailyWellbeingSummary({
        events,
        extensionSnapshot,
        focusMinutesToday: selectedFocusMinutes,
        dateStr: selectedDateStr,
        customRules,
      }),
    [events, extensionSnapshot, selectedFocusMinutes, selectedDateStr, customRules]
  );

  const rangeInsights = useMemo(
    () =>
      computeMultiRangeWellbeing({
        events,
        snapshotsByDate,
        todayStr,
        rangeDays: rangeMode === 'monthly' ? 30 : 7,
      }),
    [events, snapshotsByDate, todayStr, rangeMode]
  );

  const hourly24 = useMemo(
    () => computeHourlyActivity24h({ events, extensionSnapshot, dateStr: selectedDateStr }),
    [events, extensionSnapshot, selectedDateStr]
  );

  const todayEvents = useMemo(
    () => events.filter((e) => e.dateStr === selectedDateStr).slice(0, 6),
    [events, selectedDateStr]
  );

  const pieData = useMemo(() => {
    const studyMin = Math.round(((selectedFocusMinutes * 60 + summary.studyAwaySeconds) / 60) * 10) / 10;
    const prodMin = Math.round((summary.productivitySeconds / 60) * 10) / 10;
    const wasteMin = Math.round((summary.wasteSeconds / 60) * 10) / 10;
    const otherMin = Math.round(((summary.breakSeconds + summary.neutralSeconds) / 60) * 10) / 10;
    return [
      { name: 'Study & Focus', value: studyMin, color: '#10b981' },
      { name: 'Productivity', value: prodMin, color: '#6366f1' },
      { name: 'Social / Ent.', value: wasteMin, color: '#f43f5e' },
      { name: 'Breaks / Other', value: otherMin, color: '#f59e0b' },
    ].filter((d) => d.value > 0);
  }, [focusMinutesToday, summary]);

  const wasteChartData = useMemo(
    () =>
      summary.wasteDomains.map((d) => ({
        fullDomain: d.domain,
        minutes: Math.max(0.1, Math.round((d.seconds / 60) * 10) / 10),
        seconds: d.seconds,
      })),
    [summary.wasteDomains]
  );

  const postSecure = (
    type: 'FF_WB_REQUEST_SNAPSHOT' | 'FF_WB_SYNC_RULES' | 'FF_WB_SYNC_BLOCKER' | 'FF_WB_CLEAR_LOCAL_HISTORY',
    payload: Record<string, unknown>
  ) => {
    if (typeof window === 'undefined' || !isAllowedWellbeingOrigin(window.location.origin)) return;
    window.postMessage(createBridgeEnvelope({ type, sender: 'focusflow_app', payload }), window.location.origin);
  };

  const handleRequestSync = () => {
    postSecure('FF_WB_REQUEST_SNAPSHOT', {});
    postSecure('FF_WB_SYNC_RULES', { rules: customRules });
    postSecure('FF_WB_SYNC_BLOCKER', { blockerConfig });
    void pushWellbeingConfigToCloud(uid);
    void pushWellbeingDayToCloud(uid, todayStr);
    setTick((n) => n + 1);
    showToast('Synced Digital Wellbeing 2.0 with Extension + Cloud', 'info');
  };

  const updateBlocker = (patch: Partial<typeof blockerConfig>, toastMsg: string) => {
    const next = saveBlockerConfig(uid, { ...blockerConfig, ...patch });
    postSecure('FF_WB_SYNC_BLOCKER', { blockerConfig: next });
    void pushWellbeingConfigToCloud(uid);
    showToast(toastMsg, 'success');
  };

  const handleAddBlockedDomain = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeWellbeingDomain(blockDomainInput);
    if (!clean) return;
    updateBlocker({ blockedDomains: [clean, ...blockerConfig.blockedDomains] }, `Blocked ${clean}`);
    setBlockDomainInput('');
  };

  const handleAddAllowDomain = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeWellbeingDomain(allowDomainInput);
    if (!clean) return;
    updateBlocker({ allowlistDomains: [clean, ...blockerConfig.allowlistDomains] }, `Allowlisted ${clean}`);
    setAllowDomainInput('');
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = ruleDomain.trim();
    if (!cleaned) return;
    const isDist = ruleCategory === 'social' || ruleCategory === 'entertainment';
    const limitNum = isDist ? Number(ruleLimitMin) : undefined;
    const next = upsertCustomSiteRule(uid, {
      domain: cleaned,
      category: ruleCategory,
      dailyLimitMinutes: limitNum && Number.isFinite(limitNum) && limitNum > 0 ? limitNum : undefined,
    });
    postSecure('FF_WB_SYNC_RULES', { rules: next });
    void pushWellbeingConfigToCloud(uid);
    setRuleDomain('');
    showToast(`Saved rule for ${cleaned}`, 'success');
  };

  const handleRemoveRule = (domain: string) => {
    const next = removeCustomSiteRule(uid, domain);
    postSecure('FF_WB_SYNC_RULES', { rules: next });
    void pushWellbeingConfigToCloud(uid);
    showToast(`Removed rule for ${domain}`, 'info');
  };

  const handleResetToday = async () => {
    const ok = await confirmAction({
      title: 'Reset Today’s Wellbeing Log?',
      message: 'Clear today’s tracked away-time events and synced domain stats?',
      confirmLabel: 'Reset Today',
      tone: 'danger',
    });
    if (!ok) return;
    clearTodayWellbeingEvents(uid, todayStr);
    postSecure('FF_WB_CLEAR_LOCAL_HISTORY', { dateStr: todayStr });
    void resetWellbeingDayInCloud(uid, todayStr);
    showToast('Today’s Digital Wellbeing stats reset across devices', 'info');
  };

  const integrityReady = summary.integrity.status === 'ready' && summary.integrity.scorePct !== null;
  const integrityTone = !integrityReady
    ? 'neutral'
    : summary.focusIntegrityPct >= 85
      ? 'success'
      : summary.focusIntegrityPct >= 65
        ? 'warning'
        : 'danger';

  return (
    <ThemeCard className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
              Digital Wellbeing 2.0 &amp; Focus Shield
            </h3>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Local-first · Strict Origin Bridge · Daily/Weekly/Monthly Analytics · Privacy Center
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <ThemeBadge tone={integrityTone}>
            {integrityReady ? `Integrity: ${summary.focusIntegrityPct}%` : 'Integrity: Insufficient Data (<5m)'}
          </ThemeBadge>
          {rangeInsights.focusStreakDays > 0 && (
            <ThemeBadge tone="success">
              <span className="inline-flex items-center gap-1">
                <Flame className="w-3 h-3" /> {rangeInsights.focusStreakDays}d Streak
              </span>
            </ThemeBadge>
          )}
          {isAuthenticated && (
            <ThemeBadge tone="accent">
              <span className="inline-flex items-center gap-1">
                <Cloud className="w-3 h-3" /> Cloud
              </span>
            </ThemeBadge>
          )}
          {summary.extensionConnected ? (
            <ThemeBadge tone="success">
              <span className="inline-flex items-center gap-1">
                <Chrome className="w-3 h-3" /> Ext v2.0
              </span>
            </ThemeBadge>
          ) : (
            <button
              type="button"
              onClick={() => setShowSetupGuide((s) => !s)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] transition-colors"
            >
              <Chrome className="w-3 h-3 text-indigo-400" />
              <span>Extension</span>
              {showSetupGuide ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          )}
        </div>
      </div>

      {/* Date History Selector (Today / Yesterday / Calendar) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-semibold text-[var(--ff-text-muted)] mr-1">Viewing:</span>
          <button
            type="button"
            onClick={() => setSelectedDateStr(todayStr)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
              selectedDateStr === todayStr
                ? 'bg-indigo-500 text-white'
                : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
            }`}
          >
            Today ({todayStr})
          </button>
          <button
            type="button"
            onClick={() => setSelectedDateStr(yesterdayStr)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
              selectedDateStr === yesterdayStr
                ? 'bg-indigo-500 text-white'
                : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
            }`}
          >
            Yesterday ({yesterdayStr})
          </button>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={selectedDateStr}
            max={todayStr}
            min={shiftWellbeingDateStr(todayStr, -29)}
            onChange={(e) => {
              if (e.target.value) setSelectedDateStr(e.target.value);
            }}
            aria-label="Select wellbeing history date"
            className="px-2 py-1 rounded-lg text-[11px] bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
          />
        </div>
      </div>

      {/* 5 Deterministic KPI Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
          <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
            <BookOpen className="w-3 h-3" /> Study Away
          </div>
          <div className="text-base font-bold font-mono tabular-nums text-[var(--ff-text-primary)] mt-1">
            {formatWellbeingDuration(summary.studyAwaySeconds)}
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20">
          <div className="flex items-center gap-1 text-[10px] font-semibold text-indigo-400">
            <Briefcase className="w-3 h-3" /> Productivity
          </div>
          <div className="text-base font-bold font-mono tabular-nums text-[var(--ff-text-primary)] mt-1">
            {formatWellbeingDuration(summary.productivitySeconds)}
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20">
          <div className="flex items-center gap-1 text-[10px] font-semibold text-rose-400">
            <ShieldAlert className="w-3 h-3" /> Time Waste
          </div>
          <div className="text-base font-bold font-mono tabular-nums text-[var(--ff-text-primary)] mt-1">
            {formatWellbeingDuration(summary.wasteSeconds)}
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <div className="flex items-center gap-1 text-[10px] font-semibold text-amber-400">
            <Coffee className="w-3 h-3" /> Breaks
          </div>
          <div className="text-base font-bold font-mono tabular-nums text-[var(--ff-text-primary)] mt-1">
            {formatWellbeingDuration(summary.breakSeconds)}
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] col-span-2 sm:col-span-1">
          <div className="flex items-center gap-1 text-[10px] font-semibold text-[var(--ff-text-secondary)]">
            <Lock className="w-3 h-3 text-indigo-400" /> Switches
          </div>
          <div className="text-base font-bold font-mono tabular-nums text-[var(--ff-text-primary)] mt-1">
            {summary.tabSwitchCount}
          </div>
        </div>
      </div>

      {/* Sub-Tabs: Analytics | Focus Shield | Daily Limits | Privacy Center */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] overflow-x-auto no-scrollbar">
          {[
            { id: 'graphs' as const, label: 'Analytics', icon: BarChart3 },
            { id: 'blocker' as const, label: 'Focus Shield', icon: Lock },
            { id: 'rules' as const, label: `Rules (${customRules.length})`, icon: SlidersHorizontal },
            { id: 'privacy' as const, label: 'Privacy Center', icon: ShieldCheck },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActivePanel(tab.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  activePanel === tab.id
                    ? 'bg-[var(--ff-surface-card)] text-[var(--ff-accent-text)] shadow-xs'
                    : 'text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activePanel === 'graphs' && (
          <div className="flex items-center gap-1 text-[11px]">
            {(['daily', 'weekly', 'monthly'] as const).map((rm) => (
              <button
                key={rm}
                type="button"
                onClick={() => setRangeMode(rm)}
                className={`px-2 py-1 rounded-lg font-semibold capitalize transition-colors ${
                  rangeMode === rm
                    ? 'bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]'
                    : 'text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
                }`}
              >
                {rm}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Daily Limit Alerts */}
      {summary.limitAlerts.some((a) => a.exceeded) && (
        <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-rose-400 font-semibold">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              Daily Limit Reached:{' '}
              {summary.limitAlerts
                .filter((a) => a.exceeded)
                .map((a) => `${a.domain} (${formatWellbeingDuration(a.usedSeconds)}/${a.limitMinutes}m)`)
                .join(', ')}
            </span>
          </div>
          <span className="text-[10px] text-rose-300 font-mono">Shield Locked</span>
        </div>
      )}

      {/* Extension Setup Guide */}
      {showSetupGuide && (
        <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-indigo-500/25 text-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <Chrome className="w-4 h-4 text-indigo-400" />
              FocusFlow Digital Wellbeing 3.0 Extension (Chrome / Brave / Edge)
            </div>
            <a
              href="/focusflow-wellbeing-extension.zip?v=3.0.0"
              download="focusflow-wellbeing-extension-v3.zip"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--ff-accent)] text-white font-semibold text-xs hover:opacity-90"
            >
              <Download className="w-3.5 h-3.5" /> Download Extension (.zip)
            </a>
          </div>
          <ol className="list-decimal list-inside space-y-1 text-[var(--ff-text-secondary)]">
            <li>Download &amp; unzip <code className="px-1 py-0.5 rounded bg-[var(--ff-surface-muted)] font-mono text-[11px]">focusflow-wellbeing-extension.zip</code>.</li>
            <li>Open <code className="px-1 py-0.5 rounded bg-[var(--ff-surface-muted)] font-mono text-[11px]">chrome://extensions</code> and enable <strong>Developer mode</strong>.</li>
            <li>Click <strong>Load unpacked</strong> and select the <code className="px-1 py-0.5 rounded bg-[var(--ff-surface-muted)] font-mono text-[11px]">chrome-extension</code> folder.</li>
          </ol>
        </div>
      )}

      {/* PANEL 1: ANALYTICS 2.0 */}
      {activePanel === 'graphs' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Donut Chart */}
            <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--ff-text-primary)]">Today’s Time Split</span>
                <span className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                  Coverage: {Math.round(summary.integrity.coverageRatio * 100)}%
                </span>
              </div>
              {pieData.length === 0 ? (
                <div className="h-32 flex items-center justify-center text-xs text-[var(--ff-text-muted)] text-center px-3">
                  No tracked activity yet today. Start a Focus session or browse with the Extension.
                </div>
              ) : (() => {
                const totalVal = Math.max(0.1, pieData.reduce((s, d) => s + d.value, 0));
                const radius = 42;
                const circumference = 2 * Math.PI * radius;
                let runningOffset = 0;
                return (
                  <div className="flex items-center gap-4">
                    <div className="relative w-28 h-28 shrink-0">
                      <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90">
                        <circle cx="55" cy="55" r={radius} fill="none" stroke="var(--ff-border-color)" strokeWidth="14" opacity="0.35" />
                        {pieData.map((entry) => {
                          const segLen = (entry.value / totalVal) * circumference;
                          const dashOffset = -runningOffset;
                          runningOffset += segLen;
                          return (
                            <circle
                              key={entry.name}
                              cx="55"
                              cy="55"
                              r={radius}
                              fill="none"
                              stroke={entry.color}
                              strokeWidth="14"
                              strokeDasharray={`${Math.max(2, segLen - 2)} ${circumference}`}
                              strokeDashoffset={dashOffset}
                            />
                          );
                        })}
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-sm font-bold font-mono text-[var(--ff-text-primary)]">
                          {integrityReady ? `${summary.focusIntegrityPct}%` : '—'}
                        </span>
                        <span className="text-[9px] uppercase tracking-wider text-[var(--ff-text-muted)]">
                          {integrityReady ? 'Integrity' : '<5m'}
                        </span>
                      </div>
                    </div>
                    <div className="space-y-1.5 text-xs flex-1 min-w-0">
                      {pieData.map((d) => (
                        <div key={d.name} className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[var(--ff-text-secondary)] truncate">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: d.color }} />
                            <span className="truncate">{d.name}</span>
                          </span>
                          <span className="font-mono font-bold text-[var(--ff-text-primary)] shrink-0">
                            {d.value}m
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Where Time Was Wasted */}
            <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--ff-text-primary)]">Where You Wasted Time</span>
                <span className="text-[10px] font-mono text-rose-400">
                  {wasteChartData.length} site{wasteChartData.length === 1 ? '' : 's'}
                </span>
              </div>
              {wasteChartData.length === 0 ? (
                <div className="h-32 flex flex-col items-center justify-center text-xs text-emerald-400 text-center gap-1 px-3">
                  <ShieldCheck className="w-5 h-5" />
                  <span className="font-semibold">Zero distracting sites logged today</span>
                  <span className="text-[11px] text-[var(--ff-text-muted)]">
                    Auto-populated from the Extension.
                  </span>
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  {wasteChartData.map((item) => {
                    const maxMins = Math.max(0.1, wasteChartData[0]?.minutes || 0.1);
                    const widthPct = Math.max(8, Math.round((item.minutes / maxMins) * 100));
                    return (
                      <div key={item.fullDomain} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-[var(--ff-text-primary)] truncate" title={item.fullDomain}>
                            {item.fullDomain}
                          </span>
                          <span className="font-mono font-bold text-rose-400 shrink-0">
                            {formatWellbeingDuration(item.seconds)}
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[var(--ff-border-color)] overflow-hidden">
                          <div className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500" style={{ width: `${widthPct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Daily 24h Hourly Activity OR Weekly/Monthly Study vs Waste Bar Chart */}
          {rangeMode === 'daily' ? (
            <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-indigo-400" /> 24-Hour Activity Timeline ({todayStr})
                </span>
                <span className="text-[10px] text-[var(--ff-text-muted)]">Green = Study · Red = Waste</span>
              </div>
              {(() => {
                const maxHr = Math.max(60, ...hourly24.map((h) => Math.max(h.studySeconds, h.wasteSeconds)));
                return (
                  <div className="grid gap-1 items-end h-24 pt-2" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
                    {hourly24.map((b) => {
                      const sH = b.studySeconds > 0 ? Math.max(12, Math.round((b.studySeconds / maxHr) * 100)) : 4;
                      const wH = b.wasteSeconds > 0 ? Math.max(12, Math.round((b.wasteSeconds / maxHr) * 100)) : 4;
                      return (
                        <div
                          key={b.hour}
                          className="flex flex-col items-center justify-end h-full gap-0.5"
                          title={`${b.label} — Study: ${formatWellbeingDuration(b.studySeconds)}, Waste: ${formatWellbeingDuration(b.wasteSeconds)}`}
                        >
                          <div className="flex items-end gap-px h-16">
                            <div className="w-1.5 rounded-t-xs bg-emerald-500" style={{ height: `${sH}%`, opacity: b.studySeconds > 0 ? 1 : 0.15 }} />
                            <div className="w-1.5 rounded-t-xs bg-rose-500" style={{ height: `${wH}%`, opacity: b.wasteSeconds > 0 ? 1 : 0.15 }} />
                          </div>
                          {b.hour % 4 === 0 && (
                            <span className="text-[8px] font-mono text-[var(--ff-text-muted)]">{b.hour}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-[var(--ff-text-primary)]">
                  <BarChart3 className="w-3.5 h-3.5 text-indigo-400" />
                  <span>{rangeMode === 'monthly' ? '30-Day' : '7-Day'} Study vs Time Waste</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  {rangeInsights.peakDistractionHourLabel ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 font-semibold">
                      <Clock className="w-3 h-3" />
                      Peak Waste: {rangeInsights.peakDistractionHourLabel} ({rangeInsights.peakDistractionPct}%)
                    </span>
                  ) : (
                    <span className="text-[var(--ff-text-muted)]">
                      Study: <strong className="font-mono text-emerald-400">{formatWellbeingDuration(rangeInsights.totalStudySeconds)}</strong>
                      {' · '}Waste: <strong className="font-mono text-rose-400">{formatWellbeingDuration(rangeInsights.totalWasteSeconds)}</strong>
                    </span>
                  )}
                </div>
              </div>

              {(() => {
                const maxSecs = Math.max(60, ...rangeInsights.days.map((d) => Math.max(d.studySeconds + d.productivitySeconds, d.wasteSeconds)));
                return (
                  <div
                    className="grid gap-1.5 items-end h-28 pt-2 border-b border-[var(--ff-border-color)]/60 pb-1.5"
                    style={{ gridTemplateColumns: `repeat(${rangeInsights.days.length || 7}, minmax(0, 1fr))` }}
                  >
                    {rangeInsights.days.map((d) => {
                      const prodTotal = d.studySeconds + d.productivitySeconds;
                      const studyPct = prodTotal > 0 ? Math.max(10, Math.round((prodTotal / maxSecs) * 100)) : 4;
                      const wastePct = d.wasteSeconds > 0 ? Math.max(10, Math.round((d.wasteSeconds / maxSecs) * 100)) : 4;
                      const isToday = d.dateStr === todayStr;
                      return (
                        <div
                          key={d.dateStr}
                          className="flex flex-col items-center gap-1 h-full justify-end"
                          title={`${d.dateStr} — Productive: ${formatWellbeingDuration(prodTotal)}, Waste: ${formatWellbeingDuration(d.wasteSeconds)}`}
                        >
                          <div className="flex items-end gap-0.5 h-20 w-full justify-center">
                            <div
                              className={`${rangeMode === 'monthly' ? 'w-1.5' : 'w-3'} rounded-t-sm bg-emerald-500`}
                              style={{ height: `${studyPct}%`, opacity: prodTotal > 0 ? 1 : 0.18 }}
                            />
                            <div
                              className={`${rangeMode === 'monthly' ? 'w-1.5' : 'w-3'} rounded-t-sm bg-rose-500`}
                              style={{ height: `${wastePct}%`, opacity: d.wasteSeconds > 0 ? 1 : 0.18 }}
                            />
                          </div>
                          <span className={`text-[9px] font-semibold ${isToday ? 'text-[var(--ff-accent-text)]' : 'text-[var(--ff-text-muted)]'}`}>
                            {d.dayLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}

          {/* Top Tracked Domains */}
          {summary.topDomains.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                <span className="flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" /> Top Sites Today
                </span>
                {summary.lastSyncedAt && (
                  <span className="font-mono font-normal normal-case">
                    Synced {new Date(summary.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {summary.topDomains.map((d) => {
                  const maxSecs = Math.max(1, summary.topDomains[0]?.seconds || 1);
                  const pct = Math.max(6, Math.round((d.seconds / maxSecs) * 100));
                  const barColor =
                    d.category === 'study'
                      ? 'bg-emerald-500'
                      : d.category === 'productivity'
                        ? 'bg-indigo-500'
                        : d.category === 'social' || d.category === 'entertainment' || d.category === 'waste'
                          ? 'bg-rose-500'
                          : 'bg-slate-400';

                  return (
                    <div
                      key={d.domain}
                      className="p-2 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-[var(--ff-text-primary)] truncate">{d.domain}</span>
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)]">
                            {d.category}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-[var(--ff-text-primary)] shrink-0">
                          {formatWellbeingDuration(d.seconds)}
                        </span>
                      </div>
                      <div className="w-full h-1 rounded-full bg-[var(--ff-border-color)] overflow-hidden">
                        <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* PANEL 2: ADVANCED FOCUS SHIELD */}
      {activePanel === 'blocker' && (
        <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="p-3 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] flex flex-col justify-between gap-2">
              <div>
                <div className="font-bold text-[var(--ff-text-primary)]">Study-Only Mode</div>
                <div className="text-[11px] text-[var(--ff-text-muted)]">Block all non-study sites during Focus.</div>
              </div>
              <button
                type="button"
                onClick={() => updateBlocker({ studyOnlyMode: !blockerConfig.studyOnlyMode }, blockerConfig.studyOnlyMode ? 'Study-Only OFF' : 'Study-Only ON')}
                className={`px-3 py-1 rounded-lg font-bold w-fit ${blockerConfig.studyOnlyMode ? 'bg-emerald-500 text-white' : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)]'}`}
              >
                {blockerConfig.studyOnlyMode ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] flex flex-col justify-between gap-2">
              <div>
                <div className="font-bold text-[var(--ff-text-primary)]">Strict No-Bypass</div>
                <div className="text-[11px] text-[var(--ff-text-muted)]">Hide 5m temporary allow button.</div>
              </div>
              <button
                type="button"
                onClick={() => updateBlocker({ strictNoBypass: !blockerConfig.strictNoBypass }, blockerConfig.strictNoBypass ? 'Strict Mode OFF' : 'Strict Mode ON')}
                className={`px-3 py-1 rounded-lg font-bold w-fit ${blockerConfig.strictNoBypass ? 'bg-rose-500 text-white' : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)]'}`}
              >
                {blockerConfig.strictNoBypass ? 'Strict ON' : 'OFF'}
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] flex flex-col justify-between gap-2">
              <div>
                <div className="font-bold text-[var(--ff-text-primary)]">YouTube Shorts Guard</div>
                <div className="text-[11px] text-[var(--ff-text-muted)]">Block /shorts/ while keeping lectures open.</div>
              </div>
              <button
                type="button"
                onClick={() => updateBlocker({ youtubeShortsBlocked: !blockerConfig.youtubeShortsBlocked }, blockerConfig.youtubeShortsBlocked ? 'Shorts Guard OFF' : 'Shorts Guard ON')}
                className={`px-3 py-1 rounded-lg font-bold w-fit ${blockerConfig.youtubeShortsBlocked ? 'bg-indigo-500 text-white' : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)]'}`}
              >
                {blockerConfig.youtubeShortsBlocked ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* Scheduled Focus Window */}
          <div className="p-3 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-[var(--ff-text-primary)]">Scheduled Focus Shield</div>
              <div className="text-[11px] text-[var(--ff-text-muted)]">Auto-activate Shield during daily study hours.</div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="time"
                value={blockerConfig.schedule.startHHMM}
                onChange={(e) =>
                  updateBlocker({ schedule: { ...blockerConfig.schedule, startHHMM: e.target.value } }, 'Updated schedule start')
                }
                className="px-2 py-1 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] font-mono"
              />
              <span>to</span>
              <input
                type="time"
                value={blockerConfig.schedule.endHHMM}
                onChange={(e) =>
                  updateBlocker({ schedule: { ...blockerConfig.schedule, endHHMM: e.target.value } }, 'Updated schedule end')
                }
                className="px-2 py-1 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] font-mono"
              />
              <button
                type="button"
                onClick={() =>
                  updateBlocker(
                    { schedule: { ...blockerConfig.schedule, enabled: !blockerConfig.schedule.enabled } },
                    blockerConfig.schedule.enabled ? 'Scheduled Shield OFF' : 'Scheduled Shield ON'
                  )
                }
                className={`px-2.5 py-1 rounded-lg font-bold ${blockerConfig.schedule.enabled ? 'bg-emerald-500 text-white' : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)]'}`}
              >
                {blockerConfig.schedule.enabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* Blocklist & Allowlist */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-2">
              <div className="font-bold text-rose-400">Custom Blocklist</div>
              <form onSubmit={handleAddBlockedDomain} className="flex gap-1.5">
                <input
                  type="text"
                  value={blockDomainInput}
                  onChange={(e) => setBlockDomainInput(e.target.value)}
                  placeholder="e.g. cricbuzz.com"
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] focus:outline-none"
                />
                <button type="submit" className="px-2.5 py-1.5 rounded-lg bg-rose-500 text-white font-semibold">
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
              <div className="flex flex-wrap gap-1">
                {blockerConfig.blockedDomains.map((d) => (
                  <span key={d} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/25 text-rose-400 font-mono text-[11px]">
                    {d}
                    <button type="button" onClick={() => updateBlocker({ blockedDomains: blockerConfig.blockedDomains.filter((x) => x !== d) }, `Unblocked ${d}`)}>
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-emerald-400">Custom Allowlist (Always Open)</div>
              <form onSubmit={handleAddAllowDomain} className="flex gap-1.5">
                <input
                  type="text"
                  value={allowDomainInput}
                  onChange={(e) => setAllowDomainInput(e.target.value)}
                  placeholder="e.g. chatgpt.com"
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] focus:outline-none"
                />
                <button type="submit" className="px-2.5 py-1.5 rounded-lg bg-emerald-500 text-white font-semibold">
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
              <div className="flex flex-wrap gap-1">
                {blockerConfig.allowlistDomains.map((d) => (
                  <span key={d} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 font-mono text-[11px]">
                    {d}
                    <button type="button" onClick={() => updateBlocker({ allowlistDomains: blockerConfig.allowlistDomains.filter((x) => x !== d) }, `Removed ${d} from allowlist`)}>
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Shield Event History */}
          {summary.shieldEvents.length > 0 && (
            <div className="space-y-1 pt-2 border-t border-[var(--ff-border-color)]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">Recent Shield Events</div>
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {summary.shieldEvents.slice(0, 6).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-[var(--ff-surface-card)]">
                    <span className="font-mono text-[var(--ff-text-primary)]">{ev.domain}</span>
                    <span className="text-[var(--ff-text-muted)]">{ev.action.replace(/_/g, ' ')} · {ev.reason.replace(/_/g, ' ')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[10px] text-[var(--ff-text-muted)]">
            Note: Browser extensions cannot block native OS apps or prevent manual disabling in browser settings.
          </p>
        </div>
      )}

      {/* PANEL 3: CUSTOM RULES & DAILY TIME LIMITS */}
      {activePanel === 'rules' && (
        <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-3 text-xs">
          <div className="font-bold text-[var(--ff-text-primary)]">
            Custom Classification Rules &amp; Per-Domain Daily Limits
          </div>
          <form onSubmit={handleAddRule} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={ruleDomain}
              onChange={(e) => setRuleDomain(e.target.value)}
              placeholder="e.g. instagram.com or notion.so"
              className="sm:col-span-5 px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] focus:outline-none"
            />
            <select
              value={ruleCategory}
              onChange={(e) => setRuleCategory(e.target.value as CanonicalCategory)}
              className="sm:col-span-3 px-2 py-1.5 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] focus:outline-none"
            >
              <option value="study">Study</option>
              <option value="productivity">Productivity</option>
              <option value="social">Social (Distraction)</option>
              <option value="entertainment">Entertainment</option>
              <option value="neutral">Neutral</option>
              <option value="custom">Custom</option>
            </select>
            <input
              type="number"
              min={1}
              max={480}
              disabled={ruleCategory !== 'social' && ruleCategory !== 'entertainment'}
              value={ruleLimitMin}
              onChange={(e) => setRuleLimitMin(e.target.value)}
              placeholder="Min/day"
              className="sm:col-span-2 px-2 py-1.5 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] disabled:opacity-40 font-mono"
            />
            <button
              type="submit"
              className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-[var(--ff-accent)] text-white font-semibold flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </form>

          {customRules.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {customRules.map((r) => (
                <span
                  key={r.domain}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border bg-[var(--ff-surface-card)] border-[var(--ff-border-color)]"
                >
                  <span className="font-mono text-[var(--ff-text-primary)]">{r.domain}</span>
                  <span className="text-[10px] uppercase text-[var(--ff-accent-text)]">{r.category}</span>
                  {r.dailyLimitMinutes && <span className="text-[10px] text-rose-400">· {r.dailyLimitMinutes}m/d</span>}
                  <button type="button" onClick={() => handleRemoveRule(r.domain)} aria-label={`Remove ${r.domain}`}>
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PANEL 4: PRIVACY CENTER */}
      {activePanel === 'privacy' && <WellbeingPrivacyCenter uid={uid} todayStr={todayStr} />}

      {/* Recent Focus Away Check-Ins */}
      {activePanel === 'graphs' && todayEvents.length > 0 && (
        <div className="space-y-1.5 pt-1 border-t border-[var(--ff-border-color)]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
            Focus Timeline Check-Ins
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {todayEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-xs"
              >
                <span className="text-[var(--ff-text-secondary)] truncate">
                  {new Date(ev.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {' · '}
                  <strong className="capitalize text-[var(--ff-text-primary)]">{ev.category}</strong>
                </span>
                <span className="font-mono font-semibold text-[var(--ff-text-primary)] shrink-0">
                  {formatWellbeingDuration(ev.durationSeconds)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Footer actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--ff-border-color)]">
        <div className="flex flex-wrap items-center gap-1.5">
          <ThemeButton variant="ghost" size="xs" onClick={handleRequestSync}>
            <RefreshCw className="w-3.5 h-3.5 mr-1" /> Sync
          </ThemeButton>
          <ThemeButton
            variant="ghost"
            size="xs"
            onClick={() => {
              const opened = openPrintableWellbeingPdfReport({ summary, weekly: rangeInsights, userName: user?.name });
              if (!opened) showToast('Allow popups in your browser to open the printable PDF report.', 'info');
            }}
          >
            <FileText className="w-3.5 h-3.5 mr-1" /> PDF Report
          </ThemeButton>
          <a
            href="/focusflow-wellbeing-extension.zip?v=3.0.0"
            download="focusflow-wellbeing-extension-v3.zip"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-indigo-400 hover:bg-indigo-500/10"
          >
            <Download className="w-3 h-3" /> Extension .zip
          </a>
        </div>
        {(todayEvents.length > 0 || summary.topDomains.length > 0) && (
          <ThemeButton variant="ghost" size="xs" onClick={() => void handleResetToday()}>
            <Trash2 className="w-3.5 h-3.5 mr-1 text-rose-400" />
            <span className="text-rose-400">Reset Today</span>
          </ThemeButton>
        )}
      </div>
    </ThemeCard>
  );
};
