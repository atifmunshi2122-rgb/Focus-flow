import type { FocusSession, StudyExam, StudyRevision, Task } from '../types/index.ts';
import type { NavTab } from '../context/AppContext.tsx';

export type WorkspaceModeId = 'normal' | 'exam_week' | 'chill';

export interface WorkspaceModePreset {
  id: WorkspaceModeId;
  label: string;
  tagline: string;
  dailyFocusMinutes: number;
  enableCalmMode: boolean;
}

export const WORKSPACE_MODE_PRESETS: Record<WorkspaceModeId, WorkspaceModePreset> = {
  normal: {
    id: 'normal',
    label: 'Normal Mode',
    tagline: 'Balanced daily focus, tasks & cashflow tracking',
    dailyFocusMinutes: 100,
    enableCalmMode: false,
  },
  exam_week: {
    id: 'exam_week',
    label: 'Exam Week',
    tagline: 'High-intensity 180m daily target + Calm Mode ON',
    dailyFocusMinutes: 180,
    enableCalmMode: true,
  },
  chill: {
    id: 'chill',
    label: 'Recovery / Chill',
    tagline: 'Light 45m daily maintenance + low-noise view',
    dailyFocusMinutes: 45,
    enableCalmMode: true,
  },
};

export interface NextBestAction {
  id: string;
  title: string;
  reason: string;
  recommendedMinutes: number;
  targetTab: NavTab;
  category: 'exam' | 'task' | 'revision' | 'focus';
  urgency: 'high' | 'medium' | 'calm';
  score: number;
}

export function computeNextBestActions(params: {
  tasks: Task[];
  exams: StudyExam[];
  revisions: StudyRevision[];
  sessions: FocusSession[];
  todayStr: string;
  currentHour: number;
}): {
  primary: NextBestAction;
  alternatives: NextBestAction[];
  energyLabel: 'Peak Window' | 'Steady Window' | 'Wind-Down Window';
} {
  const { tasks, exams, revisions, todayStr, currentHour } = params;

  const energyLabel: 'Peak Window' | 'Steady Window' | 'Wind-Down Window' =
    (currentHour >= 8 && currentHour <= 12) || (currentHour >= 17 && currentHour <= 21)
      ? 'Peak Window'
      : currentHour >= 22 || currentHour < 6
        ? 'Wind-Down Window'
        : 'Steady Window';

  const candidates: NextBestAction[] = [];

  // 1. Overdue & High-Priority Pending Tasks
  const pendingTasks = tasks.filter((t) => !t.deletedAt && t.status !== 'completed');
  for (const t of pendingTasks) {
    let score = 45;
    let urgency: NextBestAction['urgency'] = 'medium';
    const reasons: string[] = [];

    if (t.dueDate && t.dueDate < todayStr) {
      score += 42;
      urgency = 'high';
      reasons.push('Overdue');
    } else if (t.dueDate === todayStr) {
      score += 28;
      reasons.push('Due today');
    }

    if (t.priority === 'high') {
      score += 24;
      urgency = 'high';
      reasons.push('High priority');
    } else if (t.priority === 'medium') {
      score += 10;
    }

    if (energyLabel === 'Peak Window' && (t.estimatedPomodoros || 1) >= 2) {
      score += 12;
      reasons.push('Matches peak energy');
    }

    const mins = Math.min(50, Math.max(25, (t.estimatedPomodoros || 1) * 25));
    candidates.push({
      id: `nba_task_${t.id}`,
      title: t.title,
      reason: reasons.length > 0 ? reasons.join(' · ') : 'Next pending task on your list',
      recommendedMinutes: mins,
      targetTab: 'focus',
      category: 'task',
      urgency,
      score,
    });
  }

  // 2. Upcoming Exams within 14 days
  const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
  for (const ex of exams) {
    if (!ex.examDate) continue;
    const exMs = new Date(`${ex.examDate}T00:00:00`).getTime();
    if (!Number.isFinite(exMs)) continue;
    const daysLeft = Math.ceil((exMs - todayMs) / (1000 * 60 * 60 * 24));
    if (daysLeft < 0 || daysLeft > 14) continue;
    const score = daysLeft <= 3 ? 96 : daysLeft <= 7 ? 84 : 68;
    candidates.push({
      id: `nba_exam_${ex.id}`,
      title: `Prep for ${ex.title}`,
      reason: daysLeft === 0 ? 'Exam is today' : `${daysLeft}d left until exam`,
      recommendedMinutes: energyLabel === 'Peak Window' ? 50 : 25,
      targetTab: 'study',
      category: 'exam',
      urgency: daysLeft <= 5 ? 'high' : 'medium',
      score,
    });
  }

  // 3. Due Revisions
  const dueRevs = revisions.filter(
    (r) => !r.deletedAt && r.status !== 'mastered' && r.nextRevisionAt && r.nextRevisionAt <= todayStr
  );
  if (dueRevs.length > 0) {
    candidates.push({
      id: 'nba_revisions_due',
      title: `Clear ${dueRevs.length} Due Revision${dueRevs.length > 1 ? 's' : ''}`,
      reason: 'Spaced repetition retention window is open today',
      recommendedMinutes: 25,
      targetTab: 'study',
      category: 'revision',
      urgency: dueRevs.length >= 3 ? 'high' : 'medium',
      score: 74 + Math.min(18, dueRevs.length * 4),
    });
  }

  // Sort deterministically by score desc, then title asc
  candidates.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));

  const fallback: NextBestAction = {
    id: 'nba_deep_focus_default',
    title: 'Launch a 25m Deep Focus Sprint',
    reason: `${energyLabel} · Zero overdue blockers right now`,
    recommendedMinutes: 25,
    targetTab: 'focus',
    category: 'focus',
    urgency: 'calm',
    score: 40,
  };

  const primary = candidates[0] || fallback;
  const alternatives = candidates.slice(1, 3);

  return { primary, alternatives, energyLabel };
}
