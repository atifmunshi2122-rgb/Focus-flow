import test from 'node:test';
import assert from 'node:assert/strict';
import { smartNotificationService } from '../server/services/smartNotificationService.ts';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import { StudentBudgetRepository } from '../server/repositories/studentBudgetRepository.ts';
import { PushNotificationService } from '../server/integrations/pushNotificationService.ts';

test('Phase 17: Student Budget 80%/100% threshold emits notification once and never on duplicate or failed expense', async () => {
  const budgetSvc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'uid_sb_notif_1';

  const { result: student } = await budgetSvc.createProfile(uid, 'prof_sb_1', {
    displayName: 'Atif',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  });

  await budgetSvc.recordReceipt(uid, student.id, 'rcpt_sb_1', {
    receivedAmountMinor: 100_000, // ₹1,000
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 1,
    allocationMode: 'equal',
  });

  // Spend ₹850 -> crosses 80% threshold -> emits budget_80
  await budgetSvc.recordExpense(uid, student.id, '2027-01', 'exp_sb_1', {
    date: '2027-01-05',
    amountMinorUnits: 85_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Groceries',
  });

  // Allow microtask queue to flush best-effort notification dispatch
  await new Promise((r) => setTimeout(r, 20));
  const list1 = await smartNotificationService.listNotifications(uid, { category: 'finance' });
  assert.equal(list1.items.filter((n) => n.eventType === 'budget_80').length, 1);

  // Spend another ₹50 -> still in 80% band -> must NOT duplicate budget_80
  await budgetSvc.recordExpense(uid, student.id, '2027-01', 'exp_sb_2', {
    date: '2027-01-06',
    amountMinorUnits: 5_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Snacks',
  });
  await new Promise((r) => setTimeout(r, 20));
  const list2 = await smartNotificationService.listNotifications(uid, { category: 'finance' });
  assert.equal(list2.items.filter((n) => n.eventType === 'budget_80').length, 1);

  // Failed expense (closed period) must not emit anything
  await budgetSvc.closePeriod(uid, student.id, '2027-01', false);
  await assert.rejects(() =>
    budgetSvc.recordExpense(uid, student.id, '2027-01', 'exp_sb_bad', {
      date: '2027-01-07',
      amountMinorUnits: 500,
      currencyCode: 'INR',
      categoryName: 'Food',
      description: 'Closed period expense',
    })
  );
  await new Promise((r) => setTimeout(r, 20));
  const list3 = await smartNotificationService.listNotifications(uid, { category: 'finance' });
  assert.equal(list3.items.length, 1);
});

test('Phase 17: PushNotificationService handles multi-device registration, invalid token cleanup, and unregister', async () => {
  const docs = new Map<string, any>();
  const makeDocRef = (path: string) => ({
    id: path.split('/').pop()!,
    get: async () => ({
      exists: docs.has(path),
      data: () => docs.get(path),
    }),
    set: async (data: any, opts?: { merge?: boolean }) => {
      docs.set(path, opts?.merge ? { ...(docs.get(path) || {}), ...data } : data);
    },
    delete: async () => {
      docs.delete(path);
    },
  });

  const fakeFirestore = {
    batch: () => {
      const ops: Array<() => Promise<void>> = [];
      return {
        delete: (ref: { delete: () => Promise<void> }) => {
          ops.push(() => ref.delete());
        },
        commit: async () => {
          for (const op of ops) await op();
        },
      };
    },
    collection: (c1: string) => ({
      doc: (d1: string) => ({
        collection: (c2: string) => ({
          doc: (d2: string) => makeDocRef(`${c1}/${d1}/${c2}/${d2}`),
          get: async () => {
            const prefix = `${c1}/${d1}/${c2}/`;
            const matched = Array.from(docs.entries())
              .filter(([k]) => k.startsWith(prefix))
              .map(([k, v]) => ({
                id: k.slice(prefix.length),
                ref: makeDocRef(k),
                data: () => v,
              }));
            return { empty: matched.length === 0, docs: matched };
          },
          where: () => ({
            get: async () => {
              const prefix = `${c1}/${d1}/${c2}/`;
              const matched = Array.from(docs.entries())
                .filter(([k]) => k.startsWith(prefix))
                .map(([k, v]) => ({
                  id: k.slice(prefix.length),
                  ref: makeDocRef(k),
                  data: () => v,
                }));
              return { empty: matched.length === 0, docs: matched };
            },
          }),
        }),
      }),
    }),
  };

  const pushSvc = new PushNotificationService(fakeFirestore);
  pushSvc.setMessagingForTesting({
    sendEachForMulticast: async (msg: { tokens: string[] }) => {
      const responses = msg.tokens.map((t) =>
        t === 'token_expired'
          ? { success: false, error: { code: 'messaging/registration-token-not-registered' } }
          : { success: true }
      );
      return {
        successCount: responses.filter((r) => r.success).length,
        failureCount: responses.filter((r) => !r.success).length,
        responses,
      };
    },
  });

  const uid = 'uid_fcm_multi';
  await pushSvc.registerDevice(uid, { token: 'token_valid_1', installationId: 'dev_1', platform: 'web' });
  await pushSvc.registerDevice(uid, { token: 'token_expired', installationId: 'dev_2', platform: 'web' });

  const statusBefore = await pushSvc.getDeviceStatus(uid);
  assert.equal(statusBefore.deviceCount, 2);

  // Send notification -> dev_1 succeeds, dev_2 invalid token is cleaned up automatically
  const res = await pushSvc.sendNotification(uid, {
    title: 'Test',
    body: 'Body',
    bypassPreferences: true,
  });
  assert.equal(res.delivered, 1);
  assert.equal(res.failed, 1);

  const statusAfter = await pushSvc.getDeviceStatus(uid);
  assert.equal(statusAfter.deviceCount, 1);
  assert.equal(statusAfter.devices[0].installationId, 'dev_1');

  // Unregister remaining device on logout
  const unregistered = await pushSvc.unregisterDevice(uid, 'dev_1');
  assert.equal(unregistered, true);
  assert.equal((await pushSvc.getDeviceStatus(uid)).deviceCount, 0);
});
