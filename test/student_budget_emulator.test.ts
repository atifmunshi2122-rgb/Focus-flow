import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import { StudentBudgetRepository } from '../server/repositories/studentBudgetRepository.ts';
import { resolveServerFirebaseProjectId } from '../server/auth.ts';

const PROJECT_ID = resolveServerFirebaseProjectId();
const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const BASE_URL = `http://${HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

const isEmulatorRunning = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skipReason = !isEmulatorRunning
  ? 'Live Firestore emulator not detected (run via firebase emulators:exec --only firestore)'
  : false;

function makeJwt(uid: string): string {
  const h = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const p = {
    sub: uid,
    user_id: uid,
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    iat: now,
    exp: now + 3600,
  };
  return `${h}.${Buffer.from(JSON.stringify(p)).toString('base64url')}.`;
}

async function restReq(method: string, docPath: string, uid?: string, fields?: Record<string, unknown>) {
  const res = await fetch(`${BASE_URL}/${docPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(uid ? { Authorization: `Bearer ${makeJwt(uid)}` } : {}),
    },
    body: fields ? JSON.stringify({ fields }) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('Firestore Emulator: Student Budget rules, backend transactions, and concurrency', { skip: skipReason }, async () => {
  const svc = new StudentBudgetService(new StudentBudgetRepository());
  const owner1 = 'sb_emu_owner_1';
  const owner2 = 'sb_emu_owner_2';

  // 1. Backend Admin SDK transactions persist profile, plan, ₹30k quarterly receipt & ₹7k expense
  const stuA = (
    await svc.createProfile(owner1, 'emu_stu_a', {
      displayName: 'Student A',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    })
  ).result;

  await svc.recordReceipt(owner1, stuA.id, 'emu_rcpt_a', {
    receivedAmountMinor: 3_000_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });

  // Concurrent duplicate receipt submissions with same idempotencyKey must commit only ONCE
  const [c1, c2] = await Promise.all([
    svc.recordReceipt(owner1, stuA.id, 'emu_rcpt_concurrent', {
      receivedAmountMinor: 600_000,
      currencyCode: 'INR',
      receivedDate: '2027-01-05',
      coverageStartMonth: '2027-01',
      coverageMonths: 3,
      allocationMode: 'equal',
    }),
    svc.recordReceipt(owner1, stuA.id, 'emu_rcpt_concurrent', {
      receivedAmountMinor: 600_000,
      currencyCode: 'INR',
      receivedDate: '2027-01-05',
      coverageStartMonth: '2027-01',
      coverageMonths: 3,
      allocationMode: 'equal',
    }),
  ]);
  assert.equal(c1.result.id, c2.result.id);

  const report = await svc.getStudentReport(owner1, stuA.id);
  const jan = report.periods.find((p) => p.monthKey === '2027-01')!;
  // 1,000,000 + 200,000 = 1,200,000 (NOT 1,400,000)
  assert.equal(jan.fundedAllocationMinor, 1_200_000);

  // 2. Security Rules: owner1 can read their own profile and period
  const ownerReadProfile = await restReq('GET', `users/${owner1}/student_budget_profiles/${stuA.id}`, owner1);
  assert.equal(ownerReadProfile.status, 200);
  const ownerReadPeriod = await restReq('GET', `users/${owner1}/student_budget_profiles/${stuA.id}/periods/2027-01`, owner1);
  assert.equal(ownerReadPeriod.status, 200);

  // 3. Security Rules: owner2 CANNOT read or modify owner1's profile or periods
  const crossReadProfile = await restReq('GET', `users/${owner1}/student_budget_profiles/${stuA.id}`, owner2);
  assert.equal(crossReadProfile.status, 403);
  const crossWriteProfile = await restReq(
    'PATCH',
    `users/${owner1}/student_budget_profiles/${stuA.id}`,
    owner2,
    { displayName: { stringValue: 'Hacked' } }
  );
  assert.equal(crossWriteProfile.status, 403);

  // 4. Security Rules: client-side direct writes to child subcollections are BLOCKED (API-only)
  const clientWritePeriod = await restReq(
    'PATCH',
    `users/${owner1}/student_budget_profiles/${stuA.id}/periods/2027-01`,
    owner1,
    { fundedAllocationMinor: { integerValue: '99999999' } }
  );
  assert.equal(clientWritePeriod.status, 403);

  // 5. Security Rules: idempotency records cannot be read or written directly by clients
  const clientReadIdemp = await restReq(
    'GET',
    `users/${owner1}/student_budget_idempotency/${Buffer.from('create_profile:emu_stu_a').toString('base64url')}`,
    owner1
  );
  assert.equal(clientReadIdemp.status, 403);

  // 6. Recurring fixed commitment payment succeeds in real Firestore transaction (all reads before writes)
  const recCmt = (
    await svc.createFixedCommitment(owner1, stuA.id, 'emu_cmt_rec_1', {
      title: 'Hostel Mess',
      categoryName: 'Food',
      amountMinor: 300_000,
      currencyCode: 'INR',
      kind: 'recurring',
      dueDate: '2027-01-10',
    })
  ).result;
  const paidRec = await svc.payFixedCommitment(owner1, stuA.id, recCmt.id, 'emu_pay_rec_1', {
    paidDate: '2027-01-10',
  });
  assert.equal(paidRec.result.commitment.status, 'paid');
  const afterRecReport = await svc.getStudentReport(owner1, stuA.id);
  const febNext = afterRecReport.commitments.find(
    (c) => c.title === 'Hostel Mess' && c.status === 'unpaid' && c.dueDate === '2027-02-10'
  );
  assert.ok(febNext, 'Recurring commitment payment must create next-month unpaid installment in Firestore');
});
