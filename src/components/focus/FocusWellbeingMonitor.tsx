import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, Coffee, ShieldAlert, X } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  appendWellbeingEvent,
  formatWellbeingDuration,
  loadBlockerConfig,
  loadCustomSiteRules,
  loadExtensionSnapshot,
  loadPrivacySettings,
  saveExtensionSnapshot,
  type ExtensionSyncSnapshot,
  type WellbeingCategory,
} from '../../lib/digitalWellbeingEngine.ts';
import {
  flushWellbeingSyncQueue,
  getOrCreateWellbeingDeviceId,
  pullWellbeingFromCloud,
  pushWellbeingConfigToCloud,
  pushWellbeingDayToCloud,
} from '../../lib/wellbeingCloudSync.ts';
import {
  createBridgeEnvelope,
  isAllowedWellbeingOrigin,
  MessageDedupeWindow,
  validateWellbeingEnvelope,
  type BridgeMessageType,
} from '../../lib/wellbeing/protocol.ts';
import { haptics } from '../../lib/haptics.ts';
import { api } from '../../lib/api.ts';

interface PendingAwayPrompt {
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
}

const MIN_PROMPT_SECONDS = 10;

function hashOwnerUidForExtension(uid: string): string {
  // Deterministic 64-bit FNV-1a hex tag so raw Firebase UID is never stored in extension storage
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < uid.length; i++) {
    const c = uid.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + 31), 0x01000193) >>> 0;
  }
  return `ff_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function postStrictBridgeMessage(type: BridgeMessageType, payload: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  const origin = window.location.origin;
  if (!isAllowedWellbeingOrigin(origin)) return;
  const env = createBridgeEnvelope({
    type,
    sender: 'focusflow_app',
    payload,
  });
  // Exact targetOrigin — never wildcard '*'
  window.postMessage(env, origin);
}

export const FocusWellbeingMonitor: React.FC = () => {
  const {
    isRunning,
    timerMode,
    timeLeft,
    activeStudySubjectCode,
    firebaseUser,
    user,
    settings,
    showToast,
  } = useApp();

  const activeUid = firebaseUser?.uid || user?.id || null;
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const isWorkFocusActive = isRunning && timerMode === 'work';
  const isBreakActive = isRunning && timerMode !== 'work';

  const leftAtRef = useRef<number | null>(null);
  const lastCloudPushMsRef = useRef<number>(0);
  const wasSignedInRef = useRef<boolean>(false);
  const dedupeRef = useRef<MessageDedupeWindow>(new MessageDedupeWindow(400));
  const [pendingPrompt, setPendingPrompt] = useState<PendingAwayPrompt | null>(null);
  const focusStateRef = useRef({
    isRunning: isWorkFocusActive,
    isBreak: isBreakActive,
    timerMode,
    secondsLeft: timeLeft,
    subjectCode: activeStudySubjectCode || null,
    dateStr: getTodayDateString(tz),
  });
  focusStateRef.current = {
    isRunning: isWorkFocusActive,
    isBreak: isBreakActive,
    timerMode,
    secondsLeft: timeLeft,
    subjectCode: activeStudySubjectCode || null,
    dateStr: getTodayDateString(tz),
  };

  // 0. Pull user-wise Digital Wellbeing & Blocker config from Firestore + fallback connect summary
  useEffect(() => {
    if (!activeUid) return;
    const todayStr = getTodayDateString(tz);

    const pullSummaryFallback = async () => {
      if (!firebaseUser) return;
      try {
        const token = await firebaseUser.getIdToken();
        if (!token) return;
        const res = await fetch(`/api/wellbeing/connect/summary?dateStr=${encodeURIComponent(todayStr)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          extensionSnapshot?: ExtensionSyncSnapshot | null;
        } | null;
        if (!data?.ok || !data.extensionSnapshot) return;

        const existing = loadExtensionSnapshot(activeUid, todayStr);
        const byDomain = new Map<string, ExtensionSyncSnapshot['domains'][number]>();
        for (const d of existing?.domains || []) {
          if (d?.domain) byDomain.set(d.domain, { ...d });
        }
        for (const d of data.extensionSnapshot.domains || []) {
          if (!d?.domain) continue;
          const prev = byDomain.get(d.domain);
          if (!prev || (d.seconds || 0) > (prev.seconds || 0)) {
            byDomain.set(d.domain, { ...d });
          }
        }
        const merged: ExtensionSyncSnapshot = {
          ...(existing || data.extensionSnapshot),
          ...data.extensionSnapshot,
          dateStr: todayStr,
          domains: Array.from(byDomain.values()).sort((a, b) => (b.seconds || 0) - (a.seconds || 0)),
          idleSeconds: Math.max(existing?.idleSeconds || 0, data.extensionSnapshot.idleSeconds || 0),
        };
        saveExtensionSnapshot(activeUid, merged);
      } catch {
        // ignore network/offline errors
      }
    };

    void pullWellbeingFromCloud(activeUid, todayStr)
      .then(() => flushWellbeingSyncQueue(activeUid))
      .then(() => pullSummaryFallback());

    const summaryTimer = window.setInterval(() => {
      void pullSummaryFallback();
    }, 60_000);

    const onOnline = () => {
      void pullWellbeingFromCloud(activeUid, todayStr)
        .then(() => flushWellbeingSyncQueue(activeUid))
        .then(() => pullSummaryFallback());
    };
    const onRemoteReset = (ev: Event) => {
      const dateStr = (ev as CustomEvent<{ dateStr?: string }>).detail?.dateStr;
      postStrictBridgeMessage('FF_WB_CLEAR_LOCAL_HISTORY', dateStr ? { dateStr } : {});
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('ff:wellbeing-remote-reset', onRemoteReset);
    return () => {
      window.clearInterval(summaryTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('ff:wellbeing-remote-reset', onRemoteReset);
    };
  }, [activeUid, firebaseUser, tz]);

  // 1. Broadcast live Focus & Break state to Chrome Extension + Cross-Profile Server
  useEffect(() => {
    postStrictBridgeMessage('FF_WB_FOCUS_STATE', {
      isRunning: isWorkFocusActive,
      isBreak: isBreakActive,
      timerMode,
      secondsLeft: timeLeft,
      subjectCode: activeStudySubjectCode || null,
      dateStr: getTodayDateString(tz),
    });
  }, [isWorkFocusActive, isBreakActive, timerMode, timeLeft, activeStudySubjectCode, tz]);

  useEffect(() => {
    if (!firebaseUser) return;
    const pushFocusStateToServer = async () => {
      try {
        const token = await firebaseUser.getIdToken();
        if (!token) return;
        await fetch('/api/wellbeing/connect/focus-state', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            isRunning: focusStateRef.current.isRunning,
            isBreak: focusStateRef.current.isBreak,
            subjectCode: focusStateRef.current.subjectCode,
            secondsLeft: focusStateRef.current.secondsLeft,
          }),
        });
      } catch {
        // ignore transient network error
      }
    };

    void pushFocusStateToServer();
    if (!isRunning) return;
    const heartbeat = window.setInterval(() => {
      void pushFocusStateToServer();
    }, 25_000);
    return () => window.clearInterval(heartbeat);
    // Intentionally omit `timeLeft` so we push immediately on start/pause/break/subject change and every 25s heartbeat
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser, isRunning, isWorkFocusActive, isBreakActive, activeStudySubjectCode]);

  // 2. Sync Custom Site Rules, Blocker Config, and Privacy Settings to Extension + Cloud
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const pushConfig = () => {
      const rules = loadCustomSiteRules(activeUid);
      const blockerConfig = loadBlockerConfig(activeUid);
      const privacySettings = loadPrivacySettings(activeUid);
      postStrictBridgeMessage('FF_WB_SYNC_RULES', { rules });
      postStrictBridgeMessage('FF_WB_SYNC_BLOCKER', { blockerConfig });
      postStrictBridgeMessage('FF_WB_SYNC_PRIVACY', { privacySettings });
    };
    pushConfig();
    const onUpdated = () => {
      pushConfig();
      const now = Date.now();
      if (now - lastCloudPushMsRef.current > 15000) {
        lastCloudPushMsRef.current = now;
        void pushWellbeingConfigToCloud(activeUid);
        void pushWellbeingDayToCloud(activeUid, getTodayDateString(tz));
      }
    };
    window.addEventListener('ff:wellbeing-updated', onUpdated);
    return () => window.removeEventListener('ff:wellbeing-updated', onUpdated);
  }, [activeUid, tz]);

  // 3. Strict Protocol v2.0 Extension Bridge Listener + Handshake + 1-Click Account Pairing
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const pageOrigin = window.location.origin;

    const sendAccountPair = () => {
      if (!firebaseUser?.uid) return;
      const ownerHash = hashOwnerUidForExtension(firebaseUser.uid);
      const displayName = firebaseUser.displayName || user?.name || 'FocusFlow User';
      const email = firebaseUser.email || user?.email || '';
      postStrictBridgeMessage('FF_WB_PAIR_DEVICE', {
        deviceToken: getOrCreateWellbeingDeviceId(),
        pairedOwnerHash: ownerHash,
        displayName,
        email,
      });
      // Also push direct Firebase auth session so background Firestore sync works when FocusFlow tab closes
      void firebaseUser
        .getIdToken()
        .then((idToken) => {
          const refreshToken = (firebaseUser as unknown as { refreshToken?: string }).refreshToken || '';
          postStrictBridgeMessage('FF_WB_GOOGLE_AUTH_SESSION', {
            uid: firebaseUser.uid,
            ownerUidHash: ownerHash,
            email,
            displayName,
            idToken,
            refreshToken,
            expiresAtMs: Date.now() + 55 * 60 * 1000,
          });
        })
        .catch(() => {});
    };

    if (firebaseUser?.uid) {
      wasSignedInRef.current = true;
    } else if (wasSignedInRef.current) {
      wasSignedInRef.current = false;
      postStrictBridgeMessage('FF_WB_UNPAIR_DEVICE', {});
    }

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== pageOrigin) return;
      const validation = validateWellbeingEnvelope({
        origin: event.origin,
        expectedSender: 'focusflow_extension',
        raw: event.data,
        dedupeWindow: dedupeRef.current,
      });
      if (!validation.ok || !validation.envelope) return;

      const { type, payload } = validation.envelope;
      if (type === 'FF_WB_HANDSHAKE_ACK') {
        sendAccountPair();
        postStrictBridgeMessage('FF_WB_FOCUS_STATE', focusStateRef.current);
      } else if (type === 'FF_WB_PAIR_ACK') {
        if (payload?.ok && window.location.search.includes('wellbeing_pair=1')) {
          const url = new URL(window.location.href);
          url.searchParams.delete('wellbeing_pair');
          window.history.replaceState({}, '', url.toString());
          const label = firebaseUser?.email || firebaseUser?.displayName || 'FocusFlow Account';
          showToast(`Extension linked to ${label}`, 'success');
        }
      } else if (type === 'FF_WB_SNAPSHOT_RESPONSE') {
        const snap = payload.snapshot as ExtensionSyncSnapshot | undefined;
        if (snap && Array.isArray(snap.domains)) {
          const dStr = snap.dateStr || getTodayDateString(tz);
          saveExtensionSnapshot(activeUid, {
            dateStr: dStr,
            syncedAt: snap.syncedAt || new Date().toISOString(),
            domains: snap.domains,
            idleSeconds: snap.idleSeconds,
            extensionVersion: snap.extensionVersion,
            shieldEnabled: snap.shieldEnabled,
            shieldEvents: snap.shieldEvents,
            deviceId: snap.deviceId,
          });
          // Also persist recent past days (e.g. yesterday after midnight rollover)
          const recentDays = (snap as unknown as {
            recentDays?: Record<string, { dateStr: string; domains: ExtensionSyncSnapshot['domains']; idleSeconds?: number }>;
          }).recentDays;
          if (recentDays && typeof recentDays === 'object') {
            for (const pastDay of Object.values(recentDays)) {
              if (pastDay && pastDay.dateStr && Array.isArray(pastDay.domains)) {
                saveExtensionSnapshot(activeUid, {
                  dateStr: pastDay.dateStr,
                  syncedAt: snap.syncedAt || new Date().toISOString(),
                  domains: pastDay.domains,
                  idleSeconds: pastDay.idleSeconds || 0,
                  extensionVersion: snap.extensionVersion,
                  shieldEnabled: snap.shieldEnabled,
                  deviceId: snap.deviceId,
                });
              }
            }
          }
          const pendingCaptures = (snap as unknown as {
            pendingCaptures?: Array<{
              id: string;
              kind: 'task' | 'revision';
              title: string;
              url?: string;
              domain?: string;
              selectionText?: string;
            }>;
          }).pendingCaptures;
          if (Array.isArray(pendingCaptures) && pendingCaptures.length > 0) {
            void Promise.allSettled(
              pendingCaptures.map(async (cap) => {
                if (cap.kind === 'revision') {
                  await api.saveStudyRevision({
                    subjectCode: activeStudySubjectCode || 'GENERAL',
                    topicTitle: cap.title,
                    notes: [cap.selectionText, cap.url].filter(Boolean).join('\n'),
                    status: 'due',
                    nextReviewDate: dStr,
                  } as Record<string, unknown>);
                } else {
                  await api.createTask({
                    title: cap.title,
                    description: [cap.selectionText, cap.url].filter(Boolean).join('\n'),
                    status: 'pending',
                    priority: 'medium',
                    category: 'study',
                    dueDate: dStr,
                  } as Record<string, unknown>);
                }
                return cap.id;
              })
            ).then((results) => {
              const doneIds = results
                .filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled')
                .map((r) => r.value);
              if (doneIds.length > 0) {
                postStrictBridgeMessage('FF_WB_CONSUME_CAPTURES', { ids: doneIds });
                showToast(`Captured ${doneIds.length} item${doneIds.length === 1 ? '' : 's'} from browser!`, 'success');
              }
            });
          }
        }
      }
    };

    // Sync today's Safe-to-Spend to Shopping Guard
    void api.getDashboard().then((dash) => {
      if (!dash) return;
      const now = new Date();
      const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      const daysLeft = Math.max(1, daysInMonth - now.getDate() + 1);
      const safeToSpend = Math.max(0, Math.round((Number(dash.remainingBalancePaise || 0) / 100) / daysLeft));
      postStrictBridgeMessage('FF_WB_SYNC_FINANCE', {
        safeToSpend,
        currency: settings?.currency || 'INR',
      });
    }).catch(() => {});

    window.addEventListener('message', onMessage);
    postStrictBridgeMessage('FF_WB_HANDSHAKE_INIT', { clientVersion: '2.0.0' });
    if (firebaseUser?.uid) {
      sendAccountPair();
    }
    return () => window.removeEventListener('message', onMessage);
  }, [activeUid, tz, firebaseUser?.uid, firebaseUser?.displayName, firebaseUser?.email, user?.name, user?.email, showToast]);

  // 4. Page Visibility API away-time tracker during active Focus Work sessions
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const handleVisibilityChange = () => {
      const privacy = loadPrivacySettings(activeUid);
      if (!privacy.trackingEnabled) return;

      if (document.visibilityState === 'hidden') {
        if (isWorkFocusActive) {
          leftAtRef.current = Date.now();
        }
      } else if (document.visibilityState === 'visible') {
        const startedMs = leftAtRef.current;
        leftAtRef.current = null;
        if (!startedMs || !isWorkFocusActive) return;

        const endedMs = Date.now();
        const durationSeconds = Math.round((endedMs - startedMs) / 1000);
        if (durationSeconds >= MIN_PROMPT_SECONDS) {
          setPendingPrompt({
            startedAt: new Date(startedMs).toISOString(),
            endedAt: new Date(endedMs).toISOString(),
            durationSeconds,
          });
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [isWorkFocusActive, activeUid]);

  useEffect(() => {
    if (!isWorkFocusActive) {
      leftAtRef.current = null;
    }
  }, [isWorkFocusActive]);

  const handleTagAway = (category: WellbeingCategory) => {
    if (!pendingPrompt) return;
    haptics.tap();
    const todayStr = getTodayDateString(tz);
    appendWellbeingEvent(activeUid, {
      id: `wb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dateStr: todayStr,
      startedAt: pendingPrompt.startedAt,
      endedAt: pendingPrompt.endedAt,
      durationSeconds: pendingPrompt.durationSeconds,
      category,
      source: 'visibility',
      subjectCode: activeStudySubjectCode || undefined,
    });
    void pushWellbeingDayToCloud(activeUid, todayStr);
    const label =
      category === 'study'
        ? 'Study / Reference'
        : category === 'social' || category === 'waste'
          ? 'Time Waste'
          : 'Quick Break';
    showToast(
      `Logged ${formatWellbeingDuration(pendingPrompt.durationSeconds)} as ${label}`,
      category === 'social' || category === 'waste' ? 'info' : 'success'
    );
    setPendingPrompt(null);
  };

  return (
    <AnimatePresence>
      {pendingPrompt && (
        <motion.div
          key="wellbeing-away-prompt"
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.96 }}
          transition={{ duration: 0.2 }}
          className="fixed bottom-[calc(5.2rem+env(safe-area-inset-bottom))] lg:bottom-20 right-3 sm:right-5 z-[65] max-w-sm w-[calc(100vw-1.5rem)] rounded-2xl border border-[var(--ff-border-strong)] bg-[var(--ff-surface-elevated)] shadow-2xl p-3.5 backdrop-blur-xl"
          role="dialog"
          aria-label="Tag away time during focus session"
        >
          <div className="flex items-start justify-between gap-2 mb-2.5">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ff-accent-text)]">
                Digital Wellbeing Check-In
              </div>
              <p className="text-xs text-[var(--ff-text-primary)] mt-0.5">
                Away for{' '}
                <span className="font-mono font-bold">
                  {formatWellbeingDuration(pendingPrompt.durationSeconds)}
                </span>{' '}
                during Focus — what was it for?
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPendingPrompt(null)}
              className="p-1 rounded-lg text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-muted)]"
              aria-label="Dismiss check-in"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => handleTagAway('study')}
              className="flex flex-col items-center justify-center gap-1 py-2 px-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 transition-colors text-[11px] font-semibold"
            >
              <BookOpen className="w-4 h-4" />
              <span>Study / Docs</span>
            </button>

            <button
              type="button"
              onClick={() => handleTagAway('social')}
              className="flex flex-col items-center justify-center gap-1 py-2 px-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 transition-colors text-[11px] font-semibold"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>Time Waste</span>
            </button>

            <button
              type="button"
              onClick={() => handleTagAway('break')}
              className="flex flex-col items-center justify-center gap-1 py-2 px-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 transition-colors text-[11px] font-semibold"
            >
              <Coffee className="w-4 h-4" />
              <span>Break</span>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
