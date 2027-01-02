import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import express from 'express';
import {
  buildProviderIdempotencyKey,
  clearMemoryEmailOutboxForTesting,
  EmailNotificationService,
  type EmailProviderTransport,
} from '../server/services/emailNotificationService.ts';
import { cronNotificationRouter } from '../server/routes/cronNotificationRoutes.ts';
import {
  aggregateUserDigestData,
  dispatchUserEmailDigest,
  getIsoWeekKey,
  renderDigestEmail,
  resolveCompletedPeriodBounds,
  runEmailDigestSweep,
} from '../server/services/emailDigestService.ts';
import {
  createDefaultSmartNotificationPreferences,
  normalizeSmartNotificationPreferences,
} from '../src/lib/notificationPreferences.ts';

function createMemoryFirestore(store: Map<string, Record<string, any>>) {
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

  const makeCol = (prefix: string): any => {
    const listDirect = () => {
      const items: Array<{ id: string; data: () => any; ref: any }> = [];
      for (const [k, v] of store.entries()) {
        if (!k.startsWith(`${prefix}/`)) continue;
        const rest = k.slice(prefix.length + 1);
        if (rest.includes('/')) continue;
        items.push({ id: rest, data: () => v, ref: makeRef(k) });
      }
      return items.sort((a, b) => a.id.localeCompare(b.id));
    };

    const makeQuery = (cursor: string | null = null, lim: number | null = null): any => ({
      orderBy() {
        return makeQuery(cursor, lim);
      },
      startAfter(afterId: string) {
        return makeQuery(afterId, lim);
      },
      limit(n: number) {
        return makeQuery(cursor, n);
      },
      async get() {
        let items = listDirect();
        if (cursor) items = items.filter((i) => i.id > cursor);
        if (lim !== null) items = items.slice(0, lim);
        return { docs: items, empty: items.length === 0 };
      },
    });

    return {
      doc: (id: string) => makeRef(`${prefix}/${id}`),
      ...makeQuery(),
    };
  };

  let txChain = Promise.resolve();
  return {
    collection: (name: string) => makeCol(name),
    async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const run = async () => {
        const tx = {
          async get(ref: any) {
            return ref.get();
          },
          set(ref: any, data: Record<string, unknown>, opts?: { merge?: boolean }) {
            const prev = opts?.merge ? store.get(ref.path) || {} : {};
            store.set(ref.path, { ...prev, ...data });
          },
        };
        return await fn(tx);
      };
      const result = txChain.then(run, run);
      txChain = result.then(() => undefined, () => undefined);
      return await result;
    },
  };
}

function createFakeEmailService(
  store: Map<string, Record<string, any>>,
  sendImpl: EmailProviderTransport['send']
) {
  const db = createMemoryFirestore(store);
  return new EmailNotificationService(
    () => db as any,
    () => ({
      provider: 'resend',
      from: 'reports@focusflow.app',
      transport: { send: sendImpl },
    })
  );
}

test('1–5 & 19: Period boundaries cover Daily, ISO Weekly, Monthly, timezones, DST, leap years & year boundaries', () => {
  // Daily in IST vs UTC
  const nowUtc = new Date('2027-01-02T00:30:00Z'); // IST is 2027-01-02 06:00, New York is 2027-01-01 19:30
  const istDaily = resolveCompletedPeriodBounds('daily', nowUtc, 'Asia/Kolkata');
  const nyDaily = resolveCompletedPeriodBounds('daily', nowUtc, 'America/New_York');
  assert.equal(istDaily.periodKey, '2027-01-01');
  assert.equal(nyDaily.periodKey, '2026-12-31');

  // Weekly ISO boundary across New Year (2027-01-04 is Monday)
  const weekly = resolveCompletedPeriodBounds('weekly', new Date('2027-01-04T08:00:00Z'), 'UTC');
  assert.equal(weekly.startYmd, '2026-12-28');
  assert.equal(weekly.endYmd, '2027-01-03');
  assert.equal(weekly.periodKey, getIsoWeekKey('2026-12-28'));
  assert.equal(weekly.previousStartYmd, '2026-12-21');
  assert.equal(weekly.previousEndYmd, '2026-12-27');

  // Monthly year boundary (Jan 2027 -> Dec 2026, comparison Nov 2026)
  const monthlyJan = resolveCompletedPeriodBounds('monthly', new Date('2027-01-01T10:00:00Z'), 'UTC');
  assert.equal(monthlyJan.periodKey, '2026-12');
  assert.equal(monthlyJan.startYmd, '2026-12-01');
  assert.equal(monthlyJan.endYmd, '2026-12-31');
  assert.equal(monthlyJan.previousPeriodKey, '2026-11');

  // Leap year Feb 2028
  const monthlyMarLeap = resolveCompletedPeriodBounds('monthly', new Date('2028-03-01T10:00:00Z'), 'UTC');
  assert.equal(monthlyMarLeap.periodKey, '2028-02');
  assert.equal(monthlyMarLeap.endYmd, '2028-02-29');

  // DST spring-forward day length in America/New_York (2026-03-08 is 23h)
  const dstDay = resolveCompletedPeriodBounds('daily', new Date('2026-03-09T12:00:00Z'), 'America/New_York');
  assert.equal(dstDay.startYmd, '2026-03-08');
  assert.equal((dstDay.endMs - dstDay.startMs) / 3_600_000, 23);
});

test('6 & 15: New users default to Daily/Weekly/Monthly email reports enabled independently of FCM push', () => {
  const fresh = createDefaultSmartNotificationPreferences('Asia/Kolkata');
  assert.equal(fresh.masterPushEnabled, false);
  assert.equal(fresh.masterEmailEnabled, true);
  assert.equal(fresh.emailDigest.dailyReport, true);
  assert.equal(fresh.emailDigest.weeklyReport, true);
  assert.equal(fresh.emailDigest.monthlyReport, true);

  const customized = normalizeSmartNotificationPreferences({
    masterPushEnabled: false,
    emailDigest: { dailyReport: false, weeklyReport: true, monthlyReport: false },
  });
  assert.equal(customized.emailDigest.dailyReport, false);
  assert.equal(customized.emailDigest.weeklyReport, true);
  assert.equal(customized.emailDigest.monthlyReport, false);
});

test('7, 8, 9 & 20: Verified vs unverified emails, FCM-disabled user receives email, duplicate cron dedupes with idempotency key', async () => {
  clearMemoryEmailOutboxForTesting();
  const store = new Map<string, Record<string, any>>();
  const db = createMemoryFirestore(store);
  const sentCalls: Array<{ to: string; key: string; subject: string }> = [];
  const emailService = createFakeEmailService(store, async ({ to, idempotencyKey, subject }) => {
    sentCalls.push({ to, key: idempotencyKey, subject });
    return { messageId: `msg_${sentCalls.length}` };
  });

  store.set('users/u_verified', { displayName: 'Asha', timezone: 'Asia/Kolkata' });
  store.set('users/u_unverified', { displayName: 'Ravi', timezone: 'Asia/Kolkata' });
  // Note: u_verified has NO fcm_installations and masterPushEnabled=false!
  store.set('users/u_verified/notificationPreferences/default', {
    masterPushEnabled: false,
    masterEmailEnabled: true,
    emailDigest: { dailyReport: true, weeklyReport: true, monthlyReport: true },
  });
  store.set('users/u_verified/focusSessions/f1', {
    mode: 'work',
    durationMinutes: 50,
    completed: true,
    endedAt: '2027-01-01T10:00:00Z',
  });

  const deps = {
    db: db as any,
    emailService,
    now: new Date('2027-01-02T03:00:00Z'),
    lookupUser: async (uid: string) =>
      uid === 'u_verified'
        ? { uid, email: 'asha@example.com', emailVerified: true, disabled: false }
        : { uid, email: 'ravi@example.com', emailVerified: false, disabled: false },
  };

  // First sweep
  const r1 = await runEmailDigestSweep({ reportType: 'daily', pageSize: 10, maxUsers: 50, deps });
  assert.equal(r1.sent, 1);
  assert.equal(r1.skippedUnverified, 1);
  assert.equal(sentCalls.length, 1);
  assert.equal(sentCalls[0].to, 'asha@example.com');
  const expectedAshaHash = crypto.createHash('sha256').update('u_verified').digest('hex').slice(0, 16);
  assert.equal(
    sentCalls[0].key,
    buildProviderIdempotencyKey('u_verified', `email_digest:daily:2027-01-01:u_${expectedAshaHash}`)
  );

  // Duplicate cron execution MUST NOT send again
  const r2 = await runEmailDigestSweep({ reportType: 'daily', pageSize: 10, maxUsers: 50, deps });
  assert.equal(r2.sent, 0);
  assert.equal(r2.deduped, 1);
  assert.equal(sentCalls.length, 1);
});

test('10, 11, 12 & 14: Concurrent claim safety, exponential retry, permanent failure after 3 attempts, and account deletion cancellation', async () => {
  clearMemoryEmailOutboxForTesting();
  const store = new Map<string, Record<string, any>>();
  let failCount = 0;
  let sendCount = 0;

  // Concurrent workers must invoke provider only ONCE
  const slowEmailSvc = createFakeEmailService(store, async () => {
    sendCount++;
    await new Promise((r) => setTimeout(r, 25));
    return { messageId: 'msg_once' };
  });
  const [c1, c2] = await Promise.all([
    slowEmailSvc.sendEmail({
      ownerUid: 'u_conc',
      toEmail: 'c@example.com',
      emailVerified: true,
      templateKey: 'daily_digest',
      context: { title: 'Daily', message: 'Hi' },
      idempotencyKey: 'email_digest:daily:2027-01-01',
    }),
    slowEmailSvc.sendEmail({
      ownerUid: 'u_conc',
      toEmail: 'c@example.com',
      emailVerified: true,
      templateKey: 'daily_digest',
      context: { title: 'Daily', message: 'Hi' },
      idempotencyKey: 'email_digest:daily:2027-01-01',
    }),
  ]);
  assert.equal(sendCount, 1);
  assert.ok([c1.status, c2.status].includes('sent'));

  // Retry & permanent failure after 3 attempts
  const flakySvc = createFakeEmailService(store, async () => {
    failCount++;
    throw new Error('503 temporary outage');
  });
  const t0 = new Date('2027-01-02T01:00:00Z');
  const a1 = await flakySvc.sendEmail({
    ownerUid: 'u_retry',
    toEmail: 'r@example.com',
    emailVerified: true,
    templateKey: 'weekly_digest',
    context: { title: 'Weekly', message: 'Hi' },
    idempotencyKey: 'email_digest:weekly:2026-W53',
    now: t0,
  });
  assert.equal(a1.status, 'queued');

  const a2 = await flakySvc.retryDueEmailsForUser('u_retry', new Date(t0.getTime() + 120_000));
  assert.equal(a2.retried, 1);

  const a3 = await flakySvc.retryDueEmailsForUser('u_retry', new Date(t0.getTime() + 600_000));
  assert.equal(a3.retried, 1);
  assert.equal(failCount, 3);
  const finalOutbox = await flakySvc.listOutbox('u_retry', 5);
  assert.equal(finalOutbox[0].status, 'failed'); // permanent failure after 3 attempts

  // Account deletion cancels queued email so it will never be sent
  const cancelRes = await flakySvc.sendEmail({
    ownerUid: 'u_del',
    toEmail: 'd@example.com',
    emailVerified: true,
    templateKey: 'monthly_digest',
    context: { title: 'Monthly', message: 'Hi' },
    idempotencyKey: 'email_digest:monthly:2026-12',
    now: t0,
  });
  assert.equal(cancelRes.status, 'queued');
  const cancelled = await flakySvc.cancelPendingEmailsForUser('u_del', t0);
  assert.equal(cancelled.cancelled, 1);
  const afterCancel = await flakySvc.listOutbox('u_del', 5);
  assert.equal(afterCancel[0].status, 'cancelled');

  // Deleted/disabled account skipped during sweep
  const db = createMemoryFirestore(store);
  store.set('users/u_disabled', { displayName: 'Gone' });
  const skipDel = await dispatchUserEmailDigest({
    uid: 'u_disabled',
    reportType: 'daily',
    deps: {
      db: db as any,
      emailService: slowEmailSvc,
      lookupUser: async () => ({ uid: 'u_disabled', email: 'gone@example.com', emailVerified: true, disabled: true }),
    },
  });
  assert.equal(skipDel.status, 'skipped_disabled_or_deleted');
});

test('13: Large user population pagination scans every user across multiple pages', async () => {
  const store = new Map<string, Record<string, any>>();
  const db = createMemoryFirestore(store);
  const emailed: string[] = [];
  const emailService = createFakeEmailService(store, async ({ to }) => {
    emailed.push(to);
    return { messageId: `m_${emailed.length}` };
  });

  for (let i = 1; i <= 12; i++) {
    const id = `u_${String(i).padStart(2, '0')}`;
    store.set(`users/${id}`, { displayName: `User ${i}`, timezone: 'UTC' });
  }

  const deps = {
    db: db as any,
    emailService,
    now: new Date('2027-01-02T05:00:00Z'),
    lookupUser: async (uid: string) => ({
      uid,
      email: `${uid}@example.com`,
      emailVerified: true,
      disabled: false,
    }),
  };

  // Page 1: maxUsers=5 with pageSize=2
  const p1 = await runEmailDigestSweep({ reportType: 'daily', pageSize: 2, maxUsers: 5, deps });
  assert.equal(p1.usersScanned, 5);
  assert.equal(p1.sent, 5);
  assert.equal(p1.hasMore, true);

  // Page 2 resumes automatically from persisted cursor
  const p2 = await runEmailDigestSweep({ reportType: 'daily', pageSize: 2, maxUsers: 10, deps });
  assert.equal(p2.usersScanned, 7);
  assert.equal(p2.sent, 7);
  assert.equal(p2.hasMore, false);
  assert.equal(new Set(emailed).size, 12);
});

test('16, 17 & 18: Multi-user isolation & honest handling of missing finance/health/activity data', async () => {
  const store = new Map<string, Record<string, any>>();
  const db = createMemoryFirestore(store);

  // Alice has rich data; Bob has NONE
  store.set('users/u_alice/expenses/e1', { amountPaise: 99900, currency: 'INR', date: '2027-01-01' });
  store.set('users/u_alice/workouts/w1', { durationMinutes: 45, calories: 320, date: '2027-01-01' });
  store.set('users/u_alice/tasks/t1', { title: 'Secret Alice Task', status: 'completed', completedAt: '2027-01-01T11:00:00Z' });

  const period = resolveCompletedPeriodBounds('daily', new Date('2027-01-02T05:00:00Z'), 'UTC');
  const aliceData = await aggregateUserDigestData({ db: db as any, uid: 'u_alice', displayName: 'Alice', period });
  const bobData = await aggregateUserDigestData({ db: db as any, uid: 'u_bob', displayName: 'Bob', period });

  assert.equal(aliceData.finance.available, true);
  assert.equal(aliceData.finance.expenseMinor, 99900);
  assert.equal(aliceData.fitness.available, true);
  assert.equal(aliceData.tasks.completedCount, 1);

  // Bob sees ZERO of Alice's data & missing modules are explicitly unavailable (not fabricated!)
  assert.equal(bobData.finance.available, false);
  assert.equal(bobData.finance.expenseMinor, 0);
  assert.equal(bobData.fitness.available, false);
  assert.equal(bobData.study.available, false);
  assert.equal(bobData.tasks.completedCount, 0);

  const bobRendered = renderDigestEmail(bobData);
  assert.ok(bobRendered.htmlBody.includes('No data recorded for this period'));
  assert.ok(!bobRendered.htmlBody.includes('999'));
  assert.ok(!bobRendered.htmlBody.includes('Secret Alice Task'));
  assert.ok(bobRendered.textBody.includes('No data recorded for this period'));
});

test('Audit 1: Two users receiving the same report type & period get DISTINCT provider Idempotency-Keys and both succeed', async () => {
  clearMemoryEmailOutboxForTesting();
  const store = new Map<string, Record<string, any>>();
  const db = createMemoryFirestore(store);
  const sent: Array<{ to: string; idempotencyKey: string }> = [];
  const emailService = createFakeEmailService(store, async ({ to, idempotencyKey }) => {
    sent.push({ to, idempotencyKey });
    return { messageId: `msg_${sent.length}` };
  });

  store.set('users/u_alpha', { displayName: 'Alpha', timezone: 'Asia/Kolkata' });
  store.set('users/u_beta', { displayName: 'Beta', timezone: 'Asia/Kolkata' });

  const r = await runEmailDigestSweep({
    reportType: 'daily',
    pageSize: 10,
    maxUsers: 20,
    deps: {
      db: db as any,
      emailService,
      now: new Date('2027-01-02T03:00:00Z'),
      lookupUser: async (uid) => ({ uid, email: `${uid}@example.com`, emailVerified: true, disabled: false }),
    },
  });
  assert.equal(r.sent, 2);
  assert.equal(sent.length, 2);
  assert.notEqual(sent[0].idempotencyKey, sent[1].idempotencyKey);
  // Raw UIDs must NOT leak into provider Idempotency-Key headers
  assert.ok(!sent[0].idempotencyKey.includes('u_alpha'));
  assert.ok(!sent[1].idempotencyKey.includes('u_beta'));
});

test('Audit 2: Existing users with missing or partial emailDigest preferences default ON while preserving explicit opt-outs', () => {
  // Missing emailDigest entirely
  const legacyUser = normalizeSmartNotificationPreferences({
    masterPushEnabled: false,
    masterEmailEnabled: true,
  });
  assert.deepEqual(legacyUser.emailDigest, {
    dailyReport: true,
    weeklyReport: true,
    monthlyReport: true,
  });

  // Partial opt-out preserved
  const partialOptOut = normalizeSmartNotificationPreferences({
    emailDigest: { dailyReport: false } as any,
  });
  assert.equal(partialOptOut.emailDigest.dailyReport, false);
  assert.equal(partialOptOut.emailDigest.weeklyReport, true);
  assert.equal(partialOptOut.emailDigest.monthlyReport, true);
});

test('Audit 3: Monday+Tuesday UTC weekly schedule delivers completed ISO week to both Asia/Kolkata and America/New_York with zero duplicates', async () => {
  clearMemoryEmailOutboxForTesting();
  const store = new Map<string, Record<string, any>>();
  const db = createMemoryFirestore(store);
  const deliveries: Array<{ to: string; subject: string }> = [];
  const emailService = createFakeEmailService(store, async ({ to, subject }) => {
    deliveries.push({ to, subject });
    return { messageId: `wk_${deliveries.length}` };
  });

  store.set('users/u_ist', { displayName: 'IST User', timezone: 'Asia/Kolkata' });
  store.set('users/u_ny', { displayName: 'NY User', timezone: 'America/New_York' });

  const lookupUser = async (uid: string) => ({ uid, email: `${uid}@example.com`, emailVerified: true, disabled: false });

  // Monday 00:15 UTC = Mon 05:45 IST (week W53 ended), Sun 19:15 EST (week W53 NOT ended yet)
  await runEmailDigestSweep({
    reportType: 'weekly',
    deps: { db: db as any, emailService, now: new Date('2027-01-04T00:15:00Z'), lookupUser },
  });
  // Tuesday 00:15 UTC = Tue 05:45 IST (W53 already sent -> deduped), Mon 19:15 EST (W53 NOW ended -> sent!)
  await runEmailDigestSweep({
    reportType: 'weekly',
    deps: { db: db as any, emailService, now: new Date('2027-01-05T00:15:00Z'), lookupUser },
  });

  const istW53 = deliveries.filter((d) => d.to === 'u_ist@example.com' && d.subject.includes('2026-W53'));
  const nyW53 = deliveries.filter((d) => d.to === 'u_ny@example.com' && d.subject.includes('2026-W53'));
  assert.equal(istW53.length, 1);
  assert.equal(nyW53.length, 1);
});

test('Audit 4 & 5: Deleted user retries are cancelled; cron returns 503 when email provider is unconfigured', async () => {
  clearMemoryEmailOutboxForTesting();
  const store = new Map<string, Record<string, any>>();
  const flakySvc = createFakeEmailService(store, async () => {
    throw new Error('temporary 500');
  });
  const t0 = new Date('2027-01-02T01:00:00Z');
  await flakySvc.sendEmail({
    ownerUid: 'u_gone',
    toEmail: 'gone@example.com',
    emailVerified: true,
    templateKey: 'daily_digest',
    context: { title: 'Daily', message: 'Hi' },
    idempotencyKey: 'email_digest:daily:2027-01-01:u_gone',
    now: t0,
  });

  const retryRes = await flakySvc.retryDueEmailsForUser('u_gone', new Date(t0.getTime() + 120_000), {
    verifyActive: async () => false, // user deleted in Firebase Auth
  });
  assert.equal(retryRes.cancelled, 1);
  assert.equal(retryRes.retried, 0);

  // Cron route fails closed with 503 when provider env vars are missing
  const prevResend = process.env.RESEND_API_KEY;
  const prevFrom = process.env.EMAIL_FROM;
  const prevHook = process.env.EMAIL_WEBHOOK_URL;
  const prevSecret = process.env.CRON_SECRET;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  delete process.env.EMAIL_WEBHOOK_URL;
  process.env.CRON_SECRET = 'test-secret-123';

  const app = express();
  app.use('/api', cronNotificationRouter);
  const srv = app.listen(0);
  try {
    const addr = srv.address() as { port: number };
    const resp = await fetch(`http://127.0.0.1:${addr.port}/api/cron/notifications/email-digest/daily`, {
      headers: { Authorization: 'Bearer test-secret-123' },
    });
    assert.equal(resp.status, 503);
    const json = (await resp.json()) as { success?: boolean; missingEnv?: string[] };
    assert.equal(json.success, false);
    assert.ok(Array.isArray(json.missingEnv) && json.missingEnv.length > 0);
  } finally {
    srv.close();
    if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
    if (prevFrom !== undefined) process.env.EMAIL_FROM = prevFrom;
    if (prevHook !== undefined) process.env.EMAIL_WEBHOOK_URL = prevHook;
    if (prevSecret !== undefined) process.env.CRON_SECRET = prevSecret;
    else delete process.env.CRON_SECRET;
  }
});
