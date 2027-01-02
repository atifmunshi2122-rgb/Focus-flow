import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import crypto from 'node:crypto';
import express from 'express';
import {
  applyFailedAttempt,
  createMemoryLockoutStore,
  evaluateLockoutStatus,
  FocusFlowIdLockoutService,
  INITIAL_ALLOWED_ATTEMPTS,
  LOCKOUT_LADDER_MS,
} from '../server/services/focusFlowIdLockoutService.ts';
import { accountPrivacyRouter } from '../server/routes/accountPrivacy.routes.ts';
import {
  EmailNotificationService,
  renderEmailTemplate,
} from '../server/services/emailNotificationService.ts';
import {
  createDefaultSmartNotificationPreferences,
  EVENT_CHANNEL_POLICY,
  evaluateNotificationDelivery,
  normalizeSmartNotificationPreferences,
} from '../src/lib/notificationPreferences.ts';
import { generateDigestSummary } from '../src/lib/notificationIntelligence.ts';
import {
  assertModuleAllowedForPersonalSheetSync,
  computeRowThreeWayMerge,
} from '../src/lib/sheetHub/threeWayMerge.ts';
import {
  normalizeAccessibilityPrefs,
} from '../src/lib/accessibilityPreferences.ts';
import {
  DASHBOARD_DEFAULT_ORDER,
  resolveDashboardLayoutForViewport,
  setDashboardLayoutForViewport,
} from '../src/lib/dashboardIntelligence.ts';
import { resolveViewportTier } from '../src/hooks/useViewportTier.ts';
import { RELEASE_NOTES } from '../src/config/releaseNotes.ts';
import { permanentlyDeleteAccount, DELETED_USER_LABEL } from '../server/services/accountDeletionService.ts';
import { isSyntheticOrGuestUid } from '../server/services/focusFlowIdService.ts';
import { SecurityPrivacyService } from '../server/services/securityPrivacyService.ts';

test('Decision 2: FocusFlow ID progressive lockout enforces exact ladder (4 fails -> 2m, then 1 -> 5m -> 15m -> 30m -> 1h) and resets on success', async () => {
  const store = createMemoryLockoutStore();
  let nowMs = 1_700_000_000_000;
  const svc = new FocusFlowIdLockoutService(store, () => nowMs);
  const keys = ['ffid:lock:ip:1.2.3.4', 'ffid:lock:id:hashabc'];

  assert.equal(INITIAL_ALLOWED_ATTEMPTS, 4);
  assert.deepEqual([...LOCKOUT_LADDER_MS], [120_000, 300_000, 900_000, 1_800_000, 3_600_000]);

  // First 3 failures do not lock
  for (let i = 1; i <= 3; i++) {
    const r = await svc.recordFailure(keys);
    assert.equal(r.locked, false);
    assert.equal(r.remainingAttemptsBeforeLock, 4 - i);
  }
  // 4th failure locks for 2 minutes
  let fail = await svc.recordFailure(keys);
  assert.equal(fail.locked, true);
  assert.equal(fail.retryAfterSeconds, 120);
  assert.equal(fail.escalationStage, 1);

  // Advance past 2m lock -> 1 wrong attempt locks for 5 minutes
  nowMs += 121_000;
  assert.equal((await svc.checkKeys(keys)).locked, false);
  fail = await svc.recordFailure(keys);
  assert.equal(fail.locked, true);
  assert.equal(fail.retryAfterSeconds, 300);
  assert.equal(fail.escalationStage, 2);

  // Advance past 5m -> 1 wrong attempt locks for 15 minutes
  nowMs += 301_000;
  fail = await svc.recordFailure(keys);
  assert.equal(fail.locked, true);
  assert.equal(fail.retryAfterSeconds, 900);

  // Advance past 15m -> 1 wrong attempt locks for 30 minutes
  nowMs += 901_000;
  fail = await svc.recordFailure(keys);
  assert.equal(fail.locked, true);
  assert.equal(fail.retryAfterSeconds, 1800);

  // Advance past 30m -> 1 wrong attempt locks for 1 hour (cap)
  nowMs += 1_801_000;
  fail = await svc.recordFailure(keys);
  assert.equal(fail.locked, true);
  assert.equal(fail.retryAfterSeconds, 3600);

  // Subsequent lock stays capped at 1 hour
  nowMs += 3_601_000;
  fail = await svc.recordFailure(keys);
  assert.equal(fail.locked, true);
  assert.equal(fail.retryAfterSeconds, 3600);

  // Successful login resets counter & escalation
  await svc.resetOnSuccess(keys);
  const afterReset = await svc.checkKeys(keys);
  assert.equal(afterReset.locked, false);
  assert.equal(afterReset.escalationStage, 0);
  assert.equal(afterReset.failedAttempts, 0);

  // gst_ prefix treated as synthetic/guest UID
  assert.equal(isSyntheticOrGuestUid('gst_abc123'), true);
});

test('Decision 2: Concurrent parallel attempts are serialized atomically without bypassing lockout', async () => {
  const store = createMemoryLockoutStore();
  const svc = new FocusFlowIdLockoutService(store, () => 2_000_000_000_000);
  const results = await Promise.all(
    Array.from({ length: 8 }, () => svc.recordFailure(['ffid:lock:concurrent']))
  );
  const lockedCount = results.filter((r) => r.locked).length;
  assert.ok(lockedCount >= 5, `Expected lock to engage on 4th failure and hold; got ${lockedCount}`);
  const status = evaluateLockoutStatus(await store.get(results[0].locked ? 'ignored' : 'ignored'), 2_000_000_000_000);
  assert.equal(status.locked, false);
  // Pure applyFailedAttempt keeps existing lock intact
  const existing = {
    keyHash: 'k',
    failedAttempts: 4,
    escalationStage: 1,
    lockedUntilMs: 2_000_000_120_000,
    lastFailureAtMs: 2_000_000_000_000,
    updatedAt: '',
  };
  const stayed = applyFailedAttempt('k', existing, 2_000_000_010_000);
  assert.equal(stayed.next.lockedUntilMs, existing.lockedUntilMs);
  assert.equal(stayed.result.justLocked, false);
});

test('Decision 1: Permanent account deletion purges personal data, preserves shared records with "Deleted User", and sends mandatory confirmation email', async () => {
  const store = new Map<string, Record<string, any>>();
  const makeRef = (fullPath: string): any => ({
    id: fullPath.split('/').pop(),
    path: fullPath,
    async get() {
      const d = store.get(fullPath);
      return { exists: Boolean(d), id: fullPath.split('/').pop(), data: () => d, ref: makeRef(fullPath) };
    },
    async set(data: Record<string, unknown>, opts?: { merge?: boolean }) {
      const prev = opts?.merge ? store.get(fullPath) || {} : {};
      store.set(fullPath, { ...prev, ...data });
    },
    async delete() {
      store.delete(fullPath);
    },
    collection(sub: string) {
      return makeCol(`${fullPath}/${sub}`);
    },
  });
  const makeCol = (prefix: string): any => ({
    doc: (id: string) => makeRef(`${prefix}/${id}`),
    where: (field: string, op: string, val: unknown) => ({
      async get() {
        const docs: any[] = [];
        for (const [k, v] of store.entries()) {
          if (!k.startsWith(`${prefix}/`)) continue;
          const rest = k.slice(prefix.length + 1);
          if (rest.includes('/')) continue;
          if (op === '==' && v[field] === val) docs.push({ id: rest, data: () => v, ref: makeRef(k) });
          if (op === 'array-contains' && Array.isArray(v[field]) && v[field].includes(val)) {
            docs.push({ id: rest, data: () => v, ref: makeRef(k) });
          }
        }
        return { docs };
      },
    }),
    async get() {
      const docs: any[] = [];
      for (const [k, v] of store.entries()) {
        if (!k.startsWith(`${prefix}/`)) continue;
        const rest = k.slice(prefix.length + 1);
        if (rest.includes('/')) continue;
        docs.push({ id: rest, data: () => v, ref: makeRef(k) });
      }
      return { docs };
    },
  });

  const fakeDb: any = {
    collection: (name: string) => makeCol(name),
    async recursiveDelete(ref: { path: string }) {
      for (const key of [...store.keys()]) {
        if (key === ref.path || key.startsWith(`${ref.path}/`)) store.delete(key);
      }
    },
  };

  // Seed user + private data + shared vault + shared squad
  store.set('users/u1', { email: 'alice@example.com', name: 'Alice', focusFlowId: 'ABC234' });
  store.set('users/u1/privateSettings/achievementPassport', { tokenHash: 'tok123' });
  store.set('publicAchievementPassports/tok123', { ownerUid: 'u1' });
  store.set('focusFlowIdIndex/ABC234', { uid: 'u1', status: 'active' });
  store.set('leaderboard_profiles/u1', { displayName: 'Alice' });
  store.set('sharedVaults/v1', { createdBy: 'u1', memberUids: ['u1', 'u2'], targetRatio: { u1: 50, u2: 50 } });
  store.set('sharedVaults/v1/members/u1', { uid: 'u1', name: 'Alice', email: 'alice@example.com', avatarUrl: 'https://a' });
  store.set('sharedVaults/v1/contributions/c1', { contributedByUid: 'u1', contributorName: 'Alice', amountPaise: 50000 });
  store.set('study_squads/sq1', { ownerUid: 'u1', memberUids: ['u1', 'u2'] });
  store.set('study_squads/sq1/messages/m1', { senderId: 'u1', senderName: 'Alice', senderAvatar: 'https://a', text: 'Keep studying!' });

  let emailSentMandatory = false;
  let deletedAuthUid = '';
  let deletedStoragePrefix = '';

  const res = await permanentlyDeleteAccount('u1', 'DELETE PERMANENTLY', {
    db: fakeDb,
    lookupUser: async () => ({ uid: 'u1', disabled: false, email: 'alice@example.com', emailVerified: true }),
    deleteAuthUser: async (uid) => {
      deletedAuthUid = uid;
      return { deleted: true, alreadyMissing: false };
    },
    revokeTokens: async () => ({ revokedAtSec: 123 }),
    deleteStoragePrefix: async (prefix) => {
      deletedStoragePrefix = prefix;
    },
    sendConfirmationEmail: async (input) => {
      emailSentMandatory = Boolean(input.mandatory && input.templateKey === 'account_deletion_confirmation');
      return { id: 'e1', status: 'sent', provider: 'resend', deduped: false };
    },
  });

  assert.equal(res.deleted, true);
  assert.equal(deletedAuthUid, 'u1');
  assert.equal(deletedStoragePrefix, 'users/u1/');
  assert.equal(emailSentMandatory, true);

  // Personal docs removed
  assert.equal(store.has('users/u1'), false);
  assert.equal(store.has('focusFlowIdIndex/ABC234'), false);
  assert.equal(store.has('publicAchievementPassports/tok123'), false);
  assert.equal(store.has('leaderboard_profiles/u1'), false);

  // Shared records PRESERVED and ANONYMIZED to "Deleted User"
  assert.equal(store.has('sharedVaults/v1'), true);
  assert.deepEqual(store.get('sharedVaults/v1')!.memberUids, ['u2']);
  assert.equal(store.get('sharedVaults/v1')!.createdBy, 'u2');
  assert.deepEqual(store.get('sharedVaults/v1')!.targetRatio, { u2: 100 });
  assert.equal(store.get('sharedVaults/v1/members/u1')!.name, DELETED_USER_LABEL);
  assert.equal(store.get('sharedVaults/v1/members/u1')!.email, '');
  assert.equal(store.get('sharedVaults/v1/contributions/c1')!.contributorName, DELETED_USER_LABEL);
  assert.equal(store.get('study_squads/sq1')!.ownerUid, 'u2');
  assert.equal(store.get('study_squads/sq1/messages/m1')!.senderName, DELETED_USER_LABEL);
  assert.equal(store.get('study_squads/sq1/messages/m1')!.text, 'Keep studying!');
});

test('Decisions 3–6: Independent channels, critical security bypass, policy mapping, and email deduplication', async () => {
  const prefs = normalizeSmartNotificationPreferences({
    ...createDefaultSmartNotificationPreferences(),
    masterPushEnabled: false,
    masterEmailEnabled: false,
    inAppEnabled: false,
    emailCategories: { ...createDefaultSmartNotificationPreferences().emailCategories, security: false as unknown as true },
  });
  // Security email stays locked ON
  assert.equal(prefs.emailCategories.security, true);

  // Ordinary XP gain & mission reward claimed NEVER send email
  assert.equal(EVENT_CHANNEL_POLICY.rpg_xp_earned.email, false);
  assert.equal(EVENT_CHANNEL_POLICY.mission_reward_claimed.email, false);
  assert.equal(EVENT_CHANNEL_POLICY.study_chapter_completed.email, false);
  assert.equal(EVENT_CHANNEL_POLICY.study_syllabus_100.email, true);
  assert.equal(EVENT_CHANNEL_POLICY.streak_milestone_100.email, true);
  assert.equal(EVENT_CHANNEL_POLICY.fitness_passport_legendary.email, true);

  // Critical security alert bypasses disabled prefs & quiet hours
  const critDecision = evaluateNotificationDelivery(prefs, 'social', new Date(), {
    priority: 'critical',
    mandatory: true,
  });
  assert.equal(critDecision.allowInApp, true);
  assert.equal(critDecision.allowPush, true);
  assert.equal(critDecision.allowEmail, true);

  // Email delivery service: dedupe + unverified skip + honest unconfigured status
  let transportCalls = 0;
  const emailSvc = new EmailNotificationService(
    () => null,
    () => ({
      provider: 'resend',
      from: 'no-reply@focusflow.app',
      transport: {
        async send() {
          transportCalls += 1;
          return { messageId: 'msg_1' };
        },
      },
    })
  );

  const unverified = await emailSvc.sendEmail({
    ownerUid: 'u_mail',
    toEmail: 'u@example.com',
    emailVerified: false,
    templateKey: 'xp_milestone',
    context: { title: 'XP Milestone', message: 'Reached 1000 XP' },
    idempotencyKey: 'xp:1000',
  });
  assert.equal(unverified.status, 'skipped_unverified');
  assert.equal(transportCalls, 0);

  const first = await emailSvc.sendEmail({
    ownerUid: 'u_mail',
    toEmail: 'u@example.com',
    emailVerified: true,
    templateKey: 'syllabus_milestone',
    context: { title: '100% Syllabus Completed', message: 'Amazing work!', highlightValue: '100%' },
    idempotencyKey: 'syl:100',
  });
  assert.equal(first.status, 'sent');
  assert.equal(first.deduped, false);
  const dup = await emailSvc.sendEmail({
    ownerUid: 'u_mail',
    toEmail: 'u@example.com',
    emailVerified: true,
    templateKey: 'syllabus_milestone',
    context: { title: '100% Syllabus Completed', message: 'Amazing work!' },
    idempotencyKey: 'syl:100',
  });
  assert.equal(dup.deduped, true);
  assert.equal(transportCalls, 1);

  const rendered = renderEmailTemplate('syllabus_milestone', {
    title: '100% Syllabus',
    message: '<script>alert(1)</script>',
    highlightValue: '100%',
  });
  assert.ok(rendered.subject.includes('[Congratulations]'));
  assert.ok(!rendered.htmlBody.includes('<script>'));

  // Digest includes extras when enabled
  const digestPrefs = createDefaultSmartNotificationPreferences();
  digestPrefs.digest.dailySummary = true;
  digestPrefs.digest.studyRevisionSummary = true;
  digestPrefs.digest.rpgAchievementsSummary = true;
  const now = new Date();
  const digest = generateDigestSummary({
    kind: 'daily',
    prefs: digestPrefs,
    now,
    notifications: [
      {
        id: 'n1',
        ownerUid: 'u1',
        category: 'study',
        eventType: 'study_syllabus_50',
        priority: 'normal',
        lifecycleState: 'queued',
        title: '50% Syllabus',
        body: 'Halfway!',
        severity: 'success',
        read: false,
        targetTab: 'study',
        idempotencyKey: 'k1',
        deliveryStatus: 'in_app_only',
        createdAt: now.toISOString(),
      },
      {
        id: 'n2',
        ownerUid: 'u1',
        category: 'rpg',
        eventType: 'rpg_badge_unlocked',
        priority: 'normal',
        lifecycleState: 'queued',
        title: 'Badge',
        body: 'New badge',
        severity: 'success',
        read: false,
        targetTab: 'gamification',
        idempotencyKey: 'k2',
        deliveryStatus: 'in_app_only',
        createdAt: now.toISOString(),
      },
    ],
  });
  assert.equal(digest.eligible, true);
  assert.ok(digest.body.includes('study/revision'));
  assert.ok(digest.body.includes('RPG milestones'));
});

test('Decision 15: SecurityPrivacyService supports privacy update, block/unblock, sessions, and immutable event log', async () => {
  const svc = new SecurityPrivacyService(() => null);
  const uid = 'uid_sec_test';
  const p = await svc.updatePrivacySettings(uid, { profileVisibility: 'private', allowDmsFrom: 'friends' });
  assert.equal(p.profileVisibility, 'private');
  assert.equal(p.allowDmsFrom, 'friends');

  await svc.blockUser(uid, 'uid_bad', 'spam');
  assert.equal(await svc.isBlockedBetween(uid, 'uid_bad'), true);
  await svc.unblockUser(uid, 'uid_bad');
  assert.equal(await svc.isBlockedBetween(uid, 'uid_bad'), false);

  const ses = await svc.registerOrTouchSession({
    userId: uid,
    deviceLabel: 'MacBook Pro',
    platform: 'macOS',
    authMethod: 'google',
    ip: '192.168.1.44',
  });
  assert.equal(ses.ipPrefix, '192.168.1.*');
  const events = await svc.listSecurityEvents(uid, 10);
  assert.ok(events.length >= 3);
});

test('Decision 17: Three-way Google Sheets merge detects value conflicts (₹500 vs ₹600), deletion conflicts, and blocks private shared modules', () => {
  // Concurrent modification conflict
  const valConflict = computeRowThreeWayMerge({
    rowId: 'exp_1',
    fields: ['amount', 'note'],
    base: { amount: 500, note: 'Lunch' },
    local: { amount: 500, note: 'Lunch Updated' },
    remote: { amount: 600, note: 'Lunch' },
  });
  // local changed note only, remote changed amount only -> conflict-free auto-merge!
  assert.equal(valConflict.hasConflict, false);
  assert.deepEqual(valConflict.autoApplyToApp, { amount: 600 });
  assert.deepEqual(valConflict.autoPushToSheet, { note: 'Lunch Updated' });

  const trueConflict = computeRowThreeWayMerge({
    rowId: 'exp_2',
    fields: ['amount'],
    base: { amount: 400 },
    local: { amount: 500 },
    remote: { amount: 600 },
  });
  assert.equal(trueConflict.hasConflict, true);
  assert.equal(trueConflict.conflicts[0].localValue, 500);
  assert.equal(trueConflict.conflicts[0].remoteValue, 600);
  assert.deepEqual(trueConflict.autoApplyToApp, {});
  assert.deepEqual(trueConflict.autoPushToSheet, {});

  // Missing row in Sheet -> explicit deletion conflict (never silent delete)
  const delConflict = computeRowThreeWayMerge({
    rowId: 'exp_3',
    fields: ['amount'],
    base: { amount: 500 },
    local: { amount: 500 },
    remote: null,
  });
  assert.equal(delConflict.hasConflict, true);
  assert.equal(delConflict.isDeletionConflict, true);
  assert.equal(delConflict.conflicts[0].reason, 'missing_in_sheet');

  // Shared multi-user modules explicitly blocked from personal Sheets
  assert.throws(() => assertModuleAllowedForPersonalSheetSync('shared_vaults'));
  assert.throws(() => assertModuleAllowedForPersonalSheetSync('study_squads'));
});

test('Decisions 13, 14 & 19: Release notes match package.json, Accessibility clamps properly, and device layouts stay strictly isolated', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version: string };
  assert.equal(RELEASE_NOTES[0].version, pkg.version);

  const a11y = normalizeAccessibilityPrefs({
    fontScale: 99,
    lineHeightScale: 0.1,
    dyslexiaFont: true,
    colorBlindMode: 'deuteranopia',
    oneHandedMode: 'right',
    hapticsEnabled: false,
  });
  assert.equal(a11y.fontScale, 1.35);
  assert.equal(a11y.lineHeightScale, 1.0);
  assert.equal(a11y.colorBlindMode, 'deuteranopia');
  assert.equal(a11y.oneHandedMode, 'right');
  assert.equal(a11y.hapticsEnabled, false);

  // Viewport tiers
  assert.equal(resolveViewportTier(390), 'mobile');
  assert.equal(resolveViewportTier(800), 'tablet');
  assert.equal(resolveViewportTier(1280), 'desktop');

  // Desktop edit MUST NOT overwrite Mobile or Tablet
  let map = setDashboardLayoutForViewport({
    tier: 'mobile',
    nextLayout: {
      preset: 'minimal',
      widgetOrder: [...DASHBOARD_DEFAULT_ORDER],
      hiddenWidgets: ['gamification'],
      widgetSizes: { hero: 'compact' },
    },
  });
  map = setDashboardLayoutForViewport({
    tier: 'desktop',
    currentMap: map,
    nextLayout: {
      preset: 'finance_pulse',
      widgetOrder: [...DASHBOARD_DEFAULT_ORDER],
      hiddenWidgets: [],
      widgetSizes: { finance_kpis: 'wide' },
    },
  });
  const mob = resolveDashboardLayoutForViewport({ tier: 'mobile', layoutsByViewport: map });
  const desk = resolveDashboardLayoutForViewport({ tier: 'desktop', layoutsByViewport: map });
  assert.equal(mob.preset, 'minimal');
  assert.deepEqual(mob.hiddenWidgets, ['gamification']);
  assert.equal(desk.preset, 'finance_pulse');
  assert.deepEqual(desk.hiddenWidgets, []);
});

function createInMemoryFirestore(store: Map<string, Record<string, any>>) {
  const makeRef = (fullPath: string): any => ({
    id: fullPath.split('/').pop(),
    path: fullPath,
    async get() {
      const d = store.get(fullPath);
      return { exists: Boolean(d), id: fullPath.split('/').pop(), data: () => d, ref: makeRef(fullPath) };
    },
    async set(data: Record<string, unknown>, opts?: { merge?: boolean }) {
      const prev = opts?.merge ? store.get(fullPath) || {} : {};
      store.set(fullPath, { ...prev, ...data });
    },
    async delete() {
      store.delete(fullPath);
    },
    collection(sub: string) {
      return makeCol(`${fullPath}/${sub}`);
    },
  });
  const makeCol = (prefix: string): any => ({
    doc: (id: string) => makeRef(`${prefix}/${id}`),
    where: (field: string, op: string, val: unknown) => ({
      async get() {
        const docs: any[] = [];
        for (const [k, v] of store.entries()) {
          if (!k.startsWith(`${prefix}/`)) continue;
          const rest = k.slice(prefix.length + 1);
          if (rest.includes('/')) continue;
          if (op === '==' && v[field] === val) docs.push({ id: rest, data: () => v, ref: makeRef(k) });
          if (op === 'array-contains' && Array.isArray(v[field]) && v[field].includes(val)) {
            docs.push({ id: rest, data: () => v, ref: makeRef(k) });
          }
        }
        return { docs };
      },
    }),
    async get() {
      const docs: any[] = [];
      for (const [k, v] of store.entries()) {
        if (!k.startsWith(`${prefix}/`)) continue;
        const rest = k.slice(prefix.length + 1);
        if (rest.includes('/')) continue;
        docs.push({ id: rest, data: () => v, ref: makeRef(k) });
      }
      return { docs };
    },
  });

  return {
    collection: (name: string) => makeCol(name),
    async recursiveDelete(ref: { path: string }) {
      for (const key of [...store.keys()]) {
        if (key === ref.path || key.startsWith(`${ref.path}/`)) store.delete(key);
      }
    },
  };
}

test('Critical A: POST /account/delete-permanently rejects missing or stale auth.authTime even with forged reauthenticatedAt', async () => {
  const buildApp = (authTime?: number) => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).auth = {
        userId: 'u_reauth_test',
        uid: 'u_reauth_test',
        isGuest: false,
        authMode: 'firebase',
        email: 'reauth@example.com',
        authTime,
      };
      next();
    });
    app.use('/api', accountPrivacyRouter);
    return app;
  };

  // Missing authTime -> 401 REAUTH_REQUIRED
  const appMissing = buildApp(undefined);
  const srv1 = appMissing.listen(0);
  try {
    const addr = srv1.address() as { port: number };
    const r = await fetch(`http://127.0.0.1:${addr.port}/api/account/delete-permanently`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        confirmationPhrase: 'DELETE PERMANENTLY',
        reauthenticatedAt: Date.now(), // forged client timestamp must be ignored
      }),
    });
    assert.equal(r.status, 401);
    const body = (await r.json()) as { code?: string };
    assert.equal(body.code, 'REAUTH_REQUIRED');
  } finally {
    srv1.close();
  }

  // Stale authTime (> 300s ago) -> 401 REAUTH_REQUIRED
  const staleAuthTime = Math.floor(Date.now() / 1000) - 301;
  const appStale = buildApp(staleAuthTime);
  const srv2 = appStale.listen(0);
  try {
    const addr = srv2.address() as { port: number };
    const r = await fetch(`http://127.0.0.1:${addr.port}/api/account/delete-permanently`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        confirmationPhrase: 'DELETE PERMANENTLY',
        reauthenticatedAt: new Date().toISOString(),
      }),
    });
    assert.equal(r.status, 401);
    const body = (await r.json()) as { code?: string };
    assert.equal(body.code, 'REAUTH_REQUIRED');
  } finally {
    srv2.close();
  }
});

test('Critical B & D: Last-member Study Squad is archived & invites revoked (not deleted), and raw UID is replaced with deterministic tombstone across shared records', async () => {
  const uid = 'uid_alice_secret_99';
  const expectedTombstone = `deleted_${crypto.createHash('sha256').update(uid).digest('hex').slice(0, 16)}`;
  const store = new Map<string, Record<string, any>>();
  const fakeDb = createInMemoryFirestore(store);

  // User doc
  store.set(`users/${uid}`, { email: 'alice@example.com', name: 'Alice' });

  // Couple vault where Alice is the last remaining member (also tests archive & full tombstone replacement)
  store.set('sharedVaults/v_solo', { createdBy: uid, memberUids: [uid] });
  store.set(`sharedVaults/v_solo/members/${uid}`, { uid, name: 'Alice', email: 'alice@example.com', avatarUrl: 'https://a' });
  store.set('sharedVaults/v_solo/contributions/c1', { contributedByUid: uid, contributorName: 'Alice', amountPaise: 10000 });
  store.set('sharedVaults/v_solo/expenses/e1', { paidByUid: uid, payerName: 'Alice', amountPaise: 5000 });
  store.set('sharedVaults/v_solo/activity/a1', { actorUid: uid, actorName: 'Alice', type: 'expense' });
  store.set('sharedVaults/v_solo/withdrawalRequests/w1', {
    requestedByUid: uid,
    requesterName: 'Alice',
    approvedByUid: uid,
    approverName: 'Alice',
    rejectedByUid: uid,
    rejectorName: 'Alice',
    status: 'pending',
  });
  store.set('sharedVaults/v_solo/invitations/inv1', { invitedByUid: uid, invitedByName: 'Alice', status: 'pending' });
  store.set('vaultInvitations/tinv1', { invitedByUid: uid, invitedByName: 'Alice', status: 'pending' });

  // Solo Study Squad + invite + message with reactionUsers
  store.set('study_squads/sq_solo', { ownerUid: uid, memberUids: [uid] });
  store.set('squad_invites/sqi_1', { squadId: 'sq_solo', ownerUid: uid, status: 'active' });
  store.set('study_squads/sq_solo/messages/m1', {
    senderId: uid,
    senderName: 'Alice',
    senderAvatar: 'https://a',
    text: 'Notes saved',
    reactionUsers: { '🔥': [uid, 'u_bob'] },
  });

  // Study DM
  store.set('study_dms/dm_1', { participantUids: [uid, 'u_bob'] });
  store.set('study_dms/dm_1/messages/dm_m1', {
    senderId: uid,
    senderName: 'Alice',
    senderAvatar: 'https://a',
    text: 'Hey Bob',
  });

  const res = await permanentlyDeleteAccount(uid, 'DELETE PERMANENTLY', {
    db: fakeDb as any,
    lookupUser: async () => ({ uid, disabled: false, email: 'alice@example.com', emailVerified: true }),
    deleteAuthUser: async () => ({ deleted: true, alreadyMissing: false }),
    revokeTokens: async () => ({ revokedAtSec: 123 }),
    deleteStoragePrefix: async () => {},
    sendConfirmationEmail: async () => ({ id: 'e1', status: 'sent', provider: 'resend', deduped: false }),
  });

  assert.equal(res.deleted, true);

  // Critical B: Solo squad and its invite MUST exist (archived / revoked, NOT deleted)
  assert.equal(store.has('study_squads/sq_solo'), true);
  assert.equal(store.get('study_squads/sq_solo')!.status, 'archived');
  assert.deepEqual(store.get('study_squads/sq_solo')!.memberUids, []);
  assert.equal(store.get('study_squads/sq_solo')!.ownerUid, expectedTombstone);
  assert.equal(store.has('squad_invites/sqi_1'), true);
  assert.equal(store.get('squad_invites/sqi_1')!.status, 'revoked');
  assert.equal(store.get('squad_invites/sqi_1')!.ownerUid, expectedTombstone);

  // Critical D: No raw UID remains in shared vault, squad, or DM records
  assert.equal(store.get('sharedVaults/v_solo')!.createdBy, expectedTombstone);
  assert.equal(store.get('sharedVaults/v_solo')!.status, 'archived');
  assert.equal(store.get(`sharedVaults/v_solo/members/${uid}`)!.uid, expectedTombstone);
  assert.equal(store.get('sharedVaults/v_solo/contributions/c1')!.contributedByUid, expectedTombstone);
  assert.equal(store.get('sharedVaults/v_solo/expenses/e1')!.paidByUid, expectedTombstone);
  assert.equal(store.get('sharedVaults/v_solo/activity/a1')!.actorUid, expectedTombstone);
  assert.equal(store.get('sharedVaults/v_solo/withdrawalRequests/w1')!.requestedByUid, expectedTombstone);
  assert.equal(store.get('sharedVaults/v_solo/withdrawalRequests/w1')!.approvedByUid, expectedTombstone);
  assert.equal(store.get('sharedVaults/v_solo/withdrawalRequests/w1')!.rejectedByUid, expectedTombstone);
  assert.equal(store.get('sharedVaults/v_solo/withdrawalRequests/w1')!.status, 'cancelled');
  assert.equal(store.get('sharedVaults/v_solo/invitations/inv1')!.invitedByUid, expectedTombstone);
  assert.equal(store.get('sharedVaults/v_solo/invitations/inv1')!.status, 'revoked');
  assert.equal(store.get('vaultInvitations/tinv1')!.invitedByUid, expectedTombstone);
  assert.equal(store.get('vaultInvitations/tinv1')!.status, 'revoked');

  const squadMsg = store.get('study_squads/sq_solo/messages/m1')!;
  assert.equal(squadMsg.senderId, expectedTombstone);
  assert.equal(squadMsg.senderName, DELETED_USER_LABEL);
  assert.deepEqual(squadMsg.reactionUsers['🔥'], [expectedTombstone, 'u_bob']);

  const dm = store.get('study_dms/dm_1')!;
  assert.deepEqual(dm.participantUids, [expectedTombstone, 'u_bob']);
  const dmMsg = store.get('study_dms/dm_1/messages/dm_m1')!;
  assert.equal(dmMsg.senderId, expectedTombstone);
  assert.equal(dmMsg.senderName, DELETED_USER_LABEL);
});

test('Critical C: Storage deletion failure or shared-anonymization failure sets deleted=false and audit status=partial_retry_needed', async () => {
  // Case 1: Storage deletion fails
  const store1 = new Map<string, Record<string, any>>();
  store1.set('users/u_fail1', { email: 'f1@example.com' });
  const fakeDb1 = createInMemoryFirestore(store1);

  const res1 = await permanentlyDeleteAccount('u_fail1', 'DELETE PERMANENTLY', {
    db: fakeDb1 as any,
    lookupUser: async () => ({ uid: 'u_fail1', disabled: false, email: 'f1@example.com', emailVerified: true }),
    deleteAuthUser: async () => ({ deleted: true, alreadyMissing: false }),
    revokeTokens: async () => ({ revokedAtSec: 123 }),
    deleteStoragePrefix: async () => {
      throw new Error('Permission denied on bucket');
    },
    sendConfirmationEmail: async () => ({ id: 'e1', status: 'sent', provider: 'resend', deduped: false }),
  });

  assert.equal(res1.deleted, false);
  const storageStep = res1.steps.find((s) => s.step === 'delete_storage_objects');
  assert.equal(storageStep?.ok, false);
  const audit1 = store1.get(`account_deletion_audit/${res1.deletionId}`);
  assert.equal(audit1?.status, 'partial_retry_needed');

  // Case 2: Shared anonymization fails (study_squads query throws)
  const store2 = new Map<string, Record<string, any>>();
  store2.set('users/u_fail2', { email: 'f2@example.com' });
  const baseDb2 = createInMemoryFirestore(store2);
  const fakeDb2 = {
    ...baseDb2,
    collection(name: string) {
      if (name === 'study_squads') {
        return {
          where() {
            return {
              async get() {
                throw new Error('Transient Firestore error');
              },
            };
          },
        };
      }
      return baseDb2.collection(name);
    },
  };

  const res2 = await permanentlyDeleteAccount('u_fail2', 'DELETE PERMANENTLY', {
    db: fakeDb2 as any,
    lookupUser: async () => ({ uid: 'u_fail2', disabled: false, email: 'f2@example.com', emailVerified: true }),
    deleteAuthUser: async () => ({ deleted: true, alreadyMissing: false }),
    revokeTokens: async () => ({ revokedAtSec: 123 }),
    deleteStoragePrefix: async () => {},
    sendConfirmationEmail: async () => ({ id: 'e2', status: 'sent', provider: 'resend', deduped: false }),
  });

  assert.equal(res2.deleted, false);
  const squadStep = res2.steps.find((s) => s.step === 'anonymize_study_squads');
  assert.equal(squadStep?.ok, false);
  const audit2 = store2.get(`account_deletion_audit/${res2.deletionId}`);
  assert.equal(audit2?.status, 'partial_retry_needed');
});
