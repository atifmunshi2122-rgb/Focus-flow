// FocusFlow Digital Wellbeing 2.0 — Background Service Worker (Manifest V3)
importScripts('nativeClient.js');
const nativeClient = self.FocusFlowNativeClient ? self.FocusFlowNativeClient.createNativeClient(chrome.runtime) : null;
self.__focusflowNativeClient = nativeClient;
// 100% local, deterministic, zero-AI.
// Features:
//   - Persistent active session in chrome.storage.local (survives SW sleep & browser restart)
//   - Serialized storage mutex preventing concurrent flush / reset races
//   - Local midnight + hourly bucket splitting with negative clock-skew protection
//   - Durable recovery journal
//   - 6-category classification (study, productivity, social, entertainment, neutral, custom)
//   - Privacy-first: raw titles opt-in (disabled by default), never stores full URLs/queries
//   - Advanced Focus Shield: allowlist, blocklist, Study-Only, Scheduled Focus, Daily Limits,
//     YouTube Shorts guard, Break auto-unlock, persistent 5m temp permissions, Shield history.

const STUDY_DOMAINS = [
  'github.com', 'leetcode.com', 'geeksforgeeks.org', 'stackoverflow.com',
  'nptel.ac.in', 'coursera.org', 'udemy.com', 'khanacademy.org',
  'developer.mozilla.org', 'w3schools.com', 'codeforces.com', 'codechef.com',
  'hackerrank.com', 'overleaf.com', 'arxiv.org', 'wikipedia.org',
  'colab.research.google.com', 'kaggle.com', 'brilliant.org', 'gateoverflow.in', 'mit.edu',
];

const PRODUCTIVITY_DOMAINS = [
  'docs.google.com', 'sheets.google.com', 'slides.google.com', 'drive.google.com',
  'calendar.google.com', 'notion.so', 'linear.app', 'figma.com', 'vercel.com',
  'console.firebase.google.com',
];

const SOCIAL_DOMAINS = [
  'instagram.com', 'facebook.com', 'x.com', 'twitter.com', 'reddit.com',
  'snapchat.com', 'web.whatsapp.com', 'discord.com', 'pinterest.com', 'threads.net',
];

const ENTERTAINMENT_DOMAINS = [
  'tiktok.com', 'netflix.com', 'hotstar.com', 'jiocinema.com',
  'primevideo.com', 'twitch.tv', '9gag.com', 'spotify.com',
];

const STUDY_TITLE_KEYWORDS = [
  'dbms', 'coa', 'gate', 'lecture', 'tutorial', 'dsa', 'algorithm',
  'data structure', 'python', 'sql', 'operating system', 'computer network',
  'compiler', 'discrete math', 'course', 'exam', 'coding', 'react',
  'typescript', 'javascript', 'nptel', 'one shot', 'full course', 'revision', 'pyq', 'syllabus',
];

const IGNORED_DOMAINS = ['localhost', '127.0.0.1', 'newtab', 'extensions'];

// Serialized storage mutex chain to guarantee concurrency safety
let storageMutex = Promise.resolve();
function withStorageLock(fn) {
  const next = storageMutex.then(fn, fn);
  storageMutex = next.catch(() => {});
  return next;
}

function getLocalDateStr(epochMs = Date.now()) {
  const dt = new Date(epochMs);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function normalizeDomain(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split(':')[0];
}

function extractDomain(url) {
  try {
    const parsed = new URL(url);
    if (!parsed.protocol.startsWith('http')) return '';
    return parsed.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

function isFocusFlowDomain(domain) {
  if (!domain) return false;
  return (
    domain === 'localhost' ||
    domain === '127.0.0.1' ||
    domain === 'focus-flow-by-atif.vercel.app' ||
    domain === 'focus-flow-by-atif.web.app' ||
    domain === 'focus-flow-by-atif.firebaseapp.com'
  );
}

function isDistractionCategory(cat) {
  return cat === 'social' || cat === 'entertainment' || cat === 'waste';
}

function classifySite(domain, title = '', url = '', customRules = [], allowTitleMatching = false) {
  if (!domain) return 'neutral';

  const sortedRules = [...(customRules || [])].sort((a, b) => (b.priority || 0) - (a.priority || 0));
  const matchedRule = sortedRules.find(
    (r) => r && r.domain && (domain === r.domain || domain.endsWith(`.${r.domain}`))
  );
  if (matchedRule && matchedRule.category) {
    return matchedRule.category;
  }

  const lowerUrl = (url || '').toLowerCase();
  const lowerTitle = allowTitleMatching ? (title || '').toLowerCase() : '';

  if (domain === 'youtube.com' || domain === 'm.youtube.com' || domain === 'youtu.be') {
    if (lowerUrl.includes('/shorts/') || lowerTitle.includes('#shorts')) {
      return 'entertainment';
    }
    if (allowTitleMatching && lowerTitle && STUDY_TITLE_KEYWORDS.some((kw) => lowerTitle.includes(kw))) {
      return 'study';
    }
    return 'neutral';
  }

  if (STUDY_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return 'study';
  if (PRODUCTIVITY_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return 'productivity';
  if (SOCIAL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return 'social';
  if (ENTERTAINMENT_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return 'entertainment';
  return 'neutral';
}

/**
 * Splits [startMs, endMs] across local midnight and hourly boundaries (up to 72h).
 */
function splitByLocalDateAndHour(startMs, endMs) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];
  const cappedEnd = Math.min(endMs, startMs + 72 * 3600 * 1000);
  const segments = [];
  let cursor = startMs;
  let guard = 0;

  while (cursor < cappedEnd && guard < 200) {
    guard++;
    const dt = new Date(cursor);
    const nextHourBoundary = new Date(
      dt.getFullYear(),
      dt.getMonth(),
      dt.getDate(),
      dt.getHours() + 1,
      0,
      0,
      0
    ).getTime();
    const sliceEnd = Math.min(cappedEnd, Math.max(nextHourBoundary, cursor + 1000));
    const seconds = Math.round((sliceEnd - cursor) / 1000);
    if (seconds > 0) {
      segments.push({
        dateStr: getLocalDateStr(cursor),
        hour: dt.getHours(),
        seconds,
      });
    }
    cursor = sliceEnd;
  }
  return segments;
}

function isWithinScheduledFocus(schedule, now = new Date()) {
  if (!schedule || !schedule.enabled) return false;
  const days = Array.isArray(schedule.daysOfWeek) ? schedule.daysOfWeek : [];
  const parseMin = (hhmm) => {
    const [h, m] = String(hhmm || '').split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
    return h * 60 + m;
  };
  const startM = parseMin(schedule.startHHMM);
  const endM = parseMin(schedule.endHHMM);
  if (startM < 0 || endM < 0) return false;
  const curM = now.getHours() * 60 + now.getMinutes();
  if (startM <= endM) {
    if (days.length > 0 && !days.includes(now.getDay())) return false;
    return curM >= startM && curM < endM;
  }
  // Overnight schedule: e.g. 22:00 - 02:00
  if (curM >= startM) {
    return days.length === 0 || days.includes(now.getDay());
  }
  if (curM < endM) {
    const yesterday = (now.getDay() + 6) % 7;
    return days.length === 0 || days.includes(yesterday);
  }
  return false;
}

async function getStore() {
  const data = await chrome.storage.local.get([
    'deviceId',
    'activeSession',
    'wellbeingByDate',
    'idleByDate',
    'shieldEnabled',
    'focusRunning',
    'isBreak',
    'focusSubject',
    'focusSecondsLeft',
    'customRules',
    'blockerConfig',
    'privacySettings',
    'tempPermissions',
    'shieldEvents',
    'lastAppSyncAt',
  ]);

  let deviceId = data.deviceId;
  if (!deviceId) {
    deviceId = `ext_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    await chrome.storage.local.set({ deviceId });
  }

  const bc = data.blockerConfig || {};
  const priv = data.privacySettings || {};

  return {
    deviceId,
    activeSession: data.activeSession || null,
    wellbeingByDate: data.wellbeingByDate || {},
    idleByDate: data.idleByDate || {},
    shieldEnabled: data.shieldEnabled !== undefined ? Boolean(data.shieldEnabled) : true,
    focusRunning: Boolean(data.focusRunning),
    isBreak: Boolean(data.isBreak),
    focusSubject: data.focusSubject || null,
    focusSecondsLeft: Number(data.focusSecondsLeft || 0),
    customRules: Array.isArray(data.customRules) ? data.customRules : [],
    blockerConfig: {
      studyOnlyMode: Boolean(bc.studyOnlyMode),
      strictNoBypass: Boolean(bc.strictNoBypass),
      youtubeShortsBlocked: bc.youtubeShortsBlocked !== undefined ? Boolean(bc.youtubeShortsBlocked) : true,
      blockedDomains: Array.isArray(bc.blockedDomains)
        ? bc.blockedDomains.map(normalizeDomain).filter(Boolean)
        : ['instagram.com', 'facebook.com', 'x.com', 'reddit.com', 'netflix.com', 'hotstar.com'],
      allowlistDomains: Array.isArray(bc.allowlistDomains)
        ? bc.allowlistDomains.map(normalizeDomain).filter(Boolean)
        : ['github.com', 'leetcode.com', 'docs.google.com', 'nptel.ac.in'],
      schedule: bc.schedule || { enabled: false, startHHMM: '09:00', endHHMM: '12:00', daysOfWeek: [1, 2, 3, 4, 5] },
    },
    privacySettings: {
      trackingEnabled: priv.trackingEnabled !== undefined ? Boolean(priv.trackingEnabled) : true,
      captureTitles: Boolean(priv.captureTitles), // opt-in, default false
      localRetentionDays: Number(priv.localRetentionDays || 30),
      excludedDomains: Array.isArray(priv.excludedDomains)
        ? priv.excludedDomains.map(normalizeDomain).filter(Boolean)
        : [],
    },
    tempPermissions: data.tempPermissions && typeof data.tempPermissions === 'object' ? data.tempPermissions : {},
    shieldEvents: Array.isArray(data.shieldEvents) ? data.shieldEvents : [],
    lastAppSyncAt: data.lastAppSyncAt || null,
  };
}

async function updateToolbarBadge(store) {
  try {
    if (!store.privacySettings.trackingEnabled) {
      await chrome.action.setBadgeText({ text: 'OFF' });
      await chrome.action.setBadgeBackgroundColor({ color: '#64748b' });
      return;
    }
    const sess = store.activeSession;
    if (sess && sess.trackingState === 'active_foreground' && isDistractionCategory(sess.category)) {
      await chrome.action.setBadgeText({ text: '!' });
      await chrome.action.setBadgeBackgroundColor({ color: '#e11d48' });
      return;
    }
    if (store.focusRunning && !store.isBreak) {
      const mins = Math.max(1, Math.ceil((store.focusSecondsLeft || 60) / 60));
      await chrome.action.setBadgeText({ text: `${mins}m` });
      await chrome.action.setBadgeBackgroundColor({ color: '#4f46e5' });
      return;
    }
    if (store.isBreak) {
      await chrome.action.setBadgeText({ text: 'BRK' });
      await chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
      return;
    }
    await chrome.action.setBadgeText({ text: '' });
  } catch {
    // ignore
  }
}

async function flushActiveSessionUnlocked() {
  const store = await getStore();
  const sess = store.activeSession;
  if (!sess || !sess.domain || !sess.lastAccountedMs) return store;

  const nowMs = Date.now();
  if (nowMs <= sess.lastAccountedMs) {
    sess.lastAccountedMs = nowMs;
    await chrome.storage.local.set({ activeSession: sess });
    return store;
  }

  // Only account active_foreground time; record idle time split accurately across midnight
  if (sess.trackingState !== 'active_foreground') {
    const cappedEndMs = Math.min(nowMs, sess.lastAccountedMs + 24 * 3600 * 1000);
    const idleSegs = splitByLocalDateAndHour(sess.lastAccountedMs, cappedEndMs);
    for (const seg of idleSegs) {
      store.idleByDate[seg.dateStr] = (store.idleByDate[seg.dateStr] || 0) + seg.seconds;
    }
    sess.lastAccountedMs = nowMs;
    await chrome.storage.local.set({ activeSession: sess, idleByDate: store.idleByDate });
    return store;
  }

  if (!store.privacySettings.trackingEnabled || IGNORED_DOMAINS.includes(sess.domain)) {
    sess.lastAccountedMs = nowMs;
    await chrome.storage.local.set({ activeSession: sess });
    return store;
  }

  const segments = splitByLocalDateAndHour(sess.lastAccountedMs, nowMs);
  for (const seg of segments) {
    const dayMap = store.wellbeingByDate[seg.dateStr] || {};
    const existing = dayMap[sess.domain] || {
      domain: sess.domain,
      seconds: 0,
      category: sess.category,
      visits: 1,
      hourlySeconds: {},
    };
    existing.seconds += seg.seconds;
    existing.category = sess.category;
    existing.hourlySeconds = existing.hourlySeconds || {};
    existing.hourlySeconds[String(seg.hour)] = (existing.hourlySeconds[String(seg.hour)] || 0) + seg.seconds;
    if (store.privacySettings.captureTitles && sess.title) {
      existing.lastTitle = sess.title.slice(0, 120);
    }
    dayMap[sess.domain] = existing;
    store.wellbeingByDate[seg.dateStr] = dayMap;
  }

  // Enforce local retention policy
  const maxDays = Math.max(7, Math.min(90, store.privacySettings.localRetentionDays || 30));
  const keys = Object.keys(store.wellbeingByDate).sort();
  while (keys.length > maxDays) {
    const oldest = keys.shift();
    if (oldest) {
      delete store.wellbeingByDate[oldest];
      delete store.idleByDate[oldest];
    }
  }

  sess.lastAccountedMs = nowMs;
  sess.currentDateStr = getLocalDateStr(nowMs);
  await chrome.storage.local.set({
    activeSession: sess,
    wellbeingByDate: store.wellbeingByDate,
    idleByDate: store.idleByDate,
  });
  return store;
}

function setActiveTab(tab) {
  return withStorageLock(async () => {
    const store = await flushActiveSessionUnlocked();
    if (!store.privacySettings.trackingEnabled || !tab || !tab.url || tab.incognito) {
      store.activeSession = null;
      await chrome.storage.local.set({ activeSession: null });
      await updateToolbarBadge(store);
      return;
    }

    const domain = extractDomain(tab.url);
    if (
      !domain ||
      IGNORED_DOMAINS.includes(domain) ||
      store.privacySettings.excludedDomains.some((ex) => domain === ex || domain.endsWith(`.${ex}`))
    ) {
      store.activeSession = null;
      await chrome.storage.local.set({ activeSession: null });
      await updateToolbarBadge(store);
      return;
    }

    const category = classifySite(
      domain,
      tab.title || '',
      tab.url,
      store.customRules,
      store.privacySettings.captureTitles
    );
    const prevDomain = store.activeSession?.domain || '';
    const nowMs = Date.now();
    const dateStr = getLocalDateStr(nowMs);

    const nextSession = {
      sessionId: `sess_${nowMs.toString(36)}`,
      deviceId: store.deviceId,
      tabId: tab.id ?? null,
      domain,
      title: store.privacySettings.captureTitles ? (tab.title || '').slice(0, 120) : '',
      category,
      sessionStartMs: prevDomain === domain && store.activeSession?.sessionStartMs ? store.activeSession.sessionStartMs : nowMs,
      lastAccountedMs: nowMs,
      currentDateStr: dateStr,
      trackingState: 'active_foreground',
    };

    if (prevDomain !== domain) {
      const dayMap = store.wellbeingByDate[dateStr] || {};
      const existing = dayMap[domain] || {
        domain,
        seconds: 0,
        category,
        visits: 0,
        hourlySeconds: {},
      };
      existing.visits += 1;
      existing.category = category;
      dayMap[domain] = existing;
      store.wellbeingByDate[dateStr] = dayMap;
    }

    store.activeSession = nextSession;
    await chrome.storage.local.set({
      activeSession: nextSession,
      wellbeingByDate: store.wellbeingByDate,
    });
    await updateToolbarBadge(store);
  });
}

function recordShieldEventUnlocked(store, domain, action, reason) {
  const ev = {
    id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    domain,
    action,
    reason,
  };
  store.shieldEvents = [ev, ...(store.shieldEvents || [])].slice(0, 60);
}

// Chrome lifecycle listeners (all serialized via withStorageLock)
chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs.get(tabId).then(setActiveTab).catch(() => {});
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (!tab.active) return;
  if (changeInfo.url || changeInfo.title) {
    chrome.windows.get(tab.windowId).then((win) => {
      if (!win || !win.focused) return;
      chrome.idle.queryState(120, (idleState) => {
        if (idleState === 'active') {
          void setActiveTab(tab);
        }
      });
    }).catch(() => {});
  }
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    void withStorageLock(async () => {
      const store = await flushActiveSessionUnlocked();
      if (store.activeSession) {
        store.activeSession.trackingState = 'idle_or_unfocused';
        await chrome.storage.local.set({ activeSession: store.activeSession });
      }
      await updateToolbarBadge(store);
    });
    return;
  }
  chrome.tabs.query({ active: true, windowId }).then(([tab]) => setActiveTab(tab)).catch(() => {});
});

chrome.idle.setDetectionInterval(120);
chrome.idle.onStateChanged.addListener((newState) => {
  if (newState === 'idle' || newState === 'locked') {
    void withStorageLock(async () => {
      const store = await flushActiveSessionUnlocked();
      if (store.activeSession) {
        store.activeSession.trackingState = 'idle_or_unfocused';
        await chrome.storage.local.set({ activeSession: store.activeSession });
      }
      await updateToolbarBadge(store);
    });
  } else if (newState === 'active') {
    chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([tab]) => setActiveTab(tab)).catch(() => {});
  }
});

chrome.alarms.get('ff_wellbeing_flush', (existing) => {
  if (!existing) {
    chrome.alarms.create('ff_wellbeing_flush', { periodInMinutes: 1 });
  }
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'ff_wellbeing_flush') {
    void withStorageLock(flushActiveSessionUnlocked);
  }
});

// Recover active tab on browser startup / service worker wake
chrome.runtime.onStartup.addListener(() => {
  chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([tab]) => setActiveTab(tab)).catch(() => {});
});

const EXACT_APPROVED_APP_ORIGINS = new Set([
  'https://focus-flow-by-atif.vercel.app',
  'https://focus-flow-by-atif.web.app',
  'https://focus-flow-by-atif.firebaseapp.com',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:4173',
]);

function isTrustedExtensionSender(sender, msgType) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  // Popup & internal extension pages
  if (!sender.tab) {
    const senderUrl = String(sender.url || '');
    return senderUrl.startsWith(`chrome-extension://${chrome.runtime.id}/`);
  }
  // Shield.js on blocked sites may only request shield-specific actions
  const shieldAllowed = msgType === 'GET_SHIELD_STATUS' || msgType === 'GRANT_TEMP_PERMISSION';
  if (shieldAllowed) return true;
  // App bridge messages must come from a top-level frame of an exact approved FocusFlow origin
  if (typeof sender.frameId === 'number' && sender.frameId !== 0) {
    return false;
  }
  try {
    const tabOrigin = new URL(sender.url || sender.tab.url || '').origin;
    return EXACT_APPROVED_APP_ORIGINS.has(tabOrigin);
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return false;
  if (!isTrustedExtensionSender(sender, msg.type)) {
    sendResponse({ ok: false, error: 'UNTRUSTED_SENDER' });
    return false;
  }

  if (msg.type === 'GET_NATIVE_STATUS') {
    sendResponse({ ok: true, status: nativeClient ? nativeClient.getStatus() : { state: 'unavailable' } });
    return false;
  }

  if (msg.type === 'NATIVE_HANDSHAKE') {
    if (!nativeClient) {
      sendResponse({ ok: false, error: 'NATIVE_CLIENT_UNAVAILABLE' });
      return false;
    }
    nativeClient
      .send({
        msgType: 'ping',
        messageId: `ping_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        browserProfileId: 'default',
        platform: navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome',
        payload: { source: 'extension_service_worker' },
      })
      .then((response) => sendResponse({ ok: true, response, status: nativeClient.getStatus() }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : 'NATIVE_HANDSHAKE_FAILED', status: nativeClient.getStatus() }));
    return true;
  }

  if (msg.type === 'NATIVE_SEND_WELLBEING_EVENT') {
    if (!nativeClient) {
      sendResponse({ ok: false, error: 'NATIVE_CLIENT_UNAVAILABLE' });
      return false;
    }
    const p = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};
    nativeClient
      .send({
        msgType: 'wellbeing_event',
        messageId: String(p.event_id || `ev_${Date.now()}`),
        browserProfileId: 'default',
        platform: navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome',
        payload: p,
      })
      .then((response) => sendResponse({ ok: true, response }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : 'NATIVE_EVENT_FAILED' }));
    return true;
  }

  if (msg.type === 'GET_TODAY_SNAPSHOT') {
    withStorageLock(async () => {
      const store = await flushActiveSessionUnlocked();
      const dateStr = getLocalDateStr();
      const dayMap = store.wellbeingByDate[dateStr] || {};
      const domains = Object.values(dayMap).sort((a, b) => b.seconds - a.seconds);
      const syncedAt = new Date().toISOString();
      if (sender && sender.tab) {
        await chrome.storage.local.set({ lastAppSyncAt: syncedAt });
      }
      return {
        dateStr,
        syncedAt,
        domains,
        idleSeconds: store.idleByDate[dateStr] || 0,
        extensionVersion: '2.0.0',
        shieldEnabled: store.shieldEnabled,
        focusRunning: store.focusRunning,
        isBreak: store.isBreak,
        focusSubject: store.focusSubject,
        trackingEnabled: store.privacySettings.trackingEnabled,
        shieldEvents: store.shieldEvents.slice(0, 20),
        deviceId: store.deviceId,
        lastAppSyncAt: syncedAt,
      };
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'UPDATE_FOCUS_STATE') {
    withStorageLock(async () => {
      const patch = {
        focusRunning: Boolean(msg.isRunning),
        isBreak: Boolean(msg.isBreak),
        focusSubject: msg.subjectCode || null,
        focusSecondsLeft: Number(msg.secondsLeft || 0),
      };
      await chrome.storage.local.set(patch);
      const store = await getStore();
      await updateToolbarBadge(store);
      return { ok: true };
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'UPDATE_CUSTOM_RULES') {
    withStorageLock(async () => {
      const cleaned = Array.isArray(msg.rules)
        ? msg.rules
            .filter((r) => r && r.domain)
            .map((r) => ({
              domain: normalizeDomain(r.domain),
              category: r.category || 'neutral',
              priority: Number(r.priority || 10),
              dailyLimitMinutes: Number(r.dailyLimitMinutes || 0) || undefined,
            }))
        : [];
      await chrome.storage.local.set({ customRules: cleaned });
      return { ok: true };
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'UPDATE_BLOCKER_CONFIG') {
    withStorageLock(async () => {
      const bc = msg.blockerConfig || {};
      const cleaned = {
        studyOnlyMode: Boolean(bc.studyOnlyMode),
        strictNoBypass: Boolean(bc.strictNoBypass),
        youtubeShortsBlocked: bc.youtubeShortsBlocked !== undefined ? Boolean(bc.youtubeShortsBlocked) : true,
        blockedDomains: Array.isArray(bc.blockedDomains)
          ? bc.blockedDomains.map(normalizeDomain).filter(Boolean)
          : [],
        allowlistDomains: Array.isArray(bc.allowlistDomains)
          ? bc.allowlistDomains.map(normalizeDomain).filter(Boolean)
          : [],
        schedule: bc.schedule || { enabled: false, startHHMM: '09:00', endHHMM: '12:00', daysOfWeek: [1, 2, 3, 4, 5] },
      };
      await chrome.storage.local.set({ blockerConfig: cleaned });
      return { ok: true };
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'UPDATE_PRIVACY_SETTINGS') {
    withStorageLock(async () => {
      const store = await getStore();
      const prev = store.privacySettings || {
        trackingEnabled: true,
        captureTitles: false,
        syncEnabled: false,
        localRetentionDays: 30,
        excludedDomains: [],
      };
      const p = msg.privacySettings && typeof msg.privacySettings === 'object' ? msg.privacySettings : {};
      const merged = {
        ...prev,
        ...(p.trackingEnabled !== undefined ? { trackingEnabled: Boolean(p.trackingEnabled) } : {}),
        ...(p.captureTitles !== undefined ? { captureTitles: Boolean(p.captureTitles) } : {}),
        ...(p.syncEnabled !== undefined
          ? { syncEnabled: Boolean(p.syncEnabled) }
          : p.cloudSyncEnabled !== undefined
            ? { syncEnabled: Boolean(p.cloudSyncEnabled) }
            : {}),
        ...(p.localRetentionDays !== undefined && Number.isFinite(Number(p.localRetentionDays))
          ? { localRetentionDays: Math.max(1, Math.min(365, Math.floor(Number(p.localRetentionDays)))) }
          : {}),
        ...(Array.isArray(p.excludedDomains)
          ? { excludedDomains: p.excludedDomains.map(normalizeDomain).filter(Boolean) }
          : {}),
      };
      await chrome.storage.local.set({ privacySettings: merged });
      const nextStore = await getStore();
      await updateToolbarBadge(nextStore);
      return { ok: true, privacySettings: merged };
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'CLEAR_LOCAL_HISTORY') {
    withStorageLock(async () => {
      const generation = (Number((await chrome.storage.local.get('deletionGeneration')).deletionGeneration) || 0) + 1;
      await chrome.storage.local.set({
        wellbeingByDate: {},
        idleByDate: {},
        shieldEvents: [],
        tempPermissions: {},
        activeSession: null,
        lastAppSyncAt: null,
        deletionGeneration: generation,
      });
      const nextStore = await getStore();
      await updateToolbarBadge(nextStore);
      return { ok: true, clearedAt: new Date().toISOString(), generation };
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'SET_PAIRED_DEVICE') {
    withStorageLock(async () => {
      await chrome.storage.local.set({
        pairedOwnerHash: msg.pairedOwnerHash || null,
        deviceToken: msg.deviceToken || null,
      });
      return { ok: true };
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'TOGGLE_SHIELD') {
    withStorageLock(async () => {
      await chrome.storage.local.set({ shieldEnabled: Boolean(msg.enabled) });
      return { ok: true, shieldEnabled: Boolean(msg.enabled) };
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'GRANT_TEMP_PERMISSION') {
    withStorageLock(async () => {
      const store = await getStore();
      const domain = normalizeDomain(msg.domain || '');
      const reason = String(msg.reason || 'focus_session');
      if (!domain || store.blockerConfig.strictNoBypass) {
        return { ok: false };
      }
      const nowMs = Date.now();
      const existing = store.tempPermissions[domain];
      // Never extend an already active permission on repeated clicks
      if (existing && existing.expiresAtMs > nowMs && existing.policyKey === reason) {
        return { ok: true, expiresAtMs: existing.expiresAtMs };
      }
      const durationMs = msg.manualOverride ? 15 * 60 * 1000 : 5 * 60 * 1000;
      const expiresAtMs = nowMs + durationMs;
      store.tempPermissions[domain] = { domain, policyKey: reason, expiresAtMs };
      recordShieldEventUnlocked(
        store,
        domain,
        msg.manualOverride ? 'manual_override' : 'temp_allow_5m',
        reason
      );
      await chrome.storage.local.set({
        tempPermissions: store.tempPermissions,
        shieldEvents: store.shieldEvents,
      });
      return { ok: true, expiresAtMs };
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'RESET_TODAY') {
    withStorageLock(async () => {
      const store = await getStore();
      const dateStr = getLocalDateStr();
      delete store.wellbeingByDate[dateStr];
      delete store.idleByDate[dateStr];
      const nowMs = Date.now();
      const nextSession = store.activeSession
        ? { ...store.activeSession, sessionStartMs: nowMs, lastAccountedMs: nowMs }
        : null;
      await chrome.storage.local.set({
        wellbeingByDate: store.wellbeingByDate,
        idleByDate: store.idleByDate,
        activeSession: nextSession,
      });
      return { ok: true };
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'GET_SHIELD_STATUS') {
    withStorageLock(async () => {
      const store = await flushActiveSessionUnlocked();
      const reqDomain = normalizeDomain(msg.domain || '');
      const reqUrl = String(msg.url || '');
      const reqTitle = String(msg.title || '');

      if (!reqDomain || isFocusFlowDomain(reqDomain) || !store.shieldEnabled) {
        return { shouldBlock: false };
      }

      // Allowlist always takes priority over blocklist (except explicit Shorts guard)
      const isShorts = (reqDomain === 'youtube.com' || reqDomain === 'm.youtube.com') && reqUrl.toLowerCase().includes('/shorts/');
      const isAllowlisted =
        !isShorts &&
        store.blockerConfig.allowlistDomains.some(
          (d) => reqDomain === d || reqDomain.endsWith(`.${d}`)
        );
      if (isAllowlisted) {
        return { shouldBlock: false };
      }

      const dateStr = getLocalDateStr();
      const dayMap = store.wellbeingByDate[dateStr] || {};
      const usedSeconds = dayMap[reqDomain] ? Number(dayMap[reqDomain].seconds || 0) : 0;

      const sortedRules = [...(store.customRules || [])].sort((a, b) => (b.priority || 0) - (a.priority || 0));
      const rule = sortedRules.find(
        (r) => r.domain && (reqDomain === r.domain || reqDomain.endsWith(`.${r.domain}`))
      );
      const category = classifySite(
        reqDomain,
        reqTitle,
        reqUrl,
        store.customRules,
        store.privacySettings.captureTitles
      );

      const limitMinutes = rule && rule.dailyLimitMinutes ? Number(rule.dailyLimitMinutes) : 0;
      const limitExceeded = limitMinutes > 0 && usedSeconds >= limitMinutes * 60;
      const scheduledActive = isWithinScheduledFocus(store.blockerConfig.schedule);
      const isWorkFocus = (store.focusRunning && !store.isBreak) || scheduledActive;

      const isExplicitlyBlocked =
        isDistractionCategory(category) ||
        store.blockerConfig.blockedDomains.some(
          (d) => reqDomain === d || reqDomain.endsWith(`.${d}`)
        );

      const shortsBlocked = isShorts && store.blockerConfig.youtubeShortsBlocked && (isWorkFocus || store.blockerConfig.studyOnlyMode);
      const studyOnlyBlocked = isWorkFocus && store.blockerConfig.studyOnlyMode && category !== 'study' && category !== 'productivity';
      const listBlocked = isWorkFocus && isExplicitlyBlocked;
      const limitBlocked = limitExceeded;

      const rawBlock = shortsBlocked || limitBlocked || studyOnlyBlocked || listBlocked;
      if (!rawBlock) {
        return { shouldBlock: false };
      }

      const reason = limitBlocked
        ? 'daily_limit'
        : shortsBlocked
          ? 'shorts_guard'
          : studyOnlyBlocked
            ? 'study_only'
            : scheduledActive && !store.focusRunning
              ? 'scheduled_focus'
              : 'focus_session';

      // Check persistent temporary permission bound to (domain, policyKey)
      const nowMs = Date.now();
      const perm = store.tempPermissions[reqDomain];
      if (!store.blockerConfig.strictNoBypass && perm && perm.policyKey === reason) {
        if (perm.expiresAtMs > nowMs) {
          return { shouldBlock: false, tempAllowExpiresAtMs: perm.expiresAtMs };
        }
        // Expired -> clean up automatically
        delete store.tempPermissions[reqDomain];
        await chrome.storage.local.set({ tempPermissions: store.tempPermissions });
      }

      recordShieldEventUnlocked(store, reqDomain, 'blocked', reason);
      await chrome.storage.local.set({ shieldEvents: store.shieldEvents });

      return {
        shouldBlock: true,
        reason,
        focusSubject: store.focusSubject,
        focusSecondsLeft: store.focusSecondsLeft,
        strictNoBypass: store.blockerConfig.strictNoBypass,
        limitMinutes,
        usedSeconds,
      };
    }).then(sendResponse);
    return true;
  }

  return false;
});
