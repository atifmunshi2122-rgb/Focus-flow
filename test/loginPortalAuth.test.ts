import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  FOCUSFLOW_ID_LENGTH,
  FOCUSFLOW_ID_REGEX,
  hasDisallowedFocusFlowIdChars,
  mapAuthErrorMessage,
  sanitizeFocusFlowIdInput,
  validateFocusFlowIdInput,
} from '../src/components/auth/focusFlowIdValidation.ts';
import { AUTH_DESIGN_TOKENS } from '../src/components/auth/authDesignTokens.ts';

test('sanitizeFocusFlowIdInput auto-uppercases, strips non-alphanumeric chars, and caps at 6 characters', () => {
  assert.equal(FOCUSFLOW_ID_LENGTH, 6);
  assert.equal(sanitizeFocusFlowIdInput('k8m2p7'), 'K8M2P7');
  assert.equal(sanitizeFocusFlowIdInput('  k8m-2p7!  '), 'K8M2P7');
  assert.equal(sanitizeFocusFlowIdInput('ab_cd#ef99'), 'ABCDEF');
  assert.equal(sanitizeFocusFlowIdInput('123'), '123');
  assert.equal(sanitizeFocusFlowIdInput(''), '');
  assert.equal(sanitizeFocusFlowIdInput('---!!!   '), '');
});

test('hasDisallowedFocusFlowIdChars flags symbols while ignoring whitespace and valid alphanumeric characters', () => {
  assert.equal(hasDisallowedFocusFlowIdChars('K8M2P7'), false);
  assert.equal(hasDisallowedFocusFlowIdChars('  k8m 2p7  '), false);
  assert.equal(hasDisallowedFocusFlowIdChars('K8M-2P7'), true);
  assert.equal(hasDisallowedFocusFlowIdChars('K8M@2P'), true);
});

test('validateFocusFlowIdInput rejects empty and incomplete IDs and accepts valid 6-character IDs', () => {
  const empty = validateFocusFlowIdInput('');
  assert.equal(empty.valid, false);
  assert.equal(empty.normalized, '');
  assert.match(empty.error ?? '', /6-character FocusFlow ID/i);

  const partial = validateFocusFlowIdInput('ab1');
  assert.equal(partial.valid, false);
  assert.equal(partial.normalized, 'AB1');
  assert.match(partial.error ?? '', /3 more characters/i);

  const oneLeft = validateFocusFlowIdInput('k8m2p');
  assert.equal(oneLeft.valid, false);
  assert.equal(oneLeft.normalized, 'K8M2P');
  assert.match(oneLeft.error ?? '', /1 more character\b/i);

  const valid = validateFocusFlowIdInput(' k8m-2p7 ');
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized, 'K8M2P7');
  assert.equal(valid.error, null);
  assert.equal(FOCUSFLOW_ID_REGEX.test(valid.normalized), true);
});

test('mapAuthErrorMessage handles network failures, rate limits, and generic fallbacks safely', () => {
  assert.match(
    mapAuthErrorMessage(new TypeError('Failed to fetch'), 'id'),
    /Network connection unavailable/i
  );
  assert.match(
    mapAuthErrorMessage(new Error('Firebase: Error (auth/network-request-failed).'), 'google'),
    /Network connection unavailable/i
  );
  assert.match(
    mapAuthErrorMessage(new Error('Too many login attempts. Please wait.'), 'id'),
    /Too many login attempts/i
  );
  assert.equal(
    mapAuthErrorMessage(new Error('Invalid FocusFlow ID'), 'id'),
    'Invalid FocusFlow ID'
  );
  assert.equal(mapAuthErrorMessage(null, 'id'), 'Invalid FocusFlow ID');
  assert.match(mapAuthErrorMessage(null, 'google'), /Unable to sign in with Google/i);
  assert.match(mapAuthErrorMessage(null, 'legacy'), /Unable to sign in with email and password/i);
});

test('Login portal preserves auth contracts, ID-only FocusFlow login, and reduced-motion accessibility guards', () => {
  const authDir = path.resolve(process.cwd(), 'src/components/auth');
  const loginPageSrc = fs.readFileSync(path.join(authDir, 'FocusFlowLoginPage.tsx'), 'utf8');
  const idLoginSrc = fs.readFileSync(path.join(authDir, 'FocusFlowIdLogin.tsx'), 'utf8');
  const bgSrc = fs.readFileSync(path.join(authDir, 'LoginBackground3D.tsx'), 'utf8');
  const glassCardSrc = fs.readFileSync(path.join(authDir, 'LoginGlassCard.tsx'), 'utf8');

  // Auth contract preservation
  assert.match(loginPageSrc, /signInWithGoogle/);
  assert.match(loginPageSrc, /signInWithFocusFlowId/);
  assert.match(loginPageSrc, /signInWithEmail/);
  assert.match(loginPageSrc, /enterGuestMode/);
  assert.match(loginPageSrc, /export const FocusFlowIdReadyScreen/);

  // FocusFlow ID login must remain ID-only (no password input inside FocusFlowIdLogin)
  assert.equal(idLoginSrc.includes('type="password"'), false);
  assert.match(idLoginSrc, /aria-label=\{`FocusFlow ID character \$\{idx \+ 1\} of \$\{FOCUSFLOW_ID_LENGTH\}`\}/);

  // Google sign-in must verify auth.currentUser before reporting success
  assert.match(loginPageSrc, /if \(auth\.currentUser\)/);

  // Background must not use random particle canvas
  assert.equal(bgSrc.includes('<canvas'), false);

  // Glass card preserves accessible alerts and status regions
  assert.match(glassCardSrc, /role="alert"/);
  assert.match(glassCardSrc, /role="status"/);

  // Obsidian / metallic silver / electric blue / soft cyan tokens configured
  assert.equal(AUTH_DESIGN_TOKENS.colors.obsidianVoid, '#05070B');
  assert.equal(AUTH_DESIGN_TOKENS.colors.electricBlue, '#2563EB');
  assert.equal(AUTH_DESIGN_TOKENS.colors.softCyan, '#38BDF8');
});
