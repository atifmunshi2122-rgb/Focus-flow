/**
 * FocusFlow — Private Railway FreeLLMAPI Gateway
 *
 * Zero-dependency Node.js 22+ HTTP gateway that:
 * - Authenticates Vercel server-to-server requests with `GATEWAY_SHARED_SECRET`
 *   using constant-time comparison (`crypto.timingSafeEqual`).
 * - Rejects duplicate `Authorization` headers by inspecting `req.rawHeaders`.
 * - Replaces the incoming `Authorization` header with `FREELLMAPI_API_KEY`.
 * - Forwards ONLY 5 exact allowlisted endpoints (no query strings, no encoded traversal)
 *   to the fixed private origin `FREELLMAPI_INTERNAL_BASE_URL` with `redirect: 'manual'`.
 * - Never follows upstream redirects or leaks upstream `Location` headers.
 * - Caps concurrent in-flight requests (`GATEWAY_MAX_CONCURRENT_REQUESTS`) with HTTP 503 + `Retry-After`.
 * - Streams SSE responses without buffering, handling backpressure and client disconnects.
 * - Supports graceful shutdown (`SIGTERM` / `SIGINT`) with bounded drain & upstream abort.
 * - Fails closed when required environment variables are missing.
 * - Never logs or returns credentials or secret fragments.
 */

import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const ALLOWED_ENDPOINTS = new Map([
  ['GET /v1/models', { method: 'GET', path: '/v1/models' }],
  ['POST /v1/chat/completions', { method: 'POST', path: '/v1/chat/completions' }],
  ['POST /v1/responses', { method: 'POST', path: '/v1/responses' }],
  ['POST /v1/messages', { method: 'POST', path: '/v1/messages' }],
  ['POST /v1/embeddings', { method: 'POST', path: '/v1/embeddings' }],
]);

export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_BODY_BYTES = 1 * 1024 * 1024; // 1 MiB
export const DEFAULT_MAX_CONCURRENT_REQUESTS = 32;
export const DEFAULT_SHUTDOWN_DRAIN_MS = 10_000;

export function redactSecrets(input, secrets = []) {
  let out = String(input || '');
  for (const s of secrets) {
    if (typeof s === 'string' && s.length >= 6) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  out = out.replace(/freellmapi-[A-Za-z0-9_-]+/gi, '[REDACTED_KEY]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  return out;
}

export function readGatewayConfig(env = process.env) {
  const gatewaySharedSecret = (env.GATEWAY_SHARED_SECRET || '').trim();
  const freellmApiKey = (env.FREELLMAPI_API_KEY || '').trim();
  const rawBaseUrl = (env.FREELLMAPI_INTERNAL_BASE_URL || '').trim().replace(/\/+$/, '');
  const rawTimeout = Number(env.GATEWAY_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 100 && rawTimeout <= 120_000
      ? Math.floor(rawTimeout)
      : DEFAULT_TIMEOUT_MS;
  const rawMaxBytes = Number(env.GATEWAY_MAX_BODY_BYTES || DEFAULT_MAX_BODY_BYTES);
  const maxBodyBytes =
    Number.isFinite(rawMaxBytes) && rawMaxBytes >= 1024 && rawMaxBytes <= 10 * 1024 * 1024
      ? Math.floor(rawMaxBytes)
      : DEFAULT_MAX_BODY_BYTES;
  const rawMaxConcurrent = Number(
    env.GATEWAY_MAX_CONCURRENT_REQUESTS || DEFAULT_MAX_CONCURRENT_REQUESTS
  );
  const maxConcurrentRequests =
    Number.isInteger(rawMaxConcurrent) && rawMaxConcurrent >= 1 && rawMaxConcurrent <= 512
      ? rawMaxConcurrent
      : DEFAULT_MAX_CONCURRENT_REQUESTS;
  const rawDrainMs = Number(env.GATEWAY_SHUTDOWN_DRAIN_MS || DEFAULT_SHUTDOWN_DRAIN_MS);
  const shutdownDrainMs =
    Number.isFinite(rawDrainMs) && rawDrainMs >= 50 && rawDrainMs <= 60_000
      ? Math.floor(rawDrainMs)
      : DEFAULT_SHUTDOWN_DRAIN_MS;
  const rawPort = Number(env.PORT || 8080);
  const port = Number.isInteger(rawPort) && rawPort >= 0 && rawPort <= 65535 ? rawPort : 8080;

  // Strip trailing /v1 if supplied so endpoint paths (/v1/...) never double up
  const normalizedBaseUrl = rawBaseUrl.endsWith('/v1')
    ? rawBaseUrl.slice(0, -3)
    : rawBaseUrl;

  let baseUrlValid = false;
  if (normalizedBaseUrl) {
    try {
      const parsed = new URL(normalizedBaseUrl);
      baseUrlValid = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      baseUrlValid = false;
    }
  }

  return {
    gatewaySharedSecret,
    freellmApiKey,
    internalBaseUrl: normalizedBaseUrl,
    baseUrlValid,
    timeoutMs,
    maxBodyBytes,
    maxConcurrentRequests,
    shutdownDrainMs,
    port,
  };
}

export function validateGatewayConfig(cfg) {
  if (!cfg.gatewaySharedSecret) {
    return { ok: false, reason: 'missing_gateway_shared_secret' };
  }
  if (!cfg.freellmApiKey) {
    return { ok: false, reason: 'missing_freellmapi_api_key' };
  }
  if (!cfg.baseUrlValid) {
    return { ok: false, reason: 'invalid_internal_base_url' };
  }
  return { ok: true };
}

/**
 * Counts raw HTTP Authorization header occurrences case-insensitively.
 * Rejects duplicate Authorization headers before authentication is evaluated.
 */
export function countRawAuthorizationHeaders(rawHeaders) {
  if (!Array.isArray(rawHeaders)) return 0;
  let count = 0;
  for (let i = 0; i < rawHeaders.length; i += 2) {
    if (String(rawHeaders[i] || '').toLowerCase() === 'authorization') {
      count += 1;
    }
  }
  return count;
}

/**
 * Constant-time Bearer token comparison after explicit byte-length validation.
 */
export function verifyBearerSecret(authHeader, expectedSecret) {
  if (typeof authHeader !== 'string' || typeof expectedSecret !== 'string' || !expectedSecret) {
    return false;
  }
  if (!authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7);
  // Reject malformed Bearer values with extra whitespace or empty tokens
  if (!token || /\s/.test(token)) return false;
  const a = Buffer.from(token, 'utf8');
  const b = Buffer.from(expectedSecret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Strict exact-path validation without silently normalizing traversal,
 * encoded slashes, duplicate slashes, or unexpected query strings.
 */
export function validateRequestTarget(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith('/')) {
    return { ok: false, status: 400, error: 'invalid_request_target' };
  }
  if (rawUrl.includes('?')) {
    return { ok: false, status: 400, error: 'query_strings_not_allowed' };
  }
  const lower = rawUrl.toLowerCase();
  if (
    rawUrl.includes('\\') ||
    rawUrl.includes('..') ||
    rawUrl.includes('//') ||
    lower.includes('%2f') ||
    lower.includes('%5c') ||
    lower.includes('%2e') ||
    lower.includes('%00')
  ) {
    return { ok: false, status: 400, error: 'invalid_request_target' };
  }
  return { ok: true, pathname: rawUrl };
}

function sendJson(res, status, payload, extraHeaders) {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.end(JSON.stringify(payload));
}

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let total = 0;
    let exceeded = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (exceeded) return;
      total += chunk.length;
      if (total > maxBytes) {
        exceeded = true;
        chunks.length = 0;
        const err = new Error('payload_too_large');
        err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!exceeded) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!exceeded) reject(err);
    });
  });
}

function writeChunkWithBackpressure(res, chunk) {
  return new Promise((resolve, reject) => {
    if (res.destroyed || res.writableEnded) {
      resolve(false);
      return;
    }
    const ok = res.write(chunk);
    if (ok) {
      resolve(true);
      return;
    }
    const onDrain = () => {
      cleanup();
      resolve(true);
    };
    const onClose = () => {
      cleanup();
      resolve(false);
    };
    const onError = (err) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      res.off('drain', onDrain);
      res.off('close', onClose);
      res.off('error', onError);
    };
    res.once('drain', onDrain);
    res.once('close', onClose);
    res.once('error', onError);
  });
}

export function createGatewayServer(options = {}) {
  const cfg = options.config ?? readGatewayConfig(options.env ?? process.env);
  const fetchImpl = options.fetchImpl ?? fetch;
  const secrets = [cfg.gatewaySharedSecret, cfg.freellmApiKey];

  let inFlight = 0;
  let shuttingDown = false;
  const activeControllers = new Set();

  const server = http.createServer(async (req, res) => {
    // 0. Reject new requests once graceful shutdown has begun
    if (shuttingDown) {
      sendJson(res, 503, { error: 'gateway_shutting_down' }, { 'Retry-After': '5', Connection: 'close' });
      return;
    }

    // 1. Fail closed when server configuration is missing or invalid
    const cfgCheck = validateGatewayConfig(cfg);
    if (!cfgCheck.ok) {
      sendJson(res, 503, { error: 'gateway_not_configured' });
      return;
    }

    // 2. Strict path validation (no query strings, no encoded traversal, no normalization bypass)
    const targetCheck = validateRequestTarget(req.url);
    if (!targetCheck.ok) {
      sendJson(res, targetCheck.status, { error: targetCheck.error });
      return;
    }
    const pathname = targetCheck.pathname;

    const method = String(req.method || '').toUpperCase();
    const routeKey = `${method} ${pathname}`;

    // 3. Reject every non-allowlisted route / method (keeps dashboard, admin, /api, /mcp private)
    const allowed = ALLOWED_ENDPOINTS.get(routeKey);
    if (!allowed) {
      const pathExists = Array.from(ALLOWED_ENDPOINTS.values()).some((e) => e.path === pathname);
      sendJson(res, pathExists ? 405 : 404, {
        error: pathExists ? 'method_not_allowed' : 'route_not_allowed',
      });
      return;
    }

    // 4. Reject duplicate Authorization headers & validate Bearer token BEFORE body read or forwarding
    if (countRawAuthorizationHeaders(req.rawHeaders) !== 1) {
      sendJson(res, 401, { error: 'unauthorized' });
      return;
    }
    if (!verifyBearerSecret(req.headers.authorization, cfg.gatewaySharedSecret)) {
      sendJson(res, 401, { error: 'unauthorized' });
      return;
    }

    // 5. Enforce concurrency limit (exact release guaranteed via `finally`)
    if (inFlight >= cfg.maxConcurrentRequests) {
      sendJson(res, 503, { error: 'too_many_concurrent_requests' }, { 'Retry-After': '2' });
      return;
    }
    inFlight += 1;
    let released = false;
    const releaseSlot = () => {
      if (!released) {
        released = true;
        inFlight = Math.max(0, inFlight - 1);
      }
    };

    const controller = new AbortController();
    activeControllers.add(controller);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, cfg.timeoutMs);

    const onClientClose = () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    res.on('close', onClientClose);

    try {
      // 6. Read & validate POST body size and JSON syntax
      let bodyBuf;
      let parsedBody;
      if (method === 'POST') {
        try {
          const contentLength = Number(req.headers['content-length']);
          if (Number.isFinite(contentLength) && contentLength > cfg.maxBodyBytes) {
            res.setHeader('Connection', 'close');
            sendJson(res, 413, { error: 'payload_too_large' });
            req.resume();
            return;
          }
          bodyBuf = await readRawBody(req, cfg.maxBodyBytes);
        } catch (err) {
          if (err && err.code === 'PAYLOAD_TOO_LARGE') {
            res.setHeader('Connection', 'close');
            sendJson(res, 413, { error: 'payload_too_large' });
            req.resume();
          } else {
            sendJson(res, 400, { error: 'invalid_request_body' });
          }
          return;
        }
        if (!bodyBuf || bodyBuf.length === 0) {
          sendJson(res, 400, { error: 'json_body_required' });
          return;
        }
        try {
          parsedBody = JSON.parse(bodyBuf.toString('utf8'));
          if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
            sendJson(res, 400, { error: 'json_object_required' });
            return;
          }
        } catch {
          sendJson(res, 400, { error: 'invalid_json' });
          return;
        }
      }

      // 7. Forward strictly to the fixed internal FreeLLMAPI origin with `redirect: 'manual'`
      const upstreamUrl = `${cfg.internalBaseUrl}${allowed.path}`;
      const upstreamHeaders = {
        Authorization: `Bearer ${cfg.freellmApiKey}`,
      };
      if (method === 'POST') {
        upstreamHeaders['Content-Type'] = 'application/json';
      }
      if (allowed.path === '/v1/messages') {
        const version = req.headers['anthropic-version'];
        upstreamHeaders['anthropic-version'] =
          typeof version === 'string' && version.trim() ? version.trim().slice(0, 32) : '2023-06-01';
      }

      const upstream = await fetchImpl(upstreamUrl, {
        method,
        headers: upstreamHeaders,
        body: method === 'POST' ? bodyBuf : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      // Never follow upstream redirects or expose the upstream Location header
      if (upstream.status >= 300 && upstream.status < 400) {
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        sendJson(res, 502, { error: 'upstream_redirect_rejected' });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
      const isStream =
        upstream.ok &&
        upstream.body &&
        (parsedBody?.stream === true || contentType.toLowerCase().includes('text/event-stream'));

      if (isStream) {
        res.statusCode = upstream.status;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();

        const reader = upstream.body.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (controller.signal.aborted || res.destroyed) {
              await reader.cancel().catch(() => {});
              break;
            }
            const keepGoing = await writeChunkWithBackpressure(res, Buffer.from(value));
            if (!keepGoing) {
              await reader.cancel().catch(() => {});
              break;
            }
          }
        } finally {
          reader.releaseLock?.();
          if (!res.writableEnded && !res.destroyed) {
            res.end();
          }
        }
        return;
      }

      // Non-streaming response: pass status & safe redacted body
      const text = await upstream.text();
      if (!upstream.ok) {
        const safeErr = redactSecrets(text.slice(0, 300), secrets);
        sendJson(res, upstream.status, {
          error: `upstream_http_${upstream.status}`,
          ...(safeErr ? { detail: safeErr } : {}),
        });
        return;
      }
      res.statusCode = upstream.status;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      res.end(redactSecrets(text, secrets));
    } catch (err) {
      if (res.headersSent) {
        if (!res.writableEnded && !res.destroyed) res.end();
        return;
      }
      if (timedOut) {
        sendJson(res, 504, { error: 'upstream_timeout' });
        return;
      }
      if (controller.signal.aborted) {
        return;
      }
      const msg = redactSecrets(err instanceof Error ? err.message : 'upstream_error', secrets);
      sendJson(res, 502, { error: 'upstream_unreachable', detail: msg.slice(0, 160) });
    } finally {
      clearTimeout(timer);
      res.off('close', onClientClose);
      activeControllers.delete(controller);
      releaseSlot();
    }
  });

  // Expose graceful shutdown controller for Railway SIGTERM/SIGINT & deterministic testing
  server.gracefulShutdown = (drainMs = cfg.shutdownDrainMs) => {
    if (shuttingDown) return Promise.resolve();
    shuttingDown = true;
    return new Promise((resolve) => {
      const drainTimer = setTimeout(() => {
        for (const ctrl of activeControllers) {
          ctrl.abort();
        }
        server.closeAllConnections?.();
        resolve();
      }, drainMs);
      drainTimer.unref?.();

      server.closeIdleConnections?.();
      server.close(() => {
        clearTimeout(drainTimer);
        resolve();
      });
    });
  };

  server.getInFlightCount = () => inFlight;

  return server;
}

// Direct CLI entrypoint for Railway container
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cfg = readGatewayConfig(process.env);
  const check = validateGatewayConfig(cfg);
  if (!check.ok) {
    console.error(`[freellmapi-gateway] Startup refused (fail-closed): ${check.reason}`);
    process.exit(1);
  }
  const server = createGatewayServer({ config: cfg });
  const handleSignal = (sig) => {
    console.log(`[freellmapi-gateway] Received ${sig}, draining...`);
    process.off('SIGTERM', onTerm);
    process.off('SIGINT', onInt);
    void server.gracefulShutdown(cfg.shutdownDrainMs).finally(() => process.exit(0));
  };
  const onTerm = () => handleSignal('SIGTERM');
  const onInt = () => handleSignal('SIGINT');
  process.on('SIGTERM', onTerm);
  process.on('SIGINT', onInt);

  // Bind `::` so Railway IPv4 + IPv6 networking both reach the gateway.
  server.listen(cfg.port, '::', () => {
    console.log(`[freellmapi-gateway] Listening on [::]:${cfg.port}`);
  });
}
