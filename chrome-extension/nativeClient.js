// FocusFlow Digital Wellbeing 2.0 — Native Messaging Client (Service Worker Only)
// Protocol: ff-wb-2.0 | Bounded exponential backoff | Strict typed schemas
(function (root) {
  const NATIVE_HOST_NAME = 'com.focusflow.wellbeing';
  const PROTOCOL_VERSION = 'ff-wb-2.0';
  const MAX_MESSAGE_BYTES = 65536;
  const MAX_RETRY_ATTEMPTS = 5;
  const BASE_BACKOFF_MS = 1000;
  const MAX_BACKOFF_MS = 30000;
  const REQUEST_TIMEOUT_MS = 5000;

  const ALLOWED_REQUEST_TYPES = new Set(['ping', 'wellbeing_event', 'companion_status', 'disconnect']);
  const ALLOWED_RESPONSE_TYPES = new Set(['ack', 'pong', 'companion_status', 'error']);
  const ALLOWED_PLATFORMS = new Set(['chrome', 'edge']);

  const FORBIDDEN_KEYS = new Set([
    'firestorePath',
    'collectionPath',
    'uid',
    'userId',
    'authToken',
    'idToken',
    'accessToken',
    'password',
    'passwords',
    'rawHtml',
    'fullUrl',
    'rawUrls',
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

  function isValidId(id) {
    return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[A-Za-z0-9_.:-]+$/.test(id);
  }

  function buildNativeRequest(params) {
    if (!params || typeof params !== 'object') {
      return { ok: false, error: 'INVALID_REQUEST' };
    }
    const {
      msgType,
      messageId,
      browserProfileId = 'default',
      platform = 'chrome',
      payload = {},
      timestamp = Date.now(),
    } = params;

    if (!ALLOWED_REQUEST_TYPES.has(msgType)) {
      return { ok: false, error: 'UNKNOWN_MSG_TYPE' };
    }
    if (!isValidId(messageId) || !isValidId(browserProfileId)) {
      return { ok: false, error: 'INVALID_ID' };
    }
    if (!ALLOWED_PLATFORMS.has(platform)) {
      return { ok: false, error: 'UNAPPROVED_PLATFORM' };
    }
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
      return { ok: false, error: 'INVALID_TIMESTAMP' };
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'INVALID_PAYLOAD' };
    }
    if (hasForbiddenKeys(payload, 0)) {
      return { ok: false, error: 'FORBIDDEN_PAYLOAD_FIELD' };
    }

    const envelope = {
      protocol: PROTOCOL_VERSION,
      msg_type: msgType,
      message_id: messageId,
      browser_profile_id: browserProfileId,
      platform,
      timestamp,
      payload,
    };

    try {
      const bytes = new TextEncoder().encode(JSON.stringify(envelope)).length;
      if (bytes > MAX_MESSAGE_BYTES) {
        return { ok: false, error: 'PAYLOAD_TOO_LARGE' };
      }
    } catch {
      return { ok: false, error: 'SERIALIZATION_FAILED' };
    }

    return { ok: true, envelope };
  }

  function validateNativeResponse(resp) {
    if (!resp || typeof resp !== 'object' || Array.isArray(resp)) {
      return { ok: false, error: 'INVALID_RESPONSE' };
    }
    if (resp.protocol !== PROTOCOL_VERSION) {
      return { ok: false, error: 'UNSUPPORTED_PROTOCOL' };
    }
    if (typeof resp.ok !== 'boolean') {
      return { ok: false, error: 'INVALID_RESPONSE_STATUS' };
    }
    if (resp.msg_type !== undefined && !ALLOWED_RESPONSE_TYPES.has(resp.msg_type)) {
      return { ok: false, error: 'UNKNOWN_RESPONSE_TYPE' };
    }
    if (hasForbiddenKeys(resp, 0)) {
      return { ok: false, error: 'FORBIDDEN_RESPONSE_FIELD' };
    }
    return { ok: true, response: resp };
  }

  function computeBackoffMs(retryAttempt) {
    const exp = Math.min(MAX_RETRY_ATTEMPTS, Math.max(0, retryAttempt));
    return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, exp));
  }

  function createNativeClient(runtimeApi, opts) {
    const api = runtimeApi || (typeof chrome !== 'undefined' ? chrome.runtime : null);
    const hostName = (opts && opts.hostName) || NATIVE_HOST_NAME;
    const timeoutMs = (opts && opts.timeoutMs) || REQUEST_TIMEOUT_MS;
    const maxRetries = (opts && typeof opts.maxRetries === 'number') ? opts.maxRetries : MAX_RETRY_ATTEMPTS;

    let port = null;
    let state = 'disconnected'; // 'disconnected' | 'connecting' | 'connected'
    let lastError = null;
    let retryCount = 0;
    let retryTimer = null;
    let connectedAt = null;
    let lastMessageAt = null;
    let manuallyDisconnected = false;
    const pending = new Map();

    function clearRetryTimer() {
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    }

    function rejectAllPending(reason) {
      for (const [id, entry] of pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason));
        pending.delete(id);
      }
    }

    function scheduleReconnect() {
      if (manuallyDisconnected || retryCount >= maxRetries || retryTimer !== null) {
        return false;
      }
      const delay = computeBackoffMs(retryCount);
      retryCount += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (!manuallyDisconnected) {
          connect();
        }
      }, delay);
      return true;
    }

    function connect() {
      if (port && (state === 'connected' || state === 'connecting')) {
        return { ok: true, reused: true, state };
      }
      if (!api || typeof api.connectNative !== 'function') {
        lastError = 'NATIVE_MESSAGING_UNAVAILABLE';
        state = 'disconnected';
        return { ok: false, error: lastError };
      }
      manuallyDisconnected = false;
      clearRetryTimer();
      state = 'connecting';
      try {
        const nextPort = api.connectNative(hostName);
        if (!nextPort) {
          state = 'disconnected';
          lastError = (api.lastError && api.lastError.message) || 'CONNECT_NATIVE_RETURNED_NULL';
          return { ok: false, error: lastError };
        }
        port = nextPort;
        state = 'connected';
        connectedAt = Date.now();
        lastError = null;

        port.onMessage.addListener((rawMsg) => {
          lastMessageAt = Date.now();
          retryCount = 0;
          const validated = validateNativeResponse(rawMsg);
          const msgId = rawMsg && typeof rawMsg.message_id === 'string' ? rawMsg.message_id : null;
          if (msgId && pending.has(msgId)) {
            const entry = pending.get(msgId);
            clearTimeout(entry.timer);
            pending.delete(msgId);
            if (!validated.ok) {
              entry.reject(new Error(validated.error));
            } else {
              entry.resolve(validated.response);
            }
          }
        });

        port.onDisconnect.addListener(() => {
          const errMsg = (api.lastError && api.lastError.message) || 'HOST_DISCONNECTED';
          lastError = errMsg;
          port = null;
          state = 'disconnected';
          rejectAllPending(errMsg);
          scheduleReconnect();
        });

        return { ok: true, reused: false, state };
      } catch (err) {
        port = null;
        state = 'disconnected';
        lastError = err && err.message ? err.message : 'CONNECT_NATIVE_THREW';
        return { ok: false, error: lastError };
      }
    }

    function disconnect() {
      manuallyDisconnected = true;
      clearRetryTimer();
      retryCount = 0;
      if (port) {
        try {
          port.disconnect();
        } catch {
          // ignore
        }
        port = null;
      }
      state = 'disconnected';
      rejectAllPending('CLIENT_DISCONNECTED');
      return { ok: true, state };
    }

    function send(params) {
      const built = buildNativeRequest(params);
      if (!built.ok) {
        return Promise.reject(new Error(built.error));
      }
      if (!port || state !== 'connected') {
        const conn = connect();
        if (!conn.ok) {
          return Promise.reject(new Error(conn.error || 'HOST_NOT_CONNECTED'));
        }
      }
      const env = built.envelope;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(env.message_id);
          reject(new Error('NATIVE_REQUEST_TIMEOUT'));
        }, timeoutMs);
        pending.set(env.message_id, { resolve, reject, timer });
        try {
          port.postMessage(env);
        } catch (err) {
          clearTimeout(timer);
          pending.delete(env.message_id);
          reject(err);
        }
      });
    }

    function sendOneShot(params) {
      const built = buildNativeRequest(params);
      if (!built.ok) {
        return Promise.reject(new Error(built.error));
      }
      if (!api || typeof api.sendNativeMessage !== 'function') {
        return Promise.reject(new Error('NATIVE_MESSAGING_UNAVAILABLE'));
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('NATIVE_ONESHOT_TIMEOUT')), timeoutMs);
        try {
          api.sendNativeMessage(hostName, built.envelope, (rawResp) => {
            clearTimeout(timer);
            const lastErr = api.lastError && api.lastError.message;
            if (lastErr) {
              lastError = lastErr;
              reject(new Error(lastErr));
              return;
            }
            const validated = validateNativeResponse(rawResp);
            if (!validated.ok) {
              reject(new Error(validated.error));
              return;
            }
            lastMessageAt = Date.now();
            resolve(validated.response);
          });
        } catch (err) {
          clearTimeout(timer);
          reject(err);
        }
      });
    }

    function getStatus() {
      return {
        hostName,
        state,
        lastError,
        retryCount,
        maxRetries,
        connectedAt,
        lastMessageAt,
        pendingCount: pending.size,
      };
    }

    return {
      connect,
      disconnect,
      send,
      sendOneShot,
      getStatus,
    };
  }

  const exported = {
    NATIVE_HOST_NAME,
    PROTOCOL_VERSION,
    MAX_MESSAGE_BYTES,
    MAX_RETRY_ATTEMPTS,
    buildNativeRequest,
    validateNativeResponse,
    computeBackoffMs,
    createNativeClient,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    root.FocusFlowNativeClient = exported;
  }
})(typeof self !== 'undefined' ? self : globalThis);

