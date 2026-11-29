#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const browser = getArg('--browser', 'chrome');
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
const manifestFile = path.join(manifestDir, 'com.focusflow.wellbeing.json');

let removed = false;
if (fs.existsSync(manifestFile)) {
  fs.unlinkSync(manifestFile);
  removed = !fs.existsSync(manifestFile);
}

const allowFile = path.join(os.homedir(), '.focusflow-wellbeing', 'dev_allowed_ext_ids.txt');
if (fs.existsSync(allowFile)) {
  fs.unlinkSync(allowFile);
}

console.log(JSON.stringify({ ok: true, browser, manifestFile, removed, existsAfter: fs.existsSync(manifestFile) }));

