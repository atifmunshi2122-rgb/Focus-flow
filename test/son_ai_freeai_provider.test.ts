import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response, Router } from 'express';
import {
  buildToolSanitizationMaps,
  fetchWithBoundedRetry,
  getDefaultServerProvider,
  getServerFreeAIConfig,
  parseOpenAISsePayload,
  restoreOriginalToolName,
  sonGeminiRouter,
} from '../server/routes/sonGemini.routes.ts';
import {
  createProxyGeminiProvider,
  DEFAULT_FREEAI_MODEL_ID,
  validateGeminiResponse,
} from '../src/features/son-gemini/providers/geminiProvider.ts';
import {
  executeRegisteredTool,
  runSonGeminiPrompt,
} from '../src/features/son-gemini/agent/sonGeminiAgent.ts';
import {
  createDefaultPermissions,
  DEFAULT_ACTIVATION_STATE,
  type SonGeminiActivationState,
} from '../src/features/son-gemini/types/sonGemini.ts';

interface MockResponseResult {
  status: number;
  body: Record<string, unknown> | null;
}

async function invokeRouter(
  router: Router,
  options: {
    method: string;
    url: string;
    body?: Record<string, unknown>;
    query?: Record<string, string>;
    auth?: { userId: string; isGuest?: boolean };
  }
): Promise<MockResponseResult> {
  return await new Promise<MockResponseResult>((resolve, reject) => {
    let statusCode = 200;
    let settled = false;

    const req = {
      method: options.method.toUpperCase(),
      url: options.url,
      originalUrl: options.url,
      body: options.body ?? {},
      query: options.query ?? {},
      headers: {},
      auth: options.auth ?? { userId: 'uid_test_ai_user' },
    } as unknown as Request;

    const res = {
      setHeader(_name: string, _value: string | string[]) {
        return res;
      },
      status(code: number) {
        statusCode = code;
        return res;
      },
      json(payload: Record<string, unknown>) {
        if (!settled) {
          settled = true;
          resolve({ status: statusCode, body: payload });
        }
        return res;
      },
      end() {
        if (!settled) {
          settled = true;
          resolve({ status: statusCode, body: null });
        }
        return res;
      },
    } as unknown as Response;

    const callable = router as unknown as {
      handle: (r: Request, s: Response, next: (err?: unknown) => void) => void;
    };
    callable.handle(req, res, (err?: unknown) => {
      if (err) {
        if (!settled) {
          settled = true;
          reject(err);
        }
        return;
      }
      if (!settled) {
        settled = true;
        resolve({ status: 404, body: { error: 'Not matched' } });
      }
    });
  });
}

function withEnv<T>(patch: Record<string, string | undefined>, fn: () => Promise<T> | T): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(patch)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const restore = () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  return Promise.resolve()
    .then(fn)
    .finally(restore);
}

test('1. Default server provider is gemini and FreeAI default model is auto/coding:free', async () => {
  await withEnv(
    {
      SON_AI_DEFAULT_PROVIDER: undefined,
      FREEAI_API_KEY: 'freeai_test_secret_123',
      FREEAI_MODEL: undefined,
      FREEAI_BASE_URL: undefined,
    },
    () => {
      assert.equal(getDefaultServerProvider(), 'gemini');
      const cfg = getServerFreeAIConfig();
      assert.ok(cfg);
      assert.equal(cfg.model, 'auto/coding:free');
      assert.equal(cfg.baseUrl, 'https://www.freeai.com/api/v1');
      assert.equal(DEFAULT_FREEAI_MODEL_ID, 'auto/coding:free');
    }
  );
});

test('2. Bijective tool name sanitization & restoration preserves underscores in tool names', () => {
  const tools = [
    { name: 'personal_memory.create' },
    { name: 'personal_memory.list' },
    { name: 'study_os.update_topic' },
    { name: 'tasks.delete' },
  ];
  const { toSanitized, toOriginal } = buildToolSanitizationMaps(tools);

  for (const t of tools) {
    const sanitized = toSanitized.get(t.name);
    assert.ok(sanitized, `Missing sanitized name for ${t.name}`);
    assert.match(sanitized, /^[a-zA-Z0-9_-]{1,64}$/);
    const restored = restoreOriginalToolName(sanitized, toOriginal);
    assert.equal(restored, t.name, `Must restore exact original name for ${t.name}`);
  }
});

test('3. SSE parser handles comments/heartbeats, text deltas, indexed multi-tool calls, usage, and [DONE]', () => {
  const { toSanitized, toOriginal } = buildToolSanitizationMaps([
    { name: 'personal_memory.create' },
    { name: 'tasks.list' },
  ]);
  const sanMem = toSanitized.get('personal_memory.create')!;
  const sanTasks = toSanitized.get('tasks.list')!;

  const ssePayload = [
    ': keep-alive heartbeat',
    '',
    `data: ${JSON.stringify({ model: 'auto/coding:free', choices: [{ index: 0, delta: { content: 'Hello ' } }] })}`,
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'world!' } }] })}`,
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: sanMem, arguments: '{"title":' } }] } }] })}`,
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '"Exam Note"}' } }] } }] })}`,
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 1, id: 'call_2', type: 'function', function: { name: sanTasks, arguments: '{}' } }] } }] })}`,
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 42, completion_tokens: 18, total_tokens: 60 } })}`,
    'data: [DONE]',
    '',
  ].join('\n');

  const parsed = parseOpenAISsePayload(ssePayload, toOriginal);
  assert.equal(parsed.completed, true);
  assert.equal(parsed.text, 'Hello world!');
  assert.equal(parsed.model, 'auto/coding:free');
  assert.equal(parsed.usage?.totalTokens, 60);
  assert.equal(parsed.toolCalls.length, 2);
  assert.equal(parsed.toolCalls[0].name, 'personal_memory.create');
  assert.deepEqual(parsed.toolCalls[0].args, { title: 'Exam Note' });
  assert.equal(parsed.toolCalls[1].name, 'tasks.list');
  assert.deepEqual(parsed.toolCalls[1].args, {});
  assert.equal(parsed.error, undefined);
});

test('4. SSE parser rejects interrupted streams and incomplete/malformed tool call JSON without executing them', () => {
  const { toSanitized, toOriginal } = buildToolSanitizationMaps([{ name: 'tasks.create' }]);
  const san = toSanitized.get('tasks.create')!;

  // Interrupted stream without [DONE] or finish_reason
  const interrupted = [
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_cut', function: { name: san, arguments: '{"title":"Cut' } }] } }] })}`,
  ].join('\n');
  const res1 = parseOpenAISsePayload(interrupted, toOriginal);
  assert.equal(res1.completed, false);
  assert.equal(res1.toolCalls.length, 0);
  assert.ok(res1.error);

  // Mid-stream upstream error event
  const errStream = [
    `data: ${JSON.stringify({ error: { message: 'Upstream model overloaded' } })}`,
  ].join('\n');
  const res2 = parseOpenAISsePayload(errStream, toOriginal);
  assert.ok(res2.error?.includes('Upstream model overloaded'));
  assert.equal(res2.toolCalls.length, 0);
});

test('5. fetchWithBoundedRetry retries 429 with Retry-After and does NOT retry 400/401/403/404', async () => {
  const prevFetch = globalThis.fetch;
  try {
    let calls429 = 0;
    globalThis.fetch = (async () => {
      calls429 += 1;
      if (calls429 === 1) {
        return new Response(JSON.stringify({ error: 'rate limited' }), {
          status: 429,
          headers: { 'Retry-After': '0' },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const okRes = await fetchWithBoundedRetry('https://example.invalid/v1/chat', { method: 'POST' }, {
      maxRetries: 2,
    });
    assert.equal(okRes.status, 200);
    assert.equal(calls429, 2);

    for (const nonRetryStatus of [400, 401, 403, 404]) {
      let count = 0;
      globalThis.fetch = (async () => {
        count += 1;
        return new Response('err', { status: nonRetryStatus });
      }) as typeof fetch;
      const res = await fetchWithBoundedRetry('https://example.invalid/v1/chat', { method: 'POST' }, {
        maxRetries: 2,
      });
      assert.equal(res.status, nonRetryStatus);
      assert.equal(count, 1, `HTTP ${nonRetryStatus} must not be retried`);
    }
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('6. GET /son-gemini/status reports both Gemini & FreeAI readiness without leaking any secret keys', async () => {
  await withEnv(
    {
      FOCUSFLOW_AI_SERVER_ENABLED: 'true',
      GEMINI_API_KEY: 'AIzaSy_SECRET_GEMINI_KEY_VALUE',
      FREEAI_API_KEY: 'sk-freeai-SECRET_KEY_VALUE',
      FREEAI_MODEL: 'auto/coding:free',
      SON_AI_DEFAULT_PROVIDER: 'gemini',
    },
    async () => {
      const res = await invokeRouter(sonGeminiRouter, {
        method: 'GET',
        url: '/son-gemini/status',
      });
      assert.equal(res.status, 200);
      const serialized = JSON.stringify(res.body);
      assert.equal(serialized.includes('AIzaSy_SECRET_GEMINI_KEY_VALUE'), false);
      assert.equal(serialized.includes('sk-freeai-SECRET_KEY_VALUE'), false);
      assert.equal(res.body?.configured, true);
      assert.equal(res.body?.defaultProvider, 'gemini');
      assert.equal((res.body?.gemini as { configured: boolean })?.configured, true);
      assert.equal((res.body?.freeai as { configured: boolean; model: string })?.configured, true);
      assert.equal((res.body?.freeai as { model: string })?.model, 'auto/coding:free');
    }
  );
});

test('7. Strict no-silent-fallback: Gemini error returns error and NEVER falls back to FreeAI; FreeAI error NEVER falls back to Gemini', async () => {
  const prevFetch = globalThis.fetch;
  const calledUrls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calledUrls.push(url);
    return new Response(JSON.stringify({ error: { message: 'Simulated provider failure' } }), {
      status: 400,
    });
  }) as typeof fetch;

  try {
    await withEnv(
      {
        FOCUSFLOW_AI_SERVER_ENABLED: 'true',
        GEMINI_API_KEY: 'AIzaSy_TEST_GEMINI',
        FREEAI_API_KEY: 'sk-freeai-TEST',
        FREEAI_MODEL: 'auto/coding:free',
      },
      async () => {
        // Explicit Gemini request fails -> must NOT call FreeAI
        calledUrls.length = 0;
        const gemRes = await invokeRouter(sonGeminiRouter, {
          method: 'POST',
          url: '/son-gemini/chat',
          body: {
            provider: 'gemini',
            messages: [{ role: 'user', text: 'Hello' }],
            tools: [],
            systemInstruction: 'Test',
          },
        });
        assert.ok(gemRes.status >= 400);
        assert.equal(calledUrls.some((u) => u.includes('freeai.com')), false);
        assert.equal(calledUrls.some((u) => u.includes('generativelanguage.googleapis.com')), true);

        // Explicit FreeAI request fails -> must NOT call Gemini
        calledUrls.length = 0;
        const freeRes = await invokeRouter(sonGeminiRouter, {
          method: 'POST',
          url: '/son-gemini/chat',
          body: {
            provider: 'freeai',
            messages: [{ role: 'user', text: 'Hello' }],
            tools: [],
            systemInstruction: 'Test',
          },
        });
        assert.ok(freeRes.status >= 400);
        assert.equal(calledUrls.some((u) => u.includes('generativelanguage.googleapis.com')), false);
        assert.equal(calledUrls.some((u) => u.includes('freeai.com')), true);
      }
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('8. FreeAI POST /son-gemini/chat sends OpenAI-compatible payload with single max_tokens limit and restores tool names', async () => {
  const prevFetch = globalThis.fetch;
  let capturedBody: Record<string, unknown> | null = null;
  let capturedAuthHeader = '';

  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    capturedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    capturedAuthHeader = String((init?.headers as Record<string, string>)?.Authorization ?? '');
    const tools = (capturedBody?.tools as Array<{ function: { name: string } }>) ?? [];
    const sanitizedToolName = tools[0]?.function?.name ?? 'personal_memory__create';
    return new Response(
      JSON.stringify({
        model: 'auto/coding:free',
        choices: [
          {
            message: {
              role: 'assistant',
              content: '',
              tool_calls: [
                {
                  id: 'call_abc',
                  type: 'function',
                  function: {
                    name: sanitizedToolName,
                    arguments: JSON.stringify({ title: 'Study Plan' }),
                  },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    await withEnv(
      {
        FOCUSFLOW_AI_SERVER_ENABLED: 'true',
        FREEAI_API_KEY: 'sk-freeai-test-key',
        FREEAI_MODEL: 'auto/coding:free',
      },
      async () => {
        const res = await invokeRouter(sonGeminiRouter, {
          method: 'POST',
          url: '/son-gemini/chat',
          body: {
            provider: 'freeai',
            maxTokens: 512,
            messages: [{ role: 'user', text: 'Save a memory' }],
            tools: [
              {
                name: 'personal_memory.create',
                description: 'Create memory',
                parameters: { type: 'object', properties: { title: { type: 'string', description: 'Title' } } },
              },
            ],
            systemInstruction: 'You are FocusFlow AI.',
          },
        });
        assert.equal(res.status, 200);
        assert.equal(capturedAuthHeader, 'Bearer sk-freeai-test-key');
        assert.equal(capturedBody?.model, 'auto/coding:free');
        assert.equal(typeof capturedBody?.max_tokens, 'number');
        assert.equal('max_completion_tokens' in (capturedBody ?? {}), false);
        const toolCalls = res.body?.toolCalls as Array<{ name: string; args: Record<string, unknown> }>;
        assert.equal(toolCalls?.[0]?.name, 'personal_memory.create');
        assert.deepEqual(toolCalls?.[0]?.args, { title: 'Study Plan' });
      }
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('9. GET /son-gemini/models and POST /son-gemini/test-connection work for FreeAI and leak zero secrets', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith('/models')) {
      return new Response(
        JSON.stringify({
          data: [
            { id: 'auto/coding:free', owned_by: 'freeai' },
            { id: 'auto/chat:free', owned_by: 'freeai' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        model: 'auto/coding:free',
        choices: [{ message: { role: 'assistant', content: 'pong' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    await withEnv(
      {
        FOCUSFLOW_AI_SERVER_ENABLED: 'true',
        FREEAI_API_KEY: 'sk-freeai-TOP-SECRET-999',
        FREEAI_MODEL: 'auto/coding:free',
      },
      async () => {
        const modelsRes = await invokeRouter(sonGeminiRouter, {
          method: 'GET',
          url: '/son-gemini/models?provider=freeai',
          query: { provider: 'freeai' },
        });
        assert.equal(modelsRes.status, 200);
        assert.equal(modelsRes.body?.ok, true);
        assert.equal((modelsRes.body?.models as unknown[]).length, 2);
        assert.equal(JSON.stringify(modelsRes.body).includes('sk-freeai-TOP-SECRET-999'), false);

        const testRes = await invokeRouter(sonGeminiRouter, {
          method: 'POST',
          url: '/son-gemini/test-connection',
          body: { provider: 'freeai', model: 'auto/coding:free' },
        });
        assert.equal(testRes.status, 200);
        assert.equal(testRes.body?.ok, true);
        assert.equal(testRes.body?.returnedModel, 'auto/coding:free');
        assert.equal(testRes.body?.modelsCount, 2);
        assert.equal(JSON.stringify(testRes.body).includes('sk-freeai-TOP-SECRET-999'), false);
      }
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('10. Safety invariants: AI OFF makes zero provider calls & zero tool executions; malformed args & approval gates enforced', async () => {
  let providerCalled = false;
  const spyProvider = {
    status: 'CONFIGURED' as const,
    modelName: 'auto/coding:free',
    getStatus: () => 'CONFIGURED' as const,
    async sendMessage() {
      providerCalled = true;
      return { ok: true, status: 'AVAILABLE' as const, text: 'should not happen' };
    },
  };

  const offRes = await runSonGeminiPrompt({
    prompt: 'List my tasks',
    history: [],
    authenticatedUid: 'uid_safe_1',
    activationState: DEFAULT_ACTIVATION_STATE,
    permissions: createDefaultPermissions(),
    signal: new AbortController().signal,
    provider: spyProvider,
  });
  assert.equal(offRes.ok, false);
  assert.equal(providerCalled, false);

  // Proxy provider also refuses network calls when deactivated
  const prevFetch = globalThis.fetch;
  let proxyFetchCalled = false;
  globalThis.fetch = (async () => {
    proxyFetchCalled = true;
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  try {
    const proxy = createProxyGeminiProvider({ provider: 'freeai', model: 'auto/coding:free' });
    const res = await proxy.sendMessage({
      messages: [{ role: 'user', text: 'hi' }],
      tools: [],
      systemInstruction: 'test',
      signal: new AbortController().signal,
      isActivated: false,
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, 'DISABLED');
    assert.equal(proxyFetchCalled, false);
  } finally {
    globalThis.fetch = prevFetch;
  }

  // Malformed tool arguments rejected cleanly
  const badArgs = validateGeminiResponse({
    toolCalls: [{ id: 'tc1', name: 'tasks.create', args: 'not-an-object' }],
  });
  assert.equal(badArgs.ok, false);
  assert.equal(badArgs.status, 'ERROR');

  // Destructive tool requires approval when activated
  const activeState: SonGeminiActivationState = {
    ...DEFAULT_ACTIVATION_STATE,
    status: 'ACTIVATED',
    activated: true,
    uid: 'uid_safe_1',
    activatedAt: '2026-12-25T10:00:00Z',
  };
  const perms = createDefaultPermissions();
  perms.modules.tasks.delete = true;
  const destructiveOutcome = await executeRegisteredTool({
    operationId: 'op_del_test',
    toolName: 'tasks.delete',
    args: { id: 'task_123' },
    requestSummary: 'Delete task_123',
    authenticatedUid: 'uid_safe_1',
    activationState: activeState,
    permissions: perms,
    signal: new AbortController().signal,
  });
  assert.equal(destructiveOutcome.status, 'WAITING_FOR_APPROVAL');
  assert.ok(destructiveOutcome.pendingApproval);
});
