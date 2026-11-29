/**
 * FocusFlow & Finance — Study OS Power-Pack Engine (100% Zero-AI)
 *
 * Deterministic calculators & localStorage persistence for:
 * 1. 75% Attendance Safe-Bunk Tracker
 * 2. 10-Point SGPA / CGPA Target Predictor
 * 3. Live Exam Countdown & Urgency Formatter
 */

export interface AttendanceSubjectRecord {
  id: string;
  subjectCode: string;
  subjectName: string;
  attended: number;
  held: number;
  targetPct: number; // default 75
  credits: number;
  gradePoint: number; // 0..10 (e.g., O=10, A+=9, A=8, B+=7, B=6, C=5)
  updatedAt: string;
}

export interface GpaHistoryProfile {
  previousCgpa: number;
  completedCredits: number;
  targetCgpa: number;
}

export interface AttendanceStats {
  percentage: number;
  isSafe: boolean;
  safeBunksAvailable: number; // how many consecutive classes can be missed while staying >= targetPct
  classesNeededToRecover: number; // how many consecutive classes must be attended to reach >= targetPct
  statusTone: 'success' | 'warning' | 'danger';
  statusLabel: string;
}

export const GRADE_SCALE_10: Array<{ label: string; points: number }> = [
  { label: 'O (10)', points: 10 },
  { label: 'E / A+ (9)', points: 9 },
  { label: 'A (8)', points: 8 },
  { label: 'B+ (7)', points: 7 },
  { label: 'B (6)', points: 6 },
  { label: 'C (5)', points: 5 },
  { label: 'P (4)', points: 4 },
  { label: 'F (0)', points: 0 },
];

const ATTENDANCE_KEY_PREFIX = 'ff_study_attendance_gpa_v1_';
const GPA_PROFILE_KEY_PREFIX = 'ff_study_gpa_profile_v1_';

export function computeAttendanceStats(
  attended: number,
  held: number,
  targetPct = 75
): AttendanceStats {
  const safeAttended = Math.max(0, Math.floor(attended));
  const safeHeld = Math.max(safeAttended, Math.floor(held));
  const targetRatio = Math.min(0.99, Math.max(0.1, targetPct / 100));

  if (safeHeld === 0) {
    return {
      percentage: 100,
      isSafe: true,
      safeBunksAvailable: 0,
      classesNeededToRecover: 0,
      statusTone: 'success',
      statusLabel: 'No classes logged',
    };
  }

  const pct = (safeAttended / safeHeld) * 100;
  const isSafe = pct >= targetPct;

  let safeBunksAvailable = 0;
  let classesNeededToRecover = 0;

  if (isSafe) {
    // attended / (held + b) >= targetRatio  =>  b <= (attended / targetRatio) - held
    safeBunksAvailable = Math.max(0, Math.floor(safeAttended / targetRatio - safeHeld));
  } else {
    // (attended + x) / (held + x) >= targetRatio => x >= (targetRatio * held - attended) / (1 - targetRatio)
    classesNeededToRecover = Math.max(
      1,
      Math.ceil((targetRatio * safeHeld - safeAttended) / (1 - targetRatio))
    );
  }

  const statusTone: AttendanceStats['statusTone'] =
    pct >= targetPct + 5 ? 'success' : pct >= targetPct ? 'warning' : 'danger';

  const statusLabel = isSafe
    ? safeBunksAvailable > 0
      ? `Safe · Can bunk ${safeBunksAvailable} class${safeBunksAvailable === 1 ? '' : 'es'}`
      : 'On the border · Attend next'
    : `Short · Attend next ${classesNeededToRecover} class${classesNeededToRecover === 1 ? '' : 'es'}`;

  return {
    percentage: Math.round(pct * 10) / 10,
    isSafe,
    safeBunksAvailable,
    classesNeededToRecover,
    statusTone,
    statusLabel,
  };
}

export function computeSgpaAndTarget(
  records: AttendanceSubjectRecord[],
  profile: GpaHistoryProfile
): {
  currentSgpa: number;
  currentCredits: number;
  projectedCgpa: number;
  requiredSgpaForTarget: number | null;
  targetAchievable: boolean;
} {
  const valid = records.filter((r) => r.credits > 0);
  const currentCredits = valid.reduce((sum, r) => sum + r.credits, 0);
  const weightedSum = valid.reduce((sum, r) => sum + r.credits * r.gradePoint, 0);
  const currentSgpa = currentCredits > 0 ? Math.round((weightedSum / currentCredits) * 100) / 100 : 0;

  const prevCreds = Math.max(0, profile.completedCredits || 0);
  const prevCgpa = Math.max(0, Math.min(10, profile.previousCgpa || 0));
  const totalCredits = prevCreds + currentCredits;

  const projectedCgpa =
    totalCredits > 0
      ? Math.round(((prevCgpa * prevCreds + weightedSum) / totalCredits) * 100) / 100
      : currentSgpa;

  let requiredSgpaForTarget: number | null = null;
  if (currentCredits > 0 && profile.targetCgpa > 0) {
    const req = (profile.targetCgpa * totalCredits - prevCgpa * prevCreds) / currentCredits;
    requiredSgpaForTarget = Math.round(req * 100) / 100;
  }

  return {
    currentSgpa,
    currentCredits,
    projectedCgpa,
    requiredSgpaForTarget,
    targetAchievable: requiredSgpaForTarget === null ? true : requiredSgpaForTarget <= 10,
  };
}

export function loadAttendanceRecords(uid: string): AttendanceSubjectRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${ATTENDANCE_KEY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveAttendanceRecords(uid: string, records: AttendanceSubjectRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${ATTENDANCE_KEY_PREFIX}${uid}`, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
}

export function loadGpaProfile(uid: string): GpaHistoryProfile {
  if (typeof window === 'undefined') {
    return { previousCgpa: 8.0, completedCredits: 40, targetCgpa: 8.5 };
  }
  try {
    const raw = window.localStorage.getItem(`${GPA_PROFILE_KEY_PREFIX}${uid}`);
    if (!raw) return { previousCgpa: 8.0, completedCredits: 40, targetCgpa: 8.5 };
    const parsed = JSON.parse(raw);
    return {
      previousCgpa: Number(parsed.previousCgpa) || 0,
      completedCredits: Number(parsed.completedCredits) || 0,
      targetCgpa: Number(parsed.targetCgpa) || 8.5,
    };
  } catch {
    return { previousCgpa: 8.0, completedCredits: 40, targetCgpa: 8.5 };
  }
}

export function saveGpaProfile(uid: string, profile: GpaHistoryProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${GPA_PROFILE_KEY_PREFIX}${uid}`, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export interface LiveExamCountdownParts {
  examId: string;
  title: string;
  examType: string;
  examDate: string;
  targetTimestampMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isPast: boolean;
  urgencyTone: 'danger' | 'warning' | 'accent';
}

export function computeLiveExamCountdown(
  exam: { id: string; title: string; examType?: string; examDate: string; startTime?: string | null },
  nowMs = Date.now()
): LiveExamCountdownParts {
  const timePart = exam.startTime && /^\d{2}:\d{2}/.test(exam.startTime) ? exam.startTime.slice(0, 5) : '09:00';
  const targetMs = Date.parse(`${exam.examDate.slice(0, 10)}T${timePart}:00`);
  const safeTargetMs = Number.isFinite(targetMs) ? targetMs : nowMs;
  const diffMs = safeTargetMs - nowMs;
  const isPast = diffMs <= 0;
  const absSec = Math.max(0, Math.floor(diffMs / 1000));

  const days = Math.floor(absSec / 86400);
  const hours = Math.floor((absSec % 86400) / 3600);
  const minutes = Math.floor((absSec % 3600) / 60);
  const seconds = absSec % 60;

  const urgencyTone: LiveExamCountdownParts['urgencyTone'] =
    days <= 3 ? 'danger' : days <= 10 ? 'warning' : 'accent';

  return {
    examId: exam.id,
    title: exam.title,
    examType: exam.examType || 'Exam',
    examDate: exam.examDate.slice(0, 10),
    targetTimestampMs: safeTargetMs,
    days,
    hours,
    minutes,
    seconds,
    isPast,
    urgencyTone,
  };
}
