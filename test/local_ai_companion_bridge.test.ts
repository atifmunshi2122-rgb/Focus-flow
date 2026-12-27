import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocalAiBridgeServer } from '../desktop-companion/scripts/local-ai-bridge.mjs';

async function listenEphemeral(server: import('node:http').Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return addr.port;
}

test('1. Local AI Bridge enforces exact-origin CORS, Private Network Access preflight, and blocks unknown origins', async () => {
  const { server } = createLocalAiBridgeServer({
    apiKey: 'secret_test_key_never_expose',
    pairingCode: '123456',
    fetchImpl: async () => new Response(JSON.stringify({ data: [{ id: 'auto' }] }), { status: 200 }),
  });
  const port = await listenEphemeral(server);
  try {
    const preflight = await fetch(`http://127.0.0.1:${port}/health`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://focus-flow-by-atif.vercel.app',
        'Access-Control-Request-Private-Network': 'true',
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(
      preflight.headers.get('access-control-allow-origin'),
      'https://focus-flow-by-atif.vercel.app'
    );
    assert.equal(preflight.headers.get('access-control-allow-private-network'), 'true');

    const evil = await fetch(`http://127.0.0.1:${port}/health`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(evil.status, 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('2. Pairing is single-use, session-scoped, revocable, and never leaks the API key', async () => {
  const { server } = createLocalAiBridgeServer({
    apiKey: 'secret_test_key_never_expose',
    pairingCode: '654321',
    fetchImpl: async (url: string) => {
      if (url.endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'auto' }, { id: 'auto:fast' }] }), { status: 200 });
      }
      if (url.endsWith('/chat/completions')) {
        return new Response(
          JSON.stringify({ model: 'auto:fast', choices: [{ message: { content: 'Bridge OK' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('not found', { status: 404 });
    },
  });
  const port = await listenEphemeral(server);
  try {
    // Unauthorized AI call rejected before pairing
    const unauth = await fetch(`http://127.0.0.1:${port}/ai/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'auto', messages: [{ role: 'user', content: 'Hi' }] }),
    });
    assert.equal(unauth.status, 401);

    // Wrong pairing code rejected
    const badPair = await fetch(`http://127.0.0.1:${port}/pair/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '000000' }),
    });
    assert.equal(badPair.status, 401);

    // Valid pairing succeeds once
    const goodPair = await fetch(`http://127.0.0.1:${port}/pair/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '654321' }),
    });
    assert.equal(goodPair.status, 200);
    const { sessionToken } = (await goodPair.json()) as { sessionToken: string };
    assert.ok(sessionToken);

    // Replaying the same single-use code must fail
    const replay = await fetch(`http://127.0.0.1:${port}/pair/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '654321' }),
    });
    assert.equal(replay.status, 401);

    // Allowlisted AI chat succeeds and never leaks API key
    const chat = await fetch(`http://127.0.0.1:${port}/ai/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ model: 'auto:fast', messages: [{ role: 'user', content: 'Hi' }] }),
    });
    assert.equal(chat.status, 200);
    const chatText = await chat.text();
    assert.ok(chatText.includes('Bridge OK'));
    assert.equal(chatText.includes('secret_test_key_never_expose'), false);

    // Non-allowlisted path rejected (never an unrestricted proxy!)
    const blocked = await fetch(`http://127.0.0.1:${port}/admin/secret`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(blocked.status, 404);

    // Revoke session cleanly on Disconnect
    const revoke = await fetch(`http://127.0.0.1:${port}/pair/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(revoke.status, 200);

    const afterRevoke = await fetch(`http://127.0.0.1:${port}/ai/models`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(afterRevoke.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('3. Bridge supports SSE streaming and reports LOCAL AI OFFLINE when gateway disconnects', async () => {
  let gatewayDown = false;
  const { server } = createLocalAiBridgeServer({
    apiKey: 'secret_stream_key',
    pairingCode: '222333',
    fetchImpl: async (url: string) => {
      if (gatewayDown) throw new Error('ECONNREFUSED');
      if (url.endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'auto' }] }), { status: 200 });
      }
      const sse = 'data: {"choices":[{"delta":{"content":"Hi "}}]}\n\ndata: {"choices":[{"delta":{"content":"Atif"}}]}\n\ndata: [DONE]\n\n';
      return new Response(sse, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      });
    },
  });
  const port = await listenEphemeral(server);
  try {
    const pair = await fetch(`http://127.0.0.1:${port}/pair/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '222333' }),
    });
    const { sessionToken } = (await pair.json()) as { sessionToken: string };

    const streamRes = await fetch(`http://127.0.0.1:${port}/ai/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ model: 'auto', stream: true, messages: [{ role: 'user', content: 'Hi' }] }),
    });
    assert.equal(streamRes.status, 200);
    assert.ok(streamRes.headers.get('content-type')?.includes('text/event-stream'));
    const body = await streamRes.text();
    assert.ok(body.includes('Hi '));
    assert.ok(body.includes('Atif'));

    // Simulate Antigravity / gateway stopping
    gatewayDown = true;
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    const healthJson = (await health.json()) as { status: string; gatewayReachable: boolean };
    assert.equal(healthJson.gatewayReachable, false);
    assert.equal(healthJson.status, 'LOCAL AI OFFLINE');

    const chatOffline = await fetch(`http://127.0.0.1:${port}/ai/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ model: 'auto', messages: [{ role: 'user', content: 'Hi' }] }),
    });
    assert.equal(chatOffline.status, 502);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
