import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createDefaultPersonalRoutineConfig,
  resolvePersonalRoutineForDate,
} from '../src/features/dailyMissionEngine/engine/personalRoutineEngine.ts';
import { planMissionAccountDeletion } from '../src/features/dailyMissionEngine/engine/missionUxAndPrivacy.ts';

test('Bug #12: Yesterday overnight override_block shortens today spillover window', () => {
  const cfg = createDefaultPersonalRoutineConfig('u_overnight');
  cfg.enabled = true;
  cfg.blocks = [
    {
      id: 'sleep_main',
      title: 'Sleep',
      category: 'sleep',
      protectionType: 'hard_block',
      recurrence: 'daily',
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      startTime: '23:00',
      endTime: '07:00',
      enabled: true,
    },
  ];
  // On 2026-12-27, override sleep_main to end at 02:00 instead of 07:00
  cfg.exceptions = [
    {
      id: 'ex_sleep_early',
      date: '2026-12-27',
      type: 'override_block',
      targetBlockId: 'sleep_main',
      overrideBlock: {
        ...cfg.blocks[0],
        endTime: '02:00',
      },
      updatedAt: '2026-12-27T20:00:00.000Z',
    },
  ];

  // Evaluate 2026-12-28 at 02:30 -> yesterday's spillover should end at 02:00 (120 min)
  const resolved = resolvePersonalRoutineForDate(
    cfg,
    null,
    new Date(2026, 11, 28, 2, 30, 0),
    'u_overnight'
  );
  const spillover = resolved.intervals.find((i) => i.id.endsWith(':cont'));
  assert.ok(spillover);
  assert.equal(spillover.endMinute, 120);
});

test('Bug #14: planMissionAccountDeletion covers College, Routine, Class Outcomes, Health, Maintenance & Memory keys', () => {
  const plan = planMissionAccountDeletion('user_xyz');
  const expectedKeys = [
    'ff_seq_rot_v1_user_xyz',
    'ff_mission_exec_v1_user_xyz',
    'ff_life_os_prefs_v1_user_xyz',
    'ff_health_objectives_v1_user_xyz',
    'ff_maintenance_objectives_v1_user_xyz',
    'ff_mission_config_v1_user_xyz',
    'focusflow:college_schedule:user_xyz',
    'focusflow:personal_routine:user_xyz',
    'focusflow:class_outcomes:user_xyz',
    'focusflow:unified_memory_intel:user_xyz',
  ];
  for (const key of expectedKeys) {
    assert.ok(plan.localStorageKeys.includes(key), `Missing deletion key: ${key}`);
  }
});

test('Bugs #10 & #11: Clock ticks dynamically and account switch resets/keys UI state by UID', () => {
  const root = process.cwd();
  const collegePanel = fs.readFileSync(
    path.join(root, 'src/features/dailyMissionEngine/components/CollegeSchedulePanel.tsx'),
    'utf8'
  );
  const missionBoard = fs.readFileSync(
    path.join(root, 'src/features/dailyMissionEngine/components/DailyMissionBoard.tsx'),
    'utf8'
  );
  const outcomePanel = fs.readFileSync(
    path.join(root, 'src/features/dailyMissionEngine/components/ClassOutcomePanel.tsx'),
    'utf8'
  );
  const appTsx = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');

  assert.ok(!collegePanel.includes('useMemo(() => new Date(), [])'));
  assert.ok(collegePanel.includes('setInterval(() => setNow(new Date())'));
  assert.ok(missionBoard.includes('setInterval(() => setNow(new Date())'));
  assert.ok(missionBoard.includes('setCollegeConfig(loadCollegeScheduleConfig(uid))'));
  assert.ok(outcomePanel.includes('setStore(loadClassOutcomeStore(uid))'));
  assert.ok(appTsx.includes("key={`${user?.id || 'guest'}:${currentTab}`}"));
});
