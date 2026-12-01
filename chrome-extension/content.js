// FocusFlow Digital Wellbeing 2.0 — Strict Origin-Validated Bridge (content.js)
// Protocol: ff-wb-2.0 | Exact targetOrigin | Message IDs | Duplicate Rejection | Payload Size Cap

(function () {
  const PROTOCOL = 'ff-wb-2.0';
  const MAX_BYTES = 65536;
  const MAX_DRIFT_MS = 5 * 60 * 1000;
  const seenIds = new Set();
  const seenOrder = [];

  const EXACT_APPROVED_ORIGINS = new Set([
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

  const FORBIDDEN_KEYS = new Set([
    'firestorePath',
    'collectionPath',
    'uid',
    'userId',
    'authToken',
    'idToken',
    'accessToken',
    'password',
    'rawHtml',
    'fullUrl',
    'queryParams',
    'urlFragment',
    'formContents',
    'pageContent',
    'privateBrowsing',
  ]);

  function hasForbiddenKeys(obj, depth) {
    if (!obj || typeof obj !== 'object' || (depth || 0) > 5) return false;
    if (Array.isArray(obj)) return obj.some((x) => hasForbiddenKeys(x, (depth || 0) + 1));
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN_KEYS.has(k)) return true;
      if (hasForbiddenKeys(v, (depth || 0) + 1)) return true;
    }
    return false;
  }

  function isAllowedOrigin(origin) {
    try {
      const u = new URL(origin);
      return u.origin === origin && EXACT_APPROVED_ORIGINS.has(u.origin);
    } catch {
      return false;
    }
  }

  const pageOrigin = window.location.origin;
  if (!isAllowedOrigin(pageOrigin)) return;

  function makeId() {
    return `ext_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function recordMessageId(id) {
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    seenOrder.push(id);
    while (seenOrder.length > 400) {
      const oldest = seenOrder.shift();
      if (oldest) seenIds.delete(oldest);
    }
    return true;
  }

  function postToApp(type, payload, requestId) {
    const env = {
      protocol: PROTOCOL,
      type,
      messageId: makeId(),
      requestId,
      timestamp: Date.now(),
      sender: 'focusflow_extension',
      payload: payload || {},
    };
    // Exact targetOrigin — NEVER wildcard '*'
    window.postMessage(env, pageOrigin);
  }

  function safeSendMessage(msg, cb) {
    try {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) return;
        if (typeof cb === 'function') cb(resp);
      });
    } catch {
      // extension reloaded / context invalidated
    }
  }

  function pushSnapshotToApp(requestId) {
    safeSendMessage({ type: 'GET_TODAY_SNAPSHOT' }, (snapshot) => {
      if (!snapshot) return;
      postToApp('FF_WB_SNAPSHOT_RESPONSE', { snapshot }, requestId);
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== pageOrigin) return;
    const raw = event.data;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    if (raw.protocol !== PROTOCOL || raw.sender !== 'focusflow_app') return;
    if (typeof raw.messageId !== 'string' || !recordMessageId(raw.messageId)) return;
    if (typeof raw.timestamp !== 'number' || Math.abs(Date.now() - raw.timestamp) > MAX_DRIFT_MS) return;

    try {
      if (new TextEncoder().encode(JSON.stringify(raw)).length > MAX_BYTES) return;
    } catch {
      return;
    }

    const p = raw.payload && typeof raw.payload === 'object' ? raw.payload : {};
    if (raw.type !== 'FF_WB_GOOGLE_AUTH_SESSION' && hasForbiddenKeys(p, 0)) return;

    if (raw.type === 'FF_WB_HANDSHAKE_INIT') {
      postToApp('FF_WB_HANDSHAKE_ACK', { version: '2.0.0', connected: true }, raw.messageId);
      pushSnapshotToApp(raw.messageId);
    } else if (raw.type === 'FF_WB_FOCUS_STATE') {
      safeSendMessage({
        type: 'UPDATE_FOCUS_STATE',
        isRunning: Boolean(p.isRunning),
        isBreak: Boolean(p.isBreak),
        subjectCode: typeof p.subjectCode === 'string' ? p.subjectCode.slice(0, 64) : null,
        secondsLeft: Number(p.secondsLeft || 0),
      });
    } else if (raw.type === 'FF_WB_SYNC_RULES') {
      safeSendMessage({
        type: 'UPDATE_CUSTOM_RULES',
        rules: Array.isArray(p.rules) ? p.rules : [],
      });
    } else if (raw.type === 'FF_WB_SYNC_BLOCKER') {
      safeSendMessage({
        type: 'UPDATE_BLOCKER_CONFIG',
        blockerConfig: p.blockerConfig || {},
      });
    } else if (raw.type === 'FF_WB_SYNC_PRIVACY') {
      safeSendMessage({
        type: 'UPDATE_PRIVACY_SETTINGS',
        privacySettings: p.privacySettings || {},
      });
    } else if (raw.type === 'FF_WB_SYNC_FINANCE') {
      safeSendMessage({
        type: 'UPDATE_FINANCE_CONTEXT',
        safeToSpend: p.safeToSpend ?? null,
        currency: typeof p.currency === 'string' ? p.currency : 'INR',
      });
    } else if (raw.type === 'FF_WB_CONSUME_CAPTURES') {
      safeSendMessage({
        type: 'CONSUME_PENDING_CAPTURES',
        ids: Array.isArray(p.ids) ? p.ids : [],
      });
    } else if (raw.type === 'FF_WB_REQUEST_SNAPSHOT') {
      pushSnapshotToApp(raw.messageId);
    } else if (raw.type === 'FF_WB_CLEAR_LOCAL_HISTORY') {
      safeSendMessage(
        { type: 'CLEAR_LOCAL_HISTORY', dateStr: typeof p.dateStr === 'string' ? p.dateStr : null },
        (ack) => {
          postToApp('FF_WB_CLEAR_LOCAL_ACK', ack || { ok: false }, raw.messageId);
        }
      );
    } else if (raw.type === 'FF_WB_PAIR_DEVICE') {
      safeSendMessage(
        {
          type: 'SET_PAIRED_DEVICE',
          deviceToken: typeof p.deviceToken === 'string' ? p.deviceToken : null,
          pairedOwnerHash: typeof p.pairedOwnerHash === 'string' ? p.pairedOwnerHash : null,
          displayName: typeof p.displayName === 'string' ? p.displayName : null,
          email: typeof p.email === 'string' ? p.email : null,
        },
        (ack) => {
          postToApp('FF_WB_PAIR_ACK', ack || { ok: false }, raw.messageId);
        }
      );
    } else if (raw.type === 'FF_WB_UNPAIR_DEVICE') {
      safeSendMessage({ type: 'UNLINK_PAIRED_ACCOUNT' }, (ack) => {
        postToApp('FF_WB_UNPAIR_ACK', ack || { ok: false }, raw.messageId);
      });
    } else if (raw.type === 'FF_WB_GOOGLE_AUTH_SESSION') {
      const p = raw.payload || {};
      safeSendMessage(
        {
          type: 'SET_GOOGLE_AUTH_SESSION',
          uid: p.uid || '',
          ownerUidHash: p.ownerUidHash || '',
          email: p.email || '',
          displayName: p.displayName || '',
          idToken: p.idToken || '',
          refreshToken: p.refreshToken || '',
          expiresAtMs: p.expiresAtMs || 0,
        },
        (ack) => {
          postToApp('FF_WB_GOOGLE_AUTH_ACK', ack || { ok: false }, raw.messageId);
        }
      );
    }
  });

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg && msg.type === 'FF_EXT_TRIGGER_PAIR') {
        postToApp('FF_WB_HANDSHAKE_ACK', { version: '2.0.0', connected: true });
        pushSnapshotToApp();
        sendResponse({ ok: true });
        return true;
      }
      return false;
    });
  }

  // Initial handshake announce + periodic sync every 20s while visible
  postToApp('FF_WB_HANDSHAKE_ACK', { version: '2.0.0', connected: true });
  pushSnapshotToApp();
  setInterval(() => {
    if (document.visibilityState === 'visible') pushSnapshotToApp();
  }, 20000);
})();
