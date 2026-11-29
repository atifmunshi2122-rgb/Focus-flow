#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const browser = getArg('--browser', 'chrome'); // 'chrome' | 'chrome-for-testing' | 'edge'
if (browser !== 'chrome' && browser !== 'chrome-for-testing' && browser !== 'edge') {
  console.error('Invalid --browser (expected chrome, chrome-for-testing, or edge)');
  process.exit(2);
}

const repoRoot = path.resolve(import.meta.dirname, '..', '..');
const defaultExe = path.join(
  repoRoot,
  'desktop-companion/src-tauri/target/release/bundle/macos/FocusFlow Digital Wellbeing.app/Contents/MacOS/focusflow-wellbeing-companion'
);
const hostPath = path.resolve(getArg('--host-path', defaultExe));
if (!fs.existsSync(hostPath)) {
  console.error(`Native host executable not found: ${hostPath}`);
  process.exit(1);
}

const extDir = path.resolve(getArg('--extension-dir', path.join(repoRoot, 'chrome-extension')));
let extId = getArg('--extension-id', '');
if (!extId) {
  // Chrome's deterministic unpacked extension ID: sha256(abs_path)[0..32] mapped 0..f -> a..p
  const digest = crypto.createHash('sha256').update(extDir).digest('hex').slice(0, 32);
  extId = digest
    .split('')
    .map((ch) => String.fromCharCode('a'.charCodeAt(0) + parseInt(ch, 16)))
    .join('');
}

if (!/^[a-p]{32}$/.test(extId)) {
  console.error(`Invalid extension ID format: ${extId}`);
  process.exit(2);
}

const macBrowserDir =
  browser === 'edge'
    ? 'Microsoft Edge'
    : browser === 'chrome-for-testing'
      ? 'Google/Chrome for Testing'
      : 'Google/Chrome';

const defaultManifestDir =
  process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library/Application Support', macBrowserDir, 'NativeMessagingHosts')
    : path.join(os.tmpdir(), `focusflow-nm-${browser}`);

const manifestDir = path.resolve(getArg('--manifest-dir', defaultManifestDir));
fs.mkdirSync(manifestDir, { recursive: true });

const manifestFile = path.join(manifestDir, 'com.focusflow.wellbeing.json');
const manifest = {
  name: 'com.focusflow.wellbeing',
  description: `FocusFlow Digital Wellbeing Native Messaging Host (${browser} dev)`,
  path: hostPath,
  type: 'stdio',
  allowed_origins: [`chrome-extension://${extId}/`],
};

fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

const allowDir = path.join(os.homedir(), '.focusflow-wellbeing');
fs.mkdirSync(allowDir, { recursive: true });
const allowFile = path.join(allowDir, 'dev_allowed_ext_ids.txt');
fs.writeFileSync(allowFile, extId + '\n', 'utf8');

console.log(JSON.stringify({ ok: true, browser, extensionId: extId, manifestFile, allowFile, hostPath }));

