#!/usr/bin/env node
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const repoRoot = path.resolve(import.meta.dirname, '..', '..');
const extDir = path.join(repoRoot, 'chrome-extension');
const chromeBin = process.env.FOCUSFLOW_CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const registerScript = path.join(repoRoot, 'desktop-companion/scripts/register-dev-host.mjs');
const unregisterScript = path.join(repoRoot, 'desktop-companion/scripts/unregister-dev-host.mjs');

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-chrome-e2e-'));
const dbFile = path.join(os.homedir(), '.focusflow-wellbeing', 'companion.db');

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForServiceWorkerTarget(port, expectedExtId, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const sw = targets.find(
        (t) =>
          t.type === 'service_worker' &&
          String(t.url || '') === `chrome-extension://${expectedExtId}/background.js`
      );
      if (sw) return sw;
    } catch {
      // retry
    }
    await sleep(300);
  }
  throw new Error('Timed out waiting for Chrome extension service worker target');
}

async function cdpEval(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const id = 1;
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('CDP evaluate timeout'));
    }, 10000);

    ws.addEventListener('open', () => {
      ws.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true },
        })
      );
    });

    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id === id) {
        clearTimeout(timer);
        ws.close();
        if (msg.error) {
          reject(new Error(JSON.stringify(msg.error)));
        } else if (msg.result && msg.result.exceptionDetails) {
          reject(new Error(JSON.stringify(msg.result.exceptionDetails)));
        } else {
          resolve(msg.result?.result?.value);
        }
      }
    });

    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function waitForSwReady(wsUrl, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const ready = await cdpEval(wsUrl, 'Boolean(globalThis.__focusflowNativeClient)');
      if (ready) return;
    } catch {
      // retry
    }
    await sleep(150);
  }
  throw new Error('Service worker __focusflowNativeClient did not initialize in time');
}

function launchChrome(port) {
  return spawn(
    chromeBin,
    [
      '--headless=new',
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      `--user-data-dir=${userDataDir}`,
      `--load-extension=${extDir}`,
      `--remote-debugging-port=${port}`,
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
}

async function run() {
  const browserMode = process.env.FOCUSFLOW_CHROME_BIN ? 'chrome-for-testing' : 'chrome';
  const manifestDir = path.join(userDataDir, 'NativeMessagingHosts');
  const regOut = JSON.parse(
    execFileSync('node', [registerScript, '--browser', browserMode, '--manifest-dir', manifestDir], { encoding: 'utf8' })
  );
  console.log('1. Registered dev host:', regOut);
  const expectedExtId = regOut.extensionId;

  let chrome1 = null;
  let chrome2 = null;
  try {
    chrome1 = launchChrome(9229);
    const sw1 = await waitForServiceWorkerTarget(9229, expectedExtId);
    const installedExtId = new URL(sw1.url).hostname;
    console.log('2. Chrome SW target:', sw1.url, 'Installed Ext ID:', installedExtId);
    assert.equal(installedExtId, expectedExtId);
    await waitForSwReady(sw1.webSocketDebuggerUrl);

    // 3. Handshake ping through real Chrome Native Messaging
    const pingRes = await cdpEval(
      sw1.webSocketDebuggerUrl,
      `self.__focusflowNativeClient.send({
        msgType: 'ping',
        messageId: 'e2e_ping_1',
        browserProfileId: 'default',
        platform: 'chrome',
        payload: { synthetic_test: true }
      })`
    );
    console.log('3. Live Chrome handshake reply:', pingRes);
    assert.equal(pingRes.ok, true);
    assert.equal(pingRes.msg_type, 'pong');
    assert.equal(pingRes.message_id, 'e2e_ping_1');

    // 4. Send synthetic wellbeing_event -> persisted in SQLite
    const ev1 = await cdpEval(
      sw1.webSocketDebuggerUrl,
      `self.__focusflowNativeClient.send({
        msgType: 'wellbeing_event',
        messageId: 'e2e_ev_msg_1',
        browserProfileId: 'default',
        platform: 'chrome',
        payload: {
          event_id: 'e2e_synth_ev_1',
          device_id: 'dev_chrome_e2e',
          domain: 'docs.rs',
          duration_seconds: 120,
          synthetic_test: true
        }
      })`
    );
    console.log('4. Live wellbeing_event reply:', ev1);
    assert.equal(ev1.ok, true);
    assert.equal(ev1.persisted, true);
    assert.equal(ev1.duplicate, false);

    // 5. Duplicate event replay -> duplicate: true
    const evDup = await cdpEval(
      sw1.webSocketDebuggerUrl,
      `self.__focusflowNativeClient.send({
        msgType: 'wellbeing_event',
        messageId: 'e2e_ev_msg_2',
        browserProfileId: 'default',
        platform: 'chrome',
        payload: {
          event_id: 'e2e_synth_ev_1',
          device_id: 'dev_chrome_e2e',
          domain: 'docs.rs',
          duration_seconds: 120,
          synthetic_test: true
        }
      })`
    );
    console.log('5. Duplicate replay reply:', evDup);
    assert.equal(evDup.ok, true);
    assert.equal(evDup.duplicate, true);

    // 6. Negative test: wrong host name rejected by Chrome
    const wrongHostErr = await cdpEval(
      sw1.webSocketDebuggerUrl,
      `(async () => {
        const bad = self.FocusFlowNativeClient.createNativeClient(chrome.runtime, { hostName: 'com.focusflow.nonexistent' });
        try {
          await bad.sendOneShot({ msgType: 'ping', messageId: 'bad_1', platform: 'chrome', payload: {} });
          return null;
        } catch (e) {
          return e.message;
        }
      })()`
    );
    console.log('6. Negative test (wrong host name):', wrongHostErr);
    assert.ok(String(wrongHostErr).toLowerCase().includes('not found'));

    // 7. Disconnect and reconnect inside live SW
    const reconn = await cdpEval(
      sw1.webSocketDebuggerUrl,
      `(async () => {
        self.__focusflowNativeClient.disconnect();
        const r = await self.__focusflowNativeClient.send({
          msgType: 'ping',
          messageId: 'e2e_reconn_1',
          browserProfileId: 'default',
          platform: 'chrome',
          payload: {}
        });
        return r;
      })()`
    );
    console.log('7. Disconnect & reconnect reply:', reconn);
    assert.equal(reconn.ok, true);
    assert.equal(reconn.msg_type, 'pong');

    // 8. Close Chrome & restart to verify recovery
    chrome1.kill('SIGTERM');
    await sleep(1000);

    chrome2 = launchChrome(9230);
    const sw2 = await waitForServiceWorkerTarget(9230, expectedExtId);
    await waitForSwReady(sw2.webSocketDebuggerUrl);
    const restartRes = await cdpEval(
      sw2.webSocketDebuggerUrl,
      `self.__focusflowNativeClient.send({
        msgType: 'ping',
        messageId: 'e2e_restart_1',
        browserProfileId: 'default',
        platform: 'chrome',
        payload: {}
      })`
    );
    console.log('8. Browser restart recovery reply:', restartRes);
    assert.equal(restartRes.ok, true);
    assert.equal(restartRes.msg_type, 'pong');

    // 9. Verify SQLite persisted exactly 1 row for e2e_synth_ev_1 & clean up synthetic row
    const count = execFileSync(
      'sqlite3',
      [dbFile, "SELECT COUNT(*) FROM events WHERE event_id = 'e2e_synth_ev_1';"],
      { encoding: 'utf8' }
    ).trim();
    console.log('9. SQLite persisted row count for e2e_synth_ev_1:', count);
    assert.equal(count, '1');
    execFileSync('sqlite3', [dbFile, "DELETE FROM events WHERE event_id = 'e2e_synth_ev_1';"]);
  } finally {
    if (chrome1) chrome1.kill('SIGKILL');
    if (chrome2) chrome2.kill('SIGKILL');
    const unregOut = JSON.parse(execFileSync('node', [unregisterScript, '--browser', browserMode, '--manifest-dir', manifestDir], { encoding: 'utf8' }));
    console.log('10. Unregistered dev host:', unregOut);
    assert.equal(unregOut.existsAfter, false);
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
