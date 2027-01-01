import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { focusRouter } from '../server/routes/focus.routes.ts';
import { dbService } from '../server/db.ts';
import { awardAuthoritativeXP } from '../server/gamificationService.ts';
import {
  clearMemoryUnifiedStatesForTests,
  loadUnifiedServerState,
  recordServerUnifiedEvent,
} from '../server/unifiedRpgServerService.ts';

async function withFocusServer(
  userId: string,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { auth?: { userId: string } }).auth = { userId };
    next();
  });
  app.use('/api', focusRouter);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}/api`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('P1 Security: Focus routes reject forged live_timer, import, backdated, and instant-completion sessions from XP & RPG rewards', async () => {
  clearMemoryUnifiedStatesForTests();
  const uid = `u_focus_sec_${Date.now()}`;
  const db = dbService.getRaw();
  db.users.push({
    id: uid,
    name: 'Focus Sec User',
    email: 'focussec@test.com',
    createdAt: '2027-01-01T00:00:00.000Z',
  } as any);

  await withFocusServer(uid, async (baseUrl) => {
    // 1. Forged direct completed POST claiming source: 'live_timer'
    const forgedRes = await fetch(`${baseUrl}/focus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'work',
        source: 'live_timer',
        durationMinutes: 60,
        durationSeconds: 3600,
        actualDurationSeconds: 3600,
        completed: true,
        status: 'completed',
        endReason: 'completed',
      }),
    });
    assert.equal(forgedRes.status, 201);
    const forgedSession = (await forgedRes.json()) as any;
    assert.equal(forgedSession.serverVerified, false);
    assert.equal(forgedSession.source, 'unverified_direct');

    // 2. Forged import session
    const importRes = await fetch(`${baseUrl}/focus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'work',
        source: 'import',
        durationMinutes: 45,
        durationSeconds: 2700,
        actualDurationSeconds: 2700,
        completed: true,
        status: 'completed',
      }),
    });
    assert.equal(importRes.status, 201);
    const importSession = (await importRes.json()) as any;
    assert.equal(importSession.serverVerified, false);
    assert.equal(importSession.source, 'import');

    // 3. Backdated completed POST (client claims startedAt 2 hours ago)
    const twoHoursAgo = new Date(Date.now() - 2 * 3600_000).toISOString();
    const backdatedRes = await fetch(`${baseUrl}/focus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'work',
        source: 'live_timer',
        durationMinutes: 60,
        durationSeconds: 3600,
        actualDurationSeconds: 3600,
        completed: true,
        status: 'completed',
        startedAt: twoHoursAgo,
        endedAt: new Date().toISOString(),
      }),
    });
    assert.equal(backdatedRes.status, 201);
    const backdatedSession = (await backdatedRes.json()) as any;
    assert.equal(backdatedSession.serverVerified, false);

    // 4. Instant completion: start in_progress then immediately PATCH completed: true
    const startRes = await fetch(`${baseUrl}/focus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: `foc_instant_${Date.now()}`,
        mode: 'work',
        durationMinutes: 60,
        durationSeconds: 3600,
        completed: false,
        status: 'in_progress',
      }),
    });
    assert.equal(startRes.status, 201);
    const started = (await startRes.json()) as any;
    const instantPatchRes = await fetch(`${baseUrl}/focus/sessions/${encodeURIComponent(started.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        completed: true,
        status: 'completed',
        actualDurationSeconds: 3600,
        endReason: 'completed',
      }),
    });
    assert.equal(instantPatchRes.status, 200);
    const instantSession = (await instantPatchRes.json()) as any;
    assert.equal(instantSession.serverVerified, false);
    assert.ok(instantSession.actualDurationSeconds <= 20, 'actualDurationSeconds must be clamped to server elapsed time');

    // None of the 4 forged/instant sessions may earn Legacy XP or Unified RPG rewards
    for (const badId of [forgedSession.id, importSession.id, backdatedSession.id, instantSession.id]) {
      const xp = awardAuthoritativeXP(db, uid, {
        eventId: `xp_${badId}`,
        source: 'focus_session',
        sourceId: badId,
      });
      assert.equal(xp.awarded, false, `Legacy XP must reject ${badId}`);

      const rpg = await recordServerUnifiedEvent(db, uid, {
        eventId: `rpg_${badId}`,
        sourceKey: `focus:${badId}`,
        ownerUid: uid,
        type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
        sourceRecordId: badId,
        occurredAt: new Date().toISOString(),
        verified: false,
      });
      assert.equal(rpg.status, 'ineligible', `Unified RPG must reject ${badId}`);
    }

    const unifiedAfterBad = await loadUnifiedServerState(db, uid);
    assert.equal(unifiedAfterBad.character.branchStats.combat.verifiedFocusSessions, 0);
    assert.equal(unifiedAfterBad.wallet.balance, 0);

    // 5. Legitimate session whose serverStartedAt was 30 minutes ago succeeds on PATCH completion
    const legitStartRes = await fetch(`${baseUrl}/focus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: `foc_legit_${Date.now()}`,
        mode: 'work',
        durationMinutes: 30,
        durationSeconds: 1800,
        completed: false,
        status: 'in_progress',
      }),
    });
    assert.equal(legitStartRes.status, 201);
    const legitStarted = (await legitStartRes.json()) as any;
    const storedLegit = db.focusSessions.find((s) => s.id === legitStarted.id)!;
    storedLegit.serverStartedAt = new Date(Date.now() - 30 * 60 * 1000).toISOString();

    const legitPatchRes = await fetch(`${baseUrl}/focus/sessions/${encodeURIComponent(legitStarted.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        completed: true,
        status: 'completed',
        actualDurationSeconds: 1800,
        endReason: 'completed',
      }),
    });
    assert.equal(legitPatchRes.status, 200);
    const legitCompleted = (await legitPatchRes.json()) as any;
    assert.equal(legitCompleted.serverVerified, true);

    const legitXp = awardAuthoritativeXP(db, uid, {
      eventId: `xp_${legitCompleted.id}`,
      source: 'focus_session',
      sourceId: legitCompleted.id,
    });
    assert.equal(legitXp.awarded, true);
    assert.ok(legitXp.xpAdded > 0);
  });
});

test('P1 & P2 Security: rejects Break->Work conversion, concurrent active sessions, unverified task Pomodoro increments, and legacy undefined serverVerified', async () => {
  clearMemoryUnifiedStatesForTests();
  const uid = `u_focus_lock_${Date.now()}`;
  const db = dbService.getRaw();
  db.users.push({
    id: uid,
    name: 'Focus Lock User',
    email: 'focuslock@test.com',
    createdAt: '2027-01-01T00:00:00.000Z',
  } as any);
  db.tasks.push({
    id: 'task_pomo_guard',
    userId: uid,
    title: 'Guarded Task',
    description: '',
    priority: 'medium',
    status: 'todo',
    estimatedPomodoros: 4,
    completedPomodoros: 0,
    dueDate: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  });

  // 1. Legacy session without serverVerified === true is rejected by XP & RPG
  db.focusSessions.push({
    id: 'foc_legacy_no_flag',
    userId: uid,
    taskId: null,
    mode: 'work',
    durationMinutes: 25,
    durationSeconds: 1500,
    completed: true,
    startedAt: '2027-01-01T09:00:00.000Z',
    endedAt: '2027-01-01T09:25:00.000Z',
  });
  const legacyXp = awardAuthoritativeXP(db, uid, {
    eventId: 'xp_legacy_no_flag',
    source: 'focus_session',
    sourceId: 'foc_legacy_no_flag',
  });
  assert.equal(legacyXp.awarded, false);

  await withFocusServer(uid, async (baseUrl) => {
    // 2. Unverified direct completed POST with taskId must NOT increment completedPomodoros
    const unverifiedTaskRes = await fetch(`${baseUrl}/focus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'work',
        taskId: 'task_pomo_guard',
        durationMinutes: 25,
        durationSeconds: 1500,
        completed: true,
        status: 'completed',
      }),
    });
    assert.equal(unverifiedTaskRes.status, 201);
    assert.equal(db.tasks.find((t) => t.id === 'task_pomo_guard')?.completedPomodoros, 0);

    // 3. Start a break session -> converting to mode: 'work' via POST or PATCH returns 409
    const breakId = `foc_break_${Date.now()}`;
    const breakStart = await fetch(`${baseUrl}/focus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: breakId,
        mode: 'short_break',
        durationMinutes: 5,
        durationSeconds: 300,
        completed: false,
        status: 'in_progress',
      }),
    });
    assert.equal(breakStart.status, 201);

    const convertViaPost = await fetch(`${baseUrl}/focus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: breakId,
        mode: 'work',
        durationMinutes: 5,
        durationSeconds: 300,
        completed: true,
        status: 'completed',
      }),
    });
    assert.equal(convertViaPost.status, 409);

    const convertViaPatch = await fetch(`${baseUrl}/focus/sessions/${encodeURIComponent(breakId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'work', completed: true }),
    });
    assert.equal(convertViaPatch.status, 409);

    // 4. Starting a 2nd concurrent in_progress session while breakId is still active returns 409
    const concurrentStart = await fetch(`${baseUrl}/focus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: `foc_concurrent_${Date.now()}`,
        mode: 'work',
        durationMinutes: 25,
        durationSeconds: 1500,
        completed: false,
        status: 'in_progress',
      }),
    });
    assert.equal(concurrentStart.status, 409);

    // Release breakId via PATCH interrupted -> now a new work session can start
    const endBreak = await fetch(`${baseUrl}/focus/sessions/${encodeURIComponent(breakId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'interrupted', completed: false, endReason: 'reset' }),
    });
    assert.equal(endBreak.status, 200);

    const workId = `foc_work_ok_${Date.now()}`;
    const workStart = await fetch(`${baseUrl}/focus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: workId,
        mode: 'work',
        taskId: 'task_pomo_guard',
        durationMinutes: 25,
        durationSeconds: 1500,
        completed: false,
        status: 'in_progress',
      }),
    });
    assert.equal(workStart.status, 201);

    // Simulate 25m elapsed -> complete once -> completedPomodoros becomes 1, toggling false->true never double-counts
    const storedWork = db.focusSessions.find((s) => s.id === workId)!;
    storedWork.serverStartedAt = new Date(Date.now() - 25 * 60 * 1000).toISOString();
    const workDone = await fetch(`${baseUrl}/focus/sessions/${encodeURIComponent(workId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completed: true, status: 'completed', actualDurationSeconds: 1500 }),
    });
    assert.equal(workDone.status, 200);
    assert.equal(db.tasks.find((t) => t.id === 'task_pomo_guard')?.completedPomodoros, 1);

    await fetch(`${baseUrl}/focus/sessions/${encodeURIComponent(workId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completed: false, status: 'interrupted' }),
    });
    await fetch(`${baseUrl}/focus/sessions/${encodeURIComponent(workId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completed: true, status: 'completed' }),
    });
    assert.equal(db.tasks.find((t) => t.id === 'task_pomo_guard')?.completedPomodoros, 1);
  });
});
