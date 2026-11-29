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

  // 0. Pull user-wise Digital Wellbeing & Blocker config from Firestore + flush offline queue on reconnect
  useEffect(() => {
    if (!activeUid) return;
    const todayStr = getTodayDateString(tz);
    void pullWellbeingFromCloud(activeUid, todayStr).then(() => flushWellbeingSyncQueue(activeUid));

    const onOnline = () => {
      void flushWellbeingSyncQueue(activeUid);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [activeUid, tz]);

  // 1. Broadcast live Focus & Break state to Chrome Extension via strict protocol v2.0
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
        }
      }
    };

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
          className="fixed bottom-[calc(5.2rem+env(safe-area-inset-bottom))] lg:bottom-6 right-4 z-[65] max-w-sm w-[calc(100vw-2rem)] rounded-2xl border border-[var(--ff-border-strong)] bg-[var(--ff-surface-elevated)] shadow-2xl p-3.5 backdrop-blur-xl"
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
