/**
 * Digital Wellbeing 2.0 Engine (100% deterministic, zero-AI).
 *
 * Categories:
 *   - 'study'         (academic docs, coding practice, NPTEL, study YouTube lectures)
 *   - 'productivity'  (docs, sheets, calendar, email, design/engineering tools)
 *   - 'social'        (Instagram, X, Facebook, WhatsApp Web, Discord, Reddit)
 *   - 'entertainment' (Netflix, Hotstar, Twitch, YouTube Shorts, gaming/memes)
 *   - 'neutral'       (unknown or general browsing)
 *   - 'custom'        (user-defined custom category)
 *   - Legacy aliases 'waste' (maps to distraction) and 'break' (neutral recharge) preserved.
 *
 * Focus Integrity 2.0 Mathematical Formula:
 *   productiveSec  = activeFocusSec + studySec + 0.85 * productivitySec
 *   distractionSec = socialSec + entertainmentSec + legacyWasteSec
 *   classifiedSec  = activeFocusSec + studySec + productivitySec + distractionSec + neutralSec
 *   If classifiedSec < MIN_INTEGRITY_COVERAGE_SECONDS (300s = 5 min):
 *     status = 'insufficient_data', scorePct = null
 *   Else:
 *     denom = productiveSec + distractionSec + 0.25 * neutralSec
 *     scorePct = clamp(0, 100, round((productiveSec / denom) * 100))
 *   Untracked, idle, and missing time are NEVER counted as productive.
 */

export type WellbeingCategory =
  | 'study'
  | 'productivity'
  | 'social'
  | 'entertainment'
  | 'neutral'
  | 'custom'
  | 'waste'
  | 'break';

export type CanonicalCategory =
  | 'study'
  | 'productivity'
  | 'social'
  | 'entertainment'
  | 'neutral'
  | 'custom';

export interface WellbeingAwayEvent {
  id: string;
  dateStr: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  category: WellbeingCategory;
  source: 'visibility' | 'extension';
  domain?: string;
  title?: string;
  subjectCode?: string;
}

export interface CustomSiteRule {
  domain: string;
  category: CanonicalCategory | 'waste';
  dailyLimitMinutes?: number;
  priority?: number;
}

export interface ScheduledFocusWindow {
  enabled: boolean;
  startHHMM: string; // e.g. "09:00"
  endHHMM: string;   // e.g. "12:00"
  daysOfWeek: number[]; // 0=Sun..6=Sat
}

export interface BlockerConfig {
  studyOnlyMode: boolean;
  strictNoBypass: boolean;
  youtubeShortsBlocked: boolean;
  blockedDomains: string[];
  allowlistDomains: string[];
  schedule: ScheduledFocusWindow;
}

export interface WellbeingPrivacySettings {
  trackingEnabled: boolean;
  /** Raw page titles are strictly opt-in and DISABLED by default. */
  captureTitles: boolean;
  cloudSyncEnabled: boolean;
  localRetentionDays: 7 | 14 | 30 | 90;
  excludedDomains: string[];
}

export interface ShieldEventRecord {
  id: string;
  timestamp: string;
  domain: string;
  action: 'blocked' | 'temp_allow_5m' | 'manual_override' | 'break_unlock';
  reason: 'focus_session' | 'study_only' | 'daily_limit' | 'scheduled_focus' | 'shorts_guard';
}

export interface ExtensionDomainStat {
  domain: string;
  seconds: number;
  category: WellbeingCategory;
  visits: number;
  lastTitle?: string;
  hourlySeconds?: Record<string, number>;
}

export interface ExtensionSyncSnapshot {
  dateStr: string;
  syncedAt: string;
  domains: ExtensionDomainStat[];
  idleSeconds?: number;
  extensionVersion?: string;
  shieldEnabled?: boolean;
  shieldEvents?: ShieldEventRecord[];
  deviceId?: string;
}

export interface DailyLimitAlert {
  domain: string;
  usedSeconds: number;
  limitMinutes: number;
  exceeded: boolean;
}

export interface FocusIntegrityResult {
  status: 'ready' | 'insufficient_data';
  scorePct: number | null;
  classifiedSeconds: number;
  productiveSeconds: number;
  distractionSeconds: number;
  neutralSeconds: number;
  idleSeconds: number;
  coverageRatio: number;
}

export interface DailyWellbeingSummary {
  dateStr: string;
  studyAwaySeconds: number;
  productivitySeconds: number;
  socialSeconds: number;
  entertainmentSeconds: number;
  wasteSeconds: number;
  breakSeconds: number;
  neutralSeconds: number;
  idleSeconds: number;
  tabSwitchCount: number;
  focusIntegrityPct: number;
  integrity: FocusIntegrityResult;
  topDomains: ExtensionDomainStat[];
  wasteDomains: ExtensionDomainStat[];
  extensionConnected: boolean;
  lastSyncedAt: string | null;
  shieldEnabled: boolean;
  limitAlerts: DailyLimitAlert[];
  shieldEvents: ShieldEventRecord[];
}

export interface WellbeingDayTrend {
  dateStr: string;
  dayLabel: string;
  studySeconds: number;
  productivitySeconds: number;
  wasteSeconds: number;
  studyMinutes: number;
  wasteMinutes: number;
}

export interface MultiRangeWellbeingInsights {
  days: WellbeingDayTrend[];
  totalStudySeconds: number;
  totalProductivitySeconds: number;
  totalWasteSeconds: number;
  peakDistractionHourLabel: string | null;
  peakDistractionPct: number;
  focusStreakDays: number;
}

export interface HourlyActivityBucket {
  hour: number;
  label: string;
  studySeconds: number;
  wasteSeconds: number;
}

export const MIN_INTEGRITY_COVERAGE_SECONDS = 300; // 5 minutes minimum tracked data

export const STUDY_DOMAINS = [
  'github.com',
  'leetcode.com',
  'geeksforgeeks.org',
  'stackoverflow.com',
  'nptel.ac.in',
  'coursera.org',
  'udemy.com',
  'khanacademy.org',
  'developer.mozilla.org',
  'w3schools.com',
  'codeforces.com',
  'codechef.com',
  'hackerrank.com',
  'overleaf.com',
  'arxiv.org',
  'wikipedia.org',
  'colab.research.google.com',
  'kaggle.com',
  'brilliant.org',
  'mit.edu',
  'gateoverflow.in',
];

export const PRODUCTIVITY_DOMAINS = [
  'docs.google.com',
  'sheets.google.com',
  'slides.google.com',
  'drive.google.com',
  'calendar.google.com',
  'notion.so',
  'linear.app',
  'figma.com',
  'vercel.com',
  'console.firebase.google.com',
];

export const SOCIAL_DOMAINS = [
  'instagram.com',
  'facebook.com',
  'x.com',
  'twitter.com',
  'reddit.com',
  'snapchat.com',
  'web.whatsapp.com',
  'discord.com',
  'pinterest.com',
  'threads.net',
];

export const ENTERTAINMENT_DOMAINS = [
  'tiktok.com',
  'netflix.com',
  'hotstar.com',
  'jiocinema.com',
  'primevideo.com',
  'twitch.tv',
  '9gag.com',
  'spotify.com',
];

/** Backward-compatible combined distraction list */
export const WASTE_DOMAINS = [...SOCIAL_DOMAINS, ...ENTERTAINMENT_DOMAINS];

export const DEFAULT_STUDY_TITLE_KEYWORDS = [
  'dbms',
  'coa',
  'gate',
  'lecture',
  'tutorial',
  'dsa',
  'algorithm',
  'data structure',
  'python',
  'sql',
  'operating system',
  'computer network',
  'compiler',
  'discrete math',
  'course',
  'exam',
  'coding',
  'react',
  'typescript',
  'javascript',
  'nptel',
  'one shot',
  'full course',
  'revision',
  'pyq',
  'syllabus',
];

export const DEFAULT_BLOCKER_CONFIG: BlockerConfig = {
  studyOnlyMode: false,
  strictNoBypass: false,
  youtubeShortsBlocked: true,
  blockedDomains: ['instagram.com', 'facebook.com', 'x.com', 'reddit.com', 'netflix.com', 'hotstar.com'],
  allowlistDomains: ['github.com', 'leetcode.com', 'docs.google.com', 'nptel.ac.in'],
  schedule: {
    enabled: false,
    startHHMM: '09:00',
    endHHMM: '12:00',
    daysOfWeek: [1, 2, 3, 4, 5],
  },
};

export const DEFAULT_PRIVACY_SETTINGS: WellbeingPrivacySettings = {
  trackingEnabled: true,
  captureTitles: false, // Opt-in only, disabled by default
  cloudSyncEnabled: true,
  localRetentionDays: 30,
  excludedDomains: [],
};

export function normalizeWellbeingDomain(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split(':')[0];
}

export function isDistractionCategory(cat: WellbeingCategory): boolean {
  return cat === 'waste' || cat === 'social' || cat === 'entertainment';
}

export function isProductiveCategory(cat: WellbeingCategory): boolean {
  return cat === 'study' || cat === 'productivity';
}

/**
 * Deterministic Classification Engine 2.0.
 * Priority order:
 *   1. User custom rules (sorted by rule.priority descending)
 *   2. YouTube Shorts detection (/shorts/) -> 'entertainment'
 *   3. YouTube Lecture keyword match (ONLY when title matching is permitted) -> 'study'
 *   4. Built-in Study / Productivity / Social / Entertainment domain lists
 *   5. Unknown domains -> 'neutral'
 */
export function classifyDomainAndTitle(
  rawDomain: string,
  title = '',
  url = '',
  customStudyKeywords: string[] = [],
  customRules: CustomSiteRule[] = [],
  allowTitleMatching = true
): WellbeingCategory {
  const domain = normalizeWellbeingDomain(rawDomain);
  if (!domain) return 'neutral';

  // 1. User custom rules with explicit priority
  const sortedRules = [...customRules].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const matchedRule = sortedRules.find(
    (r) => r && r.domain && (domain === r.domain || domain.endsWith(`.${r.domain}`))
  );
  if (matchedRule) {
    return matchedRule.category;
  }

  const lowerUrl = (url || '').toLowerCase();
  const lowerTitle = allowTitleMatching ? (title || '').toLowerCase() : '';

  // 2 & 3. YouTube smart rules
  if (domain === 'youtube.com' || domain === 'm.youtube.com' || domain === 'youtu.be') {
    if (lowerUrl.includes('/shorts/') || lowerTitle.includes('#shorts')) {
      return 'entertainment';
    }
    if (allowTitleMatching && lowerTitle) {
      const keywords = [...DEFAULT_STUDY_TITLE_KEYWORDS, ...customStudyKeywords.map((k) => k.toLowerCase())];
      if (keywords.some((kw) => kw && lowerTitle.includes(kw))) {
        return 'study';
      }
    }
    return 'neutral';
  }

  // 4. Built-in domain lists
  if (STUDY_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) {
    return 'study';
  }
  if (PRODUCTIVITY_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) {
    return 'productivity';
  }
  if (SOCIAL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) {
    return 'social';
  }
  if (ENTERTAINMENT_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) {
    return 'entertainment';
  }

  return 'neutral';
}

/**
 * Reliable Focus Integrity 2.0 calculator.
 * Never counts untracked, idle, or missing time as productive.
 * Returns `status: 'insufficient_data'` when classified activity < 5 minutes.
 */
export function computeFocusIntegrity2(params: {
  activeFocusSeconds: number;
  studySeconds: number;
  productivitySeconds: number;
  distractionSeconds: number;
  neutralSeconds: number;
  idleSeconds?: number;
  unknownSeconds?: number;
  reconciledUnionSeconds?: number;
  desktopCompanionActive?: boolean;
}): FocusIntegrityResult & {
  coverageLabel: 'Full device tracking coverage' | 'Browser tracking coverage';
  desktopCompanionActive: boolean;
} {
  const activeFocusSeconds = Math.max(0, Math.round(params.activeFocusSeconds || 0));
  const studySeconds = Math.max(0, Math.round(params.studySeconds || 0));
  const productivitySeconds = Math.max(0, Math.round(params.productivitySeconds || 0));
  const distractionSeconds = Math.max(0, Math.round(params.distractionSeconds || 0));
  const neutralSeconds = Math.max(0, Math.round(params.neutralSeconds || 0));
  const idleSeconds = Math.max(0, Math.round(params.idleSeconds || 0));
  const unknownSeconds = Math.max(0, Math.round(params.unknownSeconds || 0));
  const desktopCompanionActive = Boolean(params.desktopCompanionActive);
  const coverageLabel = desktopCompanionActive
    ? 'Full device tracking coverage'
    : 'Browser tracking coverage';

  // Prevent double-counting when Focus Timer overlaps with Study/Productivity observation (G1)
  const rawClassified =
    activeFocusSeconds + studySeconds + productivitySeconds + distractionSeconds + neutralSeconds;
  const classifiedSeconds =
    params.reconciledUnionSeconds !== undefined
      ? Math.min(rawClassified, Math.max(0, Math.round(params.reconciledUnionSeconds)))
      : Math.max(activeFocusSeconds, studySeconds + productivitySeconds) +
        distractionSeconds +
        neutralSeconds;

  const totalObserved = classifiedSeconds + idleSeconds + unknownSeconds;
  const coverageRatio = totalObserved > 0 ? Math.round((classifiedSeconds / totalObserved) * 100) / 100 : 0;

  const nonOverlappingStudyAndProd =
    params.reconciledUnionSeconds !== undefined
      ? Math.min(
          Math.max(activeFocusSeconds, studySeconds + Math.round(productivitySeconds * 0.85)),
          classifiedSeconds
        )
      : Math.max(activeFocusSeconds, studySeconds + Math.round(productivitySeconds * 0.85));
  const productiveSeconds = Math.round(nonOverlappingStudyAndProd);

  if (classifiedSeconds < MIN_INTEGRITY_COVERAGE_SECONDS) {
    return {
      status: 'insufficient_data',
      scorePct: null,
      classifiedSeconds,
      productiveSeconds,
      distractionSeconds,
      neutralSeconds,
      idleSeconds,
      coverageRatio,
      coverageLabel,
      desktopCompanionActive,
    };
  }

  const denom = productiveSeconds + distractionSeconds + neutralSeconds * 0.25;
  const scorePct =
    denom > 0 ? Math.max(0, Math.min(100, Math.round((productiveSeconds / denom) * 100))) : 0;

  return {
    status: 'ready',
    scorePct,
    classifiedSeconds,
    productiveSeconds,
    distractionSeconds,
    neutralSeconds,
    idleSeconds,
    coverageRatio,
    coverageLabel,
    desktopCompanionActive,
  };
}

const EVENTS_KEY_PREFIX = 'ff_wellbeing_events_v1_';
const EXT_KEY_PREFIX = 'ff_wellbeing_ext_v1_';
const RULES_KEY_PREFIX = 'ff_wellbeing_rules_v1_';
const BLOCKER_KEY_PREFIX = 'ff_wellbeing_blocker_v1_';
const PRIVACY_KEY_PREFIX = 'ff_wellbeing_privacy_v2_';

function storageKey(prefix: string, uid?: string | null): string {
  return `${prefix}${uid || 'guest'}`;
}

export function loadWellbeingEvents(uid?: string | null): WellbeingAwayEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey(EVENTS_KEY_PREFIX, uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWellbeingEvents(uid: string | null | undefined, events: WellbeingAwayEvent[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(EVENTS_KEY_PREFIX, uid), JSON.stringify(events.slice(0, 500)));
    window.dispatchEvent(new CustomEvent('ff:wellbeing-updated'));
  } catch {
    // ignore quota errors
  }
}

export function appendWellbeingEvent(uid: string | null | undefined, event: WellbeingAwayEvent): WellbeingAwayEvent[] {
  const existing = loadWellbeingEvents(uid);
  const next = [event, ...existing.filter((e) => e.id !== event.id)].slice(0, 500);
  saveWellbeingEvents(uid, next);
  return next;
}

export function clearTodayWellbeingEvents(uid: string | null | undefined, dateStr: string): void {
  if (typeof window === 'undefined') return;
  try {
    const remaining = loadWellbeingEvents(uid).filter((e) => e.dateStr !== dateStr);
    window.localStorage.setItem(storageKey(EVENTS_KEY_PREFIX, uid), JSON.stringify(remaining));
    window.localStorage.removeItem(`${storageKey(EXT_KEY_PREFIX, uid)}_${dateStr}`);
    window.dispatchEvent(new CustomEvent('ff:wellbeing-updated'));
  } catch {
    // ignore storage errors
  }
}

export function clearAllLocalWellbeingHistory(uid: string | null | undefined): number {
  if (typeof window === 'undefined') return 0;
  let removed = 0;
  try {
    const extPrefix = `${storageKey(EXT_KEY_PREFIX, uid)}_`;
    const keysToRemove: string[] = [
      storageKey(EVENTS_KEY_PREFIX, uid),
      `ff_wb2_last_sync_${uid || 'guest'}`,
      `ff_wb2_sync_queue_v2_${uid || 'guest'}`,
      `ff_wb2_sync_quarantine_v1_${uid || 'guest'}`,
    ];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(extPrefix)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      if (window.localStorage.getItem(k) !== null) {
        window.localStorage.removeItem(k);
        removed++;
      }
    }
    window.dispatchEvent(new CustomEvent('ff:wellbeing-updated'));
  } catch {
    // ignore
  }
  return removed;
}

export interface LocalDeletionProtocolResult {
  webClearedCount: number;
  indexedDbCleared: boolean;
  extensionAcknowledged: boolean;
  partial: boolean;
  deletionGeneration: number;
}

/**
 * Versioned Clear Local History protocol (E2/E3):
 *   1. Bumps deletion generation so queued events from older generations cannot resurrect.
 *   2. Clears web localStorage + IndexedDB wellbeing stores (preserving user preferences).
 *   3. Sends authenticated, origin-validated `FF_WB_CLEAR_LOCAL_HISTORY` to the extension
 *      and reports partial deletion if the extension does not acknowledge.
 */
export async function clearLocalWellbeingHistoryFull(
  uid: string | null | undefined,
  options?: { extensionTimeoutMs?: number }
): Promise<LocalDeletionProtocolResult> {
  const { bumpDeletionGeneration } = await import('./wellbeing/offlineSyncQueue.ts');
  const { createBridgeEnvelope, isAllowedWellbeingOrigin, validateWellbeingEnvelope } = await import(
    './wellbeing/protocol.ts'
  );

  const safeUid = uid || 'guest';
  const deletionGeneration = bumpDeletionGeneration(safeUid);
  const webClearedCount = clearAllLocalWellbeingHistory(uid);

  let indexedDbCleared = false;
  if (typeof indexedDB !== 'undefined') {
    try {
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase(`ff_wellbeing_history_${safeUid}`);
        req.onsuccess = () => {
          indexedDbCleared = true;
          resolve();
        };
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
    } catch {
      indexedDbCleared = false;
    }
  }

  let extensionAcknowledged = false;
  if (typeof window !== 'undefined' && isAllowedWellbeingOrigin(window.location.origin)) {
    const origin = window.location.origin;
    const reqEnv = createBridgeEnvelope({
      type: 'FF_WB_CLEAR_LOCAL_HISTORY',
      sender: 'focusflow_app',
      payload: { deletionGeneration },
    });
    extensionAcknowledged = await new Promise<boolean>((resolve) => {
      const timeoutMs = options?.extensionTimeoutMs ?? 1200;
      const timer = window.setTimeout(() => {
        window.removeEventListener('message', onMsg);
        resolve(false);
      }, timeoutMs);

      const onMsg = (ev: MessageEvent) => {
        if (ev.source !== window || ev.origin !== origin) return;
        const val = validateWellbeingEnvelope({
          origin: ev.origin,
          expectedSender: 'focusflow_extension',
          raw: ev.data,
        });
        if (!val.ok || !val.envelope) return;
        if (
          val.envelope.type === 'FF_WB_CLEAR_LOCAL_ACK' &&
          val.envelope.requestId === reqEnv.messageId &&
          Boolean((val.envelope.payload as Record<string, unknown>)?.ok)
        ) {
          window.clearTimeout(timer);
          window.removeEventListener('message', onMsg);
          resolve(true);
        }
      };

      window.addEventListener('message', onMsg);
      window.postMessage(reqEnv, origin);
    });
  }

  return {
    webClearedCount,
    indexedDbCleared,
    extensionAcknowledged,
    partial: !extensionAcknowledged,
    deletionGeneration,
  };
}

export function loadCustomSiteRules(uid?: string | null): CustomSiteRule[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey(RULES_KEY_PREFIX, uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomSiteRules(uid: string | null | undefined, rules: CustomSiteRule[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(RULES_KEY_PREFIX, uid), JSON.stringify(rules));
    window.dispatchEvent(new CustomEvent('ff:wellbeing-updated'));
  } catch {
    // ignore quota errors
  }
}

export function upsertCustomSiteRule(
  uid: string | null | undefined,
  rule: CustomSiteRule
): CustomSiteRule[] {
  const cleanDomain = normalizeWellbeingDomain(rule.domain);
  if (!cleanDomain) return loadCustomSiteRules(uid);
  const cleanRule: CustomSiteRule = {
    domain: cleanDomain,
    category: rule.category,
    priority: typeof rule.priority === 'number' ? rule.priority : 10,
    dailyLimitMinutes:
      typeof rule.dailyLimitMinutes === 'number' && rule.dailyLimitMinutes > 0
        ? Math.round(rule.dailyLimitMinutes)
        : undefined,
  };
  const existing = loadCustomSiteRules(uid).filter((r) => r.domain !== cleanDomain);
  const next = [cleanRule, ...existing].slice(0, 60);
  saveCustomSiteRules(uid, next);
  return next;
}

export function removeCustomSiteRule(uid: string | null | undefined, domain: string): CustomSiteRule[] {
  const clean = normalizeWellbeingDomain(domain);
  const next = loadCustomSiteRules(uid).filter((r) => r.domain !== clean);
  saveCustomSiteRules(uid, next);
  return next;
}

export function loadBlockerConfig(uid?: string | null): BlockerConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_BLOCKER_CONFIG };
  try {
    const raw = window.localStorage.getItem(storageKey(BLOCKER_KEY_PREFIX, uid));
    if (!raw) return { ...DEFAULT_BLOCKER_CONFIG };
    const parsed = JSON.parse(raw) as Partial<BlockerConfig>;
    return {
      studyOnlyMode: Boolean(parsed.studyOnlyMode),
      strictNoBypass: Boolean(parsed.strictNoBypass),
      youtubeShortsBlocked: parsed.youtubeShortsBlocked !== undefined ? Boolean(parsed.youtubeShortsBlocked) : true,
      blockedDomains: Array.isArray(parsed.blockedDomains)
        ? parsed.blockedDomains.map(normalizeWellbeingDomain).filter(Boolean)
        : [...DEFAULT_BLOCKER_CONFIG.blockedDomains],
      allowlistDomains: Array.isArray(parsed.allowlistDomains)
        ? parsed.allowlistDomains.map(normalizeWellbeingDomain).filter(Boolean)
        : [...DEFAULT_BLOCKER_CONFIG.allowlistDomains],
      schedule: parsed.schedule
        ? {
            enabled: Boolean(parsed.schedule.enabled),
            startHHMM: parsed.schedule.startHHMM || '09:00',
            endHHMM: parsed.schedule.endHHMM || '12:00',
            daysOfWeek: Array.isArray(parsed.schedule.daysOfWeek) ? parsed.schedule.daysOfWeek : [1, 2, 3, 4, 5],
          }
        : { ...DEFAULT_BLOCKER_CONFIG.schedule },
    };
  } catch {
    return { ...DEFAULT_BLOCKER_CONFIG };
  }
}

export function saveBlockerConfig(uid: string | null | undefined, config: BlockerConfig): BlockerConfig {
  const clean: BlockerConfig = {
    studyOnlyMode: Boolean(config.studyOnlyMode),
    strictNoBypass: Boolean(config.strictNoBypass),
    youtubeShortsBlocked: Boolean(config.youtubeShortsBlocked),
    blockedDomains: Array.from(
      new Set((config.blockedDomains || []).map(normalizeWellbeingDomain).filter(Boolean))
    ).slice(0, 80),
    allowlistDomains: Array.from(
      new Set((config.allowlistDomains || []).map(normalizeWellbeingDomain).filter(Boolean))
    ).slice(0, 80),
    schedule: {
      enabled: Boolean(config.schedule?.enabled),
      startHHMM: config.schedule?.startHHMM || '09:00',
      endHHMM: config.schedule?.endHHMM || '12:00',
      daysOfWeek: Array.isArray(config.schedule?.daysOfWeek) ? config.schedule.daysOfWeek : [1, 2, 3, 4, 5],
    },
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey(BLOCKER_KEY_PREFIX, uid), JSON.stringify(clean));
      window.dispatchEvent(new CustomEvent('ff:wellbeing-updated'));
    } catch {
      // ignore quota errors
    }
  }
  return clean;
}

export function loadPrivacySettings(uid?: string | null): WellbeingPrivacySettings {
  if (typeof window === 'undefined') return { ...DEFAULT_PRIVACY_SETTINGS };
  try {
    const raw = window.localStorage.getItem(storageKey(PRIVACY_KEY_PREFIX, uid));
    if (!raw) return { ...DEFAULT_PRIVACY_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<WellbeingPrivacySettings>;
    const ret = parsed.localRetentionDays;
    return {
      trackingEnabled: parsed.trackingEnabled !== undefined ? Boolean(parsed.trackingEnabled) : true,
      captureTitles: Boolean(parsed.captureTitles), // strict opt-in, default false
      cloudSyncEnabled: parsed.cloudSyncEnabled !== undefined ? Boolean(parsed.cloudSyncEnabled) : true,
      localRetentionDays: ret === 7 || ret === 14 || ret === 30 || ret === 90 ? ret : 30,
      excludedDomains: Array.isArray(parsed.excludedDomains)
        ? parsed.excludedDomains.map(normalizeWellbeingDomain).filter(Boolean)
        : [],
    };
  } catch {
    return { ...DEFAULT_PRIVACY_SETTINGS };
  }
}

export function savePrivacySettings(
  uid: string | null | undefined,
  settings: WellbeingPrivacySettings
): WellbeingPrivacySettings {
  const clean: WellbeingPrivacySettings = {
    trackingEnabled: Boolean(settings.trackingEnabled),
    captureTitles: Boolean(settings.captureTitles),
    cloudSyncEnabled: Boolean(settings.cloudSyncEnabled),
    localRetentionDays: settings.localRetentionDays,
    excludedDomains: Array.from(
      new Set((settings.excludedDomains || []).map(normalizeWellbeingDomain).filter(Boolean))
    ).slice(0, 60),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey(PRIVACY_KEY_PREFIX, uid), JSON.stringify(clean));
      window.dispatchEvent(new CustomEvent('ff:wellbeing-updated'));
    } catch {
      // ignore
    }
  }
  return clean;
}

export function estimateWellbeingStorageBytes(uid?: string | null): number {
  if (typeof window === 'undefined') return 0;
  let bytes = 0;
  const userSuffix = uid || 'guest';
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      if (key.startsWith('ff_wellbeing_') || key.startsWith('ff_wb2_')) {
        if (key.includes(userSuffix)) {
          const val = window.localStorage.getItem(key) || '';
          bytes += (key.length + val.length) * 2;
        }
      }
    }
  } catch {
    // ignore
  }
  return bytes;
}

export function loadExtensionSnapshot(uid: string | null | undefined, dateStr: string): ExtensionSyncSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${storageKey(EXT_KEY_PREFIX, uid)}_${dateStr}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ExtensionSyncSnapshot;
    if (!parsed || !Array.isArray(parsed.domains)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveExtensionSnapshot(uid: string | null | undefined, snapshot: ExtensionSyncSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${storageKey(EXT_KEY_PREFIX, uid)}_${snapshot.dateStr}`,
      JSON.stringify(snapshot)
    );
    window.dispatchEvent(new CustomEvent('ff:wellbeing-updated'));
  } catch {
    // ignore quota errors
  }
}

export function computeDailyWellbeingSummary(params: {
  events: WellbeingAwayEvent[];
  extensionSnapshot: ExtensionSyncSnapshot | null;
  focusMinutesToday: number;
  dateStr: string;
  customRules?: CustomSiteRule[];
}): DailyWellbeingSummary {
  const { events, extensionSnapshot, focusMinutesToday, dateStr, customRules = [] } = params;
  const todayEvents = events.filter((e) => e.dateStr === dateStr);

  let studyAwaySeconds = 0;
  let productivitySeconds = 0;
  let socialSeconds = 0;
  let entertainmentSeconds = 0;
  let legacyWasteSeconds = 0;
  let breakSeconds = 0;
  let neutralSeconds = 0;

  for (const ev of todayEvents) {
    const secs = Math.max(0, Math.round(ev.durationSeconds || 0));
    if (ev.category === 'study') studyAwaySeconds += secs;
    else if (ev.category === 'productivity') productivitySeconds += secs;
    else if (ev.category === 'social') socialSeconds += secs;
    else if (ev.category === 'entertainment') entertainmentSeconds += secs;
    else if (ev.category === 'waste') legacyWasteSeconds += secs;
    else if (ev.category === 'break') breakSeconds += secs;
    else neutralSeconds += secs;
  }

  let topDomains: ExtensionDomainStat[] = [];
  let wasteDomains: ExtensionDomainStat[] = [];
  const limitAlerts: DailyLimitAlert[] = [];
  const extConnected = Boolean(extensionSnapshot && extensionSnapshot.dateStr === dateStr);
  const idleSeconds = Math.max(0, Math.round(extensionSnapshot?.idleSeconds || 0));

  if (extConnected && extensionSnapshot) {
    let extStudy = 0;
    let extProd = 0;
    let extSocial = 0;
    let extEnt = 0;
    let extLegacyWaste = 0;
    let extNeutral = 0;

    const reclassified = extensionSnapshot.domains.map((d) => {
      const sortedRules = [...customRules].sort((a, b) => (b.priority || 0) - (a.priority || 0));
      const rule = sortedRules.find((r) => d.domain === r.domain || d.domain.endsWith(`.${r.domain}`));
      const effectiveCategory: WellbeingCategory = rule ? rule.category : d.category;
      if (rule?.dailyLimitMinutes && rule.dailyLimitMinutes > 0) {
        const limitSecs = rule.dailyLimitMinutes * 60;
        limitAlerts.push({
          domain: d.domain,
          usedSeconds: Math.max(0, Math.round(d.seconds || 0)),
          limitMinutes: rule.dailyLimitMinutes,
          exceeded: d.seconds >= limitSecs,
        });
      }
      return { ...d, category: effectiveCategory };
    });

    for (const d of reclassified) {
      const secs = Math.max(0, Math.round(d.seconds || 0));
      if (d.category === 'study') extStudy += secs;
      else if (d.category === 'productivity') extProd += secs;
      else if (d.category === 'social') extSocial += secs;
      else if (d.category === 'entertainment') extEnt += secs;
      else if (d.category === 'waste') extLegacyWaste += secs;
      else extNeutral += secs;
    }

    studyAwaySeconds = Math.max(studyAwaySeconds, extStudy);
    productivitySeconds = Math.max(productivitySeconds, extProd);
    socialSeconds = Math.max(socialSeconds, extSocial);
    entertainmentSeconds = Math.max(entertainmentSeconds, extEnt);
    legacyWasteSeconds = Math.max(legacyWasteSeconds, extLegacyWaste);
    neutralSeconds = Math.max(neutralSeconds, extNeutral);

    topDomains = reclassified
      .filter((d) => d.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 8);

    wasteDomains = reclassified
      .filter((d) => isDistractionCategory(d.category) && d.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 6);
  }

  const wasteSeconds = socialSeconds + entertainmentSeconds + legacyWasteSeconds;

  const integrity = computeFocusIntegrity2({
    activeFocusSeconds: Math.max(0, Math.round(focusMinutesToday * 60)),
    studySeconds: studyAwaySeconds,
    productivitySeconds,
    distractionSeconds: wasteSeconds,
    neutralSeconds,
    idleSeconds,
  });

  // Backward-compatible numeric score (0 when insufficient data is handled by UI via integrity.status)
  const focusIntegrityPct = integrity.scorePct ?? 0;

  return {
    dateStr,
    studyAwaySeconds,
    productivitySeconds,
    socialSeconds,
    entertainmentSeconds,
    wasteSeconds,
    breakSeconds,
    neutralSeconds,
    idleSeconds,
    tabSwitchCount: todayEvents.length,
    focusIntegrityPct,
    integrity,
    topDomains,
    wasteDomains,
    extensionConnected: extConnected,
    lastSyncedAt: extensionSnapshot?.syncedAt ?? null,
    shieldEnabled: Boolean(extensionSnapshot?.shieldEnabled),
    limitAlerts,
    shieldEvents: Array.isArray(extensionSnapshot?.shieldEvents) ? extensionSnapshot.shieldEvents : [],
  };
}

export function shiftWellbeingDateStr(baseDateStr: string, offsetDays: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function shortWeekdayLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getUTCDay()] || '';
}

function formatHourWindow(hour: number): string {
  const fmt = (h: number) => {
    const normalized = ((h % 24) + 24) % 24;
    const suffix = normalized >= 12 ? 'PM' : 'AM';
    const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
    return `${h12} ${suffix}`;
  };
  return `${fmt(hour)} – ${fmt(hour + 2)}`;
}

export function computeMultiRangeWellbeing(params: {
  events: WellbeingAwayEvent[];
  snapshotsByDate?: Record<string, ExtensionSyncSnapshot | null>;
  todayStr: string;
  rangeDays: 7 | 30;
}): MultiRangeWellbeingInsights {
  const { events, snapshotsByDate = {}, todayStr, rangeDays } = params;
  const days: WellbeingDayTrend[] = [];
  const dateSet = new Set<string>();

  for (let offset = -(rangeDays - 1); offset <= 0; offset++) {
    const dStr = shiftWellbeingDateStr(todayStr, offset);
    dateSet.add(dStr);
    let studySeconds = 0;
    let productivitySeconds = 0;
    let wasteSeconds = 0;

    for (const ev of events) {
      if (ev.dateStr !== dStr) continue;
      const secs = Math.max(0, Math.round(ev.durationSeconds || 0));
      if (ev.category === 'study') studySeconds += secs;
      else if (ev.category === 'productivity') productivitySeconds += secs;
      else if (isDistractionCategory(ev.category)) wasteSeconds += secs;
    }

    const snap = snapshotsByDate[dStr];
    if (snap && Array.isArray(snap.domains)) {
      let extStudy = 0;
      let extProd = 0;
      let extWaste = 0;
      for (const dom of snap.domains) {
        const secs = Math.max(0, Math.round(dom.seconds || 0));
        if (dom.category === 'study') extStudy += secs;
        else if (dom.category === 'productivity') extProd += secs;
        else if (isDistractionCategory(dom.category)) extWaste += secs;
      }
      studySeconds = Math.max(studySeconds, extStudy);
      productivitySeconds = Math.max(productivitySeconds, extProd);
      wasteSeconds = Math.max(wasteSeconds, extWaste);
    }

    days.push({
      dateStr: dStr,
      dayLabel: rangeDays === 7 ? shortWeekdayLabel(dStr) : dStr.slice(8),
      studySeconds,
      productivitySeconds,
      wasteSeconds,
      studyMinutes: Math.round(((studySeconds + productivitySeconds) / 60) * 10) / 10,
      wasteMinutes: Math.round((wasteSeconds / 60) * 10) / 10,
    });
  }

  // Peak 2-hour distraction window (reconcile events vs extension per-day per-hour via Math.max to avoid double-counting)
  const eventHourWaste = new Map<string, number>();
  for (const ev of events) {
    if (!isDistractionCategory(ev.category) || !dateSet.has(ev.dateStr)) continue;
    const ms = Date.parse(ev.startedAt);
    if (!Number.isFinite(ms)) continue;
    const hr = new Date(ms).getHours();
    const key = `${ev.dateStr}|${hr}`;
    const secs = Math.max(0, Math.round(ev.durationSeconds || 0));
    eventHourWaste.set(key, (eventHourWaste.get(key) || 0) + secs);
  }

  const extHourWaste = new Map<string, number>();
  for (const dayItem of days) {
    const snap = params.snapshotsByDate?.[dayItem.dateStr];
    if (!snap || !Array.isArray(snap.domains)) continue;
    for (const dom of snap.domains) {
      if (!isDistractionCategory(dom.category) || !dom.hourlySeconds) continue;
      for (const [hKey, secsVal] of Object.entries(dom.hourlySeconds)) {
        const hr = Number(hKey);
        if (!Number.isFinite(hr) || hr < 0 || hr > 23) continue;
        const key = `${dayItem.dateStr}|${hr}`;
        const secs = Math.max(0, Math.round(secsVal || 0));
        extHourWaste.set(key, (extHourWaste.get(key) || 0) + secs);
      }
    }
  }

  const bucketSeconds = new Map<number, number>();
  let totalEventWaste = 0;
  const allHourKeys = new Set([...eventHourWaste.keys(), ...extHourWaste.keys()]);
  for (const key of allHourKeys) {
    const hr = Number(key.split('|')[1]);
    const bucket = Math.floor(hr / 2) * 2;
    const reconciled = Math.max(eventHourWaste.get(key) || 0, extHourWaste.get(key) || 0);
    bucketSeconds.set(bucket, (bucketSeconds.get(bucket) || 0) + reconciled);
    totalEventWaste += reconciled;
  }

  let peakBucket: number | null = null;
  let peakSecs = 0;
  for (const [bucket, secs] of bucketSeconds.entries()) {
    if (secs > peakSecs) {
      peakSecs = secs;
      peakBucket = bucket;
    }
  }

  // Focus streak: consecutive days ending today where productive >= waste and productive > 0
  let focusStreakDays = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (d.studySeconds + d.productivitySeconds > 0 && d.studySeconds + d.productivitySeconds >= d.wasteSeconds) {
      focusStreakDays++;
    } else if (i < days.length - 1) {
      break;
    }
  }

  return {
    days,
    totalStudySeconds: days.reduce((acc, d) => acc + d.studySeconds, 0),
    totalProductivitySeconds: days.reduce((acc, d) => acc + d.productivitySeconds, 0),
    totalWasteSeconds: days.reduce((acc, d) => acc + d.wasteSeconds, 0),
    peakDistractionHourLabel: peakBucket !== null ? formatHourWindow(peakBucket) : null,
    peakDistractionPct: totalEventWaste > 0 ? Math.round((peakSecs / totalEventWaste) * 100) : 0,
    focusStreakDays,
  };
}

/** Backward-compatible alias for 7-day trend callers */
export function compute7DayWellbeingTrend(params: {
  events: WellbeingAwayEvent[];
  snapshotsByDate?: Record<string, ExtensionSyncSnapshot | null>;
  todayStr: string;
}) {
  const res = computeMultiRangeWellbeing({ ...params, rangeDays: 7 });
  return {
    days: res.days,
    totalWeekStudySeconds: res.totalStudySeconds,
    totalWeekWasteSeconds: res.totalWasteSeconds,
    peakDistractionHourLabel: res.peakDistractionHourLabel,
    peakDistractionPct: res.peakDistractionPct,
    focusStreakDays: res.focusStreakDays,
  };
}

export function computeHourlyActivity24h(params: {
  events: WellbeingAwayEvent[];
  extensionSnapshot: ExtensionSyncSnapshot | null;
  dateStr: string;
}): HourlyActivityBucket[] {
  const buckets: HourlyActivityBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    studySeconds: 0,
    wasteSeconds: 0,
  }));

  for (const ev of params.events) {
    if (ev.dateStr !== params.dateStr) continue;
    const ms = Date.parse(ev.startedAt);
    if (!Number.isFinite(ms)) continue;
    const h = new Date(ms).getHours();
    const secs = Math.max(0, Math.round(ev.durationSeconds || 0));
    if (isProductiveCategory(ev.category)) buckets[h].studySeconds += secs;
    else if (isDistractionCategory(ev.category)) buckets[h].wasteSeconds += secs;
  }

  if (params.extensionSnapshot && params.extensionSnapshot.dateStr === params.dateStr) {
    for (const dom of params.extensionSnapshot.domains) {
      if (!dom.hourlySeconds) continue;
      for (const [hKey, secsVal] of Object.entries(dom.hourlySeconds)) {
        const h = Number(hKey);
        if (!Number.isFinite(h) || h < 0 || h > 23) continue;
        const secs = Math.max(0, Math.round(secsVal || 0));
        if (isProductiveCategory(dom.category)) buckets[h].studySeconds += secs;
        else if (isDistractionCategory(dom.category)) buckets[h].wasteSeconds += secs;
      }
    }
  }

  return buckets;
}

export function formatWellbeingDuration(totalSeconds: number): string {
  const secs = Math.max(0, Math.round(totalSeconds));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  if (mins < 60) return remSecs > 0 ? `${mins}m ${remSecs}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

/**
 * Opens a clean, self-contained printable HTML report window (triggers browser Save as PDF).
 * Uses safe escaping — never injects raw untrusted HTML.
 */
export function openPrintableWellbeingPdfReport(params: {
  summary: DailyWellbeingSummary;
  weekly: MultiRangeWellbeingInsights;
  userName?: string;
}): boolean {
  if (typeof window === 'undefined') return false;
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const { summary, weekly, userName } = params;
  const integrityText =
    summary.integrity.status === 'ready' && summary.integrity.scorePct !== null
      ? `${summary.integrity.scorePct}%`
      : 'Insufficient Data (<5m)';

  const rowsHtml = summary.topDomains
    .map(
      (d) =>
        `<tr><td>${esc(d.domain)}</td><td style="text-transform:uppercase;font-weight:600">${esc(d.category)}</td><td style="text-align:right;font-family:monospace">${esc(formatWellbeingDuration(d.seconds))}</td></tr>`
    )
    .join('');

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>FocusFlow Digital Wellbeing Report — ${esc(summary.dateStr)}</title><style>
    body{font-family:Inter,system-ui,sans-serif;color:#0f172a;padding:32px;max-width:780px;margin:0 auto;}
    h1{font-size:20px;margin:0 0 4px;} .sub{color:#475569;font-size:12px;margin-bottom:20px;}
    .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:24px;}
    .box{border:1px solid #e2e8f0;border-radius:10px;padding:12px;}
    .lbl{font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;}
    .val{font-size:18px;font-weight:700;font-family:monospace;margin-top:4px;}
    table{width:100%;border-collapse:collapse;font-size:12px;margin-top:10px;}
    th,td{border-bottom:1px solid #e2e8f0;padding:8px 6px;text-align:left;}
    th{color:#475569;font-size:11px;text-transform:uppercase;}
    .foot{margin-top:28px;font-size:11px;color:#64748b;}
  </style></head><body>
    <h1>FocusFlow Digital Wellbeing 2.0 Report</h1>
    <div class="sub">Date: ${esc(summary.dateStr)}${userName ? ` · User: ${esc(userName)}` : ''} · Generated ${esc(new Date().toLocaleString())}</div>
    <div class="grid">
      <div class="box"><div class="lbl">Focus Integrity</div><div class="val">${esc(integrityText)}</div></div>
      <div class="box"><div class="lbl">Study Away</div><div class="val">${esc(formatWellbeingDuration(summary.studyAwaySeconds))}</div></div>
      <div class="box"><div class="lbl">Productivity</div><div class="val">${esc(formatWellbeingDuration(summary.productivitySeconds))}</div></div>
      <div class="box"><div class="lbl">Time Waste</div><div class="val">${esc(formatWellbeingDuration(summary.wasteSeconds))}</div></div>
    </div>
    <h3>${weekly.days.length}-Day Totals</h3>
    <p style="font-size:13px;">Study: <strong>${esc(formatWellbeingDuration(weekly.totalStudySeconds))}</strong> · Productivity: <strong>${esc(formatWellbeingDuration(weekly.totalProductivitySeconds))}</strong> · Time Waste: <strong>${esc(formatWellbeingDuration(weekly.totalWasteSeconds))}</strong> · Focus Streak: <strong>${weekly.focusStreakDays}d</strong></p>
    <h3>Top Domains (${esc(summary.dateStr)})</h3>
    <table><thead><tr><th>Domain</th><th>Category</th><th style="text-align:right">Duration</th></tr></thead><tbody>${rowsHtml || '<tr><td colspan="3">No domain records logged today.</td></tr>'}</tbody></table>
    <div class="foot">100% deterministic local-first report · FocusFlow & Finance Digital Wellbeing 2.0</div>
  </body></html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank', 'noopener,noreferrer,width=860,height=720');
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  if (!w) return false;
  return true;
}
