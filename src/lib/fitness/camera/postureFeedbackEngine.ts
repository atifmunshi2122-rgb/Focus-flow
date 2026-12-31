import type { CameraExerciseId, ExerciseMetricsSample } from './exerciseDetectorRegistry.ts';
import type { FramingStatus } from './poseGeometry.ts';
import type { RepPhase } from './repCountingStateMachine.ts';

export type PostureSeverity = 'good' | 'caution' | 'warning';

export interface PostureFeedbackResult {
  message: string;
  severity: PostureSeverity;
  highlightWarning: boolean;
}

export function evaluatePostureFeedback(params: {
  exerciseId: CameraExerciseId;
  trackingOk: boolean;
  framing: FramingStatus;
  phase: RepPhase;
  sample: ExerciseMetricsSample | null;
}): PostureFeedbackResult {
  const { exerciseId, trackingOk, framing, phase, sample } = params;

  if (!trackingOk || !sample) {
    return {
      message: 'Tracking confidence low — reposition yourself in clear lighting.',
      severity: 'warning',
      highlightWarning: false,
    };
  }

  if (framing === 'too_close') {
    return {
      message: 'Move slightly backward so your full movement stays visible.',
      severity: 'caution',
      highlightWarning: false,
    };
  }

  if (framing === 'out_of_frame') {
    return {
      message: 'Keep your full body inside the frame.',
      severity: 'caution',
      highlightWarning: false,
    };
  }

  if (exerciseId === 'squat') {
    if (phase === 'DOWN' && sample.primaryValue > 112) {
      return {
        message: 'Estimated posture feedback: lower your body a little further for full depth.',
        severity: 'caution',
        highlightWarning: true,
      };
    }
    if (typeof sample.secondaryValue === 'number' && sample.secondaryValue > 0.14) {
      return {
        message: 'Possible alignment issue: keep knees tracking over ankles.',
        severity: 'caution',
        highlightWarning: true,
      };
    }
  }

  if (exerciseId === 'pushup') {
    if (typeof sample.secondaryValue === 'number' && sample.secondaryValue < 148) {
      return {
        message: 'Estimated posture feedback: hold your torso steady without sagging hips.',
        severity: 'caution',
        highlightWarning: true,
      };
    }
    if (phase === 'DOWN' && sample.primaryValue > 108) {
      return {
        message: 'Lower your chest slightly further, then extend your elbows.',
        severity: 'caution',
        highlightWarning: true,
      };
    }
  }

  if (exerciseId === 'bicep_curl') {
    if (typeof sample.secondaryValue === 'number' && sample.secondaryValue > 34) {
      return {
        message: 'Possible alignment issue: minimize upper-arm swing.',
        severity: 'caution',
        highlightWarning: true,
      };
    }
  }

  if (exerciseId === 'plank') {
    if (sample.primaryValue < 152) {
      return {
        message: 'Estimated posture feedback: align hips with shoulders and ankles.',
        severity: 'caution',
        highlightWarning: true,
      };
    }
    return {
      message: 'Solid plank alignment — hold steady.',
      severity: 'good',
      highlightWarning: false,
    };
  }

  if (exerciseId === 'situp') {
    if (phase === 'DOWN' && sample.primaryValue > 90) {
      return {
        message: 'Estimated posture feedback: curl torso higher toward knees.',
        severity: 'caution',
        highlightWarning: true,
      };
    }
  }

  if (exerciseId === 'lunge') {
    if (phase === 'DOWN' && sample.primaryValue > 115) {
      return {
        message: 'Lower your back knee slightly further for balanced lunge depth.',
        severity: 'caution',
        highlightWarning: true,
      };
    }
  }

  if (exerciseId === 'shoulder_press') {
    if (phase === 'DOWN' && sample.primaryValue < 145) {
      return {
        message: 'Press arms smoothly overhead toward full extension.',
        severity: 'caution',
        highlightWarning: true,
      };
    }
  }

  if (phase === 'REP_COMPLETE' || phase === 'BOTTOM') {
    return {
      message: 'Good range of motion detected.',
      severity: 'good',
      highlightWarning: false,
    };
  }

  return {
    message: 'Movement pattern detected — maintain steady tempo.',
    severity: 'good',
    highlightWarning: false,
  };
}
