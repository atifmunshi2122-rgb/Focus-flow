import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CustomExerciseRepTracker,
  DtwMovementClassifier,
  analyzeCustomTemplateDynamics,
  computeFeatureDtwDistance,
  dtwDistanceToConfidence,
  extractPoseFeatureVector,
  resampleFeatureSequence,
  validateCustomExerciseProfile,
  type CustomExerciseProfile,
  type PoseFeatureVector,
} from '../src/lib/fitness/camera/customMovementRecognizer.ts';
import {
  clearMemoryCustomExerciseStoreForTest,
  deleteCustomExerciseProfileAsync,
  loadCustomExerciseProfilesAsync,
  upsertCustomExerciseProfileAsync,
} from '../src/lib/fitness/camera/customExerciseStore.ts';
import { POSE_LANDMARKS, type PoseLandmark } from '../src/lib/fitness/camera/poseGeometry.ts';
import { CameraWorkoutController } from '../src/lib/fitness/camera/cameraWorkoutController.ts';
import {
  buildImmutableWorkoutSnapshot,
  buildValidatedWorkoutExercises,
  createInitialSessionProgressMap,
  recordCompletedSetInMap,
} from '../src/lib/fitness/camera/cameraSessionManager.ts';

function makeOverheadSideBendSequence(steps: number, maxTilt = 0.22): PoseLandmark[][] {
  // Unique unsupported movement: standing upright with arms raised horizontally + torso lateral bend
  const seq: PoseLandmark[][] = [];
  for (let i = 0; i < steps; i++) {
    const phase = Math.sin((i / Math.max(1, steps - 1)) * Math.PI); // 0 -> 1 -> 0
    const tilt = phase * maxTilt;
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      visibility: 0.95,
      presence: 0.95,
    }));
    lms[POSE_LANDMARKS.NOSE] = { x: 0.5 + tilt, y: 0.16, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.42 + tilt, y: 0.28, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.58 + tilt, y: 0.28 + tilt * 0.4, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.38 + tilt, y: 0.45, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.62 + tilt, y: 0.45 + tilt * 0.5, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.34 + tilt, y: 0.62 - phase * 0.05, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.66 + tilt, y: 0.62 + phase * 0.08, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.45, y: 0.55, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.55, y: 0.55, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.45, y: 0.73, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.55, y: 0.73, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.45, y: 0.90, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.55, y: 0.90, visibility: 0.95, presence: 0.95 };
    seq.push(lms);
  }
  return seq;
}

function makeDifferentMovementSequence(steps: number): PoseLandmark[][] {
  // Distinct movement: wide sumo stance + hands on hips
  const seq: PoseLandmark[][] = [];
  for (let i = 0; i < steps; i++) {
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      visibility: 0.95,
      presence: 0.95,
    }));
    lms[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.42, y: 0.30, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.58, y: 0.30, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.34, y: 0.45, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.66, y: 0.45, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.43, y: 0.54, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.57, y: 0.54, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.44, y: 0.55, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.56, y: 0.55, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.30, y: 0.90, visibility: 0.95, presence: 0.95 };
    lms[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.70, y: 0.90, visibility: 0.95, presence: 0.95 };
    seq.push(lms);
  }
  return seq;
}

function buildTrainedProfile(id: string, name: string, mode: 'reps' | 'isometric' = 'reps'): CustomExerciseProfile {
  const demo1 = makeOverheadSideBendSequence(12, 0.22).map(extractPoseFeatureVector);
  const demo2 = makeOverheadSideBendSequence(18, 0.20).map(extractPoseFeatureVector);
  const templates = [
    {
      id: `${id}_t1`,
      createdAt: '2026-12-31T00:00:00.000Z',
      featureVectors: resampleFeatureSequence(demo1.map((d) => d.features), 16),
      normalizedFrames: demo1.map((d) => d.normalizedLandmarks),
      durationMs: 12 * 66,
    },
    {
      id: `${id}_t2`,
      createdAt: '2026-12-31T00:00:00.000Z',
      featureVectors: resampleFeatureSequence(demo2.map((d) => d.features), 16),
      normalizedFrames: demo2.map((d) => d.normalizedLandmarks),
      durationMs: 18 * 66,
    },
  ];
  const dyn = analyzeCustomTemplateDynamics(templates);
  return {
    id,
    name,
    mode,
    targetReps: 10,
    targetSeconds: 20,
    targetSets: 3,
    status: 'Awaiting Validation',
    confidenceScore: 0,
    confidenceThreshold: 0.65,
    dominantFeatureIndex: dyn.dominantFeatureIndex,
    startFeatureValue: dyn.startFeatureValue,
    peakFeatureValue: dyn.peakFeatureValue,
    templates,
    createdAt: '2026-12-31T00:00:00.000Z',
    lastTrainedAt: '2026-12-31T00:00:00.000Z',
  };
}

test('Phase 7: DTW handles variable speeds, validates held-out sequences, and rejects negative/unreliable samples', () => {
  const fastSeq = makeOverheadSideBendSequence(10, 0.21).map((l) => extractPoseFeatureVector(l).features);
  const slowSeq = makeOverheadSideBendSequence(24, 0.21).map((l) => extractPoseFeatureVector(l).features);
  const negSeq = makeDifferentMovementSequence(14).map((l) => extractPoseFeatureVector(l).features);

  const sameSpeedDist = computeFeatureDtwDistance(fastSeq, slowSeq);
  const diffDist = computeFeatureDtwDistance(fastSeq, negSeq);
  assert.ok(sameSpeedDist < diffDist);
  assert.ok(dtwDistanceToConfidence(sameSpeedDist) > 0.7);

  const candidate = buildTrainedProfile('custom_side_bend', 'Overhead Side Bend');
  const posVal: PoseFeatureVector[] = makeOverheadSideBendSequence(15, 0.21).map(extractPoseFeatureVector);
  const negVal: PoseFeatureVector[] = makeDifferentMovementSequence(15).map(extractPoseFeatureVector);

  const valRes = validateCustomExerciseProfile({
    candidate,
    positiveValidationSequences: [posVal],
    negativeSequences: [negVal],
  });
  assert.equal(valRes.status, 'Validated');
  assert.equal(valRes.truePositives, 1);
  assert.equal(valRes.falsePositives, 0);

  // Unreliable when validation fails
  const badVal = validateCustomExerciseProfile({
    candidate,
    positiveValidationSequences: [negVal],
    negativeSequences: [],
  });
  assert.equal(badVal.status, 'Unreliable');

  // Low-confidence sequence rejected by classifier
  const lowConfSeq = posVal.map((f) => ({ ...f, reliability: 0.2 }));
  const cls = new DtwMovementClassifier();
  const lowRes = cls.classify(lowConfSeq, [{ ...candidate, status: 'Validated' }]);
  assert.equal(lowRes.matchedId, null);
});

test('Phase 7: CustomExerciseRepTracker counts complete cycles and isometric holds safely', () => {
  const repProfile = { ...buildTrainedProfile('custom_sb', 'Side Bend', 'reps'), status: 'Validated' as const };
  const tracker = new CustomExerciseRepTracker(repProfile);
  const cycle = makeOverheadSideBendSequence(14, 0.22).map(extractPoseFeatureVector);

  let reps = 0;
  let t = 1000;
  for (const fv of cycle) {
    const res = tracker.step({ featureVector: fv, timestampMs: (t += 100), sequenceConfirmed: true });
    reps = res.reps;
  }
  assert.equal(reps, 1);

  // Isometric hold tracks holdMs when confirmed and pauses when reliability drops
  const isoProfile = { ...buildTrainedProfile('custom_iso', 'T-Hold', 'isometric'), status: 'Validated' as const };
  const isoTracker = new CustomExerciseRepTracker(isoProfile);
  const holdFv = extractPoseFeatureVector(makeOverheadSideBendSequence(5, 0.2)[2]);
  isoTracker.step({ featureVector: holdFv, timestampMs: 1000, sequenceConfirmed: true });
  isoTracker.step({ featureVector: holdFv, timestampMs: 2000, sequenceConfirmed: true });
  assert.equal(isoTracker.getSnapshot().holdMs, 1000);
  isoTracker.step({ featureVector: { ...holdFv, reliability: 0.2 }, timestampMs: 3000, sequenceConfirmed: true });
  assert.equal(isoTracker.getSnapshot().holdMs, 1000);
});

test('Phase 7: Custom exercise store isolates profiles by UID and supports delete', async () => {
  clearMemoryCustomExerciseStoreForTest();
  const pA = { ...buildTrainedProfile('c_a', 'Exercise A'), status: 'Validated' as const };
  const pB = { ...buildTrainedProfile('c_b', 'Exercise B'), status: 'Validated' as const };

  await upsertCustomExerciseProfileAsync('uid_1', pA);
  await upsertCustomExerciseProfileAsync('uid_2', pB);

  const u1 = await loadCustomExerciseProfilesAsync('uid_1');
  const u2 = await loadCustomExerciseProfilesAsync('uid_2');
  assert.equal(u1.length, 1);
  assert.equal(u1[0].name, 'Exercise A');
  assert.equal(u2.length, 1);
  assert.equal(u2[0].name, 'Exercise B');

  await deleteCustomExerciseProfileAsync('uid_1', 'c_a');
  const u1After = await loadCustomExerciseProfilesAsync('uid_1');
  assert.equal(u1After.length, 0);
  assert.equal((await loadCustomExerciseProfilesAsync('uid_2')).length, 1);
});

test('Phase 7: Controller integrates validated custom exercises into Auto-Detect without overriding disabled/unvalidated profiles', () => {
  const validProfile = { ...buildTrainedProfile('custom_sb', 'Side Bend', 'reps'), status: 'Validated' as const };
  const disabledProfile = { ...buildTrainedProfile('custom_dis', 'Disabled Move', 'reps'), status: 'Disabled' as const };

  const ctrl = new CameraWorkoutController('squat', {
    autoDetect: true,
    customProfiles: [validProfile, disabledProfile],
  });

  const seq = makeOverheadSideBendSequence(14, 0.22);
  let t = 1000;
  let lastRes = ctrl.processLandmarks(seq[0], t);
  for (let i = 1; i < seq.length; i++) {
    lastRes = ctrl.processLandmarks(seq[i], (t += 100));
  }
  // Needs >= 3 unknown frames to exit squat before custom DTW triggers
  for (const frame of seq) {
    lastRes = ctrl.processLandmarks(frame, (t += 100));
  }

  assert.equal(lastRes.activeCustomExerciseId, 'custom_sb');
  assert.equal(lastRes.activeCustomExerciseName, 'Side Bend');
  assert.ok(lastRes.sessionCounters.some((c) => c.exerciseId === 'custom_sb' && c.isCustom));
});

test('Phase 7: Per-exercise counters & recalibration preserve Sit-up:1, Push-up:2, Custom A:3, Squat:4', async () => {
  const customA = { ...buildTrainedProfile('custom_a', 'Custom Exercise A', 'reps'), status: 'Validated' as const };
  let map = createInitialSessionProgressMap([customA]);

  map = recordCompletedSetInMap(map, 'situp', 1, 0).nextMap;
  map = recordCompletedSetInMap(map, 'pushup', 2, 0).nextMap;
  map = recordCompletedSetInMap(map, 'custom_a', 3, 0, customA).nextMap;
  map = recordCompletedSetInMap(map, 'squat', 4, 0).nextMap;

  const snap = buildImmutableWorkoutSnapshot({
    progressMap: map,
    activeExerciseId: 'squat',
    elapsedSeconds: 240,
    formNote: 'Great',
  });
  assert.ok(snap !== null);
  assert.equal(snap.exercises.length, 4);
  const persisted = buildValidatedWorkoutExercises(snap, 5555);
  assert.equal(persisted.find((e) => e.name === 'Sit-ups')?.reps, 1);
  assert.equal(persisted.find((e) => e.name === 'Push-ups')?.reps, 2);
  assert.equal(persisted.find((e) => e.name === 'Custom Exercise A')?.reps, 3);
  assert.equal(persisted.find((e) => e.name === 'Squats')?.reps, 4);

  // Recalibration updates existing profile in store
  clearMemoryCustomExerciseStoreForTest('uid_recal');
  await upsertCustomExerciseProfileAsync('uid_recal', customA);
  const recalibrated = { ...customA, confidenceScore: 0.91, lastTrainedAt: '2026-12-31T12:00:00.000Z' };
  const afterRecal = await upsertCustomExerciseProfileAsync('uid_recal', recalibrated);
  assert.equal(afterRecal.length, 1);
  assert.equal(afterRecal[0].confidenceScore, 0.91);
});

test('P2: unknownSampleCount always equals normalized sequence buffer length (max 30) and clears cleanly', () => {
  const ctrl = new CameraWorkoutController('squat', { autoDetect: true });
  const seq = makeOverheadSideBendSequence(40, 0.22);
  let t = 1000;
  let last = ctrl.processLandmarks(seq[0], t);
  for (let i = 1; i < seq.length; i++) {
    last = ctrl.processLandmarks(seq[i], (t += 100));
  }
  assert.equal(last.unknownMovementDetected, true);
  assert.equal(last.unknownSampleCount, ctrl.getNormalizedSampleSequence().length);
  assert.ok(last.unknownSampleCount > 0 && last.unknownSampleCount <= 30);

  ctrl.clearSampleSequence();
  assert.equal(ctrl.getNormalizedSampleSequence().length, 0);
});
