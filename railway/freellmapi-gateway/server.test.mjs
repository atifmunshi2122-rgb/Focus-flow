import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGatewayServer,
  readGatewayConfig,
  redactSecrets,
  validateGatewayConfig,
  verifyBearerSecret,
} from './server.mjs';

async function listenEphemeral(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return addr.port;
}

const BASE_ENV = {
  GATEWAY_SHARED_SECRET: 'gw_shared_secret_test_value_123456',
  FREELLMAPI_API_KEY: 'freellmapi-internal-secret-9876543210',
  FREELLMAPI_INTERNAL_BASE_URL: 'http://freellmapi.railway.internal:31415/v1',
  GATEWAY_TIMEOUT_MS: '5000',
  GATEWAY_MAX_BODY_BYTES: '4096',
};

test('1. Config fails closed when required secrets or internal base URL are missing/invalid', () => {
  assert.deepEqual(validateGatewayConfig(readGatewayConfig({ ...BASE_ENV, GATEWAY_SHARED_SECRET: '' })), {
    ok: false,
    reason: 'missing_gateway_shared_secret',
  });
  assert.deepEqual(validateGatewayConfig(readGatewayConfig({ ...BASE_ENV, FREELLMAPI_API_KEY: '' })), {
    ok: false,
    reason: 'missing_freellmapi_api_key',
  });
  assert.deepEqual(validateGatewayConfig(readGatewayConfig({ ...BASE_ENV, FREELLMAPI_INTERNAL_BASE_URL: 'ftp://bad' })), {
    ok: false,
    reason: 'invalid_internal_base_url',
  });
  assert.deepEqual(validateGatewayConfig(readGatewayConfig(BASE_ENV)), { ok: true });
});

test('2. Constant-time Bearer check rejects missing, wrong-length, and mismatched secrets', () => {
  assert.equal(verifyBearerSecret(undefined, 'abc123'), false);
  assert.equal(verifyBearerSecret('Basic abc123', 'abc123'), false);
  assert.equal(verifyBearerSecret('Bearer short', 'much_longer_secret'), false);
  assert.equal(verifyBearerSecret('Bearer abc124', 'abc123'), false);
  assert.equal(verifyBearerSecret('Bearer abc123', 'abc123'), true);
});

test('3. Allowlist enforces exact 5 endpoints, returns 404/405 otherwise, and replaces Authorization upstream', async () => {
  const captured = [];
  const server = createGatewayServer({
    env: BASE_ENV,
    fetchImpl: async (url, init) => {
      captured.push({ url: String(url), method: init.method, headers: init.headers });
      return new Response(JSON.stringify({ ok: true, data: [{ id: 'auto' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  const port = await listenEphemeral(server);
  try {
    // Disallowed paths return 404
    for (const blocked of ['/admin', '/api/settings', '/mcp', '/dashboard', '/database.sqlite']) {
      const r = await fetch(`http://127.0.0.1:${port}${blocked}`, {
        headers: { Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}` },
      });
      assert.equal(r.status, 404, blocked);
    }

    // Wrong method on allowlisted path returns 405
    const wrongMethod = await fetch(`http://127.0.0.1:${port}/v1/models`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}` },
    });
    assert.equal(wrongMethod.status, 405);

    // Missing/wrong auth rejected with 401 before forwarding
    const unauth = await fetch(`http://127.0.0.1:${port}/v1/models`);
    assert.equal(unauth.status, 401);
    const badAuth = await fetch(`http://127.0.0.1:${port}/v1/models`, {
      headers: { Authorization: 'Bearer wrong_secret' },
    });
    assert.equal(badAuth.status, 401);
    assert.equal(captured.length, 0);

    // All 5 allowlisted endpoints succeed and replace Authorization header with FREELLMAPI_API_KEY
    await fetch(`http://127.0.0.1:${port}/v1/models`, {
      headers: { Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}` },
    });
    for (const ep of ['/v1/chat/completions', '/v1/responses', '/v1/messages', '/v1/embeddings']) {
      const r = await fetch(`http://127.0.0.1:${port}${ep}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}`,
        },
        body: JSON.stringify({ model: 'auto', messages: [{ role: 'user', content: 'hi' }], input: 'hi' }),
      });
      assert.equal(r.status, 200, ep);
    }
    assert.equal(captured.length, 5);
    for (const c of captured) {
      assert.ok(c.url.startsWith('http://freellmapi.railway.internal:31415/v1/'), c.url);
      assert.equal(c.headers.Authorization, `Bearer ${BASE_ENV.FREELLMAPI_API_KEY}`);
    }
  } finally {
    await new Promise((resolve) => server.close(() => resolve()));
  }
});

test('4. Rejects invalid JSON and oversized payloads without forwarding', async () => {
  let forwarded = 0;
  const server = createGatewayServer({
    env: BASE_ENV,
    fetchImpl: async () => {
      forwarded += 1;
      return new Response('{}', { status: 200 });
    },
  });
  const port = await listenEphemeral(server);
  try {
    const badJson = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}`,
      },
      body: '{not-json',
    });
    assert.equal(badJson.status, 400);

    const tooBig = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}`,
      },
      body: JSON.stringify({ pad: 'x'.repeat(5000) }),
    });
    assert.equal(tooBig.status, 413);
    assert.equal(forwarded, 0);
  } finally {
    await new Promise((resolve) => server.close(() => resolve()));
  }
});

test('5. Streams SSE chunks without buffering and handles timeout & secret redaction', async () => {
  const server = createGatewayServer({
    env: { ...BASE_ENV, GATEWAY_TIMEOUT_MS: '150' },
    fetchImpl: async (url, init) => {
      const body = init.body ? JSON.parse(init.body.toString('utf8')) : {};
      if (body.mode === 'timeout') {
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            const e = new Error('aborted');
            e.name = 'AbortError';
            reject(e);
          });
        });
      }
      if (body.mode === 'error_leak') {
        return new Response(
          `Failed with ${BASE_ENV.FREELLMAPI_API_KEY} and ${BASE_ENV.GATEWAY_SHARED_SECRET}`,
          { status: 500 }
        );
      }
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"delta":"hello "}\n\n'));
          controller.enqueue(new TextEncoder().encode('data: {"delta":"world"}\n\n'));
          controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      });
    },
  });
  const port = await listenEphemeral(server);
  try {
    // SSE streaming
    const sse = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}`,
      },
      body: JSON.stringify({ model: 'auto', stream: true, messages: [{ role: 'user', content: 'hi' }] }),
    });
    assert.equal(sse.status, 200);
    assert.ok(sse.headers.get('content-type')?.includes('text/event-stream'));
    const sseText = await sse.text();
    assert.ok(sseText.includes('hello '));
    assert.ok(sseText.includes('world'));

    // Timeout returns 504
    const timeoutRes = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}`,
      },
      body: JSON.stringify({ mode: 'timeout' }),
    });
    assert.equal(timeoutRes.status, 504);

    // Secrets redacted from upstream errors
    const errRes = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}`,
      },
      body: JSON.stringify({ mode: 'error_leak' }),
    });
    assert.equal(errRes.status, 500);
    const errBody = await errRes.text();
    assert.equal(errBody.includes(BASE_ENV.FREELLMAPI_API_KEY), false);
    assert.equal(errBody.includes(BASE_ENV.GATEWAY_SHARED_SECRET), false);
    assert.ok(errBody.includes('[REDACTED]'));
  } finally {
    await new Promise((resolve) => server.close(() => resolve()));
  }

  assert.equal(redactSecrets('Bearer abcdef123456', ['mysecret123']), 'Bearer [REDACTED]');
});

test('6. Rejects upstream 301, 302, 307, and 308 redirects with 502 without leaking Location or credentials', async () => {
  const seenRedirectModes = [];
  const server = createGatewayServer({
    env: BASE_ENV,
    fetchImpl: async (_url, init) => {
      seenRedirectModes.push(init.redirect);
      const body = init.body ? JSON.parse(init.body.toString('utf8')) : {};
      const status = body.redirectStatus || 302;
      return new Response('redirecting', {
        status,
        headers: { Location: 'https://evil.example.com/steal-key' },
      });
    },
  });
  const port = await listenEphemeral(server);
  try {
    for (const status of [301, 302, 307, 308]) {
      const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}`,
        },
        body: JSON.stringify({ redirectStatus: status }),
      });
      assert.equal(res.status, 502, `expected 502 for ${status}`);
      assert.equal(res.headers.get('location'), null);
      const txt = await res.text();
      assert.equal(txt.includes('evil.example.com'), false);
      assert.equal(txt.includes(BASE_ENV.FREELLMAPI_API_KEY), false);
    }
    assert.ok(seenRedirectModes.every((m) => m === 'manual'));
  } finally {
    await new Promise((resolve) => server.close(() => resolve()));
  }
});

test('7. Rejects duplicate Authorization headers sent over a real HTTP connection', async () => {
  const http = await import('node:http');
  let forwarded = 0;
  const server = createGatewayServer({
    env: BASE_ENV,
    fetchImpl: async () => {
      forwarded += 1;
      return new Response('{}', { status: 200 });
    },
  });
  const port = await listenEphemeral(server);
  try {
    const status = await new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1',
        port,
        path: '/v1/models',
        method: 'GET',
        headers: [
          ['Authorization', `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}`],
          ['authorization', `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}`],
        ],
      });
      req.on('response', (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    // Node 22's llhttp rejects duplicate Authorization at wire level (400),
    // and our handler rejects it with 401 if a proxy ever passes it through.
    assert.ok(status === 400 || status === 401, `expected 400 or 401, got ${status}`);
    assert.equal(forwarded, 0);
  } finally {
    await new Promise((resolve) => server.close(() => resolve()));
  }
});

test('8. Enforces GATEWAY_MAX_CONCURRENT_REQUESTS with 503 + Retry-After and releases slots on exit', async () => {
  let releaseFirst;
  const firstStarted = new Promise((r) => {
    setTimeout(r, 0);
  });
  let callNum = 0;
  const server = createGatewayServer({
    env: { ...BASE_ENV, GATEWAY_MAX_CONCURRENT_REQUESTS: '1' },
    fetchImpl: async () => {
      callNum += 1;
      if (callNum === 1) {
        await new Promise((r) => {
          releaseFirst = r;
        });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('upstream boom', { status: 500 });
    },
  });
  const port = await listenEphemeral(server);
  try {
    const firstPromise = fetch(`http://127.0.0.1:${port}/v1/models`, {
      headers: { Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}` },
    });
    await firstStarted;
    // Give event loop a tick so request 1 enters upstream fetch
    await new Promise((r) => setTimeout(r, 25));

    const excess = await fetch(`http://127.0.0.1:${port}/v1/models`, {
      headers: { Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}` },
    });
    assert.equal(excess.status, 503);
    assert.ok(excess.headers.get('retry-after'));

    releaseFirst();
    const first = await firstPromise;
    assert.equal(first.status, 200);
    assert.equal(server.getInFlightCount(), 0);

    // Slot released even after upstream failure (500)
    const afterErr = await fetch(`http://127.0.0.1:${port}/v1/models`, {
      headers: { Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}` },
    });
    assert.equal(afterErr.status, 500);
    assert.equal(server.getInFlightCount(), 0);
  } finally {
    await new Promise((resolve) => server.close(() => resolve()));
  }
});

test('9. Rejects unexpected query strings, encoded path traversal, and alternate paths with 400', async () => {
  const http = await import('node:http');
  let forwarded = 0;
  const server = createGatewayServer({
    env: BASE_ENV,
    fetchImpl: async () => {
      forwarded += 1;
      return new Response('{}', { status: 200 });
    },
  });
  const port = await listenEphemeral(server);
  try {
    // Use raw node:http so client URL normalization never masks server-side checks
    for (const badPath of [
      '/v1/models?debug=true',
      '/v1/chat/completions?url=http://evil',
      '/v1/%2e%2e/admin',
      '/v1/models%2f..%2fadmin',
      '/v1//models',
      '/v1/models\\admin',
    ]) {
      const status = await new Promise((resolve, reject) => {
        const req = http.request({
          host: '127.0.0.1',
          port,
          path: badPath,
          method: 'GET',
          headers: { Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}` },
        });
        req.on('response', (res) => {
          res.resume();
          resolve(res.statusCode);
        });
        req.on('error', reject);
        req.end();
      });
      assert.equal(status, 400, badPath);
    }
    assert.equal(forwarded, 0);
  } finally {
    await new Promise((resolve) => server.close(() => resolve()));
  }
});

test('10. Graceful shutdown drains active requests within bound and aborts stuck upstreams', async () => {
  let upstreamAborted = false;
  const server = createGatewayServer({
    env: { ...BASE_ENV, GATEWAY_TIMEOUT_MS: '5000', GATEWAY_SHUTDOWN_DRAIN_MS: '80' },
    fetchImpl: async (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          upstreamAborted = true;
          const e = new Error('aborted');
          e.name = 'AbortError';
          reject(e);
        });
      }),
  });
  const port = await listenEphemeral(server);
  const reqPromise = fetch(`http://127.0.0.1:${port}/v1/models`, {
    headers: { Authorization: `Bearer ${BASE_ENV.GATEWAY_SHARED_SECRET}` },
  }).catch(() => null);

  await new Promise((r) => setTimeout(r, 25));
  const started = Date.now();
  await server.gracefulShutdown(80);
  const elapsed = Date.now() - started;

  await reqPromise;
  assert.equal(upstreamAborted, true);
  assert.ok(elapsed < 1000, `shutdown should finish quickly, took ${elapsed}ms`);
});
