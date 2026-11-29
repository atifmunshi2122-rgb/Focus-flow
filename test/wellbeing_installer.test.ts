import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const nativeClient = require('../chrome-extension/nativeClient.js');

test('Phase 7 Installer: macOS dev host register/unregister preserves unrelated hosts and cleans up completely', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-inst-test-'));
  const unrelatedHost = path.join(tmpDir, 'com.unrelated.other.json');
  fs.writeFileSync(unrelatedHost, '{"name":"com.unrelated.other"}\n', 'utf8');

  const dummyExe = process.execPath; // guaranteed existing executable for isolated test
  try {
    const regOut = JSON.parse(
      execFileSync(
        'node',
        [
          'desktop-companion/scripts/register-dev-host.mjs',
          '--browser',
          'edge',
          '--extension-id',
          'abcdefghijklmnopabcdefghijklmnop',
          '--host-path',
          dummyExe,
          '--manifest-dir',
          tmpDir,
        ],
        { encoding: 'utf8' }
      )
    );
    assert.equal(regOut.ok, true);
    assert.equal(regOut.browser, 'edge');
    const manifestPath = path.join(tmpDir, 'com.focusflow.wellbeing.json');
    assert.equal(fs.existsSync(manifestPath), true);
    const written = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.deepEqual(written.allowed_origins, ['chrome-extension://abcdefghijklmnopabcdefghijklmnop/']);
    assert.equal(written.path, dummyExe);

    // Unregister removes ONLY com.focusflow.wellbeing.json and preserves unrelatedHost
    const unregOut = JSON.parse(
      execFileSync(
        'node',
        ['desktop-companion/scripts/unregister-dev-host.mjs', '--browser', 'edge', '--manifest-dir', tmpDir],
        { encoding: 'utf8' }
      )
    );
    assert.equal(unregOut.removed, true);
    assert.equal(unregOut.existsAfter, false);
    assert.equal(fs.existsSync(unrelatedHost), true);

    // Repeated unregister is idempotent
    const repeatOut = JSON.parse(
      execFileSync(
        'node',
        ['desktop-companion/scripts/unregister-dev-host.mjs', '--browser', 'edge', '--manifest-dir', tmpDir],
        { encoding: 'utf8' }
      )
    );
    assert.equal(repeatOut.ok, true);
    assert.equal(repeatOut.existsAfter, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 7 Windows Installer: PowerShell scripts target user-level HKCU Chrome & Edge keys independently', () => {
  const regPs1 = fs.readFileSync(path.resolve('desktop-companion/scripts/register-windows-host.ps1'), 'utf8');
  const unregPs1 = fs.readFileSync(path.resolve('desktop-companion/scripts/unregister-windows-host.ps1'), 'utf8');

  assert.ok(regPs1.includes('HKCU:\\Software\\Google\\Chrome\\NativeMessagingHosts\\$HostName'));
  assert.ok(regPs1.includes('HKCU:\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\$HostName'));
  assert.equal(regPs1.includes('HKLM:'), false);
  assert.ok(regPs1.includes('$HostName.$Browser.json'));

  assert.ok(unregPs1.includes('HKCU:\\Software\\Google\\Chrome\\NativeMessagingHosts\\$HostName'));
  assert.ok(unregPs1.includes('HKCU:\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\$HostName'));
  assert.equal(unregPs1.includes('companion.db'), false);
});

test('Phase 7 Edge Ownership: Edge native requests obey identical ff-wb-2.0 and forbidden-key isolation as Chrome', () => {
  const edgeOk = nativeClient.buildNativeRequest({
    msgType: 'wellbeing_event',
    messageId: 'edge_ev_1',
    browserProfileId: 'edge_default',
    platform: 'edge',
    payload: { event_id: 'ev_1', domain: 'learn.microsoft.com', duration_seconds: 90 },
  });
  assert.equal(edgeOk.ok, true);
  assert.equal(edgeOk.envelope.platform, 'edge');

  const edgeUidSpoof = nativeClient.buildNativeRequest({
    msgType: 'wellbeing_event',
    messageId: 'edge_ev_2',
    browserProfileId: 'edge_default',
    platform: 'edge',
    payload: { uid: 'attacker_uid', domain: 'learn.microsoft.com' },
  });
  assert.equal(edgeUidSpoof.ok, false);
  assert.equal(edgeUidSpoof.error, 'FORBIDDEN_PAYLOAD_FIELD');
});

test('Phase 8 Cross-Browser Auth: Chrome & Edge host manifests isolate distinct extension IDs and reject wildcards', () => {
  const chromeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-cb-chrome-'));
  const edgeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-cb-edge-'));
  const chromeId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const edgeId = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

  try {
    execFileSync(
      'node',
      ['desktop-companion/scripts/register-dev-host.mjs', '--browser', 'chrome', '--extension-id', chromeId, '--host-path', process.execPath, '--manifest-dir', chromeDir],
      { encoding: 'utf8' }
    );
    execFileSync(
      'node',
      ['desktop-companion/scripts/register-dev-host.mjs', '--browser', 'edge', '--extension-id', edgeId, '--host-path', process.execPath, '--manifest-dir', edgeDir],
      { encoding: 'utf8' }
    );

    const chromeManifest = JSON.parse(fs.readFileSync(path.join(chromeDir, 'com.focusflow.wellbeing.json'), 'utf8'));
    const edgeManifest = JSON.parse(fs.readFileSync(path.join(edgeDir, 'com.focusflow.wellbeing.json'), 'utf8'));
    assert.deepEqual(chromeManifest.allowed_origins, [`chrome-extension://${chromeId}/`]);
    assert.deepEqual(edgeManifest.allowed_origins, [`chrome-extension://${edgeId}/`]);
    assert.equal(chromeManifest.allowed_origins.includes(`chrome-extension://${edgeId}/`), false);
    assert.equal(edgeManifest.allowed_origins.includes(`chrome-extension://${chromeId}/`), false);

    // Wildcard extension ID rejected
    assert.throws(() => {
      execFileSync(
        'node',
        ['desktop-companion/scripts/register-dev-host.mjs', '--browser', 'chrome', '--extension-id', '*', '--host-path', process.execPath, '--manifest-dir', chromeDir],
        { stdio: 'pipe' }
      );
    });
  } finally {
    fs.rmSync(chromeDir, { recursive: true, force: true });
    fs.rmSync(edgeDir, { recursive: true, force: true });
  }
});

test('Phase 9 Windows Validation Kit: all kit files exist, use isolated .phase9test. keys, and schema parses', () => {
  const kitDir = path.resolve('desktop-companion/windows-validation');
  const expectedFiles = [
    'README.md',
    'preflight.ps1',
    'validate-toolchain.ps1',
    'validate-host-protocol.ps1',
    'validate-host-registration.ps1',
    'validate-host-cleanup.ps1',
    'run-all.ps1',
    'report-schema.json',
    'expected-results.md',
  ];
  for (const f of expectedFiles) {
    assert.equal(fs.existsSync(path.join(kitDir, f)), true, `Missing kit file: ${f}`);
  }

  const schema = JSON.parse(fs.readFileSync(path.join(kitDir, 'report-schema.json'), 'utf8'));
  assert.ok(Array.isArray(schema.required) && schema.required.includes('overallPassed'));

  const regPs1 = fs.readFileSync(path.join(kitDir, 'validate-host-registration.ps1'), 'utf8');
  const cleanPs1 = fs.readFileSync(path.join(kitDir, 'validate-host-cleanup.ps1'), 'utf8');
  assert.ok(regPs1.includes('com.focusflow.wellbeing.phase9test.chrome'));
  assert.ok(regPs1.includes('com.focusflow.wellbeing.phase9test.edge'));
  assert.equal(regPs1.includes('HKLM:'), false);
  assert.ok(cleanPs1.includes('com.focusflow.wellbeing.phase9test.chrome'));
  assert.ok(cleanPs1.includes('com.focusflow.wellbeing.phase9test.edge'));
});

