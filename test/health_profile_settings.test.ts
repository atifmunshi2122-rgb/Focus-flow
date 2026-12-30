import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultHealthSystemState,
  HEALTH_DAY_OPTIONS,
  HEALTH_EQUIPMENT_OPTIONS,
  HEALTH_GOAL_OPTIONS,
  HEALTH_LIMITATION_OPTIONS,
  loadHealthSystemState,
  saveHealthSystemState,
  validateHealthSystemBackupPayload,
} from '../src/lib/fitness/healthSystemEngine.ts';
import { computeBodyMetrics } from '../src/lib/fitnessEngine.ts';

test('Health System config option tables cover all canonical choices', () => {
  assert.equal(HEALTH_DAY_OPTIONS.length, 7);
  assert.equal(HEALTH_GOAL_OPTIONS.length, 4);
  assert.ok(HEALTH_EQUIPMENT_OPTIONS.some((e) => e.id === 'bodyweight'));
  assert.ok(HEALTH_LIMITATION_OPTIONS.some((l) => l.id === 'none'));
  assert.ok(HEALTH_LIMITATION_OPTIONS.some((l) => l.id === 'knees'));
});

test('validateHealthSystemBackupPayload accepts valid backup and preserves lastBackupExportAt', () => {
  const base = defaultHealthSystemState();
  base.profile.codename = 'ShadowMonarch';
  base.profile.role = 'student';
  base.profile.goal = 'strength';
  base.profile.trainingDaysOfWeek = ['mon', 'wed', 'fri'];
  base.profile.trainingDaysPerWeek = 3;
  base.lastBackupExportAt = '2026-12-30T10:00:00.000Z';

  const result = validateHealthSystemBackupPayload(JSON.stringify(base));
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.state.profile.codename, 'ShadowMonarch');
    assert.equal(result.state.profile.role, 'student');
    assert.equal(result.state.profile.goal, 'strength');
    assert.deepEqual(result.state.profile.trainingDaysOfWeek, ['mon', 'wed', 'fri']);
    assert.equal(result.state.lastBackupExportAt, '2026-12-30T10:00:00.000Z');
  }
});

test('validateHealthSystemBackupPayload rejects empty, malformed, missing profile, or negative coins', () => {
  assert.equal(validateHealthSystemBackupPayload('').ok, false);
  assert.equal(validateHealthSystemBackupPayload('{not-json').ok, false);
  assert.equal(validateHealthSystemBackupPayload('[]').ok, false);
  assert.equal(validateHealthSystemBackupPayload('{"schemaVersion":2}').ok, false);

  const negativeCoins = defaultHealthSystemState();
  negativeCoins.systemCoinsSpent = -10;
  const negResult = validateHealthSystemBackupPayload(JSON.stringify(negativeCoins));
  assert.equal(negResult.ok, false);
});

test('saveHealthSystemState and loadHealthSystemState isolate preferences per UID and guest', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };

  try {
    const stateA = defaultHealthSystemState();
    stateA.profile.codename = 'HunterA';
    stateA.profile.role = 'student';
    stateA.profile.goal = 'endurance';

    const stateB = defaultHealthSystemState();
    stateB.profile.codename = 'HunterB';
    stateB.profile.role = 'general';
    stateB.profile.goal = 'fat_loss';

    saveHealthSystemState('uid-alpha', stateA);
    saveHealthSystemState('uid-beta', stateB);

    const loadedA = loadHealthSystemState('uid-alpha');
    const loadedB = loadHealthSystemState('uid-beta');
    const loadedGuest = loadHealthSystemState(null);

    assert.equal(loadedA.profile.codename, 'HunterA');
    assert.equal(loadedA.profile.role, 'student');
    assert.equal(loadedB.profile.codename, 'HunterB');
    assert.equal(loadedB.profile.goal, 'fat_loss');
    assert.notEqual(loadedGuest.profile.codename, 'HunterA');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('computeBodyMetrics calculates BMI, BMR, TDEE, and full Protein/Carbs/Fat macro split safely', () => {
  const res = computeBodyMetrics({
    heightCm: 175,
    weightKg: 70,
    age: 24,
    sex: 'male',
    activityLevel: 'moderate',
    goal: 'maintain',
    waterTargetMl: 3000,
    stepsTarget: 8000,
  });

  assert.equal(res.bmi, 22.9);
  assert.equal(res.bmiCategory, 'Normal');
  assert.ok(res.bmr > 1500);
  assert.ok(res.tdee > res.bmr);
  assert.equal(res.targetCalories, res.tdee);
  assert.equal(res.proteinGrams, Math.round(70 * 1.6));
  assert.ok(res.fatGrams >= 20);
  assert.ok(res.carbsGrams > 0);

  // Invalid / negative inputs fall back safely instead of producing extreme BMI
  const clamped = computeBodyMetrics({
    heightCm: -10,
    weightKg: 0,
    age: 2,
    sex: 'female',
    activityLevel: 'sedentary',
    goal: 'cut',
    waterTargetMl: 3000,
    stepsTarget: 8000,
  });
  assert.equal(clamped.bmi, 22.5);
  assert.ok(clamped.targetCalories >= 1200);
});
