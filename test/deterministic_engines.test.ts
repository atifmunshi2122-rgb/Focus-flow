import test from 'node:test';
import assert from 'node:assert/strict';

import { parseUpiOrBankSms } from '../src/lib/upiSmsParser.ts';
import { computeCashflowRunway, computeNoSpendSummary } from '../src/lib/noSpendAndRunwayEngine.ts';
import { computeExamReversePlans } from '../src/lib/examReversePlanner.ts';
import { computeNextBestActions } from '../src/lib/nextActionEngine.ts';
import {
  computePaydaySplit,
  computeSpareChangeRoundUp,
  computeSubscriptionRenewalAlerts,
  detectDuplicateExpenses,
} from '../src/lib/financePowerPack.ts';
import { buildUpiPayUri, isValidUpiVpa } from '../src/lib/upiPayLink.ts';
import { buildFocusFlowWrapped, computeCrossDomainCorrelations } from '../src/lib/correlationAndWrappedEngine.ts';
import { buildObsidianDailyNoteMarkdown } from '../src/lib/markdownDailyExport.ts';
import { encryptWorkspaceVault, decryptWorkspaceVault } from '../src/lib/encryptedVault.ts';
import {
  classifyDomainAndTitle,
  computeDailyWellbeingSummary,
  formatWellbeingDuration,
} from '../src/lib/digitalWellbeingEngine.ts';

test('UPI SMS Parser — parses HDFC/SBI/GPay debit & credit alerts accurately', () => {
  const debit = parseUpiOrBankSms(
    'Rs.240.50 debited from A/c XX4321 on 29-11-2026 to Zomato via UPI Ref 612345678901.'
  );
  assert.ok(debit);
  assert.equal(debit.amount, 240.5);
  assert.equal(debit.type, 'expense');
  assert.equal(debit.paymentMethod, 'upi_bank');
  assert.match(debit.merchant.toLowerCase(), /zomato/);
  assert.equal(debit.referenceId, '612345678901');

  const credit = parseUpiOrBankSms('INR 5,000 credited to your A/c from Freelance Client via IMPS.');
  assert.ok(credit);
  assert.equal(credit.type, 'income');
  assert.equal(credit.amount, 5000);
});

test('No-Spend Day Challenge & Cashflow Runway — computes zero-spend days and safe-until date', () => {
  const challenge = computeNoSpendSummary(
    [
      {
        id: 'e1',
        type: 'variable',
        categoryId: 'food',
        amountPaise: 15000,
        date: '2026-11-02',
        description: 'Lunch',
        paymentMethod: 'upi_bank',
        createdAt: '2026-11-02T12:00:00Z',
        updatedAt: '2026-11-02T12:00:00Z',
      },
    ] as any,
    '2026-11-05'
  );
  assert.equal(challenge.noSpendCount, 4);
  assert.equal(challenge.currentStreak, 3);

  const runway = computeCashflowRunway({
    availableBalancePaise: 300000, // ₹3000
    expenses: [
      { id: 'e1', type: 'variable', amountPaise: 10000, date: '2026-11-01' },
      { id: 'e2', type: 'variable', amountPaise: 10000, date: '2026-11-02' },
    ] as any,
    bills: [{ id: 'b1', status: 'UNPAID', amountPaise: 50000, dueDate: '2026-11-10' }] as any,
    subscriptions: [],
    todayStr: '2026-11-05',
  });
  assert.ok(runway.runwayDays !== null && runway.runwayDays > 0);
  assert.ok(runway.safeUntilLabel.length > 0);
});

test('Exam Syllabus Reverse-Planner — computes daily topic quota with revision buffer', () => {
  const plans = computeExamReversePlans({
    exams: [{ id: 'ex1', title: 'DBMS End-Sem', examDate: '2026-12-12', subjectIds: ['CS301'] }] as any,
    topics: Array.from({ length: 10 }, (_, idx) => ({
      id: `t${idx}`,
      subjectCode: 'CS301',
      unit: `Unit ${idx + 1}`,
      topic: `Topic ${idx + 1}`,
      subtopic: `Sub ${idx + 1}`,
      priority: 'High',
      theory: idx < 2,
      practice: idx < 2,
    })) as any,
    todayStr: '2026-11-29',
    revisionBufferDays: 3,
  });
  assert.equal(plans.length, 1);
  assert.equal(plans[0].remainingTopics.length, 8);
  assert.ok(plans[0].dailyQuota >= 1);
});

test('Next Best Action Recommender — prioritizes overdue high-priority tasks and urgent exams', () => {
  const res = computeNextBestActions({
    tasks: [
      { id: 't1', title: 'Submit OS Lab', status: 'todo', priority: 'high', dueDate: '2026-11-28', estimatedPomodoros: 2 },
      { id: 't2', title: 'Read Blog', status: 'todo', priority: 'low', dueDate: '2026-12-10', estimatedPomodoros: 1 },
    ] as any,
    exams: [{ id: 'ex1', title: 'COA Quiz', examDate: '2026-12-01' }] as any,
    revisions: [],
    sessions: [],
    todayStr: '2026-11-29',
    currentHour: 10,
  });
  assert.equal(res.energyLabel, 'Peak Window');
  assert.equal(res.primary.title, 'Submit OS Lab');
});

test('India Finance Power Pack — Payday split, Round-Up Jar, UPI URI, Duplicate & Renewal alerts', () => {
  const split = computePaydaySplit(10000, { needs: 50, wants: 30, savings: 20 });
  assert.equal(split.needsRupees, 5000);
  assert.equal(split.wantsRupees, 3000);
  assert.equal(split.savingsRupees, 2000);

  const jar = computeSpareChangeRoundUp(
    [
      { id: '1', type: 'variable', amountPaise: 14300, date: '2026-11-10' }, // +₹7 to ₹150
      { id: '2', type: 'variable', amountPaise: 5000, date: '2026-11-11' }, // exact ₹50 -> +₹0
    ] as any,
    10,
    '2026-11'
  );
  assert.equal(jar.totalRoundUpPaise, 700);
  assert.equal(jar.eligibleCount, 1);

  assert.equal(isValidUpiVpa('atif@okaxis'), true);
  assert.equal(isValidUpiVpa('invalid-vpa'), false);
  const uri = buildUpiPayUri({ vpa: 'atif@okaxis', payeeName: 'Atif', amountRupees: 250, note: 'Chai' });
  assert.ok(uri.startsWith('upi://pay?'));
  assert.ok(uri.includes('pa=atif%40okaxis'));
  assert.ok(uri.includes('am=250.00'));

  const dups = detectDuplicateExpenses([
    { id: 'a', amountPaise: 19900, date: '2026-11-28', description: 'Spotify' },
    { id: 'b', amountPaise: 19900, date: '2026-11-29', description: 'Spotify' },
  ] as any);
  assert.equal(dups.length, 1);

  const renewals = computeSubscriptionRenewalAlerts(
    [{ id: 's1', name: 'Notion', status: 'active', billingCycle: 'monthly', amountPaise: 40000, nextRenewalDate: '2026-12-01' }] as any,
    '2026-11-29',
    5
  );
  assert.equal(renewals.length, 1);
  assert.equal(renewals[0].daysUntil, 2);
  assert.equal(renewals[0].estimatedAnnualSwitchSavingsPaise, 80000);
});

test('Correlations, FocusFlow Wrapped, Obsidian Export & AES-256 Encrypted Vault round-trip', async () => {
  const corrs = computeCrossDomainCorrelations({
    sessions: [
      { id: 's1', mode: 'work', completed: true, durationMinutes: 60, startedAt: '2026-11-28T10:00:00Z' },
    ] as any,
    tasks: [{ id: 't1', status: 'completed', title: 'DSA Graph' }] as any,
    habits: [],
    expenses: [],
  });
  assert.ok(corrs.length >= 1);

  const wrapped = buildFocusFlowWrapped({
    sessions: [{ id: 's1', mode: 'work', completed: true, durationMinutes: 120, startedAt: '2026-11-28T10:00:00Z' }] as any,
    tasks: [{ id: 't1', status: 'completed', title: 'Task 1' }] as any,
    expenses: [{ id: 'e1', amountPaise: 20000, date: '2026-11-28' }] as any,
    incomes: [{ id: 'i1', amountPaise: 100000, date: '2026-11-01' }] as any,
  });
  assert.equal(wrapped.totalFocusHours, 2);
  assert.equal(wrapped.savingsRatePct, 80);
  assert.equal(wrapped.slides.length, 5);

  const md = buildObsidianDailyNoteMarkdown({
    dateStr: '2026-11-29',
    tasks: [{ id: 't1', status: 'completed', title: 'Finish DBMS', completedAt: '2026-11-29T12:00:00Z' }] as any,
    sessions: [],
    habits: [],
    expenses: [{ id: 'e1', amountPaise: 12000, date: '2026-11-29', description: 'Coffee' }] as any,
  });
  assert.ok(md.includes('date: 2026-11-29'));
  assert.ok(md.includes('- [x] Finish DBMS'));

  const env = await encryptWorkspaceVault({ hello: 'focusflow', count: 42 }, 'super-secret-key');
  assert.equal(env.format, 'ffvault-v1');
  const dec = await decryptWorkspaceVault<{ hello: string; count: number }>(env, 'super-secret-key');
  assert.deepEqual(dec, { hello: 'focusflow', count: 42 });
});

test('Digital Wellbeing Engine — smart YouTube/domain classification & Focus Integrity score', () => {
  assert.equal(classifyDomainAndTitle('github.com'), 'study');
  assert.equal(classifyDomainAndTitle('instagram.com'), 'social');
  assert.equal(
    classifyDomainAndTitle('youtube.com', 'DBMS Normalization One Shot Lecture', 'https://youtube.com/watch?v=abc'),
    'study'
  );
  assert.equal(
    classifyDomainAndTitle('youtube.com', 'Funny clip', 'https://youtube.com/shorts/xyz'),
    'entertainment'
  );
  assert.equal(classifyDomainAndTitle('youtube.com', 'Random Vlog', 'https://youtube.com/watch?v=123'), 'neutral');

  const summary = computeDailyWellbeingSummary({
    events: [
      {
        id: 'w1',
        dateStr: '2026-11-29',
        startedAt: '2026-11-29T10:00:00Z',
        endedAt: '2026-11-29T10:10:00Z',
        durationSeconds: 600,
        category: 'waste',
        source: 'visibility',
      },
    ],
    extensionSnapshot: {
      dateStr: '2026-11-29',
      syncedAt: '2026-11-29T10:15:00Z',
      domains: [
        { domain: 'leetcode.com', seconds: 900, category: 'study', visits: 2 },
        { domain: 'instagram.com', seconds: 600, category: 'waste', visits: 3 },
      ],
      shieldEnabled: true,
    },
    focusMinutesToday: 60,
    dateStr: '2026-11-29',
  });

  assert.equal(summary.studyAwaySeconds, 900);
  assert.equal(summary.wasteSeconds, 600);
  assert.equal(summary.extensionConnected, true);
  assert.equal(summary.shieldEnabled, true);
  assert.equal(summary.focusIntegrityPct, 86);
  assert.equal(formatWellbeingDuration(900), '15m');
});
