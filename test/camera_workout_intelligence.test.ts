import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { securityHeaders } from '../server/security.ts';
import {
  TemporalExerciseRecognizer,
  normalizePoseSequenceFrame,
} from '../src/lib/fitness/camera/temporalRecognizer.ts';
import {
  buildImmutableWorkoutSnapshot,
  buildValidatedWorkoutExercises,
  createInitialSessionProgressMap,
  recordCompletedSetInMap,
} from '../src/lib/fitness/camera/cameraSessionManager.ts';
import {
  computeExerciseScore,
  formatWorkoutExerciseMetric,
} from '../src/lib/fitnessEngine.ts';
import { computeBenchmarkStrengthScorePct } from '../src/lib/fitness/systemRadarMetrics.ts';
import {
  analyzeBodyFramingAndEnvironment,
  classifyMovementStability,
} from '../src/lib/fitness/camera/smartFraming.ts';
import { CalibrationSessionCollector } from '../src/lib/fitness/camera/personalCalibration.ts';
import {
  CameraWorkoutController,
  classifyCameraError,
} from '../src/lib/fitness/camera/cameraWorkoutController.ts';
import {
  EXERCISE_DETECTOR_REGISTRY,
  detectBestExercise,
} from '../src/lib/fitness/camera/exerciseDetectorRegistry.ts';
import {
  defaultHealthSystemState,
  migrateHealthSystemState,
} from '../src/lib/fitness/healthSystemEngine.ts';
import {
  POSE_LANDMARKS,
  calculateHybridJointAngle,
  calculateJointAngle,
  calculateJointAngle3D,
  evaluateFraming,
  hasMinimumVisibility,
  smoothLandmarks,
  type PoseLandmark,
} from '../src/lib/fitness/camera/poseGeometry.ts';
import { evaluatePostureFeedback } from '../src/lib/fitness/camera/postureFeedbackEngine.ts';
import { RepCountingStateMachine } from '../src/lib/fitness/camera/repCountingStateMachine.ts';

function makeBaseLandmarks(): PoseLandmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
}

function makeSquatLandmarks(kneeAngleDeg: number): PoseLandmark[] {
  const lms = makeBaseLandmarks();
  // Knee at (0.5, 0.6), ankle below at (0.5, 0.85)
  lms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.5, y: 0.6, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.5, y: 0.85, visibility: 0.95 };
  const rad = (kneeAngleDeg * Math.PI) / 180;
  // Vector knee->ankle is (0, +0.25); rotate by rad to place hip
  const hx = 0.5 - 0.25 * Math.sin(rad);
  const hy = 0.6 + 0.25 * Math.cos(rad);
  lms[POSE_LANDMARKS.LEFT_HIP] = { x: hx, y: hy, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_SHOULDER] = { x: hx, y: Math.max(0.1, hy - 0.2), visibility: 0.95 };
  // Hide right side so left side is deterministically picked
  lms[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.5, y: 0.5, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.5, y: 0.6, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.5, y: 0.85, visibility: 0.1 };
  return lms;
}

test('PoseGeometry calculates exact joint angles, handles invalid inputs, and checks visibility/framing', () => {
  const angle90 = calculateJointAngle({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 });
  assert.ok(angle90 !== null && Math.abs(angle90 - 90) < 1e-6);

  const angle180 = calculateJointAngle({ x: 0, y: -1 }, { x: 0, y: 0 }, { x: 0, y: 1 });
  assert.ok(angle180 !== null && Math.abs(angle180 - 180) < 1e-6);

  assert.equal(calculateJointAngle({ x: Number.NaN, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }), null);
  assert.equal(calculateJointAngle({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }), null);
  assert.equal(calculateJointAngle(null, { x: 0, y: 0 }, { x: 1, y: 0 }), null);

  const lms = makeBaseLandmarks();
  lms[POSE_LANDMARKS.LEFT_KNEE].visibility = 0.2;
  assert.equal(hasMinimumVisibility(lms, [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_KNEE], 0.5), false);

  const smoothed = smoothLandmarks(
    [{ x: 0.2, y: 0.2, visibility: 0.9 }],
    [{ x: 0.6, y: 0.6, visibility: 0.9 }],
    0.5
  );
  assert.ok(Math.abs(smoothed[0].x - 0.4) < 1e-6);

  lms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.01, y: 0.5, visibility: 0.9 };
  assert.equal(evaluateFraming(lms, [POSE_LANDMARKS.LEFT_HIP]), 'out_of_frame');
});

test('RepCountingStateMachine counts complete squat and rejects incomplete squats & duplicate frames', () => {
  const sm = new RepCountingStateMachine(EXERCISE_DETECTOR_REGISTRY.squat);

  // Incomplete squat: 170 -> 130 -> 165 (never reached bottom <= 105)
  assert.equal(sm.step(170, 0, 1000).repIncremented, false);
  assert.equal(sm.step(130, 50, 1100).snapshot.phase, 'DOWN');
  const incomplete = sm.step(165, 5, 1200);
  assert.equal(incomplete.repIncremented, false);
  assert.equal(incomplete.snapshot.reps, 0);
  assert.equal(incomplete.snapshot.phase, 'READY');

  // Complete squat: 170 -> 130 -> 95 -> 135 -> 165
  sm.step(130, 50, 1400);
  assert.equal(sm.step(95, 95, 1500).snapshot.phase, 'BOTTOM');
  assert.equal(sm.step(135, 45, 1600).snapshot.phase, 'UP');
  const completed = sm.step(165, 5, 2000);
  assert.equal(completed.repIncremented, true);
  assert.equal(completed.snapshot.reps, 1);

  // Duplicate timestamp ignored
  const dup = sm.step(165, 5, 2000);
  assert.equal(dup.repIncremented, false);
  assert.equal(dup.snapshot.reps, 1);

  // Paused ignores movement
  sm.setPaused(true);
  sm.step(130, 50, 2500);
  sm.step(90, 100, 2600);
  const pausedRes = sm.step(165, 5, 3200);
  assert.equal(pausedRes.snapshot.reps, 1);

  // Tracking lost tolerates brief occlusion, then force-reset clears phase without incrementing
  sm.setPaused(false);
  sm.step(130, 50, 3500);
  const briefLost = sm.handleTrackingLost();
  assert.equal(briefLost.trackingLost, true);
  assert.equal(briefLost.phase, 'DOWN');
  const lost = sm.handleTrackingLost(true);
  assert.equal(lost.phase, 'READY');
  assert.equal(lost.reps, 1);
});

test('RepCountingStateMachine supports Push-up, Bicep Curl, and Jumping Jack cycles', () => {
  const pushup = new RepCountingStateMachine(EXERCISE_DETECTOR_REGISTRY.pushup);
  pushup.step(165, 0, 100);
  pushup.step(130, 45, 200);
  pushup.step(90, 95, 300);
  assert.equal(pushup.step(160, 5, 900).snapshot.reps, 1);

  const curl = new RepCountingStateMachine(EXERCISE_DETECTOR_REGISTRY.bicep_curl);
  curl.step(155, 0, 100);
  curl.step(110, 45, 200);
  curl.step(50, 95, 300);
  assert.equal(curl.step(150, 5, 900).snapshot.reps, 1);

  const jack = new RepCountingStateMachine(EXERCISE_DETECTOR_REGISTRY.jumping_jack);
  jack.step(15, 15, 100);
  jack.step(50, 50, 200);
  jack.step(82, 82, 300);
  assert.equal(jack.step(18, 18, 800).snapshot.reps, 1);
});

test('CameraWorkoutController lifecycle stops all tracks and classifies permission/device errors', async () => {
  const permErr = new Error('Denied');
  permErr.name = 'NotAllowedError';
  assert.equal(classifyCameraError(permErr).kind, 'permission_denied');

  const notFoundErr = new Error('Missing');
  notFoundErr.name = 'NotFoundError';
  assert.equal(classifyCameraError(notFoundErr).kind, 'camera_unavailable');

  const ctrl = new CameraWorkoutController('squat');
  let stoppedCount = 0;
  // Inject a mock MediaStream-like object via private field test hook
  (ctrl as unknown as { stream: { getTracks: () => Array<{ stop: () => void }> } }).stream = {
    getTracks: () => [
      { stop: () => { stoppedCount += 1; } },
      { stop: () => { stoppedCount += 1; } },
    ],
  };
  ctrl.stopCamera();
  assert.equal(stoppedCount, 2);
  assert.equal(ctrl.getStream(), null);

  // Process a full squat via controller landmarks (multi-frame stream with EMA smoothing)
  const top = makeSquatLandmarks(170);
  const mid = makeSquatLandmarks(130);
  const bottom = makeSquatLandmarks(92);
  let t = 1000;
  ctrl.processLandmarks(top, (t += 100));
  for (let i = 0; i < 3; i++) ctrl.processLandmarks(mid, (t += 100));
  for (let i = 0; i < 5; i++) ctrl.processLandmarks(bottom, (t += 100));
  for (let i = 0; i < 3; i++) ctrl.processLandmarks(mid, (t += 100));
  let afterTop = ctrl.processLandmarks(top, (t += 100));
  for (let i = 0; i < 5; i++) afterTop = ctrl.processLandmarks(top, (t += 100));
  assert.ok(afterTop.reps >= 1);

  const feedbackLow = evaluatePostureFeedback({
    exerciseId: 'squat',
    trackingOk: false,
    framing: 'out_of_frame',
    phase: 'READY',
    sample: null,
  });
  assert.equal(feedbackLow.severity, 'warning');
});

function makeSitupPose(trunkHipAngleDeg: number): PoseLandmark[] {
  const lms = makeBaseLandmarks();
  // Supine pose: hip at (0.5, 0.78), knee bent at (0.65, 0.62), ankle at (0.8, 0.78)
  lms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.5, y: 0.78, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.65, y: 0.62, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.8, y: 0.78, visibility: 0.95 };
  // Vector hip -> knee is (+0.15, -0.16), angle ~ -46.8 deg. Place shoulder rotated by trunkHipAngleDeg
  const kneeAngle = Math.atan2(-0.16, 0.15);
  const shoulderAngle = kneeAngle - (trunkHipAngleDeg * Math.PI) / 180;
  lms[POSE_LANDMARKS.LEFT_SHOULDER] = {
    x: 0.5 + 0.25 * Math.cos(shoulderAngle),
    y: 0.78 + 0.25 * Math.sin(shoulderAngle),
    visibility: 0.95,
  };
  lms[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.5, y: 0.78, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.65, y: 0.62, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.3, y: 0.75, visibility: 0.1 };
  return lms;
}

function makeHorizontalPushupPose(elbowAngleDeg: number): PoseLandmark[] {
  const lms = makeBaseLandmarks();
  // Horizontal body facing left: ankle (0.8, 0.75), knee (0.675, 0.74), hip (0.55, 0.73), shoulder (0.3, 0.70)
  lms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.8, y: 0.75, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.675, y: 0.74, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: 0.73, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.3, y: 0.7, visibility: 0.95 };
  // Wrist fixed on floor at (0.3, 0.88); place elbow to the right so angle(shoulder, elbow, wrist) = elbowAngleDeg
  lms[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.3, y: 0.88, visibility: 0.95 };
  // For symmetric triangle shoulder(0.3,0.70) - elbow(0.3+dx, 0.79) - wrist(0.3,0.88):
  // half-angle = elbowAngleDeg/2, half-height = 0.09, so dx = 0.09 / tan(half-angle)
  const halfRad = ((elbowAngleDeg / 2) * Math.PI) / 180;
  const dx = Math.abs(Math.tan(halfRad)) < 1e-4 ? 0 : 0.09 / Math.tan(halfRad);
  lms[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.3 + dx, y: 0.79, visibility: 0.95 };
  lms[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.3, y: 0.7, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.3 + dx, y: 0.79, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.3, y: 0.88, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.55, y: 0.73, visibility: 0.1 };
  return lms;
}

function makePlankPose(): PoseLandmark[] {
  const lms = makeBaseLandmarks();
  lms[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.3, y: 0.7, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: 0.72, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.675, y: 0.73, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.8, y: 0.74, visibility: 0.95 };
  // Forearm plank: elbow directly under shoulder, wrist forward at ~90 deg
  lms[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.3, y: 0.82, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.2, y: 0.82, visibility: 0.95 };
  lms[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.3, y: 0.7, visibility: 0.1 };
  lms[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.55, y: 0.72, visibility: 0.1 };
  return lms;
}

function makeUnknownSideBendPose(): PoseLandmark[] {
  const lms = makeBaseLandmarks();
  // Upright torso with straight knees, arms straight out horizontally (T-pose) -> no registered rule matches
  lms[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.42, y: 0.35, visibility: 0.95 };
  lms[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.58, y: 0.35, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.30, y: 0.45, visibility: 0.95 };
  lms[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.70, y: 0.45, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.20, y: 0.45, visibility: 0.95 };
  lms[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.80, y: 0.45, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.45, y: 0.58, visibility: 0.95 };
  lms[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.55, y: 0.58, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.45, y: 0.74, visibility: 0.95 };
  lms[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.55, y: 0.74, visibility: 0.95 };
  lms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.45, y: 0.90, visibility: 0.95 };
  lms[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.55, y: 0.90, visibility: 0.95 };
  return lms;
}

test('Expanded registry supports Sit-ups, Planks (isometric hold), Lunges, and Shoulder Presses', () => {
  assert.equal(Object.keys(EXERCISE_DETECTOR_REGISTRY).length >= 8, true);

  // Sit-up cycle
  const situpSm = new RepCountingStateMachine(EXERCISE_DETECTOR_REGISTRY.situp);
  situpSm.step(145, 0, 100);
  situpSm.step(105, 50, 200);
  situpSm.step(75, 95, 300);
  assert.equal(situpSm.step(142, 5, 900).snapshot.reps, 1);

  // Plank isometric hold (3 seconds = 3000ms, paused time excluded)
  const plankSm = new RepCountingStateMachine(EXERCISE_DETECTOR_REGISTRY.plank);
  plankSm.step(172, 90, 1000);
  plankSm.step(172, 90, 2000);
  plankSm.step(172, 90, 3000);
  assert.equal(plankSm.getSnapshot().holdMs, 2000);
  plankSm.setPaused(true);
  plankSm.step(172, 90, 4000);
  assert.equal(plankSm.getSnapshot().holdMs, 2000);
  plankSm.setPaused(false);
  plankSm.step(172, 90, 5000);
  plankSm.step(172, 90, 6000);
  assert.equal(plankSm.getSnapshot().holdMs, 3000);

  // Lunge cycle
  const lungeSm = new RepCountingStateMachine(EXERCISE_DETECTOR_REGISTRY.lunge);
  lungeSm.step(168, 0, 100);
  lungeSm.step(125, 45, 200);
  lungeSm.step(95, 95, 300);
  assert.equal(lungeSm.step(162, 5, 900).snapshot.reps, 1);

  // Shoulder Press cycle
  const pressSm = new RepCountingStateMachine(EXERCISE_DETECTOR_REGISTRY.shoulder_press);
  pressSm.step(92, 5, 100);
  pressSm.step(130, 50, 200);
  pressSm.step(165, 95, 300);
  assert.equal(pressSm.step(95, 5, 900).snapshot.reps, 1);

  // Plank detection vs Push-up detection
  assert.equal(detectBestExercise(makePlankPose()).exerciseId, 'plank');
});

test('Auto-detect switches cleanly from Sit-up (1 rep) to Push-up (1 rep) without mixing counts', () => {
  const ctrl = new CameraWorkoutController('situp', { autoDetect: true });
  let t = 1000;

  // Sit-up rep: 145 -> 105 -> 72 -> 145
  const sitDown = makeSitupPose(145);
  const sitMid = makeSitupPose(105);
  const sitTop = makeSitupPose(72);

  for (let i = 0; i < 4; i++) ctrl.processLandmarks(sitDown, (t += 100));
  for (let i = 0; i < 4; i++) ctrl.processLandmarks(sitMid, (t += 100));
  for (let i = 0; i < 5; i++) ctrl.processLandmarks(sitTop, (t += 100));
  for (let i = 0; i < 4; i++) ctrl.processLandmarks(sitMid, (t += 100));
  let res = ctrl.processLandmarks(sitDown, (t += 100));
  for (let i = 0; i < 5; i++) res = ctrl.processLandmarks(sitDown, (t += 100));

  const sitCounterAfter = res.sessionCounters.find((c) => c.exerciseId === 'situp');
  assert.ok(sitCounterAfter && sitCounterAfter.reps >= 1);

  // Switch to Push-ups
  const pushTop = makeHorizontalPushupPose(162);
  const pushMid = makeHorizontalPushupPose(125);
  const pushBottom = makeHorizontalPushupPose(88);

  for (let i = 0; i < 6; i++) ctrl.processLandmarks(pushTop, (t += 100));
  for (let i = 0; i < 4; i++) ctrl.processLandmarks(pushMid, (t += 100));
  for (let i = 0; i < 6; i++) ctrl.processLandmarks(pushBottom, (t += 100));
  for (let i = 0; i < 4; i++) ctrl.processLandmarks(pushMid, (t += 100));
  for (let i = 0; i < 6; i++) res = ctrl.processLandmarks(pushTop, (t += 100));

  assert.equal(res.activeExerciseId, 'pushup');
  const sitCounterAfterPush1 = res.sessionCounters.find((c) => c.exerciseId === 'situp');
  const pushCounterAfterPush1 = res.sessionCounters.find((c) => c.exerciseId === 'pushup');
  assert.equal(sitCounterAfterPush1?.reps, 1);
  assert.equal(pushCounterAfterPush1?.reps, 1);

  // Second Push-up -> Push-up: 2, Sit-up remains 1
  for (let i = 0; i < 4; i++) ctrl.processLandmarks(pushMid, (t += 100));
  for (let i = 0; i < 6; i++) ctrl.processLandmarks(pushBottom, (t += 100));
  for (let i = 0; i < 4; i++) ctrl.processLandmarks(pushMid, (t += 100));
  for (let i = 0; i < 6; i++) res = ctrl.processLandmarks(pushTop, (t += 100));

  const sitCounterFinal = res.sessionCounters.find((c) => c.exerciseId === 'situp');
  const pushCounterFinal = res.sessionCounters.find((c) => c.exerciseId === 'pushup');
  assert.equal(sitCounterFinal?.reps, 1);
  assert.equal(pushCounterFinal?.reps, 2);
});

test('Unknown movement, multiple people, and low-confidence poses are handled safely', () => {
  const ctrl = new CameraWorkoutController('squat', { autoDetect: true });
  let t = 1000;
  const unknownPose = makeUnknownSideBendPose();

  let res = ctrl.processLandmarks(unknownPose, (t += 100));
  for (let i = 0; i < 6; i++) {
    res = ctrl.processLandmarks(unknownPose, (t += 100));
  }
  assert.equal(res.unknownMovementDetected, true);
  assert.equal(res.recognizedMovement, 'unknown');
  assert.equal(res.reps, 0);
  assert.ok(res.unknownSampleCount > 0);
  assert.match(res.feedback.message, /Unknown Exercise/i);

  // Multiple people warning
  const multiRes = ctrl.processLandmarks(unknownPose, (t += 100), { poseCount: 2 });
  assert.equal(multiRes.multiplePeopleDetected, true);
  assert.match(multiRes.feedback.message, /Multiple people/i);

  // Low-confidence pose
  const lowVis = makeBaseLandmarks().map((l) => ({ ...l, visibility: 0.1 }));
  const lowCtrl = new CameraWorkoutController('squat', { autoDetect: false });
  const lowRes = lowCtrl.processLandmarks(lowVis, (t += 100));
  assert.equal(lowRes.trackingOk, false);
});

test('HealthSystemProfile cameraWorkoutEnabled defaults to true and persists OFF/ON + custom candidates', () => {
  const def = defaultHealthSystemState();
  assert.equal(def.profile.cameraWorkoutEnabled, true);
  assert.deepEqual(def.customCameraExercises, []);

  const disabled = migrateHealthSystemState({
    ...def,
    profile: { ...def.profile, cameraWorkoutEnabled: false },
    customCameraExercises: [
      {
        id: 'cam_custom_1',
        name: 'Pike Push-Up',
        createdAt: '2026-01-01T00:00:00.000Z',
        sampleCount: 18,
        mode: 'reps',
      },
    ],
  });
  assert.equal(disabled.profile.cameraWorkoutEnabled, false);
  assert.equal(disabled.customCameraExercises?.length, 1);
  assert.equal(disabled.customCameraExercises?.[0]?.name, 'Pike Push-Up');

  const legacy = migrateHealthSystemState({
    ...def,
    profile: { ...def.profile, cameraWorkoutEnabled: undefined },
  });
  assert.equal(legacy.profile.cameraWorkoutEnabled, true);
});

test('Security headers and vercel.json allow camera=(self) and wasm-unsafe-eval without unsafe-eval', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const headers: Record<string, string> = {};
  try {
    const req = { headers: { host: 'focus-flow-by-atif.vercel.app' } } as unknown as Parameters<typeof securityHeaders>[0];
    const res = {
      setHeader(name: string, val: string) {
        headers[name.toLowerCase()] = String(val);
      },
    } as unknown as Parameters<typeof securityHeaders>[1];
    securityHeaders(req, res, () => {});
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
  }

  assert.equal(
    headers['permissions-policy'],
    'camera=(self), microphone=(), geolocation=(), payment=()'
  );
  const csp = headers['content-security-policy'] || '';
  assert.ok(csp.includes("'wasm-unsafe-eval'"), 'Express CSP should include wasm-unsafe-eval');
  assert.equal(csp.includes("'unsafe-eval'"), false, 'Express CSP must not include unsafe-eval');

  const vercelRaw = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8');
  const vercelCfg = JSON.parse(vercelRaw) as {
    headers?: Array<{ headers: Array<{ key: string; value: string }> }>;
  };
  const allVercelHeaders = (vercelCfg.headers || []).flatMap((h) => h.headers);
  const vercelCsp = allVercelHeaders.find((h) => h.key === 'Content-Security-Policy')?.value || '';
  const vercelPerm = allVercelHeaders.find((h) => h.key === 'Permissions-Policy')?.value || '';
  assert.ok(vercelCsp.includes("'wasm-unsafe-eval'"));
  assert.equal(vercelCsp.includes("'unsafe-eval'"), false);
  assert.equal(vercelPerm, 'camera=(self), microphone=(), geolocation=(), payment=()');
});

test('classifyCameraError preserves distinct browser exception names and messages', () => {
  const secErr = new Error('Only secure origins are allowed');
  secErr.name = 'SecurityError';
  assert.match(classifyCameraError(secErr).message, /SecurityError/);

  const policyErr = new Error('Permissions policy violation: camera is not allowed');
  policyErr.name = 'NotAllowedError';
  assert.match(classifyCameraError(policyErr).message, /Permissions-Policy/);

  const busyErr = new Error('Could not start video source');
  busyErr.name = 'NotReadableError';
  assert.equal(classifyCameraError(busyErr).kind, 'stream_error');
  assert.match(classifyCameraError(busyErr).message, /NotReadableError/);
});

test('Baseline calibration adapts to 152° starting knee angle, tolerates single-frame occlusion, and rejects <380ms spikes', () => {
  const sm = new RepCountingStateMachine(EXERCISE_DETECTOR_REGISTRY.squat);
  // 4 frames at 152° standing baseline
  for (let i = 0; i < 4; i++) {
    sm.step(152, 20, 1000 + i * 100);
  }
  assert.equal(sm.getSnapshot().calibratedBaseline, 152);

  // Squat down to bottom 95°
  sm.step(130, 50, 1500);
  sm.step(95, 95, 1600);
  assert.equal(sm.getSnapshot().phase, 'BOTTOM');

  // Tolerate 2 missing frames without resetting BOTTOM progress
  assert.equal(sm.handleTrackingLost().phase, 'BOTTOM');
  assert.equal(sm.handleTrackingLost().phase, 'BOTTOM');

  // Return to user's 150° standing baseline -> counts 1 rep!
  const completed = sm.step(150, 22, 2100);
  assert.equal(completed.repIncremented, true);
  assert.equal(completed.snapshot.reps, 1);

  // Reject ultra-fast noise spike (< 380ms cycle)
  sm.step(130, 50, 3000);
  sm.step(90, 95, 3100);
  const fast = sm.step(152, 20, 3200);
  assert.equal(fast.repIncremented, false);
  assert.equal(fast.rejectedReason, 'too_fast');
  assert.equal(fast.snapshot.reps, 1);
});

test('Full 4-exercise switching sequence: Sit-up (1) -> Push-up (2) -> Squat (3) -> Plank (20s)', () => {
  const ctrl = new CameraWorkoutController('situp', { autoDetect: true });
  let t = 1000;

  // 1. Sit-up: 1 rep
  const sitDown = makeSitupPose(145);
  const sitMid = makeSitupPose(105);
  const sitTop = makeSitupPose(72);
  for (let i = 0; i < 4; i++) ctrl.processLandmarks(sitDown, (t += 100));
  for (let i = 0; i < 4; i++) ctrl.processLandmarks(sitMid, (t += 100));
  for (let i = 0; i < 5; i++) ctrl.processLandmarks(sitTop, (t += 100));
  for (let i = 0; i < 4; i++) ctrl.processLandmarks(sitMid, (t += 100));
  for (let i = 0; i < 5; i++) ctrl.processLandmarks(sitDown, (t += 100));

  // 2. Push-up: 2 reps
  const pushTop = makeHorizontalPushupPose(162);
  const pushMid = makeHorizontalPushupPose(125);
  const pushBottom = makeHorizontalPushupPose(88);
  for (let i = 0; i < 6; i++) ctrl.processLandmarks(pushTop, (t += 100));
  for (let rep = 0; rep < 2; rep++) {
    for (let i = 0; i < 4; i++) ctrl.processLandmarks(pushMid, (t += 100));
    for (let i = 0; i < 6; i++) ctrl.processLandmarks(pushBottom, (t += 100));
    for (let i = 0; i < 4; i++) ctrl.processLandmarks(pushMid, (t += 100));
    for (let i = 0; i < 6; i++) ctrl.processLandmarks(pushTop, (t += 100));
  }

  // 3. Squat: 3 reps
  const sqTop = makeSquatLandmarks(170);
  const sqMid = makeSquatLandmarks(130);
  const sqBot = makeSquatLandmarks(92);
  for (let i = 0; i < 6; i++) ctrl.processLandmarks(sqTop, (t += 100));
  for (let rep = 0; rep < 3; rep++) {
    for (let i = 0; i < 4; i++) ctrl.processLandmarks(sqMid, (t += 100));
    for (let i = 0; i < 6; i++) ctrl.processLandmarks(sqBot, (t += 100));
    for (let i = 0; i < 4; i++) ctrl.processLandmarks(sqMid, (t += 100));
    for (let i = 0; i < 6; i++) ctrl.processLandmarks(sqTop, (t += 100));
  }

  // 4. Plank: 20 seconds hold
  const plank = makePlankPose();
  for (let i = 0; i < 12; i++) ctrl.processLandmarks(plank, (t += 100));
  let res = ctrl.processLandmarks(plank, (t += 1000));
  for (let s = 0; s < 21; s++) {
    res = ctrl.processLandmarks(plank, (t += 1000));
  }

  const byId = Object.fromEntries(res.sessionCounters.map((c) => [c.exerciseId, c]));
  assert.equal(byId.situp?.reps, 1);
  assert.equal(byId.pushup?.reps, 2);
  assert.equal(byId.squat?.reps, 3);
  assert.ok((byId.plank?.holdMs ?? 0) >= 20000);
});

test('TemporalExerciseRecognizer avoids pushup vs plank confusion and normalizes sequences', () => {
  const rec = new TemporalExerciseRecognizer(12);
  // Dynamic push-up elbow motion should favor pushup over plank
  const angles = [160, 130, 95, 130, 160, 120, 90];
  let out = rec.pushFrame(makeHorizontalPushupPose(160), 100);
  for (let i = 0; i < angles.length; i++) {
    out = rec.pushFrame(makeHorizontalPushupPose(angles[i]), 200 + i * 100);
  }
  assert.equal(out.topCandidate, 'pushup');
  assert.ok(out.confidenceMargin >= 0.12);

  const norm = normalizePoseSequenceFrame(makeSquatLandmarks(120));
  assert.equal(norm.length, 33);
  assert.equal(norm[0].length, 3);
});

test('Hybrid 2D+3D pipeline uses worldLandmarks for perspective-invariant angles, checks presence, and falls back to 2D', () => {
  // Foreshortened 2D image landmarks (front view where knee appears straight ~180°)
  const imageLms = makeBaseLandmarks();
  imageLms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.45, y: 0.50, visibility: 0.95, presence: 0.95 };
  imageLms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.45, y: 0.65, visibility: 0.95, presence: 0.95 };
  imageLms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.45, y: 0.80, visibility: 0.95, presence: 0.95 };

  // True 3D worldLandmarks (90° knee bend along depth z-axis)
  const worldLms = makeBaseLandmarks().map(() => ({ x: 0, y: 0, z: 0 }));
  worldLms[POSE_LANDMARKS.LEFT_HIP] = { x: 0, y: 0, z: -0.4 };
  worldLms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0, y: 0, z: 0 };
  worldLms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0, y: 0.4, z: 0 };

  const angle2d = calculateJointAngle(imageLms[23], imageLms[25], imageLms[27]);
  const angle3d = calculateJointAngle3D(worldLms[23], worldLms[25], worldLms[27]);
  assert.ok(angle2d !== null && Math.abs(angle2d - 180) < 1e-6);
  assert.ok(angle3d !== null && Math.abs(angle3d - 90) < 1e-6);

  const hybridWithWorld = calculateHybridJointAngle(imageLms, worldLms, 23, 25, 27);
  const hybridFallback = calculateHybridJointAngle(imageLms, null, 23, 25, 27);
  assert.ok(hybridWithWorld !== null && Math.abs(hybridWithWorld - 90) < 1e-6);
  assert.ok(hybridFallback !== null && Math.abs(hybridFallback - 180) < 1e-6);

  // Presence validation rejects low-presence landmark even if visibility is high
  imageLms[POSE_LANDMARKS.LEFT_KNEE].presence = 0.2;
  assert.equal(hasMinimumVisibility(imageLms, [23, 25, 27], 0.5, 0.4), false);

  // Controller diagnostics accurately reflect worldLandmarks usage vs 2D fallback
  const ctrl = new CameraWorkoutController('squat', { autoDetect: false });
  const res3d = ctrl.processLandmarks(makeSquatLandmarks(160), 1000, {
    worldLandmarks: worldLms,
    delegate: 'GPU',
  });
  assert.equal(res3d.diagnostics.usingWorldLandmarks, true);
  assert.equal(res3d.diagnostics.delegate, 'GPU');

  const res2d = ctrl.processLandmarks(makeSquatLandmarks(160), 1100, {
    worldLandmarks: null,
    delegate: 'CPU',
  });
  assert.equal(res2d.diagnostics.usingWorldLandmarks, false);
  assert.equal(res2d.diagnostics.delegate, 'CPU');
});

test('Phase 2: Zero-rep, negative, and missing-value sets are rejected and never clamped to 1', () => {
  const map = createInitialSessionProgressMap();

  assert.equal(recordCompletedSetInMap(map, 'squat', 0, 0).valid, false);
  assert.equal(recordCompletedSetInMap(map, 'squat', -5, 0).valid, false);
  assert.equal(recordCompletedSetInMap(map, 'squat', Number.NaN, 0).valid, false);
  assert.equal(recordCompletedSetInMap(map, 'plank', 0, 0).valid, false);
  assert.equal(recordCompletedSetInMap(map, 'plank', 5, 0).valid, false); // hold=0 invalid for plank

  assert.deepEqual(
    buildValidatedWorkoutExercises({
      exerciseId: 'squat',
      exerciseName: 'Squats',
      completedSets: 1,
      totalReps: 0,
      holdSeconds: 0,
      durationMinutes: 1,
      formNote: '',
      exercises: [],
    }),
    []
  );
  assert.deepEqual(buildValidatedWorkoutExercises(null), []);
});

test('Phase 3 & 4: Per-exercise progress stays independent and final exercise is preserved in immutable snapshot', () => {
  let map = createInitialSessionProgressMap();
  map.squat = { ...map.squat, targetSets: 2 };
  map.pushup = { ...map.pushup, targetSets: 2 };

  // Exercise A (squat) set 1
  const r1 = recordCompletedSetInMap(map, 'squat', 10, 0);
  assert.equal(r1.valid, true);
  map = r1.nextMap;
  assert.equal(map.squat.completedSets, 1);
  assert.equal(map.pushup.completedSets, 0);

  // Switch to Exercise B (pushup) set 1 & set 2 (final set)
  const r2 = recordCompletedSetInMap(map, 'pushup', 8, 0);
  map = r2.nextMap;
  assert.equal(map.squat.completedSets, 1);
  assert.equal(map.pushup.completedSets, 1);

  const r3 = recordCompletedSetInMap(map, 'pushup', 9, 0);
  map = r3.nextMap;
  assert.equal(map.pushup.completedSets, 2);
  assert.equal(map.pushup.completed, true);

  // Immutable snapshot before any reset preserves BOTH squat and final pushup
  const snapshot = buildImmutableWorkoutSnapshot({
    progressMap: map,
    activeExerciseId: 'pushup',
    elapsedSeconds: 180,
    formNote: 'Good',
  });
  assert.ok(snapshot !== null);
  assert.equal(snapshot.exercises.length, 2);
  const sq = snapshot.exercises.find((e) => e.exerciseId === 'squat');
  const pu = snapshot.exercises.find((e) => e.exerciseId === 'pushup');
  assert.equal(sq?.completedSets, 1);
  assert.equal(sq?.totalReps, 10);
  assert.equal(pu?.completedSets, 2);
  assert.equal(pu?.totalReps, 17);

  const persisted = buildValidatedWorkoutExercises(snapshot, 12345);
  assert.equal(persisted.length, 2);
});

test('Phase 5: Isometric holdSeconds are preserved separately from reps and formatted accurately', () => {
  let map = createInitialSessionProgressMap();
  const r = recordCompletedSetInMap(map, 'plank', 0, 20);
  assert.equal(r.valid, true);
  map = r.nextMap;

  const snap = buildImmutableWorkoutSnapshot({
    progressMap: map,
    activeExerciseId: 'plank',
    elapsedSeconds: 30,
    formNote: 'Solid',
  });
  assert.ok(snap !== null);
  const entries = buildValidatedWorkoutExercises(snap, 999);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].reps, 0);
  assert.equal(entries[0].holdSeconds, 20);
  assert.equal(formatWorkoutExerciseMetric(entries[0]), '1×20s hold');
  assert.equal(computeExerciseScore(entries[0]), 20);

  // Historical rep-only entry compatibility
  const legacyEntry = { id: 'old_1', name: 'Squats', sets: 3, reps: 12, weightKg: 0 };
  assert.equal(formatWorkoutExerciseMetric(legacyEntry), '3×12 reps');
  assert.equal(computeExerciseScore(legacyEntry), 12);
});

test('Phase 7: Strength Radar scoring uses actual benchmark values & targets, not benchmark count', () => {
  assert.equal(computeBenchmarkStrengthScorePct([], 70), null);
  assert.equal(
    computeBenchmarkStrengthScorePct(
      [{ id: '1', exerciseKey: 'pushups', label: 'pushups', value: 0, unit: 'reps', recordedAt: '2026-12-31' }],
      70
    ),
    null
  );

  // 10 pushups out of 50 target = 20% (previously returned 41% due to count-based formula)
  assert.equal(
    computeBenchmarkStrengthScorePct(
      [{ id: '1', exerciseKey: 'pushups', label: 'pushups', value: 10, unit: 'reps', recordedAt: '2026-12-31' }],
      70
    ),
    20
  );

  // 4 tiny benchmarks (value=1) must NOT score 90%
  const tinyScore = computeBenchmarkStrengthScorePct(
    [
      { id: '1', exerciseKey: 'pushups', label: 'pushups', value: 1, unit: 'reps', recordedAt: '2026-12-31' },
      { id: '2', exerciseKey: 'squats', label: 'squats', value: 1, unit: 'reps', recordedAt: '2026-12-31' },
      { id: '3', exerciseKey: 'pullups', label: 'pullups', value: 1, unit: 'reps', recordedAt: '2026-12-31' },
      { id: '4', exerciseKey: 'bench_kg', label: 'bench kg', value: 1, unit: 'kg', recordedAt: '2026-12-31' },
    ],
    70
  );
  assert.ok(tinyScore !== null && tinyScore < 10);
});

test('Phase 6: Smart body framing detects too_far, too_close, out_of_frame, shake, unsuitable angle, and poor lighting', () => {
  // Too far (tiny span < 0.24)
  const farLms = makeBaseLandmarks().map((l) => ({ ...l, x: 0.5, y: 0.5, visibility: 0.9 }));
  farLms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.5, y: 0.45, visibility: 0.9 };
  farLms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.5, y: 0.5, visibility: 0.9 };
  farLms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.5, y: 0.55, visibility: 0.9 };
  farLms[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.5, y: 0.38, visibility: 0.9 };
  const farRes = analyzeBodyFramingAndEnvironment({
    landmarks: farLms,
    exerciseId: 'squat',
    requiredIndices: [23, 25, 27],
  });
  assert.equal(farRes.framing, 'too_far');
  assert.match(farRes.guidance, /Move closer/i);

  // Too close (span > 0.88 across required regions)
  const closeLms = makeSquatLandmarks(170);
  closeLms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.5, y: 0.05, visibility: 0.95 };
  closeLms[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.5, y: 0.5, visibility: 0.95 };
  closeLms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.5, y: 0.95, visibility: 0.95 };
  const closeRes = analyzeBodyFramingAndEnvironment({
    landmarks: closeLms,
    exerciseId: 'squat',
    requiredIndices: [23, 25, 27],
  });
  assert.equal(closeRes.framing, 'too_close');

  // Movement stability: single-frame shift -> movement_instability; consecutive coherent shift -> camera_movement; localized user motion -> stable
  const prevLms = makeSquatLandmarks(170);
  const movedLms = makeSquatLandmarks(170).map((l) => ({ ...l, x: Math.min(0.95, l.x + 0.15) }));
  const singleShift = classifyMovementStability({
    landmarks: movedLms,
    prevLandmarks: prevLms,
    consecutiveGlobalShiftCount: 0,
  });
  assert.equal(singleShift.stability, 'movement_instability');

  const shakeRes = analyzeBodyFramingAndEnvironment({
    landmarks: movedLms,
    prevLandmarks: prevLms,
    consecutiveGlobalShiftCount: 1,
    exerciseId: 'squat',
  });
  assert.equal(shakeRes.movementStability, 'camera_movement');
  assert.equal(shakeRes.cameraShakeDetected, true);

  // Stationary camera + user squatting (realistic 1-frame step 170° -> 150° while ankles stay anchored) -> stable
  const squatStep = makeSquatLandmarks(150);
  const bodyMotion = classifyMovementStability({
    landmarks: squatStep,
    prevLandmarks: prevLms,
    consecutiveGlobalShiftCount: 0,
  });
  assert.equal(bodyMotion.stability, 'stable');

  // Exercise-specific framing: bicep_curl only requires upper body, NOT legs
  const upperOnly = makeBaseLandmarks();
  upperOnly[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.45, y: 0.25, visibility: 0.95 };
  upperOnly[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.45, y: 0.45, visibility: 0.95 };
  upperOnly[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.45, y: 0.62, visibility: 0.95 };
  upperOnly[POSE_LANDMARKS.LEFT_HIP] = { x: 0.45, y: 0.65, visibility: 0.9 };
  upperOnly[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.45, y: 0.85, visibility: 0.05 };
  upperOnly[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.45, y: 0.95, visibility: 0.05 };
  const curlFraming = analyzeBodyFramingAndEnvironment({
    landmarks: upperOnly,
    exerciseId: 'bicep_curl',
  });
  assert.equal(curlFraming.framing, 'ok');

  // Unsuitable angle (upright squat pose while pushup selected)
  const uprightSquat = makeSquatLandmarks(170);
  const angleRes = analyzeBodyFramingAndEnvironment({
    landmarks: uprightSquat,
    exerciseId: 'pushup',
  });
  assert.equal(angleRes.unsuitableAngle, true);

  // Lighting diagnostics: low confidence + dark luma -> likely_poor_lighting; bright luma -> low_model_confidence; null luma -> unknown_visibility_issue
  const darkLms = makeBaseLandmarks().map((l) => ({ ...l, visibility: 0.15 }));
  assert.equal(
    analyzeBodyFramingAndEnvironment({ landmarks: darkLms, exerciseId: 'squat', frameLuma: 28 }).visibilityDiagnosis,
    'likely_poor_lighting'
  );
  assert.equal(
    analyzeBodyFramingAndEnvironment({ landmarks: darkLms, exerciseId: 'squat', frameLuma: 120 }).visibilityDiagnosis,
    'low_model_confidence'
  );
  assert.equal(
    analyzeBodyFramingAndEnvironment({ landmarks: darkLms, exerciseId: 'squat', frameLuma: null }).visibilityDiagnosis,
    'unknown_visibility_issue'
  );
});

test('Phase 6.1: Multi-stage personal calibration validates neutral baseline, guided ROM, 2D vs 3D stability, and reset', () => {
  const collector = new CalibrationSessionCollector('squat', {
    neutralSamples: 4,
    movementSamples: 4,
    requireGuidedMovement: true,
  });
  const standLms = makeSquatLandmarks(152);
  standLms[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.5, y: 0.25, visibility: 0.95 };
  standLms[POSE_LANDMARKS.LEFT_HIP] = { x: 0.5, y: 0.52, visibility: 0.95 };
  standLms[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.5, y: 0.85, visibility: 0.95 };
  const envOk = analyzeBodyFramingAndEnvironment({
    landmarks: standLms,
    exerciseId: 'squat',
  });
  assert.equal(envOk.framing, 'ok');

  // Blocked when multiple people detected
  const blocked = collector.pushFrame({
    imageLandmarks: standLms,
    env: envOk,
    multiplePeopleDetected: true,
  });
  assert.equal(blocked.status, 'blocked');

  // Stage A: 4 neutral baseline frames
  let snap = blocked;
  for (let i = 0; i < 4; i++) {
    snap = collector.pushFrame({
      imageLandmarks: standLms,
      worldLandmarks: null,
      env: envOk,
    });
  }
  assert.equal(snap.stage, 'guided_movement');

  // Stage B: 4 guided movement frames covering controlled squat ROM (152 -> 130 -> 115 -> 102 -> 95)
  for (const ang of [130, 115, 102, 95]) {
    const mvLms = makeSquatLandmarks(ang);
    const mvEnv = analyzeBodyFramingAndEnvironment({ landmarks: mvLms, exerciseId: 'squat' });
    snap = collector.pushFrame({
      imageLandmarks: mvLms,
      worldLandmarks: null,
      env: mvEnv,
    });
  }
  assert.equal(snap.status, 'ready');
  assert.equal(snap.stage, 'validated');
  assert.equal(snap.progressPct, 100);
  assert.ok(snap.profile !== null);
  assert.equal(snap.profile.preferredGeometrySource, '2d_image');
  assert.ok(snap.profile.baselinePrimaryAngle > 140);
  assert.ok((snap.profile.observedRomMax ?? 0) - (snap.profile.observedRomMin ?? 0) >= 20);

  // Persist in HealthSystemState & reset
  const def = defaultHealthSystemState();
  const migrated = migrateHealthSystemState({
    ...def,
    cameraCalibrations: { squat: snap.profile },
  });
  assert.equal(migrated.cameraCalibrations?.squat?.exerciseId, 'squat');

  const ctrl = new CameraWorkoutController('squat', {
    calibrations: migrated.cameraCalibrations,
  });
  assert.equal(ctrl.getCalibrationSnapshot().status, 'ready');
  const afterReset = ctrl.resetCalibration('squat');
  assert.equal(afterReset.status, 'idle');
  assert.equal(afterReset.profile, null);
});
