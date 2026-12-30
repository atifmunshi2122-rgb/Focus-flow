import type { Task, TimeBlock } from '../types/index.ts';

export interface ScheduleConflict {
  kind: 'time_block_overlap' | 'task_deadline_overlap';
  id: string;
  title: string;
  date: string;
  detail: string;
}

/**
 * Detects overlapping TimeBlocks and same-day Task deadlines for a candidate
 * scheduled window without modifying any existing records.
 */
export function detectScheduleConflicts(params: {
  dateStr: string;
  startMinute: number;
  endMinute: number;
  timeBlocks: TimeBlock[];
  tasks: Task[];
  excludeBlockId?: string;
}): ScheduleConflict[] {
  const { dateStr, startMinute, endMinute, timeBlocks, tasks, excludeBlockId } = params;
  const conflicts: ScheduleConflict[] = [];

  for (const b of timeBlocks) {
    if (b.deletedAt) continue;
    if (excludeBlockId && b.id === excludeBlockId) continue;
    if (b.date !== dateStr) continue;
    if (b.startMinute < endMinute && startMinute < b.endMinute) {
      conflicts.push({
        kind: 'time_block_overlap',
        id: b.id,
        title: b.title,
        date: b.date,
        detail: `Overlaps with "${b.title}" (${Math.floor(b.startMinute / 60)}:${String(b.startMinute % 60).padStart(2, '0')}–${Math.floor(b.endMinute / 60)}:${String(b.endMinute % 60).padStart(2, '0')})`,
      });
    }
  }

  for (const t of tasks) {
    if (t.deletedAt || t.status === 'completed') continue;
    if (t.dueDate === dateStr) {
      conflicts.push({
        kind: 'task_deadline_overlap',
        id: t.id,
        title: t.title,
        date: dateStr,
        detail: `Task "${t.title}" is due on ${dateStr}`,
      });
    }
  }

  return conflicts;
}
