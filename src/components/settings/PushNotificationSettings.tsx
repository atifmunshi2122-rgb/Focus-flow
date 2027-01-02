import React, { useEffect, useRef, useState } from 'react';
import { Bell, Send, CheckCircle2, AlertCircle, ShieldCheck, ShieldAlert, Laptop, Moon } from 'lucide-react';
import { usePushNotifications } from '../../hooks/usePushNotifications.ts';
import { getFirebaseIdToken } from '../../lib/firebase.ts';
import {
  createDefaultSmartNotificationPreferences,
  normalizeSmartNotificationPreferences,
} from '../../lib/notificationPreferences.ts';
import type {
  SmartNotificationCategory,
  SmartNotificationPreferences,
} from '../../types/notifications.ts';

interface PushNotificationSettingsProps {
  notificationPrefs: Record<string, any>;
  onUpdatePrefs: (updated: Record<string, any>) => void;
}

export const PushNotificationSettings: React.FC<PushNotificationSettingsProps> = ({
  notificationPrefs,
  onUpdatePrefs,
}) => {
  const {
    supported,
    permission,
    isRegistered,
    deviceCount,
    loading,
    error,
    enable,
    disable,
    sendTest,
  } = usePushNotifications();

  const [testSent, setTestSent] = useState<boolean>(false);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [smartPrefs, setSmartPrefs] = useState<SmartNotificationPreferences>(() =>
    createDefaultSmartNotificationPreferences()
  );
  const [savingSmartPrefs, setSavingSmartPrefs] = useState(false);
  const localMsgTimerRef = useRef<number | null>(null);
  const testSentTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const idToken = await getFirebaseIdToken().catch(() => null);
      if (!idToken) return;
      const res = await fetch('/api/notifications/preferences', {
        headers: { Authorization: `Bearer ${idToken}` },
      }).catch(() => null);
      if (!res || !res.ok || cancelled) return;
      const data = (await res.json()) as { preferences?: SmartNotificationPreferences };
      if (data.preferences && !cancelled) {
        setSmartPrefs(normalizeSmartNotificationPreferences(data.preferences));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persistSmartPrefs = async (next: SmartNotificationPreferences) => {
    const previous = smartPrefs;
    setSmartPrefs(next);
    setSavingSmartPrefs(true);
    setLocalMsg(null);
    try {
      const idToken = await getFirebaseIdToken().catch(() => null);
      if (!idToken) {
        setSmartPrefs(previous);
        showTransientLocalMsg('Could not save notification preferences: please sign in again.');
        return;
      }
      const res = await fetch('/api/notifications/preferences', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(next),
      });
      if (!res.ok) {
        setSmartPrefs(previous);
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        showTransientLocalMsg(
          errData.error || `Failed to save notification preferences (HTTP ${res.status}). Reverted.`
        );
        return;
      }
      const data = (await res.json()) as { preferences?: SmartNotificationPreferences };
      if (data.preferences) {
        setSmartPrefs(normalizeSmartNotificationPreferences(data.preferences));
      }
      showTransientLocalMsg('Notification preferences saved.');
    } catch (err) {
      setSmartPrefs(previous);
      showTransientLocalMsg(
        err instanceof Error
          ? `Failed to save preferences: ${err.message}. Reverted.`
          : 'Network error saving notification preferences. Reverted.'
      );
    } finally {
      setSavingSmartPrefs(false);
    }
  };

  useEffect(() => {
    return () => {
      if (localMsgTimerRef.current !== null) window.clearTimeout(localMsgTimerRef.current);
      if (testSentTimerRef.current !== null) window.clearTimeout(testSentTimerRef.current);
    };
  }, []);

  const showTransientLocalMsg = (msg: string) => {
    setLocalMsg(msg);
    if (localMsgTimerRef.current !== null) window.clearTimeout(localMsgTimerRef.current);
    localMsgTimerRef.current = window.setTimeout(() => {
      setLocalMsg(null);
      localMsgTimerRef.current = null;
    }, 3000);
  };

  const handleTogglePush = async () => {
    if (isRegistered) {
      const ok = await disable();
      if (ok) {
        showTransientLocalMsg('Push notifications disabled on this device.');
      }
    } else {
      const ok = await enable();
      if (ok) {
        showTransientLocalMsg('Device registered for push notifications!');
      }
    }
  };

  const handleSendTest = async () => {
    const ok = await sendTest();
    if (ok) {
      setTestSent(true);
      if (testSentTimerRef.current !== null) window.clearTimeout(testSentTimerRef.current);
      testSentTimerRef.current = window.setTimeout(() => {
        setTestSent(false);
        testSentTimerRef.current = null;
      }, 4000);
    }
  };

  const toggleCategory = (key: string) => {
    onUpdatePrefs({
      ...notificationPrefs,
      [key]: !(notificationPrefs[key] ?? true),
    });
  };

  return (
    <div className="space-y-4 p-5 rounded-2xl border border-[var(--ff-border-color)] bg-[var(--ff-surface)] shadow-sm">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-500">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-semibold text-base">Web Push Notifications (FCM)</h3>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Real-time push notifications for task deadlines, bill reminders, and study revisions
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {supported ? (
            permission === 'granted' ? (
              <span className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" /> Permission Granted
              </span>
            ) : permission === 'denied' ? (
              <span className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 font-medium">
                <ShieldAlert className="w-3.5 h-3.5" /> Blocked in Browser
              </span>
            ) : (
              <span className="text-xs px-3 py-1 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-medium">
                Permission Needed
              </span>
            )
          ) : (
            <span className="text-xs px-3 py-1 rounded-full bg-slate-500/15 text-slate-500 font-medium">
              Unsupported Browser
            </span>
          )}
        </div>
      </div>

      {/* Device Registration & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] text-xs">
        <div className="flex items-center gap-2.5">
          <Laptop className="w-4 h-4 text-[var(--ff-text-muted)]" />
          <span>
            {deviceCount > 0 ? (
              <span className="font-medium text-emerald-500">
                {deviceCount} active device{deviceCount > 1 ? 's' : ''} registered for push
              </span>
            ) : (
              <span className="text-[var(--ff-text-muted)]">No devices currently registered for push</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {supported && permission !== 'denied' && (
            <button
              onClick={handleTogglePush}
              disabled={loading}
              className={`px-3 py-1.5 rounded-lg font-medium transition ${
                isRegistered
                  ? 'bg-rose-500/10 text-rose-500 hover:bg-rose-500/20'
                  : 'bg-[var(--ff-accent)] text-white hover:opacity-90'
              }`}
            >
              {loading ? 'Updating...' : isRegistered ? 'Disable on This Device' : 'Enable on This Device'}
            </button>
          )}

          {isRegistered && (
            <button
              onClick={handleSendTest}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium bg-[var(--ff-surface)] border border-[var(--ff-border-color)] hover:bg-[var(--ff-surface-subtle)] transition"
            >
              <Send className="w-3 h-3" />
              {testSent ? 'Sent!' : 'Send Test Push'}
            </button>
          )}
        </div>
      </div>

      {/* Browser Denied Guidance */}
      {supported && permission === 'denied' && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-400">
          Browser notifications are currently blocked. To enable them later, open your browser&apos;s site settings (lock icon in the address bar) and set <strong>Notifications</strong> to <strong>Allow</strong>, then return here.
        </div>
      )}

      {/* Smart Category Channels (Optional Push Categories Default Disabled) */}
      <div className="space-y-3 pt-2 border-t border-[var(--ff-border-color)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-semibold text-[var(--ff-text-muted)] uppercase tracking-wider">
              Smart Notification Categories &amp; Quiet Hours
            </h4>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Optional push categories stay disabled until you explicitly enable them.
            </p>
          </div>
          {savingSmartPrefs && (
            <span className="text-[11px] text-[var(--ff-text-muted)]">Saving...</span>
          )}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] cursor-pointer">
            <input
              type="checkbox"
              checked={smartPrefs.masterPushEnabled}
              onChange={(e) =>
                void persistSmartPrefs({ ...smartPrefs, masterPushEnabled: e.target.checked })
              }
            />
            <span className="font-medium">FCM Push Notifications</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] cursor-pointer">
            <input
              type="checkbox"
              checked={smartPrefs.masterEmailEnabled}
              onChange={(e) =>
                void persistSmartPrefs({ ...smartPrefs, masterEmailEnabled: e.target.checked })
              }
            />
            <span className="font-medium">Email Notifications</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] cursor-pointer">
            <input
              type="checkbox"
              checked={smartPrefs.inAppEnabled}
              onChange={(e) =>
                void persistSmartPrefs({ ...smartPrefs, inAppEnabled: e.target.checked })
              }
            />
            <span className="font-medium">In-App Center</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] cursor-pointer">
            <Moon className="w-3.5 h-3.5 text-indigo-400" />
            <input
              type="checkbox"
              checked={smartPrefs.quietHours.enabled}
              onChange={(e) =>
                void persistSmartPrefs({
                  ...smartPrefs,
                  quietHours: { ...smartPrefs.quietHours, enabled: e.target.checked },
                })
              }
            />
            <span className="font-medium">
              Quiet Hours ({smartPrefs.quietHours.startHour}:00–{smartPrefs.quietHours.endHour}:00)
            </span>
          </label>
        </div>

        {smartPrefs.quietHours.enabled && (
          <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] text-xs">
            <label className="inline-flex items-center gap-1.5">
              <span>Start hour:</span>
              <select
                value={smartPrefs.quietHours.startHour}
                onChange={(e) =>
                  void persistSmartPrefs({
                    ...smartPrefs,
                    quietHours: { ...smartPrefs.quietHours, startHour: Number(e.target.value) },
                  })
                }
                className="rounded border border-[var(--ff-border-color)] bg-[var(--ff-surface)] px-2 py-1"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
                ))}
              </select>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span>End hour:</span>
              <select
                value={smartPrefs.quietHours.endHour}
                onChange={(e) =>
                  void persistSmartPrefs({
                    ...smartPrefs,
                    quietHours: { ...smartPrefs.quietHours, endHour: Number(e.target.value) },
                  })
                }
                className="rounded border border-[var(--ff-border-color)] bg-[var(--ff-surface)] px-2 py-1"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
                ))}
              </select>
            </label>
            <span className="text-[11px] text-[var(--ff-text-muted)]">TZ: {smartPrefs.quietHours.timezone}</span>
          </div>
        )}

        {/* Privacy Mode & Opt-in Digest */}
        <div className="grid sm:grid-cols-2 gap-2 text-xs">
          <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] cursor-pointer">
            <input
              type="checkbox"
              checked={smartPrefs.privacyMode === 'generic'}
              onChange={(e) =>
                void persistSmartPrefs({
                  ...smartPrefs,
                  privacyMode: e.target.checked ? 'generic' : 'full',
                })
              }
            />
            <span>
              <strong className="block">Lock-Screen Privacy Mode</strong>
              <span className="text-[10px] text-[var(--ff-text-muted)]">
                Hide amounts and private social previews in push alerts
              </span>
            </span>
          </label>
          <div className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] flex flex-wrap items-center gap-3">
            <span className="font-semibold text-[var(--ff-text-primary)]">Digests:</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={smartPrefs.digest.dailySummary}
                onChange={(e) =>
                  void persistSmartPrefs({
                    ...smartPrefs,
                    digest: { ...smartPrefs.digest, dailySummary: e.target.checked },
                  })
                }
              />
              <span>Daily</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={smartPrefs.digest.weeklySummary}
                onChange={(e) =>
                  void persistSmartPrefs({
                    ...smartPrefs,
                    digest: { ...smartPrefs.digest, weeklySummary: e.target.checked },
                  })
                }
              />
              <span>Weekly</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={smartPrefs.digest.missedReminders}
                onChange={(e) =>
                  void persistSmartPrefs({
                    ...smartPrefs,
                    digest: { ...smartPrefs.digest, missedReminders: e.target.checked },
                  })
                }
              />
              <span>Missed</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={smartPrefs.digest.studyRevisionSummary}
                onChange={(e) =>
                  void persistSmartPrefs({
                    ...smartPrefs,
                    digest: { ...smartPrefs.digest, studyRevisionSummary: e.target.checked },
                  })
                }
              />
              <span>Study</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={smartPrefs.digest.rpgAchievementsSummary}
                onChange={(e) =>
                  void persistSmartPrefs({
                    ...smartPrefs,
                    digest: { ...smartPrefs.digest, rpgAchievementsSummary: e.target.checked },
                  })
                }
              />
              <span>RPG</span>
            </label>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {(
            [
              { id: 'study', label: 'Study & Revisions' },
              { id: 'focus', label: 'Focus & Pomodoro' },
              { id: 'rpg', label: 'RPG & Verified XP' },
              { id: 'fitness', label: 'Fitness & Health' },
              { id: 'finance', label: 'Finance & Couple Vaults' },
              { id: 'social', label: 'Social & Study Squads' },
            ] as Array<{ id: SmartNotificationCategory; label: string }>
          ).map((cat) => {
            const pref = smartPrefs.categories[cat.id];
            return (
              <div
                key={cat.id}
                className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-2 text-xs"
              >
                <div className="font-semibold text-[var(--ff-text-primary)]">{cat.label}</div>
                <div className="flex items-center gap-4">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pref.inApp}
                      onChange={(e) =>
                        void persistSmartPrefs({
                          ...smartPrefs,
                          categories: {
                            ...smartPrefs.categories,
                            [cat.id]: { ...pref, inApp: e.target.checked },
                          },
                        })
                      }
                    />
                    <span>In-App</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pref.push}
                      onChange={(e) =>
                        void persistSmartPrefs({
                          ...smartPrefs,
                          categories: {
                            ...smartPrefs.categories,
                            [cat.id]: { ...pref, push: e.target.checked },
                          },
                        })
                      }
                    />
                    <span>Push</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pref.email !== false}
                      onChange={(e) =>
                        void persistSmartPrefs({
                          ...smartPrefs,
                          categories: {
                            ...smartPrefs.categories,
                            [cat.id]: { ...pref, email: e.target.checked },
                          },
                        })
                      }
                    />
                    <span>Email</span>
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        {/* Independent Email Event Categories (Decision 3) */}
        <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--ff-text-primary)]">
              Important Email Categories (Verified email only · separate from FCM Push)
            </span>
            <span className="text-[10px] text-[var(--ff-text-muted)]">
              Security &amp; account deletion emails are mandatory and always enabled.
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {(
              [
                ['messages', 'Personal Messages'],
                ['coupleVault', 'Couple Vault Events'],
                ['studySquad', 'Study Squad'],
                ['xpMilestones', 'XP Milestones'],
                ['missions', 'Special/Limited Missions'],
                ['syllabus', 'Syllabus 25/50/75/100%'],
                ['achievements', 'Badges, Level & Rank'],
                ['streaks', '7/30/100-Day Streaks'],
                ['bossDungeon', 'Boss & Dungeon'],
                ['fitnessPassport', 'Rare+ Fitness Stamps'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={smartPrefs.emailCategories?.[key] !== false}
                  onChange={(e) =>
                    void persistSmartPrefs({
                      ...smartPrefs,
                      emailCategories: {
                        ...smartPrefs.emailCategories,
                        [key]: e.target.checked,
                        security: true,
                      },
                    })
                  }
                />
                <span>{label}</span>
              </label>
            ))}
            <label className="inline-flex items-center gap-1.5 opacity-80 cursor-not-allowed">
              <input type="checkbox" checked disabled />
              <span>Security (Locked On)</span>
            </label>
          </div>
          <div className="pt-2 border-t border-[var(--ff-border-color)] space-y-1.5">
            <div className="text-[11px] font-semibold">Automated Email Reports (Independent of Push)</div>
            <div className="text-[11px] text-[var(--ff-text-muted)]">
              Delivered automatically to your verified account email. No push subscription required.
            </div>
            <div className="flex flex-wrap gap-4 pt-1">
              {(
                [
                  ['dailyReport', 'Daily Email Report'],
                  ['weeklyReport', 'Weekly Email Report'],
                  ['monthlyReport', 'Monthly Email Report'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smartPrefs.emailDigest?.[key] !== false}
                    onChange={(e) =>
                      void persistSmartPrefs({
                        ...smartPrefs,
                        emailDigest: {
                          ...smartPrefs.emailDigest,
                          [key]: e.target.checked,
                        },
                      })
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Push Notification Category Toggles */}
      <div className="space-y-2 pt-2">
        <h4 className="text-xs font-semibold text-[var(--ff-text-muted)] uppercase tracking-wider">
          Notification Rules & Channels
        </h4>
        <div className="grid sm:grid-cols-2 gap-2.5">
          {[
            { key: 'taskDeadlines', label: 'Task Deadline Reminders', desc: 'Alerts when tasks approach or pass due dates' },
            { key: 'upcomingBills', label: 'Upcoming Bill Reminders', desc: 'Lead time alerts before payment due dates' },
            { key: 'overdueBills', label: 'Overdue Bill Alerts', desc: 'Urgent notices for past-due recurring expenses' },
            { key: 'focusCompletion', label: 'Pomodoro Completion', desc: 'Audio chime & push when focus session ends' },
            { key: 'dailyFocusGoal', label: 'Daily Focus Goal Milestones', desc: 'Celebrates hitting your daily target minutes' },
            { key: 'budgetWarnings', label: 'Budget Envelope Warnings', desc: 'Alerts when category spending crosses threshold' },
            { key: 'studyReminders', label: 'Study Spaced Repetition', desc: 'Reminders for daily review ladder deadlines' },
            { key: 'syncFailures', label: 'Google Sheets Sync Failures', desc: 'Immediate alert if background sync encounters an error' },
          ].map(({ key, label, desc }) => (
            <label
              key={key}
              className="flex items-start gap-3 p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] cursor-pointer hover:border-[var(--ff-accent)]/30 transition"
            >
              <input
                type="checkbox"
                checked={notificationPrefs[key] ?? true}
                onChange={() => toggleCategory(key)}
                className="mt-0.5 rounded border-[var(--ff-border-color)]"
              />
              <div className="space-y-0.5">
                <div className="text-xs font-medium">{label}</div>
                <div className="text-[11px] text-[var(--ff-text-muted)] leading-tight">{desc}</div>
              </div>
            </label>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 text-xs text-rose-500 bg-rose-500/10 p-3 rounded-xl">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {localMsg && (
        <div className="flex items-center gap-2 text-xs text-emerald-500 bg-emerald-500/10 p-3 rounded-xl">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{localMsg}</span>
        </div>
      )}
    </div>
  );
};

