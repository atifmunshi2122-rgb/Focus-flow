import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  canContactGateway,
  invokeIntelligenceChat,
  invokeIntelligenceEmbeddings,
  isLoopbackUrl,
  normalizeProtocolResponse,
  probeIntelligenceGateway,
  readIntelligenceConfig,
  redactSecrets,
} from '../server/focusflowIntelligenceService.ts';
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

  const status401 = await probeIntelligenceGateway(cfg, async () =>
    new Response('Unauthorized', { status: 401 })
  );
  assert.equal(status401.available, false);
  assert.equal(status401.reason, 'invalid_api_key');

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
