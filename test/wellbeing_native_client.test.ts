import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const nativeClient = require('../chrome-extension/nativeClient.js');

test('Phase 5 NativeClient: request/response schema validation & forbidden key filtering', () => {
  const validReq = nativeClient.buildNativeRequest({
    msgType: 'ping',
    messageId: 'req_1',
    browserProfileId: 'default',
    platform: 'chrome',
    payload: { source: 'test' },
    timestamp: 1_700_000_000_000,
  });
  assert.equal(validReq.ok, true);
  assert.equal(validReq.envelope.protocol, 'ff-wb-2.0');

  // Reject unknown message type, invalid ID, invalid timestamp, forbidden keys, oversized payload
  assert.equal(nativeClient.buildNativeRequest({ msgType: 'rm_rf', messageId: 'req_1' }).error, 'UNKNOWN_MSG_TYPE');
  assert.equal(nativeClient.buildNativeRequest({ msgType: 'ping', messageId: 'bad id!' }).error, 'INVALID_ID');
  assert.equal(nativeClient.buildNativeRequest({ msgType: 'ping', messageId: 'r1', timestamp: -5 }).error, 'INVALID_TIMESTAMP');
  assert.equal(
    nativeClient.buildNativeRequest({ msgType: 'wellbeing_event', messageId: 'r2', payload: { fullUrl: 'https://secret' } }).error,
    'FORBIDDEN_PAYLOAD_FIELD'
  );
  assert.equal(
    nativeClient.buildNativeRequest({ msgType: 'wellbeing_event', messageId: 'r3', payload: { uid: 'spoofed' } }).error,
    'FORBIDDEN_PAYLOAD_FIELD'
  );
  assert.equal(
    nativeClient.buildNativeRequest({ msgType: 'wellbeing_event', messageId: 'r4', payload: { blob: 'a'.repeat(70_000) } }).error,
    'PAYLOAD_TOO_LARGE'
  );

  // Response validation
  assert.equal(nativeClient.validateNativeResponse({ protocol: 'ff-wb-2.0', ok: true, msg_type: 'pong' }).ok, true);
  assert.equal(nativeClient.validateNativeResponse({ protocol: 'wrong', ok: true }).error, 'UNSUPPORTED_PROTOCOL');
  assert.equal(nativeClient.validateNativeResponse({ protocol: 'ff-wb-2.0', ok: true, accessToken: 'leak' }).error, 'FORBIDDEN_RESPONSE_FIELD');
});

test('Phase 5 NativeClient: lifecycle, duplicate connection prevention, disconnect, bounded backoff & reconnect', async () => {
  let connectCount = 0;
  let disconnectListeners: Array<() => void> = [];
  let messageListeners: Array<(msg: unknown) => void> = [];
  const posted: unknown[] = [];

  const mockPort = {
    onMessage: { addListener: (fn: (msg: unknown) => void) => messageListeners.push(fn) },
    onDisconnect: { addListener: (fn: () => void) => disconnectListeners.push(fn) },
    postMessage: (msg: unknown) => posted.push(msg),
    disconnect: () => {},
  };

  const mockRuntime: {
    lastError: { message: string } | null;
    connectNative: () => typeof mockPort;
    sendNativeMessage: (_host: string, _msg: unknown, cb: (resp: unknown) => void) => void;
  } = {
    lastError: null,
    connectNative: () => {
      connectCount += 1;
      disconnectListeners = [];
      messageListeners = [];
      return mockPort;
    },
    sendNativeMessage: (_host: string, _msg: unknown, cb: (resp: unknown) => void) => {
      cb({ protocol: 'ff-wb-2.0', ok: true, msg_type: 'pong', message_id: 'os_1' });
    },
  };

  const client = nativeClient.createNativeClient(mockRuntime, { timeoutMs: 500, maxRetries: 3 });
  assert.equal(client.getStatus().state, 'disconnected');

  // Duplicate connect returns reused: true without opening a second port
  const c1 = client.connect();
  assert.equal(c1.ok, true);
  assert.equal(c1.reused, false);
  const c2 = client.connect();
  assert.equal(c2.ok, true);
  assert.equal(c2.reused, true);
  assert.equal(connectCount, 1);

  // Send + correlated response
  const sendPromise = client.send({ msgType: 'ping', messageId: 'm_100', platform: 'chrome', payload: {} });
  assert.equal(posted.length, 1);
  messageListeners[0]({ protocol: 'ff-wb-2.0', ok: true, msg_type: 'pong', message_id: 'm_100' });
  const res = await sendPromise;
  assert.equal(res.msg_type, 'pong');

  // Unexpected disconnect rejects pending request & schedules bounded backoff
  const pendingPromise = client.send({ msgType: 'ping', messageId: 'm_101', platform: 'chrome', payload: {} });
  mockRuntime.lastError = { message: 'Native host has exited.' };
  disconnectListeners[0]();
  await assert.rejects(pendingPromise, /Native host has exited/);
  assert.equal(client.getStatus().state, 'disconnected');
  assert.equal(client.getStatus().retryCount, 1);

  // Backoff bounds
  assert.equal(nativeClient.computeBackoffMs(0), 1000);
  assert.equal(nativeClient.computeBackoffMs(1), 2000);
  assert.equal(nativeClient.computeBackoffMs(10), 30000);

  // Explicit disconnect cancels retry timer
  client.disconnect();
  assert.equal(client.getStatus().retryCount, 0);

  // One-shot sendNativeMessage
  mockRuntime.lastError = null;
  const oneShotRes = await client.sendOneShot({ msgType: 'ping', messageId: 'os_1', platform: 'chrome', payload: {} });
  assert.equal(oneShotRes.ok, true);
});

test('Phase 5 Extension manifest & background.js enforce nativeMessaging permission & top-level origin sender checks', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('chrome-extension/manifest.json'), 'utf8'));
  assert.ok(manifest.permissions.includes('nativeMessaging'));
  assert.equal(manifest.permissions.includes('history'), false);
  assert.equal(manifest.permissions.includes('cookies'), false);

  const bg = fs.readFileSync(path.resolve('chrome-extension/background.js'), 'utf8');
  assert.ok(bg.includes("importScripts('nativeClient.js')"));
  assert.ok(bg.includes('sender.frameId !== 0'));
  assert.ok(bg.includes('NATIVE_HANDSHAKE'));
});
