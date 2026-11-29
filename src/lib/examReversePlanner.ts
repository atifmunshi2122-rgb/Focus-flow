/**
 * 100% Deterministic Exam Syllabus Reverse-Planner (Zero-AI)
 * Computes daily topic quotas so the student finishes 100% of remaining syllabus
 * with a configurable revision buffer before exam day.
 */

import type { StudyExam, StudyTopic } from '../types/study.ts';

export interface ExamReversePlan {
  exam: StudyExam;
  daysLeft: number;
  bufferDays: number;
  effectiveStudyDays: number;
  totalMatchingTopics: number;
  remainingTopics: StudyTopic[];
  dailyQuota: number;
  todaysRecommendedTopics: StudyTopic[];
  status: 'complete' | 'on_track' | 'tight' | 'crunch';
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

const PRIORITY_RANK: Record<string, number> = {
  High: 3,
  Medium: 2,
  Low: 1,
};

export function computeExamReversePlans(input: {
  exams: StudyExam[];
  topics: StudyTopic[];
  todayStr: string;
  revisionBufferDays?: number;
}): ExamReversePlan[] {
  const { exams, topics, todayStr, revisionBufferDays = 3 } = input;
  const activeTopics = topics.filter((t) => !t.deletedAt);

  const upcomingExams = exams
    .filter((e) => !e.deletedAt && Boolean(e.examDate) && e.examDate.slice(0, 10) >= todayStr)
    .sort((a, b) => a.examDate.localeCompare(b.examDate));

  return upcomingExams.map((exam) => {
    const daysLeft = Math.max(0, diffDaysIso(todayStr, exam.examDate));
    const bufferDays = daysLeft > revisionBufferDays ? revisionBufferDays : 0;
    const effectiveStudyDays = Math.max(1, daysLeft - bufferDays);

    const hasSubjectFilter = Array.isArray(exam.subjectIds) && exam.subjectIds.length > 0;
    const normalizedSubIds = new Set((exam.subjectIds || []).map((s) => s.toLowerCase()));

    const matchingTopics = hasSubjectFilter
      ? activeTopics.filter((t) => normalizedSubIds.has((t.subjectCode || '').toLowerCase()))
      : activeTopics;

    const remainingTopics = matchingTopics
      .filter((t) => !(t.theory && t.practice))
      .sort((a, b) => {
        const pDiff = (PRIORITY_RANK[b.priority] || 1) - (PRIORITY_RANK[a.priority] || 1);
        if (pDiff !== 0) return pDiff;
        // Prefer topics where theory is not even started yet
        const tDiff = Number(Boolean(a.theory)) - Number(Boolean(b.theory));
        if (tDiff !== 0) return tDiff;
        return (a.unit || '').localeCompare(b.unit || '');
      });

    const dailyQuota =
      remainingTopics.length === 0 ? 0 : Math.ceil(remainingTopics.length / effectiveStudyDays);

    const todaysRecommendedTopics = remainingTopics.slice(0, Math.min(8, Math.max(1, dailyQuota)));

    let status: ExamReversePlan['status'] = 'on_track';
    if (remainingTopics.length === 0) status = 'complete';
    else if (dailyQuota >= 6) status = 'crunch';
    else if (dailyQuota >= 3) status = 'tight';

    return {
      exam,
      daysLeft,
      bufferDays,
      effectiveStudyDays,
      totalMatchingTopics: matchingTopics.length,
      remainingTopics,
      dailyQuota,
      todaysRecommendedTopics,
      status,
    };
  });
}
