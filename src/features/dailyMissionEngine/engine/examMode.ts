import type {
  StudyExam,
  StudyRevision,
  StudySubject,
  StudyTopic,
} from '../../../types/study.ts';
import type { DailyMission } from '../types/mission.types.ts';
import type {
  ExamModeItemSummary,
  ExamModeReport,
} from '../types/contextIntelligence.types.ts';

function daysBetween(fromDate: string, toDate: string): number {
  const a = Date.parse(`${fromDate}T12:00:00Z`);
  const b = Date.parse(`${toDate}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/**
 * Pure Exam Mode Evaluator — strictly driven by real configured `StudyExam` records.
 *
 * - Never invents examination dates or syllabus priorities.
 * - Identifies incomplete Theory, Practice & PYQ stages and linked revisions.
 * - Automatically returns to normal scheduling (`active: false`) once configured
 *   exams are past their date or marked completed.
 */
export function evaluateExamMode(params: {
  exams?: readonly StudyExam[];
  subjects?: readonly StudySubject[];
  topics?: readonly StudyTopic[];
  revisions?: readonly StudyRevision[];
  todayStr: string;
  windowDays?: number;
}): ExamModeReport {
  const {
    exams = [],
    subjects = [],
    topics = [],
    revisions = [],
    todayStr,
    windowDays = 21,
  } = params;

  const safeWindow = Math.max(1, Math.min(90, Math.round(windowDays)));
  const subjectIdToCode = new Map<string, string>();
  for (const s of subjects) {
    if (s && !s.deletedAt && s.id && s.code) {
      subjectIdToCode.set(s.id, s.code);
    }
  }

  const summaries: ExamModeItemSummary[] = [];

  for (const exam of exams) {
    if (!exam || exam.deletedAt || !exam.examDate || !/^\d{4}-\d{2}-\d{2}$/.test(exam.examDate)) {
      continue;
    }

    const daysRemaining = daysBetween(todayStr, exam.examDate);
    if (exam.preparationStatus === 'completed' || daysRemaining < 0) {
      continue; // Examination period ended -> do not keep Exam Mode stuck on
    }

    const subjectCodes = new Set<string>();
    for (const sid of exam.subjectIds ?? []) {
      const code = subjectIdToCode.get(sid);
      if (code) subjectCodes.add(code);
    }
    const explicitTopicIds = new Set<string>(exam.syllabusTopicIds ?? []);

    const matchingTopics = topics.filter(
      (t) =>
        t &&
        !t.deletedAt &&
        (explicitTopicIds.has(t.id) || (subjectCodes.size > 0 && subjectCodes.has(t.subjectCode)))
    );

    let incompleteTheory = 0;
    let incompletePractice = 0;
    let incompletePyq = 0;
    const topicIds = new Set<string>();
    for (const t of matchingTopics) {
      topicIds.add(t.id);
      if (!t.theory) incompleteTheory += 1;
      if (!t.practice) incompletePractice += 1;
      if (!t.pyq) incompletePyq += 1;
    }

    let dueRevs = 0;
    let overdueRevs = 0;
    for (const r of revisions) {
      if (!r || r.deletedAt || r.status === 'mastered' || !r.nextRevisionAt) continue;
      const matchesTopic = Boolean(r.topicId && topicIds.has(r.topicId));
      const matchesSubject = Boolean(r.subjectCode && subjectCodes.has(r.subjectCode));
      if (!matchesTopic && !matchesSubject) continue;
      const revDate = r.nextRevisionAt.slice(0, 10);
      if (revDate < todayStr) overdueRevs += 1;
      else if (revDate === todayStr) dueRevs += 1;
    }

    // Realistic deterministic estimate: Theory 30m, Practice 25m, PYQ 25m, Revision 15m
    const estimatedRemainingMinutes =
      incompleteTheory * 30 +
      incompletePractice * 25 +
      incompletePyq * 25 +
      (dueRevs + overdueRevs) * 15;
    const divisor = Math.max(1, daysRemaining);
    const suggestedDailyMinutes =
      estimatedRemainingMinutes > 0 ? Math.ceil(estimatedRemainingMinutes / divisor) : 0;

    summaries.push({
      examId: exam.id,
      title: exam.title,
      examType: exam.examType || 'exam',
      examDate: exam.examDate,
      daysRemaining,
      phase: daysRemaining === 0 ? 'exam_day' : 'upcoming',
      isWithinWindow: daysRemaining <= safeWindow,
      subjectIds: [...(exam.subjectIds ?? [])],
      relevantTopicIds: Array.from(topicIds),
      incompleteTheoryCount: incompleteTheory,
      incompletePracticeCount: incompletePractice,
      incompletePyqCount: incompletePyq,
      dueRevisionsCount: dueRevs,
      overdueRevisionsCount: overdueRevs,
      estimatedRemainingMinutes,
      suggestedDailyMinutes,
    });
  }

  summaries.sort((a, b) => a.daysRemaining - b.daysRemaining || a.title.localeCompare(b.title));

  const activeExams = summaries.filter((e) => e.isWithinWindow);
  const nextExam = activeExams[0] ?? summaries[0] ?? null;

  const priorityTopicIds = new Set<string>();
  const prioritySubjectCodes = new Set<string>();
  let totalRemainingMinutes = 0;

  for (const ex of activeExams) {
    ex.relevantTopicIds.forEach((id) => priorityTopicIds.add(id));
    ex.subjectIds.forEach((sid) => {
      const code = subjectIdToCode.get(sid);
      if (code) prioritySubjectCodes.add(code);
    });
    totalRemainingMinutes += ex.estimatedRemainingMinutes;
  }

  const suggestedDailyAllocationMinutes = activeExams.reduce(
    (sum, ex) => sum + ex.suggestedDailyMinutes,
    0
  );

  const active = activeExams.length > 0;
  const statusNote = active
    ? `Exam Mode active for ${activeExams.length} configured exam(s). Next: "${activeExams[0].title}" in ${activeExams[0].daysRemaining} day(s).`
    : nextExam
      ? `Next configured exam "${nextExam.title}" is in ${nextExam.daysRemaining} day(s) (outside ${safeWindow}-day window). Normal scheduling active.`
      : 'No upcoming configured exams. Normal scheduling active.';

  return {
    active,
    windowDays: safeWindow,
    exams: summaries,
    nextExam,
    totalRemainingMinutes,
    suggestedDailyAllocationMinutes,
    priorityTopicIds: Array.from(priorityTopicIds),
    prioritySubjectCodes: Array.from(prioritySubjectCodes),
    statusNote,
  };
}

export function findMatchingActiveExam(
  mission: DailyMission,
  examReport: ExamModeReport
): ExamModeItemSummary | null {
  if (!examReport.active || mission.category !== 'study') return null;
  const topicId = mission.navigationTarget.topicId;
  const subjectCode = mission.navigationTarget.subjectCode;
  for (const ex of examReport.exams) {
    if (!ex.isWithinWindow) continue;
    if (topicId && ex.relevantTopicIds.includes(topicId)) return ex;
    if (subjectCode && examReport.prioritySubjectCodes.includes(subjectCode)) return ex;
  }
  return null;
}
