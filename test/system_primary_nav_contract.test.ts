import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const navPath = path.resolve('src/components/fitness/system/SystemPrimaryNav.tsx');
const hubPath = path.resolve('src/components/fitness/system/HealthSystemHub.tsx');

test('SystemPrimaryNav enforces exact 7-tab horizontal order and ARIA contract', () => {
  const src = fs.readFileSync(navPath, 'utf8');

  const expectedIds = ['home', 'train', 'boss', 'focus', 'store', 'stats', 'profile'];
  const expectedLabels = ['HOME', 'TRAIN', 'BOSS', 'FOCUS', 'STORE', 'STATS', 'PROFILE'];

  let lastIndex = -1;
  for (let i = 0; i < expectedIds.length; i++) {
    const idToken = `id: '${expectedIds[i]}'`;
    const labelToken = `label: '${expectedLabels[i]}'`;
    const idIdx = src.indexOf(idToken);
    assert.ok(idIdx > lastIndex, `Expected ${idToken} in exact order`);
    assert.ok(src.includes(labelToken), `Expected ${labelToken}`);
    lastIndex = idIdx;
  }

  assert.ok(src.includes('role="tablist"'), 'Missing tablist ARIA role');
  assert.ok(src.includes('role="tab"'), 'Missing tab ARIA role');
  assert.ok(src.includes('aria-selected'), 'Missing aria-selected binding');
  assert.ok(src.includes('ArrowLeft') && src.includes('ArrowRight'), 'Missing arrow-key navigation');
  assert.ok(src.includes('Home') && src.includes('End'), 'Missing Home/End keyboard navigation');
});

test('HealthSystemHub preserves all 11 legacy views under 7 primary tabs with truthful local status', () => {
  const src = fs.readFileSync(hubPath, 'utf8');

  // Imports & renders SystemPrimaryNav
  assert.ok(src.includes("import { SystemPrimaryNav"), 'HealthSystemHub must import SystemPrimaryNav');
  assert.ok(src.includes('<SystemPrimaryNav'), 'HealthSystemHub must render SystemPrimaryNav');

  // Old 11-pill wrapping array removed
  assert.ok(!src.includes('const navItems:'), 'Obsolete 11-button navItems array should be removed');

  // All 11 legacy SystemTab sections remain present
  for (const legacyTab of [
    'dashboard',
    'journey',
    'dungeon',
    'hall',
    'training',
    'boss',
    'store',
    'focus',
    'social',
    'analytics',
    'profile',
  ]) {
    assert.ok(src.includes(`activeTab === '${legacyTab}'`), `Missing legacy view: ${legacyTab}`);
  }

  // Contextual sub-navigation for BOSS and STATS
  assert.ok(src.includes("primaryTab === 'boss'"), 'Missing contextual BOSS sub-nav');
  assert.ok(src.includes("primaryTab === 'stats'"), 'Missing contextual STATS sub-nav');

  // HOME quick summary strip per roadmap SYS-004
  assert.ok(src.includes('Focus Summary'), 'Missing HOME Focus Summary card');
  assert.ok(src.includes('Benchmarks'), 'Missing HOME Benchmarks card');
  assert.ok(src.includes('Custom Routines'), 'Missing HOME Custom Routines card');
  assert.ok(src.includes('Boss &amp; Dungeon'), 'Missing HOME Boss & Dungeon card');

  // Focus circular ring & session list
  assert.ok(src.includes("Today&apos;s Focus Sessions"), 'Missing Focus today sessions list');

  // Truthful local-only sync label preserved
  assert.ok(src.includes('Local Only · No Cloud Upload'), 'Missing truthful local-only sync label');
});
