import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUnifiedLifeHeatmap } from '../src/lib/lifeHeatmapEngine.ts';
import { computeCareerStats, DEFAULT_STARTER_DSA_PROBLEMS } from '../src/lib/careerOsEngine.ts';
import { buildUpiPaymentUri, buildWhatsAppReminderText } from '../src/components/finance/DebtPayoffAndSplitLedger.tsx';
import { computeFocusPurityScore } from '../src/lib/focusPurityEngine.ts';
import { formatCoolingRemaining } from '../src/components/finance/ImpulseCoolingWishlistCard.tsx';
import { parseClozeText } from '../src/components/study/ClozeRecallCard.tsx';
import { computeRemainingHours } from '../src/components/study/PlaylistBookTrackerCard.tsx';
import { computeGadgetMetrics } from '../src/components/finance/GadgetWarrantyCard.tsx';
import { computeGoalPace } from '../src/components/dashboard/NinetyDayGoalRoadmapCard.tsx';

test('Unified Life Heatmap aggregates focus, tasks, habits, workouts and computes No-Spend streak', () => {
  const result = buildUnifiedLifeHeatmap({
    todayStr: '2026-11-29',
    daysCount: 10,
    timeZone: 'Asia/Kolkata',
    sessions: [
      {
        id: 's1',
        userId: 'u1',
        taskId: null,
        mode: 'work',
        durationMinutes: 50,
        durationSeconds: 3000,
        completed: true,
        startedAt: '2026-11-29T10:00:00+05:30',
        endedAt: '2026-11-29T10:50:00+05:30',
      },
    ],
    tasks: [
      {
        id: 't1',
        userId: 'u1',
        title: 'Revise Graphs',
        description: '',
        estimatedPomodoros: 1,
        completedPomodoros: 1,
        priority: 'high',
        category: 'Study',
        status: 'completed',
        dueDate: '2026-11-29',
        completedAt: '2026-11-29T11:00:00+05:30',
        createdAt: '2026-11-29T09:00:00+05:30',
        updatedAt: '2026-11-29T11:00:00+05:30',
      },
    ],
    habits: [
      {
        id: 'h1',
        userId: 'u1',
        title: 'Read 20m',
        category: 'Study',
        color: '#10b981',
        frequency: 'daily',
        targetDaysPerWeek: 7,
        completedDates: ['2026-11-28', '2026-11-29'],
        bestStreakDays: 2,
        createdAt: '2026-11-01',
        updatedAt: '2026-11-29',
      },
    ],
    workouts: [
      {
        id: 'w1',
        date: '2026-11-29',
        title: 'Push Day',
        category: 'push',
        durationMinutes: 35,
        exercises: [],
        prsBroken: [],
        createdAt: '2026-11-29T07:00:00+05:30',
      },
    ],
    expenses: [
      {
        id: 'e1',
        userId: 'u1',
        billId: null,
        type: 'variable',
        categoryId: 'cat_food',
        amountPaise: 25000,
        date: '2026-11-27',
        description: 'Swiggy',
        paymentMethod: 'upi_bank',
        notes: '',
        createdAt: '2026-11-27T18:00:00+05:30',
      },
    ],
  });

  assert.equal(result.days.length, 10);
  const today = result.days[result.days.length - 1];
  assert.equal(today.date, '2026-11-29');
  assert.equal(today.focusMinutes, 50);
  assert.equal(today.tasksCompleted, 1);
  assert.equal(today.habitsCompleted, 1);
  assert.equal(today.workoutsCompleted, 1);
  assert.equal(today.isNoSpendDay, true);
  assert.equal(result.currentLifeStreak, 2);
  // 2026-11-27 had an expense, so 2026-11-28 and 2026-11-29 are 2 consecutive no-spend days
  assert.equal(result.noSpend.currentStreakDays, 2);
  assert.equal(result.noSpend.avgDailyVariableSpendPaise, 25000);
});

test('Career OS stats track pipeline, offers, and DSA progress', () => {
  const stats = computeCareerStats(
    {
      applications: [
        {
          id: 'a1',
          company: 'Razorpay',
          role: 'SDE Intern',
          location: 'Bengaluru',
          stipendOrCtc: '50k/mo',
          stage: 'interview',
          deadline: '',
          notes: '',
          updatedAt: '2026-11-29',
        },
        {
          id: 'a2',
          company: 'Atlassian',
          role: 'SWE Intern',
          location: 'Remote',
          stipendOrCtc: '1L/mo',
          stage: 'offer',
          deadline: '',
          notes: '',
          updatedAt: '2026-11-29',
        },
        {
          id: 'a3',
          company: 'OldCo',
          role: 'Intern',
          location: 'Remote',
          stipendOrCtc: '20k/mo',
          stage: 'rejected',
          deadline: '',
          notes: '',
          updatedAt: '2026-11-29',
        },
      ],
      dsaProblems: DEFAULT_STARTER_DSA_PROBLEMS.map((p, idx) =>
        idx < 3 ? { ...p, solved: true, revisionNeeded: idx === 0 } : p
      ),
    },
    'Asia/Kolkata'
  );

  assert.equal(stats.totalApps, 3);
  assert.equal(stats.activePipeline, 2);
  assert.equal(stats.interviews, 1);
  assert.equal(stats.offers, 1);
  assert.equal(stats.solvedCount, 3);
  assert.equal(stats.revisionCount, 1);
});

test('UPI QR URI and WhatsApp reminder helpers format cleanly', () => {
  const uri = buildUpiPaymentUri({
    upiId: 'atif@okicici',
    payeeName: 'Atif',
    amountPaise: 45000,
    note: 'Cab split',
  });
  assert.ok(uri.startsWith('upi://pay?'));
  assert.ok(uri.includes('pa=atif%40okicici'));
  assert.ok(uri.includes('am=450.00'));
  assert.ok(uri.includes('cu=INR'));

  const msg = buildWhatsAppReminderText({
    friendName: 'Rahul',
    amountFormatted: '₹450.00',
    upiId: 'atif@okicici',
  });
  assert.ok(msg.includes('Rahul'));
  assert.ok(msg.includes('₹450.00'));
  assert.ok(msg.includes('atif@okicici'));
});

test('Focus Purity, Cooling Wishlist, Cloze, Playlist ETA, Gadget CPU & 90-Day Pace helpers', () => {
  assert.equal(computeFocusPurityScore(0), 100);
  assert.equal(computeFocusPurityScore(3), 76);
  assert.equal(computeFocusPurityScore(20), 0);

  assert.equal(formatCoolingRemaining(0), '72h Complete — Decide Now');
  assert.equal(formatCoolingRemaining(3660000), '1h 01m left');

  const cloze = parseClozeText('Formula {{AMAT}} and **BCNF**');
  assert.equal(cloze.filter((s) => s.type === 'blank').length, 2);

  assert.equal(
    computeRemainingHours(
      { id: 'm1', kind: 'playlist', title: 'COA', completedUnits: 4, totalUnits: 10, minsPerUnit: 30 },
      1.5
    ),
    2
  );

  const g = computeGadgetMetrics(
    { id: 'g1', name: 'Laptop', pricePaise: 6000000, purchaseDate: '2026-11-20', warrantyUntil: '2026-12-05' },
    '2026-11-29'
  );
  assert.equal(g.daysOwned, 10);
  assert.equal(g.costPerUsePaise, 600000);
  assert.equal(g.warrantyDaysLeft, 6);

  const pace = computeGoalPace(
    { id: 'p1', title: 'DSA', target: 90, current: 15, unit: 'qs', startDate: '2026-11-20', horizonDays: 90 },
    '2026-11-29'
  );
  assert.equal(pace.elapsedDays, 10);
  assert.equal(pace.onTrack, true);
  assert.equal(pace.delta, 5);
});
