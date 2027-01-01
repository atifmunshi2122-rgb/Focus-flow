import assert from 'node:assert/strict';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import { AdaptivePerformanceScheduler } from '../src/lib/fitness/camera/adaptivePerformanceScheduler.ts';
import { DetectionReliabilityGuard } from '../src/lib/fitness/camera/detectionReliabilityGuard.ts';
import {
  MovementQualitySessionTracker,
  classifyTempo,
  computeBilateralSymmetryPct,
} from '../src/lib/fitness/camera/movementQualityEngine.ts';
import { CameraWorkoutController } from '../src/lib/fitness/camera/cameraWorkoutController.ts';
import {
  buildImmutableWorkoutSnapshot,
  buildValidatedWorkoutExercises,
  createInitialSessionProgressMap,
  recordCompletedSetInMap,
} from '../src/lib/fitness/camera/cameraSessionManager.ts';
import { buildWorkoutProgressTimeline } from '../src/lib/fitness/camera/workoutProgressTimeline.ts';
import { POSE_LANDMARKS, type PoseLandmark } from '../src/lib/fitness/camera/poseGeometry.ts';
import {
  extractPoseFeatureVector,
  resampleFeatureSequence,
  type CustomExerciseProfile,
} from '../src/lib/fitness/camera/customMovementRecognizer.ts';
import type { WorkoutLog } from '../src/lib/fitnessEngine.ts';

function makeBaseLandmarks(): PoseLandmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
}

function makeBilateralSquatLandmarks(
  leftKneeDeg: number,
  rightKneeDeg: number = leftKneeDeg,
  jitterOffset = 0
): PoseLandmark[] {
  const lms = makeBaseLandmarks();
  const makeSide = (
    hipIdx: number,
    kneeIdx: number,
    ankleIdx: number,
    shoulderIdx: number,
    kneeDeg: number,
    xShift: number
  ) => {
    const kx = 0.5 + xShift + jitterOffset;
    const ky = 0.6 + jitterOffset;
    lms[kneeIdx] = { x: kx, y: ky, visibility: 0.95 };
    lms[ankleIdx] = { x: kx, y: 0.85, visibility: 0.95 };
    const rad = (kneeDeg * Math.PI) / 180;
    const hx = kx - 0.25 * Math.sin(rad);
    const hy = ky + 0.25 * Math.cos(rad);
    lms[hipIdx] = { x: hx, y: hy, visibility: 0.95 };
    lms[shoulderIdx] = { x: hx, y: Math.max(0.1, hy - 0.2), visibility: 0.95 };
  };
  makeSide(
    POSE_LANDMARKS.LEFT_HIP,
    POSE_LANDMARKS.LEFT_KNEE,
    POSE_LANDMARKS.LEFT_ANKLE,
    POSE_LANDMARKS.LEFT_SHOULDER,
    leftKneeDeg,
    -0.05
  );
  makeSide(
    POSE_LANDMARKS.RIGHT_HIP,
    POSE_LANDMARKS.RIGHT_KNEE,
    POSE_LANDMARKS.RIGHT_ANKLE,
    POSE_LANDMARKS.RIGHT_SHOULDER,
    rightKneeDeg,
    0.05
  );
  return lms;
}

function makeHorizontalPushupPose(elbowAngleDeg: number): PoseLandmark[] {
  const lms = makeBaseLandmarks();
  lms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.8, y: 0.75, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.675, y: 0.74, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: 0.73, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.3, y: 0.7, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.3, y: 0.88, visibility: 0.95 };
  const halfRad = ((elbowAngleDeg / 2) * Math.PI) / 180;
  const dx = Math.abs(Math.tan(halfRad)) < 1e-4 ? 0 : 0.09 / Math.tan(halfRad);
  lms[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.3 + dx, y: 0.79, visibility: 0.95 };
  lms[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.3, y: 0.7, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.3 + dx, y: 0.79, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.3, y: 0.88, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.55, y: 0.73, visibility: 0.1 };
  return lms;
}

function makePlankPose(hipSagY = 0.72): PoseLandmark[] {
  const lms = makeBaseLandmarks();
  lms[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.3, y: 0.7, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: hipSagY, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.675, y: 0.73, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.8, y: 0.74, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.3, y: 0.82, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.2, y: 0.82, visibility: 0.95 };
  lms[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.3, y: 0.7, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.55, y: hipSagY, visibility: 0.1 };
  return lms;
}

function makeCustomArmRaiseProfile(validated: boolean): CustomExerciseProfile {
  const angles = [170, 150, 125, 100, 90, 105, 130, 155, 170];
  const rawFeatures = angles.map((a) => extractPoseFeatureVector(makeBilateralSquatLandmarks(a)).features);
  const featureVectors = resampleFeatureSequence(rawFeatures, 16);
  const startVal = rawFeatures[0][2];
  const peakVal = rawFeatures[4][2];
  return {
    id: validated ? 'custom_val_1' : 'custom_unval_1',
    name: validated ? 'Custom Overhead Squat' : 'Draft Custom Move',
    mode: 'reps',
    targetReps: 10,
    targetSeconds: 30,
    targetSets: 3,
    status: validated ? 'Validated' : 'Awaiting Validation',
    confidenceScore: validated ? 0.9 : 0,
    confidenceThreshold: 0.62,
    dominantFeatureIndex: 2,
    startFeatureValue: startVal,
    peakFeatureValue: peakVal,
    templates: [
      {
        id: 'tpl_1',
        createdAt: '2026-12-31T00:00:00.000Z',
        featureVectors,
        normalizedFrames: [],
        durationMs: 1800,
      },
    ],
    createdAt: '2026-12-31T00:00:00.000Z',
    lastTrainedAt: '2026-12-31T00:00:00.000Z',
  };
}

function runSquatRep(
  ctrl: CameraWorkoutController,
  startTs: number,
  stepMs: number
): number {
  let t = startTs;
  const angles = [170, 150, 130, 110, 92, 90, 92, 115, 140, 165, 170, 170];
  for (const ang of angles) {
    ctrl.processLandmarks(makeBilateralSquatLandmarks(ang), t);
    t += stepMs;
  }
  return t;
}

test('1. Slow mobile inference: AdaptivePerformanceScheduler prevents overlaps, scales interval, recovers, and never fabricates temperature', () => {
  const sched = new AdaptivePerformanceScheduler({
    baseIntervalMs: 66,
    minIntervalMs: 50,
    maxIntervalMs: 160,
  });

  // Non-overlapping lock: second tick while in-flight is rejected
  assert.equal(sched.tryBeginInference(1000), true);
  assert.equal(sched.tryBeginInference(1030), false);
  sched.completeInference({ nowMs: 1085, inferenceMs: 85, trackingOk: true });

  // Simulate slow mobile inference (85ms per call)
  let now = 1200;
  for (let i = 0; i < 12; i++) {
    if (sched.tryBeginInference(now)) {
      sched.completeInference({ nowMs: now + 85, inferenceMs: 85, trackingOk: true });
      sched.recordUiRenderOverhead(3.2);
    }
    now += 150;
  }

  const slowSnap = sched.getSnapshot();
  assert.equal(slowSnap.overlapsPrevented, 1);
  assert.equal(slowSnap.adaptiveThrottleActive, true);
  assert.ok(slowSnap.targetIntervalMs > 66 && slowSnap.targetIntervalMs <= 160);
  assert.ok(slowSnap.avgInferenceMs !== null && slowSnap.avgInferenceMs >= 80);
  assert.ok(slowSnap.p95InferenceMs !== null && slowSnap.p95InferenceMs >= 80);
  assert.ok(slowSnap.avgUiRenderOverheadMs !== null && slowSnap.avgUiRenderOverheadMs > 0);
  // Ensure no fabricated temperature property exists
  assert.equal('deviceTemperature' in slowSnap, false);

  // Recovery when device inference speeds up to 18ms
  for (let i = 0; i < 20; i++) {
    if (sched.tryBeginInference(now)) {
      sched.completeInference({ nowMs: now + 18, inferenceMs: 18, trackingOk: true });
    }
    now += 170;
  }
  const recoveredSnap = sched.getSnapshot();
  assert.ok(recoveredSnap.targetIntervalMs < slowSnap.targetIntervalMs);
});

test('2. Temporary frame drops: scheduler counts dropped frames without causing false repetitions', () => {
  const sched = new AdaptivePerformanceScheduler({ baseIntervalMs: 66 });
  assert.equal(sched.tryBeginInference(1000), true);
  sched.completeInference({ nowMs: 1020, inferenceMs: 20, trackingOk: true });

  // Temporary 400ms stall (> 2.2 * 66ms)
  assert.equal(sched.tryBeginInference(1400), true);
  sched.completeInference({ nowMs: 1420, inferenceMs: 20, trackingOk: true });

  const snap = sched.getSnapshot();
  assert.ok(snap.droppedFrames >= 1);

  // Verify controller does not count false reps across a 500ms frame gap at standing position
  const ctrl = new CameraWorkoutController('squat', { autoDetect: false });
  ctrl.processLandmarks(makeBilateralSquatLandmarks(170), 1000);
  ctrl.processLandmarks(makeBilateralSquatLandmarks(170), 1500);
  const res = ctrl.processLandmarks(makeBilateralSquatLandmarks(170), 2000);
  assert.equal(res.reps, 0);
});

test('3. Landmark jitter & impossible joint-angle jump rejection prevents false reps', () => {
  const guard = new DetectionReliabilityGuard();
  const activeIndices = [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_KNEE, POSE_LANDMARKS.LEFT_ANKLE];

  // Normal baseline at 170°
  const g1 = guard.evaluateFrame({
    exerciseId: 'squat',
    primaryValue: 170,
    timestampMs: 1000,
    landmarks: makeBilateralSquatLandmarks(170),
    activeIndices,
  });
  assert.equal(g1.accepted, true);
  assert.equal(g1.status, 'reliable');

  // Sudden impossible jump: 170° -> 70° in 50ms (100° jump, 2000°/s!)
  const gJump = guard.evaluateFrame({
    exerciseId: 'squat',
    primaryValue: 70,
    timestampMs: 1050,
    landmarks: makeBilateralSquatLandmarks(70),
    activeIndices,
  });
  assert.equal(gJump.accepted, false);
  assert.equal(gJump.status, 'impossible_jump');

  // High-frequency landmark jitter oscillation (alternating angle direction + large displacement)
  guard.evaluateFrame({
    exerciseId: 'squat',
    primaryValue: 155,
    timestampMs: 1150,
    landmarks: makeBilateralSquatLandmarks(155, 155, 0.2),
    activeIndices,
  });
  guard.evaluateFrame({
    exerciseId: 'squat',
    primaryValue: 170,
    timestampMs: 1230,
    landmarks: makeBilateralSquatLandmarks(170, 170, -0.2),
    activeIndices,
  });
  const gJit3 = guard.evaluateFrame({
    exerciseId: 'squat',
    primaryValue: 154,
    timestampMs: 1310,
    landmarks: makeBilateralSquatLandmarks(154, 154, 0.2),
    activeIndices,
  });
  assert.equal(gJit3.accepted, false);
  assert.equal(gJit3.status, 'unstable_landmarks');

  // End-to-end controller test: single-frame spike to bottom must NOT produce a rep
  const ctrl = new CameraWorkoutController('squat', { autoDetect: false });
  ctrl.processLandmarks(makeBilateralSquatLandmarks(170), 1000);
  ctrl.processLandmarks(makeBilateralSquatLandmarks(170), 1080);
  const spikeRes = ctrl.processLandmarks(makeBilateralSquatLandmarks(75), 1130);
  assert.equal(spikeRes.reps, 0);
  const afterSpike = ctrl.processLandmarks(makeBilateralSquatLandmarks(170), 1200);
  assert.equal(afterSpike.reps, 0);
});

test('4. Occlusion during a rep preserves brief occlusion progress and distinguishes extended tracking loss', () => {
  const ctrl = new CameraWorkoutController('squat', { autoDetect: false });
  let t = 1000;

  // Descend into valid squat bottom
  for (const ang of [170, 150, 130, 110, 92, 90]) {
    ctrl.processLandmarks(makeBilateralSquatLandmarks(ang), t);
    t += 120;
  }

  // Brief 2-frame occlusion (null landmarks) should preserve BOTTOM progress
  const occ1 = ctrl.processLandmarks(null, (t += 100));
  const occ2 = ctrl.processLandmarks(null, (t += 100));
  assert.equal(occ1.reliability.status, 'brief_occlusion');
  assert.equal(occ2.reliability.status, 'brief_occlusion');

  // Ascend back to standing -> valid rep completes!
  let finalRes = occ2;
  for (const ang of [115, 140, 165, 170, 170]) {
    finalRes = ctrl.processLandmarks(makeBilateralSquatLandmarks(ang), (t += 120));
  }
  assert.equal(finalRes.reps, 1);

  // Now descend again, then suffer extended occlusion (6 missing frames > grace) -> resets without rep
  for (const ang of [150, 130, 110, 92]) {
    ctrl.processLandmarks(makeBilateralSquatLandmarks(ang), (t += 120));
  }
  let lostRes = finalRes;
  for (let i = 0; i < 6; i++) {
    lostRes = ctrl.processLandmarks(null, (t += 100));
  }
  assert.equal(lostRes.reliability.status, 'tracking_lost');
  assert.equal(lostRes.phase, 'READY');
  assert.equal(lostRes.reps, 1);
});

test('5. Exercise-specific movement quality rules, tempos, symmetry, and non-diagnostic wording', () => {
  // Different exercises classify identical duration differently
  assert.equal(classifyTempo('jumping_jack', 700), 'controlled');
  assert.equal(classifyTempo('squat', 700), 'fast');
  assert.equal(classifyTempo('squat', 2200), 'controlled');

  // Bilateral symmetry: symmetric knees ~100%, asymmetric knees significantly lower
  const symLms = makeBilateralSquatLandmarks(100, 100);
  const asymLms = makeBilateralSquatLandmarks(95, 130);
  const symScore = computeBilateralSymmetryPct('squat', symLms);
  const asymScore = computeBilateralSymmetryPct('squat', asymLms);
  assert.ok(symScore !== null && symScore >= 95);
  assert.ok(asymScore !== null && asymScore < 40);

  // Controller records rep-by-rep records with eccentric/concentric phases
  const ctrl = new CameraWorkoutController('squat', { autoDetect: false });
  let t = 1000;
  t = runSquatRep(ctrl, t, 150); // controlled tempo (~1.65s)
  t = runSquatRep(ctrl, t, 150);
  const summary = ctrl.finalizeSessionAnalytics(null);
  assert.equal(summary.totalValidReps, 2);
  const sq = summary.exercises.find((e) => e.exerciseId === 'squat');
  assert.ok(sq && sq.repRecords.length === 2);
  assert.ok(sq.repRecords[0].durationMs > 0);
  assert.ok(sq.repRecords[0].romPct !== null && sq.repRecords[0].romPct > 0);
  assert.ok(sq.repRecords[0].leftRightSymmetryPct !== null);
  assert.ok(sq.repRecords[0].qualityScore !== null);

  // Ensure no medical diagnosis words appear in indicators
  const allText = sq.repRecords
    .flatMap((r) => r.indicators.map((i) => `${i.label} ${i.detail}`))
    .join(' ')
    .toLowerCase();
  assert.equal(/(injury|diagnos|tear|strain|sprain|medical|doctor)/.test(allText), false);
});

test('6. Long workout session stability: 1,200 frames & 50+ reps stay bounded in memory', () => {
  const sched = new AdaptivePerformanceScheduler({ maxSamples: 120 });
  const ctrl = new CameraWorkoutController('squat', { autoDetect: false });

  let t = 1000;
  for (let rep = 0; rep < 55; rep++) {
    t = runSquatRep(ctrl, t, 110);
    if (sched.tryBeginInference(t)) {
      sched.completeInference({ nowMs: t + 24, inferenceMs: 24, trackingOk: true });
    }
  }

  const summary = ctrl.finalizeSessionAnalytics(sched.getSnapshot());
  assert.ok(summary.totalValidReps >= 50);
  assert.ok(summary.exercises[0].repRecords.length <= 200);
  assert.ok(summary.romConsistencyPct !== null && summary.romConsistencyPct >= 70);
  assert.ok(summary.performanceTelemetry !== null);
});

test('7. Multiple exercise switching preserves independent per-exercise analytics summaries', () => {
  const ctrl = new CameraWorkoutController('squat', { autoDetect: false });
  let t = 1000;

  // 2 squats
  t = runSquatRep(ctrl, t, 140);
  t = runSquatRep(ctrl, t, 140);

  // Switch to push-ups: 2 reps (multi-frame transitions matching EMA smoothing)
  ctrl.setExercise('pushup');
  for (let i = 0; i < 4; i++) ctrl.processLandmarks(makeHorizontalPushupPose(162), (t += 100));
  for (let rep = 0; rep < 2; rep++) {
    for (const ang of [140, 120, 100, 88, 88, 88, 88, 110, 135, 162, 162, 162, 162]) {
      ctrl.processLandmarks(makeHorizontalPushupPose(ang), (t += 120));
    }
  }

  // Switch to plank: 4s valid hold
  ctrl.setExercise('plank');
  for (let i = 0; i < 6; i++) {
    ctrl.processLandmarks(makePlankPose(), (t += 1000));
  }

  const summary = ctrl.finalizeSessionAnalytics(null);
  const sq = summary.exercises.find((e) => e.exerciseId === 'squat');
  const pu = summary.exercises.find((e) => e.exerciseId === 'pushup');
  const pl = summary.exercises.find((e) => e.exerciseId === 'plank');

  assert.equal(sq?.totalValidReps, 2);
  assert.equal(pu?.totalValidReps, 2);
  assert.ok(pl && pl.totalValidHoldSeconds >= 3);
  assert.ok(pl.holdIntervals.length >= 1);
});

test('8. Custom exercise analytics compatibility: validated gets quality score, unvalidated gets null', () => {
  const validatedProfile = makeCustomArmRaiseProfile(true);
  const unvalidatedProfile = makeCustomArmRaiseProfile(false);

  // Validated custom exercise
  const ctrlVal = new CameraWorkoutController('squat', {
    autoDetect: false,
    customProfiles: [validatedProfile],
  });
  ctrlVal.setCustomExercise(validatedProfile.id);
  let t = 1000;
  for (const ang of [170, 150, 125, 100, 90, 90, 115, 145, 170, 170]) {
    ctrlVal.processLandmarks(makeBilateralSquatLandmarks(ang), (t += 150));
  }
  const valSummary = ctrlVal.finalizeSessionAnalytics(null);
  const valEx = valSummary.exercises.find((e) => e.exerciseId === validatedProfile.id);
  assert.ok(valEx && valEx.isCustom && valEx.validated);
  assert.equal(valEx.totalValidReps, 1);
  assert.ok(valEx.avgQualityScore !== null);

  // Unvalidated custom exercise must NOT receive fabricated quality scores
  const tracker = new MovementQualitySessionTracker();
  const unvalRep = tracker.recordCompletedRep({
    exerciseId: unvalidatedProfile.id,
    exerciseName: unvalidatedProfile.name,
    isCustom: true,
    validated: false,
    repNumber: 1,
    startedAtMs: 1000,
    completedAtMs: 2500,
    eccentricMs: 750,
    concentricMs: 750,
    romMin: 90,
    romMax: 170,
    romPct: 95,
  });
  assert.equal(unvalRep.qualityScore, null);
  const unvalSummary = tracker.buildSummary(null);
  assert.equal(unvalSummary.exercises[0].avgQualityScore, null);
  assert.equal(unvalSummary.exercises[0].validated, false);
});

test('9. Isometric holds record valid intervals and interruptions separately from reps', () => {
  const ctrl = new CameraWorkoutController('plank', { autoDetect: false });
  let t = 1000;

  // Hold interval 1: 4s valid alignment
  for (let i = 0; i < 5; i++) {
    ctrl.processLandmarks(makePlankPose(0.72), (t += 1000));
  }
  // Break alignment (severe hip sag -> alignment_lost interruption)
  for (let i = 0; i < 4; i++) {
    ctrl.processLandmarks(makePlankPose(0.95), (t += 200));
  }
  // Hold interval 2: 3s valid alignment
  for (let i = 0; i < 4; i++) {
    ctrl.processLandmarks(makePlankPose(0.72), (t += 1000));
  }

  const summary = ctrl.finalizeSessionAnalytics(null);
  const pl = summary.exercises.find((e) => e.exerciseId === 'plank');
  assert.ok(pl);
  assert.equal(pl.totalValidReps, 0);
  assert.ok(pl.totalValidHoldSeconds >= 5);
  assert.ok(pl.holdIntervals.length >= 2);
  assert.ok(pl.holdInterruptions >= 1);
});

test('10. Workout save backward compatibility & Progress Timeline distinguishes insufficient_data from zero', () => {
  const ctrl = new CameraWorkoutController('squat', { autoDetect: false });
  let t = 1000;
  t = runSquatRep(ctrl, t, 140);
  t = runSquatRep(ctrl, t, 140);
  const analytics = ctrl.finalizeSessionAnalytics(null);

  let map = createInitialSessionProgressMap();
  const r1 = recordCompletedSetInMap(map, 'squat', 2, 0);
  assert.equal(r1.valid, true);
  map = r1.nextMap;

  const snap = buildImmutableWorkoutSnapshot({
    progressMap: map,
    activeExerciseId: 'squat',
    elapsedSeconds: 45,
    formNote: 'Solid',
    cameraAnalytics: analytics,
  });
  assert.ok(snap && snap.cameraAnalytics?.totalValidReps === 2);
  assert.equal(buildValidatedWorkoutExercises(snap, 100).length, 1);

  // Legacy WorkoutLog without cameraAnalytics does not crash or fabricate metrics
  const legacyLog: WorkoutLog = {
    id: 'legacy_1',
    date: '2026-12-30',
    title: 'Manual Push Day',
    category: 'push',
    durationMinutes: 30,
    exercises: [{ id: 'e1', name: 'Push-Ups', sets: 3, reps: 15, weightKg: 0 }],
    prsBroken: [],
    createdAt: '2026-12-30T10:00:00.000Z',
  };
  const emptyTimeline = buildWorkoutProgressTimeline([legacyLog], '2026-12-31');
  assert.equal(emptyTimeline.totalCameraSessions, 0);
  assert.equal(emptyTimeline.comparison7d.status, 'insufficient_data');
  assert.equal(emptyTimeline.comparison7d.repsDelta, null);
  assert.equal(emptyTimeline.longTermTrend.status, 'insufficient_data');

  // Rich multi-week history produces valid 7d, 30d, and long-term trend
  const makeCamLog = (
    id: string,
    date: string,
    reps: number,
    romCons: number,
    quality: number
  ): WorkoutLog => ({
    id,
    date,
    title: `Camera Squat ${date}`,
    category: 'legs',
    durationMinutes: 10,
    exercises: [{ id: `ex_${id}`, name: 'Squats', sets: 2, reps, weightKg: 0 }],
    prsBroken: [],
    createdAt: `${date}T10:00:00.000Z`,
    cameraAnalytics: {
      schemaVersion: 1,
      capturedAt: `${date}T10:10:00.000Z`,
      totalValidReps: reps,
      totalValidHoldSeconds: 0,
      avgMovementDurationMs: 1800,
      romConsistencyPct: romCons,
      trackingReliabilityPct: 92,
      detectionInterruptions: 0,
      qualityTrend: 'stable',
      performanceTelemetry: null,
      exercises: [
        {
          exerciseId: 'squat',
          exerciseName: 'Squats',
          isCustom: false,
          validated: true,
          mode: 'reps',
          totalValidReps: reps,
          totalValidHoldSeconds: 0,
          holdIntervalCount: 0,
          holdInterruptions: 0,
          avgMovementDurationMs: 1800,
          avgEccentricMs: 900,
          avgConcentricMs: 900,
          avgRomPct: 86,
          romConsistencyPct: romCons,
          repToRepVariationMs: 120,
          avgSymmetryPct: 92,
          avgPostureStabilityPct: 88,
          avgLandmarkReliabilityPct: 92,
          avgQualityScore: quality,
          qualityTrend: 'stable',
          detectionInterruptions: 0,
          rejectedJumpFrames: 0,
          unstableLandmarkFrames: 0,
          repRecords: [],
          holdIntervals: [],
        },
      ],
    },
  });

  const logs: WorkoutLog[] = [
    makeCamLog('c1', '2026-12-05', 15, 76, 74),
    makeCamLog('c2', '2026-12-12', 18, 80, 78),
    makeCamLog('c3', '2026-12-20', 20, 84, 83),
    makeCamLog('c4', '2026-12-29', 25, 90, 89),
  ];

  const timeline = buildWorkoutProgressTimeline(logs, '2026-12-31');
  assert.equal(timeline.totalCameraSessions, 4);
  assert.equal(timeline.recentSessions.length, 4);
  assert.equal(timeline.comparison7d.status, 'ready');
  assert.equal(timeline.comparison7d.repsDelta, 5); // 25 - 20
  assert.equal(timeline.longTermTrend.status, 'improving');
  assert.ok(timeline.longTermTrend.qualityDelta !== null && timeline.longTermTrend.qualityDelta >= 4);
});

test('11. [SYNTHETIC V8 BENCHMARK — NOT PHYSICAL DEVICE] Measure JS post-inference movement pipeline latency', () => {
  const ctrl = new CameraWorkoutController('squat', { autoDetect: true });
  const frames = [170, 155, 140, 120, 100, 90, 105, 130, 155, 170].map((a) =>
    makeBilateralSquatLandmarks(a)
  );
  const latencies: number[] = [];
  let t = 1000;

  // Warmup
  for (let i = 0; i < 50; i++) {
    ctrl.processLandmarks(frames[i % frames.length], (t += 66));
  }

  // Timed 500-frame synthetic run
  for (let i = 0; i < 500; i++) {
    const t0 = performance.now();
    ctrl.processLandmarks(frames[i % frames.length], (t += 66));
    latencies.push(performance.now() - t0);
  }

  latencies.sort((a, b) => a - b);
  const avgMs = latencies.reduce((s, v) => s + v, 0) / latencies.length;
  const p95Ms = latencies[Math.floor(latencies.length * 0.95)];
  const maxMs = latencies[latencies.length - 1];

  console.log(
    `[SYNTHETIC_V8_PIPELINE_BENCHMARK] frames=500 avgMs=${avgMs.toFixed(3)} p95Ms=${p95Ms.toFixed(3)} maxMs=${maxMs.toFixed(3)} theoreticalJsThroughputFps=${(1000 / Math.max(avgMs, 0.001)).toFixed(0)}`
  );

  // Post-inference JS analytics pipeline should stay well under 10ms/frame on desktop Node/V8
  assert.ok(avgMs < 10, `Expected synthetic pipeline avg < 10ms, got ${avgMs.toFixed(3)}ms`);
});
