/**
 * FocusFlow — Secure Local AI Companion Bridge
 *
 * Listens STRICTLY on http://127.0.0.1:31416 (never 0.0.0.0).
 * Forwards ONLY allowlisted AI operations to http://127.0.0.1:31415/v1
 * using a server-side Unified API Key read from macOS Keychain or env.
 *
 * Security Guarantees:
 * - Never exposes the Unified API key to browser, React, or Vercel.
 * - Exact-origin CORS allowlist (never wildcard `*`).
 * - Chrome Local Network Access preflight (`Access-Control-Allow-Private-Network: true`).
 * - Short-lived single-use 6-digit pairing code -> session-scoped Bearer token.
 * - Strictly allowlisted routes; never an unrestricted HTTP proxy.
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const DEFAULT_BRIDGE_HOST = '127.0.0.1';
export const DEFAULT_BRIDGE_PORT = 31416;
export const DEFAULT_GATEWAY_BASE_URL = 'http://127.0.0.1:31415/v1';

export const ALLOWED_ORIGINS = new Set([
  'https://focus-flow-by-atif.vercel.app',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://localhost:3000',
]);

const ALLOWED_POST_ROUTES = new Map([
  ['/ai/chat/completions', '/chat/completions'],
  ['/ai/responses', '/responses'],
  ['/ai/messages', '/messages'],
  ['/ai/embeddings', '/embeddings'],
]);

const PAIRING_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 256 * 1024;
const MAX_PAIR_ATTEMPTS = 8;

export function resolveLocalApiKey() {
  if (process.env.FOCUSFLOW_AI_API_KEY && process.env.FOCUSFLOW_AI_API_KEY.trim()) {
    return process.env.FOCUSFLOW_AI_API_KEY.trim();
  }
  // Prefer macOS Keychain when available
  if (process.platform === 'darwin') {
    try {
      const out = execFileSync(
        'security',
        ['find-generic-password', '-s', 'focusflow-local-ai', '-w'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
      ).trim();
      if (out) return out;
    } catch {
      // Keychain entry not present — fall through to local .env.local
    }
  }
  // Optional fallback to gitignored repo root .env.local
  try {
    const envPath = path.resolve(process.cwd(), '.env.local');
    if (fs.existsSync(envPath)) {
      const txt = fs.readFileSync(envPath, 'utf8');
      for (const line of txt.split('\n')) {
        const m = line.match(/^FOCUSFLOW_AI_API_KEY=(.+)$/);
        if (m && m[1].trim()) return m[1].trim();
      }
    }
  } catch {
    // ignore
  }
  return '';
}

function redact(text, apiKey) {
  let out = String(text || '');
  if (apiKey && apiKey.length >= 6) out = out.split(apiKey).join('[REDACTED]');
  out = out.replace(/freellmapi-[A-Za-z0-9_-]+/gi, '[REDACTED_KEY]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return out;
}

function isValidModelName(model) {
  return (
    typeof model === 'string' &&
    model.trim().length > 0 &&
    model.trim().length <= 120 &&
    /^[a-zA-Z0-9._:/-]+$/.test(model.trim())
  );
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('payload_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function applyCors(req, res, allowedOrigins) {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.headers['access-control-request-private-network'] === 'true') {
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    return true;
  }
  return !origin; // Non-browser curl/local checks allowed without Origin header
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function createLocalAiBridgeServer(options = {}) {
  const gatewayBaseUrl = (options.gatewayBaseUrl || process.env.FOCUSFLOW_AI_BASE_URL || DEFAULT_GATEWAY_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  const apiKey = options.apiKey !== undefined ? options.apiKey : resolveLocalApiKey();
  const allowedOrigins = options.allowedOrigins || ALLOWED_ORIGINS;
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs || 30_000;

  let pairingCode = options.pairingCode || String(crypto.randomInt(100000, 999999));
  let pairingExpiresAt = Date.now() + PAIRING_TTL_MS;
  let pairingAttempts = 0;
  const sessions = new Map(); // token -> expiresAt

  function rotatePairingCode() {
    pairingCode = String(crypto.randomInt(100000, 999999));
    pairingExpiresAt = Date.now() + PAIRING_TTL_MS;
    pairingAttempts = 0;
    return pairingCode;
  }

  function hasValidSession(req) {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return false;
    const token = auth.slice(7).trim();
    const exp = sessions.get(token);
    if (!exp) return false;
    if (Date.now() > exp) {
      sessions.delete(token);
      return false;
    }
    return token;
  }

  async function probeGateway() {
    if (!apiKey) return { reachable: false, reason: 'api_key_missing' };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    try {
      const res = await fetchImpl(`${gatewayBaseUrl}/models`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: ctrl.signal,
      });
      if (!res.ok) return { reachable: false, reason: `gateway_http_${res.status}` };
      const json = await res.json();
      return {
        reachable: true,
        modelsCount: Array.isArray(json?.data) ? json.data.length : undefined,
      };
    } catch {
      return { reachable: false, reason: 'LOCAL AI OFFLINE' };
    } finally {
      clearTimeout(timer);
    }
  }

  const server = http.createServer(async (req, res) => {
    const originAllowed = applyCors(req, res, allowedOrigins);
    if (!originAllowed) {
      sendJson(res, 403, { error: 'origin_not_allowed' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${DEFAULT_BRIDGE_HOST}:${DEFAULT_BRIDGE_PORT}`);
    const pathname = url.pathname;

    // 1. Health check (no secrets, no user data)
    if (req.method === 'GET' && pathname === '/health') {
      const probe = await probeGateway();
      sendJson(res, 200, {
        companion: true,
        status: probe.reachable ? 'LOCAL AI ONLINE' : 'LOCAL AI OFFLINE',
        gatewayReachable: probe.reachable,
        modelsCount: probe.modelsCount,
        reason: probe.reachable ? undefined : probe.reason,
      });
      return;
    }

    // 2. Short-lived pairing exchange
    if (req.method === 'POST' && pathname === '/pair/exchange') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'invalid_json' });
        return;
      }
      if (!pairingCode || Date.now() > pairingExpiresAt) {
        sendJson(res, 401, { error: 'pairing_code_expired' });
        return;
      }
      if (pairingAttempts >= MAX_PAIR_ATTEMPTS) {
        sendJson(res, 429, { error: 'too_many_pairing_attempts' });
        return;
      }
      const submitted = typeof body?.code === 'string' ? body.code.trim() : '';
      pairingAttempts += 1;
      const expectedBuf = Buffer.from(pairingCode, 'utf8');
      const submittedBuf = Buffer.from(submitted, 'utf8');
      const match =
        expectedBuf.length === submittedBuf.length &&
        crypto.timingSafeEqual(expectedBuf, submittedBuf);

      if (!match) {
        sendJson(res, 401, { error: 'invalid_pairing_code' });
        return;
      }

      // Consume single-use code & issue session-scoped token
      pairingCode = '';
      const sessionToken = crypto.randomBytes(32).toString('base64url');
      const expiresAt = Date.now() + SESSION_TTL_MS;
      sessions.set(sessionToken, expiresAt);
      sendJson(res, 200, { sessionToken, expiresAt });
      return;
    }

    // 3. Revoke session on Disconnect
    if (req.method === 'POST' && pathname === '/pair/revoke') {
      const token = hasValidSession(req);
      if (token) sessions.delete(token);
      sendJson(res, 200, { revoked: true });
      return;
    }

    // 4. Models list (requires valid session)
    if (req.method === 'GET' && pathname === '/ai/models') {
      if (!hasValidSession(req)) {
        sendJson(res, 401, { error: 'session_required' });
        return;
      }
      if (!apiKey) {
        sendJson(res, 503, { error: 'LOCAL AI OFFLINE' });
        return;
      }
      try {
        const upstream = await fetchImpl(`${gatewayBaseUrl}/models`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${apiKey}` },
        });
        if (!upstream.ok) {
          sendJson(res, 502, { error: `gateway_http_${upstream.status}` });
          return;
        }
        const data = await upstream.json();
        const models = Array.isArray(data?.data)
          ? data.data.slice(0, 120).map((m) => ({ id: m.id, ownedBy: m.owned_by || 'gateway' }))
          : [];
        sendJson(res, 200, { models });
      } catch {
        sendJson(res, 502, { error: 'LOCAL AI OFFLINE' });
      }
      return;
    }

    // 5. Strictly allowlisted AI POST routes
    if (req.method === 'POST' && ALLOWED_POST_ROUTES.has(pathname)) {
      if (!hasValidSession(req)) {
        sendJson(res, 401, { error: 'session_required' });
        return;
      }
      if (!apiKey) {
        sendJson(res, 503, { error: 'LOCAL AI OFFLINE' });
        return;
      }
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'invalid_json' });
        return;
      }

      const model = body?.model || 'auto';
      if (!isValidModelName(model)) {
        sendJson(res, 400, { error: 'invalid_model' });
        return;
      }
      if (
        (pathname === '/ai/chat/completions' || pathname === '/ai/messages') &&
        (!Array.isArray(body?.messages) || body.messages.length === 0)
      ) {
        sendJson(res, 400, { error: 'messages_required' });
        return;
      }
      if (pathname === '/ai/embeddings' && !body?.input) {
        sendJson(res, 400, { error: 'input_required' });
        return;
      }

      const targetPath = ALLOWED_POST_ROUTES.get(pathname);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      req.on('close', () => ctrl.abort());

      try {
        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        };
        if (pathname === '/ai/messages') {
          headers['anthropic-version'] = '2023-06-01';
        }
        const upstream = await fetchImpl(`${gatewayBaseUrl}${targetPath}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ ...body, model }),
          signal: ctrl.signal,
        });

        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => '');
          sendJson(res, upstream.status === 401 || upstream.status === 403 ? 401 : 502, {
            error: redact(`gateway_http_${upstream.status}: ${errText.slice(0, 200)}`, apiKey),
          });
          return;
        }

        // Stream SSE chunks cleanly for streaming chat completions
        const contentType = upstream.headers.get('content-type') || '';
        if (body.stream === true && contentType.includes('text/event-stream') && upstream.body) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          const reader = upstream.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
          res.end();
          return;
        }

        const json = await upstream.json();
        sendJson(res, 200, json);
      } catch (err) {
        if (res.headersSent) {
          if (!res.writableEnded && !res.destroyed) {
            res.end();
          }
          return;
        }
        const isAbort = err instanceof Error && err.name === 'AbortError';
        sendJson(res, isAbort ? 504 : 502, {
          error: isAbort ? 'gateway_timeout' : 'LOCAL AI OFFLINE',
        });
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    // Reject all non-allowlisted paths (never act as an unrestricted proxy!)
    sendJson(res, 404, { error: 'route_not_allowed' });
  });

  return {
    server,
    getPairingCode: () => pairingCode,
    rotatePairingCode,
  };
}

// Direct CLI entrypoint: `node desktop-companion/scripts/local-ai-bridge.mjs`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.FOCUSFLOW_AI_BRIDGE_PORT || DEFAULT_BRIDGE_PORT);
  const { server, getPairingCode } = createLocalAiBridgeServer();
  server.listen(port, DEFAULT_BRIDGE_HOST, () => {
    console.log(`[FocusFlow Local AI Bridge] Listening on http://${DEFAULT_BRIDGE_HOST}:${port}`);
    console.log(`[FocusFlow Local AI Bridge] Pairing Code (10 min TTL, single-use): ${getPairingCode()}`);
    console.log('[FocusFlow Local AI Bridge] Keep this terminal open while using FocusFlow Local AI mode.');
  });
}
