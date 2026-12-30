import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  Coins,
  MonitorSmartphone,
  Sparkles,
  Keyboard,
  RefreshCw,
  ArrowRight,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  formatWellbeingDuration,
  loadExtensionSnapshot,
  type ExtensionSyncSnapshot,
} from '../../lib/digitalWellbeingEngine.ts';
import { api } from '../../lib/api.ts';
import { getFirebaseIdToken } from '../../lib/firebase.ts';
import type { DoomscrollTaxEntry } from '../../types/features15.ts';
import { ThemeCard, ThemeButton } from '../ui/ThemePrimitives.tsx';
import { DigitalWellbeingCard } from './DigitalWellbeingCard.tsx';

interface LinkedDeviceSummary {
  deviceId: string;
  deviceLabel: string;
  lastSyncAt: string | null;
}

export const DigitalWellbeingModuleView: React.FC = () => {
  const {
    user,
    firebaseUser,
    settings,
    setCurrentTab,
    showToast,
  } = useApp();

  const activeUid = firebaseUser?.uid || user?.id || null;
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(tz);

  const [todayFocusMinutes, setTodayFocusMinutes] = useState(0);
  const [snapshot, setSnapshot] = useState<ExtensionSyncSnapshot | null>(() =>
    loadExtensionSnapshot(activeUid, todayStr)
  );
  const [linkedDevices, setLinkedDevices] = useState<LinkedDeviceSummary[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [loggingTax, setLoggingTax] = useState(false);
  const [taxSyncStatus, setTaxSyncStatus] = useState<'idle' | 'synced' | 'offline_pending' | 'failed'>('idle');
  const devicesSeqRef = useRef(0);
  const focusSeqRef = useRef(0);
  const [loggedMinutesToday, setLoggedMinutesToday] = useState<number>(() => {
    try {
      return Math.max(0, Number(localStorage.getItem(`ff_wb_tax_logged_mins_${activeUid}_${todayStr}`) || 0));
    } catch {
      return 0;
    }
  });

  // Reset daily & account-scoped wellbeing state when UID or calendar day changes
  useEffect(() => {
    devicesSeqRef.current += 1;
    focusSeqRef.current += 1;
    setLinkedDevices([]);
    setTaxSyncStatus('idle');
    try {
      setLoggedMinutesToday(
        Math.max(0, Number(localStorage.getItem(`ff_wb_tax_logged_mins_${activeUid}_${todayStr}`) || 0))
      );
      setHabitCheckedToday(
        localStorage.getItem(`ff_wb_study_habit_${activeUid}_${todayStr}`) === '1'
      );
    } catch {
      setLoggedMinutesToday(0);
      setHabitCheckedToday(false);
    }
  }, [activeUid, todayStr]);

  const refreshSnapshot = useCallback(() => {
    setSnapshot(loadExtensionSnapshot(activeUid, todayStr));
  }, [activeUid, todayStr]);

  useEffect(() => {
    refreshSnapshot();
    const handler = () => refreshSnapshot();
    window.addEventListener('ff:wellbeing-updated', handler);
    return () => window.removeEventListener('ff:wellbeing-updated', handler);
  }, [refreshSnapshot]);

  const loadDevices = useCallback(async () => {
    if (!firebaseUser) {
      setLinkedDevices([]);
      return;
    }
    const seq = ++devicesSeqRef.current;
    setLoadingDevices(true);
    try {
      const token = await getFirebaseIdToken();
      if (!token || seq !== devicesSeqRef.current) return;
      const res = await fetch('/api/wellbeing/connect-code', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (seq === devicesSeqRef.current && res.ok && data.ok && Array.isArray(data.devices)) {
        setLinkedDevices(data.devices);
      }
    } catch {
      // ignore offline
    } finally {
      if (seq === devicesSeqRef.current) {
        setLoadingDevices(false);
      }
    }
  }, [firebaseUser]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    let cancelled = false;
    const seq = ++focusSeqRef.current;
    void api.getFocusSessions().then((list) => {
      if (cancelled || seq !== focusSeqRef.current || !Array.isArray(list)) return;
      const mins = Math.round(
        list
          .filter((s) => s.mode === 'work' && String(s.startedAt || '').startsWith(todayStr))
          .reduce((acc, s) => acc + (s.durationMinutes || 0), 0)
      );
      setTodayFocusMinutes(mins);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeUid, todayStr]);

  const wasteSummary = useMemo(() => {
    const domains = snapshot?.domains || [];
    const wasteDomains = domains.filter(
      (d) => d.category === 'social' || d.category === 'entertainment' || d.category === 'waste'
    );
    const wasteSeconds = wasteDomains.reduce((acc, d) => acc + (d.seconds || 0), 0);
    const wasteMinutes = Math.round(wasteSeconds / 60);
    const unloggedMinutes = Math.max(0, wasteMinutes - loggedMinutesToday);
    let hourlyRate = 100; // ₹25 / 15m default matching DoomscrollTaxJar
    try {
      const savedRate = Number(localStorage.getItem(`focusflow_${activeUid}_doomscroll_rate_hourly_v1`));
      if (Number.isFinite(savedRate) && savedRate > 0) hourlyRate = savedRate;
      else if (settings?.doomscrollHourlyTax && settings.doomscrollHourlyTax > 0) {
        hourlyRate = Number(settings.doomscrollHourlyTax);
      }
    } catch {
      if (settings?.doomscrollHourlyTax && settings.doomscrollHourlyTax > 0) {
        hourlyRate = Number(settings.doomscrollHourlyTax);
      }
    }
    const taxPaise = unloggedMinutes >= 1 ? Math.round((unloggedMinutes / 60) * hourlyRate * 100) : 0;
    const suggestedTax = Math.round(taxPaise) / 100;
    const topApps = wasteDomains.slice(0, 3).map((d) => d.domain);
    return { wasteSeconds, wasteMinutes, unloggedMinutes, hourlyRate, taxPaise, suggestedTax, topApps };
  }, [snapshot, settings?.doomscrollHourlyTax, activeUid, loggedMinutesToday]);

  const studyMinutesToday = useMemo(() => {
    const domains = snapshot?.domains || [];
    const studySecs = domains
      .filter((d) => d.category === 'study' || d.category === 'productivity')
      .reduce((acc, d) => acc + (d.seconds || 0), 0);
    return Math.round(studySecs / 60);
  }, [snapshot]);

  const [checkingInHabit, setCheckingInHabit] = useState(false);
  const [habitCheckedToday, setHabitCheckedToday] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`ff_wb_study_habit_${activeUid}_${todayStr}`) === '1';
    } catch {
      return false;
    }
  });

  const handleSmartStudyHabitCheckin = async () => {
    if (checkingInHabit || habitCheckedToday) return;
    setCheckingInHabit(true);
    try {
      const habitsList = await api.getHabits().catch(() => []);
      const match = habitsList.find((h) =>
        !h.deletedAt && /study|code|coding|dsa|gate|read|learn|focus/i.test(h.title || '')
      ) || habitsList.find((h) => !h.deletedAt);

      if (match) {
        const alreadyDone = Array.isArray(match.completedDates) && match.completedDates.includes(todayStr);
        if (!alreadyDone) {
          await api.toggleHabit(match.id, todayStr);
        }
        showToast(`Checked in "${match.title}" for ${studyMinutesToday}m browser study!`, 'success');
      } else {
        await api.createHabit({
          title: 'Daily Coding / Study',
          category: 'study',
          frequency: 'daily',
          completedDates: [todayStr],
        });
        showToast(`Created & checked in "Daily Coding / Study" (${studyMinutesToday}m)!`, 'success');
      }
      setHabitCheckedToday(true);
      try {
        localStorage.setItem(`ff_wb_study_habit_${activeUid}_${todayStr}`, '1');
      } catch {
        // ignore
      }
    } catch {
      showToast('Could not check in habit right now.', 'error');
    } finally {
      setCheckingInHabit(false);
    }
  };

  const handleLogDoomscrollTax = async () => {
    if (!wasteSummary.taxPaise || wasteSummary.unloggedMinutes <= 0 || loggingTax) return;
    setLoggingTax(true);
    try {
      const appLabel = wasteSummary.topApps.join(', ') || 'Distraction Sites';
      const noteText = `Auto-calculated from Chrome Extension (${wasteSummary.unloggedMinutes}m @ ₹${wasteSummary.hourlyRate}/hr)`;
      const entry: DoomscrollTaxEntry = {
        id: `tax_ext_${todayStr}_${Date.now().toString(36)}`,
        userId: activeUid || 'local',
        minutes: wasteSummary.unloggedMinutes,
        durationMinutes: wasteSummary.unloggedMinutes,
        distractionApp: appLabel,
        platform: appLabel,
        ratePerHour: wasteSummary.hourlyRate,
        amountTaxed: wasteSummary.taxPaise / 100,
        taxAmountPaise: wasteSummary.taxPaise,
        currency: settings?.currency || 'INR',
        notes: noteText,
        reason: noteText,
        createdAt: new Date().toISOString(),
      };

      const storageKey = `focusflow_${activeUid || 'guest'}_doomscroll_jar_v1`;
      try {
        const existingRaw = localStorage.getItem(storageKey);
        const existing = existingRaw ? (JSON.parse(existingRaw) as DoomscrollTaxEntry[]) : [];
        localStorage.setItem(storageKey, JSON.stringify([entry, ...existing]));
      } catch {
        // ignore storage failure
      }

      try {
        await api.saveDoomscrollLog(entry);
        const nextLogged = wasteSummary.wasteMinutes;
        setLoggedMinutesToday(nextLogged);
        setTaxSyncStatus(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'offline_pending'
            : 'synced'
        );
        try {
          localStorage.setItem(`ff_wb_tax_logged_mins_${activeUid}_${todayStr}`, String(nextLogged));
        } catch {
          // ignore
        }
        showToast(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? `Saved locally (pending sync): ₹${wasteSummary.suggestedTax.toFixed(2).replace(/\.00$/, '')}`
            : `Logged ₹${wasteSummary.suggestedTax.toFixed(2).replace(/\.00$/, '')} (${wasteSummary.unloggedMinutes}m) to Doomscroll Self-Tax Jar!`,
          'success'
        );
      } catch {
        setTaxSyncStatus('failed');
        showToast('Could not sync Doomscroll Tax to cloud. Saved locally; please retry when online.', 'error');
      }
    } finally {
      setLoggingTax(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Standalone Module Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--ff-text-primary)] tracking-tight">
              Digital Wellbeing 2.0
            </h1>
            <p className="text-xs text-[var(--ff-text-muted)]">
              100% deterministic, zero-AI browser telemetry, YouTube Study Mode, Anti-Cheat Focus Shield &amp; cross-profile sync.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-subtle)] text-[11px] text-[var(--ff-text-secondary)]">
            <Keyboard className="w-3.5 h-3.5 text-indigo-400" />
            <span>
              Shortcuts: <code className="font-mono font-semibold">Alt+Shift+F</code> Shield ·{' '}
              <code className="font-mono font-semibold">Alt+Shift+P</code> 25m Focus
            </span>
          </div>
          <ThemeButton variant="secondary" size="sm" onClick={() => setCurrentTab('focus')}>
            <span>Focus Timer</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </ThemeButton>
        </div>
      </div>

      {/* Bridge Row: Doomscroll Self-Tax Bridge + Per-Profile Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Extension -> Doomscroll Self-Tax Bridge */}
        <ThemeCard className="p-4 space-y-3 border border-amber-500/20 bg-amber-500/[0.03]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Coins className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Doomscroll Self-Tax Bridge
                </h2>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  Rate: ₹{wasteSummary.hourlyRate}/hr on Social &amp; Entertainment sites
                </p>
              </div>
            </div>
            <span className="text-xs font-mono font-bold px-2 py-1 rounded-lg bg-amber-500/15 text-amber-400">
              {wasteSummary.wasteMinutes}m wasted today
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-xs text-[var(--ff-text-secondary)]">
              {wasteSummary.unloggedMinutes > 0 && wasteSummary.suggestedTax > 0 ? (
                <>
                  Unlogged self-tax ({wasteSummary.unloggedMinutes}m):{' '}
                  <span className="font-bold text-amber-400">
                    ₹{wasteSummary.suggestedTax.toFixed(2).replace(/\.00$/, '')}
                  </span>
                  {wasteSummary.topApps.length > 0 && (
                    <span className="text-[var(--ff-text-muted)]">
                      {' '}
                      ({wasteSummary.topApps.join(', ')})
                    </span>
                  )}
                </>
              ) : loggedMinutesToday > 0 ? (
                <span className="text-emerald-400 font-medium">
                  All {wasteSummary.wasteMinutes}m logged to Tax Jar today ✓
                </span>
              ) : (
                <span className="text-emerald-400 font-medium">
                  Zero unlogged distraction today — ₹0 tax owed!
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {wasteSummary.unloggedMinutes > 0 && wasteSummary.suggestedTax > 0 && (
                <ThemeButton
                  variant="primary"
                  size="xs"
                  disabled={loggingTax}
                  onClick={() => void handleLogDoomscrollTax()}
                >
                  {loggingTax
                    ? 'Logging...'
                    : `Log ₹${wasteSummary.suggestedTax.toFixed(2).replace(/\.00$/, '')} Tax`}
                </ThemeButton>
              )}
              <ThemeButton
                variant="secondary"
                size="xs"
                onClick={() => {
                  sessionStorage.setItem('focusflow_dashboard_initial_subtab', 'doomscroll');
                  setCurrentTab('dashboard');
                }}
              >
                Open Tax Jar
              </ThemeButton>
            </div>
          </div>
        </ThemeCard>

        {/* Per-Profile / Device Breakdown */}
        <ThemeCard className="p-4 space-y-3 border border-indigo-500/20 bg-indigo-500/[0.03]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                <MonitorSmartphone className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Per-Profile &amp; Device Breakdown
                </h2>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  Live Pomodoro lock &amp; telemetry across your linked Chrome/Edge profiles
                </p>
              </div>
            </div>
            <ThemeButton
              variant="secondary"
              size="xs"
              disabled={loadingDevices}
              onClick={() => void loadDevices()}
            >
              <RefreshCw className={`w-3 h-3 ${loadingDevices ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </ThemeButton>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] text-xs">
              <span className="font-medium text-[var(--ff-text-primary)] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                This Browser ({snapshot?.deviceId || 'Primary'})
              </span>
              <span className="font-mono text-[11px] text-emerald-400">
                {snapshot ? `${snapshot.domains.length} sites · ${formatWellbeingDuration(snapshot.domains.reduce((a, d) => a + (d.seconds || 0), 0))}` : 'Waiting for extension'}
              </span>
            </div>

            {linkedDevices.map((dev) => (
              <div
                key={dev.deviceId}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]/60 text-xs"
              >
                <span className="font-medium text-[var(--ff-text-secondary)] truncate">
                  {dev.deviceLabel || dev.deviceId}
                </span>
                <span className="font-mono text-[11px] text-[var(--ff-text-muted)]">
                  {dev.lastSyncAt
                    ? `Synced ${new Date(dev.lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                    : 'Linked'}
                </span>
              </div>
            ))}

            {linkedDevices.length === 0 && (
              <p className="text-[11px] text-[var(--ff-text-muted)] px-1">
                No extra code-linked profiles yet. Generate a code in Privacy &amp; Sync below to link another Chrome profile.
              </p>
            )}
          </div>
        </ThemeCard>
      </div>

      {/* Smart Study Auto-Checkin (30+ mins on Study/Coding sites) */}
      {studyMinutesToday >= 30 && (
        <ThemeCard className="p-3.5 flex flex-wrap items-center justify-between gap-3 border border-emerald-500/25 bg-emerald-500/[0.05]">
          <div className="text-xs text-[var(--ff-text-primary)]">
            <span className="font-bold text-emerald-400">Smart Study Auto-Checkin:</span>{' '}
            You logged <span className="font-mono font-bold">{studyMinutesToday}m</span> on Study &amp; Coding sites today!
          </div>
          <ThemeButton
            variant={habitCheckedToday ? 'secondary' : 'primary'}
            size="xs"
            disabled={checkingInHabit || habitCheckedToday}
            onClick={() => void handleSmartStudyHabitCheckin()}
          >
            {habitCheckedToday ? 'Habit Checked In ✓' : checkingInHabit ? 'Checking in...' : 'Tick Study Habit Today'}
          </ThemeButton>
        </ThemeCard>
      )}

      {/* Main Digital Wellbeing 2.0 Card (Dashboard, Rules, Shield, Privacy & Code Sync) */}
      <DigitalWellbeingCard uid={activeUid} todayStr={todayStr} focusMinutesToday={todayFocusMinutes} />
    </div>
  );
};
