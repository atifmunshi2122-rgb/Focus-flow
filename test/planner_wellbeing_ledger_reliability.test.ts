import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { detectScheduleConflicts } from '../src/lib/calendarConflict.ts';
import type { Task, TimeBlock } from '../src/types/index.ts';

test('1. detectScheduleConflicts identifies overlapping TimeBlocks and same-day Task deadlines', () => {
  const blocks: TimeBlock[] = [
    {
      id: 'tb-1',
      userId: 'u1',
      date: '2026-12-30',
      title: 'Morning DSA',
      startMinute: 540,
      endMinute: 600,
      category: 'study',
      completed: false,
      createdAt: '2026-12-30T00:00:00Z',
      updatedAt: '2026-12-30T00:00:00Z',
    },
  ];
  const tasks: Task[] = [
    {
      id: 't-1',
      userId: 'u1',
      title: 'Submit OS Lab',
      status: 'todo',
      priority: 'high',
      dueDate: '2026-12-30',
      createdAt: '2026-12-29T00:00:00Z',
      updatedAt: '2026-12-29T00:00:00Z',
    } as Task,
  ];

  const conflicts = detectScheduleConflicts({
    dateStr: '2026-12-30',
    startMinute: 570,
    endMinute: 630,
    timeBlocks: blocks,
    tasks,
  });

  assert.equal(conflicts.length, 2);
  assert.equal(conflicts[0].kind, 'time_block_overlap');
  assert.equal(conflicts[1].kind, 'task_deadline_overlap');

  const noOverlap = detectScheduleConflicts({
    dateStr: '2026-12-30',
    startMinute: 600,
    endMinute: 660,
    timeBlocks: blocks,
    tasks: [],
  });
  assert.equal(noOverlap.length, 0);
});

test('2. SmartPlannerHubView uses configured timezone getZonedDateParts and awaits sync status', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/planner/SmartPlannerHubView.tsx'),
    'utf8'
  );
  assert.ok(src.includes('getZonedDateParts(startD, timezone)'));
  assert.ok(src.includes('getZonedDateParts(endD, timezone)'));
  assert.ok(src.includes('failedSyncSessions'));
  assert.ok(src.includes('lastSyncStats'));
  assert.equal(src.includes('startD.getHours()'), false);
});

test('3. DigitalWellbeingModuleView resets daily/UID state and guards async device/focus loads', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/focus/DigitalWellbeingModuleView.tsx'),
    'utf8'
  );
  assert.ok(src.includes('devicesSeqRef'));
  assert.ok(src.includes('focusSeqRef'));
  assert.ok(src.includes('taxSyncStatus'));
  assert.ok(src.includes('[activeUid, todayStr]'));
});

test('4. TransactionsLedger uses sequence guard and avoids duplicate loadTransactions on edit', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/finance/TransactionsLedger.tsx'),
    'utf8'
  );
  assert.ok(src.includes('ledgerSeqRef'));
  assert.ok(src.includes('if (seq !== ledgerSeqRef.current) return;'));
  assert.ok(src.includes('if (!editingTx || isSavingEdit) return;'));
});
