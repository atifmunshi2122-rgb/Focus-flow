import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  AI_FEATURES_ENABLED,
  AI_SETTINGS_ITEM_IDS,
  AI_TAB_IDS,
  isAiFeatureEnabled,
  isAiTabId,
} from '../src/config/aiFeatureFlag.ts';
import {
  connectLocalAi,
  sendLocalAiRequest,
  testLocalAiConnection,
} from '../src/features/intelligence/localAiCompanionClient.ts';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');

test('1. Central AI_FEATURES_ENABLED flag defaults to false and cleanly toggles', () => {
  assert.equal(AI_FEATURES_ENABLED, false);
  assert.equal(isAiFeatureEnabled(), false);
  assert.equal(isAiFeatureEnabled(true), true);
  assert.equal(isAiTabId('ai_command'), true);
  assert.equal(isAiTabId('son_gemini'), true);
  assert.equal(isAiTabId('dashboard'), false);
  assert.equal(isAiTabId('finance'), false);
  assert.ok(AI_TAB_IDS.has('ai_command'));
  assert.ok(AI_SETTINGS_ITEM_IDS.has('son_gemini_control'));
});

test('2. Local AI Companion client performs zero network calls when locked', async () => {
  let fetchCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error('fetch must not be called while AI is locked');
  }) as typeof fetch;

  try {
    const testRes = await testLocalAiConnection();
    assert.equal(testRes.error, 'ai_features_disabled');
    assert.equal(testRes.label, 'AI TEMPORARILY LOCKED');

    const connRes = await connectLocalAi('123456');
    assert.equal(connRes.error, 'ai_features_disabled');

    await assert.rejects(
      () =>
        sendLocalAiRequest({
          protocol: 'chat',
          model: 'auto',
          messages: [{ role: 'user', content: 'Hi' }],
        }),
      /ai_features_disabled/
    );

    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('3. Navigation, Settings, and direct routes are gated by AI_FEATURES_ENABLED without deleting AI code', () => {
  const appSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes("import { AI_FEATURES_ENABLED } from './config/aiFeatureFlag.ts'"));
  assert.ok(appSrc.includes('<AiTemporarilyLockedScreen />'));
  assert.ok(appSrc.includes('AI_FEATURES_ENABLED ? <AiCommandCenter /> : <AiTemporarilyLockedScreen />'));
  assert.ok(appSrc.includes('AI_FEATURES_ENABLED ? <SonGeminiDashboard /> : <AiTemporarilyLockedScreen />'));

  const sidebarSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/components/layout/Sidebar.tsx'), 'utf8');
  assert.ok(sidebarSrc.includes("import { AI_FEATURES_ENABLED } from '../../config/aiFeatureFlag.ts'"));
  assert.ok(sidebarSrc.includes('AI_FEATURES_ENABLED'));

  const settingsSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/components/settings/SettingsView.tsx'), 'utf8');
  assert.ok(settingsSrc.includes('{AI_FEATURES_ENABLED && <SonGeminiControlCenter />}'));

  const lockSrc = fs.readFileSync(
    path.join(WORKTREE_ROOT, 'src/components/intelligence/AiTemporarilyLockedScreen.tsx'),
    'utf8'
  );
  assert.ok(lockSrc.includes('AI Temporarily Locked'));
  assert.ok(
    lockSrc.includes(
      'AI features are temporarily unavailable. Your existing AI configuration and integrations have been preserved. We will enable them again when development resumes.'
    )
  );

  // Confirm existing AI implementation files remain preserved intact
  for (const preserved of [
    'src/components/intelligence/AiCommandCenter.tsx',
    'src/features/intelligence/intelligenceContextBuilder.ts',
    'src/features/intelligence/intelligenceStore.ts',
    'src/features/intelligence/localAiCompanionClient.ts',
    'src/features/son-gemini/components/SonGeminiDashboard.tsx',
    'src/features/son-gemini/components/SonGeminiControlCenter.tsx',
    'server/focusflowIntelligenceService.ts',
    'server/routes/intelligence.routes.ts',
    'desktop-companion/scripts/local-ai-bridge.mjs',
  ]) {
    assert.equal(fs.existsSync(path.join(WORKTREE_ROOT, preserved)), true, preserved);
  }
});
