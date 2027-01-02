import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {
  applyFailedAttempt,
  createMemoryLockoutStore,
  evaluateLockoutStatus,
  FocusFlowIdLockoutService,
  INITIAL_ALLOWED_ATTEMPTS,
  LOCKOUT_LADDER_MS,
} from '../server/services/focusFlowIdLockoutService.ts';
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
