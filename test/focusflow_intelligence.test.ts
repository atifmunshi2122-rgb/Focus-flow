import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildFreeLlmHeaders,
  canContactGateway,
  classifyUpstreamAuthError,
  invokeIntelligenceChat,
  invokeIntelligenceEmbeddings,
  isLoopbackUrl,
  normalizeProtocolResponse,
  probeIntelligenceGateway,
  readIntelligenceConfig,
  redactSecrets,
} from '../server/focusflowIntelligenceService.ts';
import {
  isLocalBridgeConnectionError,
  shouldFallbackLocalToCloud,
} from '../src/features/intelligence/localAiFallback.ts';
import {
  clearIntelligenceMessages,
  loadIntelligenceMessages,
  saveIntelligenceMessages,
} from '../src/features/intelligence/intelligenceStore.ts';
import { INTELLIGENCE_MODES } from '../src/features/intelligence/intelligenceTypes.ts';

test('1. Localhost vs Production separation & secret redaction', () => {
  assert.equal(isLoopbackUrl('http://127.0.0.1:31415/v1'), true);
  assert.equal(isLoopbackUrl('http://localhost:31415/v1'), true);
  assert.equal(isLoopbackUrl('https://api.example.com/v1'), false);

  const localCfg = readIntelligenceConfig({
    FOCUSFLOW_AI_BASE_URL: 'http://127.0.0.1:31415/v1',
    FOCUSFLOW_AI_API_KEY: 'test_secret_key_12345',
    NODE_ENV: 'development',
  });
  assert.equal(canContactGateway(localCfg).ok, true);

  const prodLoopbackCfg = readIntelligenceConfig({
    FOCUSFLOW_AI_BASE_URL: 'http://127.0.0.1:31415/v1',
    FOCUSFLOW_AI_API_KEY: 'test_secret_key_12345',
    VERCEL: '1',
  });
  assert.deepEqual(canContactGateway(prodLoopbackCfg), {
    ok: false,
    reason: 'local_gateway_not_reachable_in_production',
  });

  const missingKeyCfg = readIntelligenceConfig({
    FOCUSFLOW_AI_BASE_URL: 'http://127.0.0.1:31415/v1',
    FOCUSFLOW_AI_API_KEY: '',
  });
  assert.deepEqual(canContactGateway(missingKeyCfg), {
    ok: false,
    reason: 'api_key_not_configured',
  });

  const redacted = redactSecrets(
    'Error with Authorization: Bearer freellmapi-abcdef123456 and key my_secret_token',
    'my_secret_token'
  );
  assert.equal(redacted.includes('freellmapi-abcdef123456'), false);
  assert.equal(redacted.includes('my_secret_token'), false);
});

test('2. Normalizes chat, responses, and Anthropic messages protocols & rejects malformed payloads', () => {
  const chat = normalizeProtocolResponse(
    'chat',
    {
      model: 'auto',
      choices: [{ message: { content: 'Hello from chat' } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    },
    'auto'
  );
  assert.equal(chat.text, 'Hello from chat');
  assert.equal(chat.usage?.totalTokens, 15);

  const resp = normalizeProtocolResponse(
    'responses',
    { model: 'auto:fast', output_text: 'Hello from responses' },
    'auto:fast'
  );
  assert.equal(resp.text, 'Hello from responses');

  const msg = normalizeProtocolResponse(
    'messages',
    {
      model: 'claude-sonnet-4-5',
      content: [{ type: 'text', text: 'Hello from messages' }],
      usage: { input_tokens: 8, output_tokens: 4 },
    },
    'auto'
  );
  assert.equal(msg.text, 'Hello from messages');
  assert.equal(msg.usage?.totalTokens, 12);

  assert.throws(() => normalizeProtocolResponse('chat', {}, 'auto'));
  assert.throws(() => normalizeProtocolResponse('responses', { output: [] }, 'auto'));
  assert.throws(() => normalizeProtocolResponse('messages', { content: [] }, 'auto'));
});

test('3. Mocked gateway supports probe, chat, embeddings, invalid key, timeout & cancellation', async () => {
  const cfg = readIntelligenceConfig({
    FOCUSFLOW_AI_BASE_URL: 'http://127.0.0.1:31415/v1',
    FOCUSFLOW_AI_API_KEY: 'mock_key_value',
    NODE_ENV: 'development',
  });

  const statusOk = await probeIntelligenceGateway(cfg, async () =>
    new Response(JSON.stringify({ data: [{ id: 'auto' }, { id: 'auto:fast' }] }), { status: 200 })
  );
  assert.equal(statusOk.available, true);
  assert.equal(statusOk.modelsCount, 2);

  const status401Ambiguous = await probeIntelligenceGateway(cfg, async () =>
    new Response('Unauthorized', { status: 401 })
  );
  assert.equal(status401Ambiguous.available, false);
  assert.equal(status401Ambiguous.reason, 'upstream_auth_failed');

  const status401OriginKey = await probeIntelligenceGateway(cfg, async () =>
    new Response(JSON.stringify({ error: 'Invalid API key' }), { status: 401 })
  );
  assert.equal(status401OriginKey.available, false);
  assert.equal(status401OriginKey.reason, 'freellmapi_auth_failed');

  const chatRes = await invokeIntelligenceChat({
    protocol: 'chat',
    model: 'auto:fast',
    messages: [{ role: 'user', content: 'Hi' }],
    config: cfg,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ model: 'auto:fast', choices: [{ message: { content: 'Mock ok' } }] }),
        { status: 200 }
      ),
  });
  assert.equal(chatRes.text, 'Mock ok');

  const embRes = await invokeIntelligenceEmbeddings({
    input: 'FocusFlow study note',
    config: cfg,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ model: 'auto', data: [{ embedding: [0.1, 0.2, 0.3] }] }),
        { status: 200 }
      ),
  });
  assert.equal(embRes.embeddings.length, 1);
  assert.equal(embRes.embeddings[0].length, 3);

  const abortCtrl = new AbortController();
  abortCtrl.abort();
  await assert.rejects(
    () =>
      invokeIntelligenceChat({
        protocol: 'chat',
        model: 'auto',
        messages: [{ role: 'user', content: 'Hi' }],
        config: cfg,
        signal: abortCtrl.signal,
        fetchImpl: async (_url, init) => {
          if (init?.signal?.aborted) {
            const err = new Error('aborted');
            err.name = 'AbortError';
            throw err;
          }
          return new Response('{}', { status: 200 });
        },
      }),
    /request_cancelled/
  );
});

test('4. Local history store isolates users and never leaks API keys into frontend source', () => {
  const mem = new Map<string, string>();
  const origLs = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => mem.set(k, String(v)),
      removeItem: (k: string) => mem.delete(k),
      clear: () => mem.clear(),
    },
  });

  try {
    saveIntelligenceMessages('uid_alpha', [
      {
        id: 'm1',
        role: 'user',
        content: 'Alpha secret',
        mode: 'chat',
        createdAt: '2026-12-27T00:00:00.000Z',
      },
    ]);
    assert.equal(loadIntelligenceMessages('uid_alpha').length, 1);
    assert.equal(loadIntelligenceMessages('uid_beta').length, 0);
    clearIntelligenceMessages('uid_alpha');
    assert.equal(loadIntelligenceMessages('uid_alpha').length, 0);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origLs });
  }

  assert.ok(INTELLIGENCE_MODES.length >= 8);

  const repoRoot = path.resolve(import.meta.dirname, '..');
  for (const rel of [
    'src/components/intelligence/AiCommandCenter.tsx',
    'src/features/intelligence/intelligenceStore.ts',
    'src/features/intelligence/intelligenceContextBuilder.ts',
    'server/focusflowIntelligenceService.ts',
    'server/routes/intelligence.routes.ts',
    '.env.example',
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(
      /freellmapi-[A-Za-z0-9]{16,}/.test(src),
      false,
      `${rel} must never contain a real API key`
    );
  }
  const uiSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/intelligence/AiCommandCenter.tsx'),
    'utf8'
  );
  assert.equal(uiSrc.includes('dangerouslySetInnerHTML'), false);
});

test('5. Cloudflare Access headers attach to every cloud request and stay off loopback requests', async () => {
  const cloudCfg = readIntelligenceConfig({
    FOCUSFLOW_AI_BASE_URL: 'https://freellm.example.railway.app/v1',
    FOCUSFLOW_AI_API_KEY: 'cloud_bearer_key_12345',
    FOCUSFLOW_AI_CF_ACCESS_CLIENT_ID: 'cf_client_id_abc123',
    FOCUSFLOW_AI_CF_ACCESS_CLIENT_SECRET: 'cf_client_secret_xyz789',
    FOCUSFLOW_AI_REQUIRE_CF_ACCESS: 'true',
    NODE_ENV: 'production',
  });
  assert.equal(canContactGateway(cloudCfg).ok, true);

  const cloudHeaders = buildFreeLlmHeaders(cloudCfg, { 'Content-Type': 'application/json' });
  assert.equal(cloudHeaders.Authorization, 'Bearer cloud_bearer_key_12345');
  assert.equal(cloudHeaders['CF-Access-Client-Id'], 'cf_client_id_abc123');
  assert.equal(cloudHeaders['CF-Access-Client-Secret'], 'cf_client_secret_xyz789');

  // Loopback requests must NOT send Cloudflare Access headers
  const localCfg = readIntelligenceConfig({
    FOCUSFLOW_AI_BASE_URL: 'http://127.0.0.1:31415/v1',
    FOCUSFLOW_AI_API_KEY: 'local_bearer_key_12345',
    FOCUSFLOW_AI_CF_ACCESS_CLIENT_ID: 'cf_client_id_abc123',
    FOCUSFLOW_AI_CF_ACCESS_CLIENT_SECRET: 'cf_client_secret_xyz789',
    NODE_ENV: 'development',
  });
  const localHeaders = buildFreeLlmHeaders(localCfg);
  assert.equal(localHeaders.Authorization, 'Bearer local_bearer_key_12345');
  assert.equal(localHeaders['CF-Access-Client-Id'], undefined);
  assert.equal(localHeaders['CF-Access-Client-Secret'], undefined);

  // Verify probe, chat, responses, messages, and embeddings all send Cloudflare headers
  const captured: Array<{ url: string; headers: Record<string, string> }> = [];
  const captureFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const h = (init?.headers ?? {}) as Record<string, string>;
    captured.push({ url: String(url), headers: h });
    if (String(url).endsWith('/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'auto' }] }), { status: 200 });
    }
    if (String(url).endsWith('/embeddings')) {
      return new Response(JSON.stringify({ model: 'auto', data: [{ embedding: [0.5, 0.6] }] }), { status: 200 });
    }
    if (String(url).endsWith('/responses')) {
      return new Response(JSON.stringify({ model: 'auto', output_text: 'ok' }), { status: 200 });
    }
    if (String(url).endsWith('/messages')) {
      return new Response(JSON.stringify({ model: 'auto', content: [{ type: 'text', text: 'ok' }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ model: 'auto', choices: [{ message: { content: 'ok' } }] }), { status: 200 });
  }) as typeof fetch;

  await probeIntelligenceGateway(cloudCfg, captureFetch);
  await invokeIntelligenceChat({
    protocol: 'chat',
    model: 'auto',
    messages: [{ role: 'user', content: 'hi' }],
    config: cloudCfg,
    fetchImpl: captureFetch,
  });
  await invokeIntelligenceChat({
    protocol: 'responses',
    model: 'auto',
    messages: [{ role: 'user', content: 'hi' }],
    config: cloudCfg,
    fetchImpl: captureFetch,
  });
  await invokeIntelligenceChat({
    protocol: 'messages',
    model: 'auto',
    messages: [{ role: 'user', content: 'hi' }],
    config: cloudCfg,
    fetchImpl: captureFetch,
  });
  await invokeIntelligenceEmbeddings({
    input: 'hello',
    config: cloudCfg,
    fetchImpl: captureFetch,
  });

  assert.equal(captured.length, 5);
  for (const call of captured) {
    assert.equal(call.headers.Authorization, 'Bearer cloud_bearer_key_12345', call.url);
    assert.equal(call.headers['CF-Access-Client-Id'], 'cf_client_id_abc123', call.url);
    assert.equal(call.headers['CF-Access-Client-Secret'], 'cf_client_secret_xyz789', call.url);
  }
});

test('6. Missing/partial CF Access credentials fail closed, ambiguous 401/403 return upstream_auth_failed, and secrets redact', () => {
  const missingCf = readIntelligenceConfig({
    FOCUSFLOW_AI_BASE_URL: 'https://freellm.example.railway.app/v1',
    FOCUSFLOW_AI_API_KEY: 'cloud_bearer_key_12345',
    FOCUSFLOW_AI_REQUIRE_CF_ACCESS: 'true',
  });
  assert.deepEqual(canContactGateway(missingCf), {
    ok: false,
    reason: 'cloudflare_access_credentials_required',
  });

  // Missing Client ID only (Client Secret present)
  const missingId = readIntelligenceConfig({
    FOCUSFLOW_AI_BASE_URL: 'https://freellm.example.railway.app/v1',
    FOCUSFLOW_AI_API_KEY: 'cloud_bearer_key_12345',
    FOCUSFLOW_AI_CF_ACCESS_CLIENT_SECRET: 'only_secret_set_12345',
  });
  assert.deepEqual(canContactGateway(missingId), {
    ok: false,
    reason: 'cloudflare_access_credentials_incomplete',
  });

  // Missing Client Secret only (Client ID present)
  const missingSecret = readIntelligenceConfig({
    FOCUSFLOW_AI_BASE_URL: 'https://freellm.example.railway.app/v1',
    FOCUSFLOW_AI_API_KEY: 'cloud_bearer_key_12345',
    FOCUSFLOW_AI_CF_ACCESS_CLIENT_ID: 'only_id_set_12345',
  });
  assert.deepEqual(canContactGateway(missingSecret), {
    ok: false,
    reason: 'cloudflare_access_credentials_incomplete',
  });

  // Distinct Cloudflare categories — never conflate challenge/1020/cf-ray with Access auth failure
  assert.equal(
    classifyUpstreamAuthError(403, '<html>Access denied</html>', 'challenge'),
    'cloudflare_challenge'
  );
  assert.equal(
    classifyUpstreamAuthError(403, 'Error 1020 Access denied', ''),
    'cloudflare_security_rule_blocked'
  );
  assert.equal(
    classifyUpstreamAuthError(403, '<html>Cloudflare Access denied</html>', ''),
    'cloudflare_access_auth_failed'
  );
  assert.equal(
    classifyUpstreamAuthError(403, 'cf-ray: 12345abcdef cloudflare', ''),
    'upstream_auth_failed',
    'cf-ray alone must not be classified as Cloudflare Access auth failure'
  );

  // Verifiable origin FreeLLMAPI key error
  assert.equal(
    classifyUpstreamAuthError(401, '{"error":"Invalid API key"}', ''),
    'freellmapi_auth_failed'
  );

  // Ambiguous 401 and 403 MUST return safe generic upstream_auth_failed (never guess!)
  assert.equal(classifyUpstreamAuthError(401, 'Unauthorized', ''), 'upstream_auth_failed');
  assert.equal(classifyUpstreamAuthError(403, 'Forbidden', ''), 'upstream_auth_failed');
  assert.equal(classifyUpstreamAuthError(403, '<html>Forbidden</html>', ''), 'upstream_auth_failed');
  assert.equal(classifyUpstreamAuthError(401, '{"error":"unauthorized"}', ''), 'upstream_auth_failed');

  // Verify route-layer outbound paths (models listing & streaming chat) use buildFreeLlmHeaders
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const routeSrc = fs.readFileSync(path.join(repoRoot, 'server/routes/intelligence.routes.ts'), 'utf8');
  const headerHelperCount = (routeSrc.match(/buildFreeLlmHeaders\(/g) || []).length;
  assert.ok(headerHelperCount >= 2, 'models listing and streaming chat routes must both call buildFreeLlmHeaders');

  const redacted = redactSecrets(
    'CF-Access-Client-Id: secret_id_999 CF-Access-Client-Secret: secret_val_888 Bearer secret_tok_777',
    ['secret_id_999', 'secret_val_888', 'secret_tok_777']
  );
  assert.equal(redacted.includes('secret_id_999'), false);
  assert.equal(redacted.includes('secret_val_888'), false);
  assert.equal(redacted.includes('secret_tok_777'), false);
});

test('7. Strict Local-to-Cloud failover allows exactly one retry ONLY for pre-response network failures', () => {
  assert.equal(isLocalBridgeConnectionError(new TypeError('Failed to fetch')), true);
  assert.equal(isLocalBridgeConnectionError(new Error('ECONNREFUSED 127.0.0.1:31416')), true);
  assert.equal(isLocalBridgeConnectionError(Object.assign(new Error('aborted'), { name: 'AbortError' })), false);
  assert.equal(isLocalBridgeConnectionError(new Error('COMPANION NOT CONNECTED')), false);
  assert.equal(isLocalBridgeConnectionError(new Error('unexpected error')), false);

  // Local connection rejection BEFORE any HTTP Response -> exactly one Cloud retry
  assert.equal(
    shouldFallbackLocalToCloud({
      usedLocalBridge: true,
      fallbackAttempted: false,
      aborted: false,
      hasPartialContent: false,
      receivedHttpResponse: false,
      isConnectionError: true,
    }),
    true
  );
  // Max 1 fallback
  assert.equal(
    shouldFallbackLocalToCloud({
      usedLocalBridge: true,
      fallbackAttempted: true,
      aborted: false,
      hasPartialContent: false,
      receivedHttpResponse: false,
      isConnectionError: true,
    }),
    false
  );
  // ANY HTTP Response received (502/503/504/400/401/403/404/422, or stream disconnect post-response) -> NO retry
  assert.equal(
    shouldFallbackLocalToCloud({
      usedLocalBridge: true,
      fallbackAttempted: false,
      aborted: false,
      hasPartialContent: false,
      receivedHttpResponse: true,
      isConnectionError: true,
    }),
    false
  );
  // Partial stream -> NO retry
  assert.equal(
    shouldFallbackLocalToCloud({
      usedLocalBridge: true,
      fallbackAttempted: false,
      aborted: false,
      hasPartialContent: true,
      receivedHttpResponse: false,
      isConnectionError: true,
    }),
    false
  );
  // User cancellation -> NO retry
  assert.equal(
    shouldFallbackLocalToCloud({
      usedLocalBridge: true,
      fallbackAttempted: false,
      aborted: true,
      hasPartialContent: false,
      receivedHttpResponse: false,
      isConnectionError: true,
    }),
    false
  );
  // Ambiguous non-connection error -> NO retry
  assert.equal(
    shouldFallbackLocalToCloud({
      usedLocalBridge: true,
      fallbackAttempted: false,
      aborted: false,
      hasPartialContent: false,
      receivedHttpResponse: false,
      isConnectionError: false,
    }),
    false
  );
  // Already on Cloud -> zero fallback
  assert.equal(
    shouldFallbackLocalToCloud({
      usedLocalBridge: false,
      fallbackAttempted: false,
      aborted: false,
      hasPartialContent: false,
      receivedHttpResponse: false,
      isConnectionError: true,
    }),
    false
  );
});
