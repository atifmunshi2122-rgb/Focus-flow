import { Task } from '../types/index.ts';

export interface ParsedQuickTask {
  title: string;
  priority: Task['priority'];
  important: boolean;
  dueDate: string;
  category?: string;
  estimatedPomodoros: number;
  hasTokens: boolean;
  detectedBadges: string[];
}

function addDaysToIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * 100% deterministic rule-based parser for quick task entry.
 * Supports:
 *  - Priority: #high, #medium, #med, #low, !high, !low, !1, !2, !3
 *  - Category: @Engineering, @Learning, @Finance, @Personal, @Design, @General
 *  - Date: today, tomorrow, tmr, next week, in 3d, YYYY-MM-DD
 *  - Pomodoros: ~4p, 4pomo, 4pomos
 */
export function parseQuickTaskInput(
  raw: string,
  todayStr: string,
  knownCategories: string[] = ['General', 'Engineering', 'Finance', 'Personal', 'Design', 'Learning']
): ParsedQuickTask {
  let working = raw.trim();
  let priority: Task['priority'] = 'medium';
  let important = false;
  let dueDate = todayStr;
  let category: string | undefined;
  let estimatedPomodoros = 2;
  const detectedBadges: string[] = [];

  // 0. Important tokens (#important, #imp, *important, ⭐)
  const impMatch = working.match(/(?:^|\s)(#important|#imp|\*important|\*imp|⭐)(?=\s|$)/i);
  if (impMatch) {
    important = true;
    detectedBadges.push('Important ⭐');
    working = working.replace(impMatch[0], ' ');
  }

  // 1. Priority tokens
  const priorityMatch = working.match(/(?:^|\s)(#high|!high|!1|#medium|#med|!med|!2|#low|!low|!3)(?=\s|$)/i);
  if (priorityMatch) {
    const tok = priorityMatch[1].toLowerCase();
    if (tok === '#high' || tok === '!high' || tok === '!1') priority = 'high';
    else if (tok === '#low' || tok === '!low' || tok === '!3') priority = 'low';
    else priority = 'medium';
    detectedBadges.push(`Priority: ${priority}`);
    working = working.replace(priorityMatch[0], ' ');
  }

  // 2. Category tokens (@Category)
  const catMatch = working.match(/(?:^|\s)@([a-zA-Z0-9_-]+)(?=\s|$)/);
  if (catMatch) {
    const rawCat = catMatch[1].toLowerCase();
    const matched = knownCategories.find((c) => c.toLowerCase() === rawCat);
    if (matched) {
      category = matched;
      detectedBadges.push(`Category: ${matched}`);
      working = working.replace(catMatch[0], ' ');
    }
  }

  // 3. Pomodoros (~3p or 3pomo)
  const pomoMatch = working.match(/(?:^|\s)(?:~(\d+)p|(\d+)pomos?)(?=\s|$)/i);
  if (pomoMatch) {
    const count = Number(pomoMatch[1] || pomoMatch[2]);
    if (Number.isFinite(count) && count >= 1) {
      estimatedPomodoros = Math.min(20, Math.max(1, Math.round(count)));
      detectedBadges.push(`${estimatedPomodoros} pomo${estimatedPomodoros > 1 ? 's' : ''}`);
      working = working.replace(pomoMatch[0], ' ');
    }
  }

  // 4. Date tokens
  const isoMatch = working.match(/(?:^|\s)(\d{4}-\d{2}-\d{2})(?=\s|$)/);
  if (isoMatch) {
    dueDate = isoMatch[1];
    detectedBadges.push(`Due: ${dueDate}`);
    working = working.replace(isoMatch[0], ' ');
  } else if (/(?:^|\s)next\s+week(?=\s|$)/i.test(working)) {
    dueDate = addDaysToIso(todayStr, 7);
    detectedBadges.push(`Due: ${dueDate} (next week)`);
    working = working.replace(/(?:^|\s)next\s+week(?=\s|$)/i, ' ');
  } else if (/(?:^|\s)(tomorrow|tmr)(?=\s|$)/i.test(working)) {
    dueDate = addDaysToIso(todayStr, 1);
    detectedBadges.push(`Due: ${dueDate} (tomorrow)`);
    working = working.replace(/(?:^|\s)(tomorrow|tmr)(?=\s|$)/i, ' ');
  } else if (/(?:^|\s)today(?=\s|$)/i.test(working)) {
    dueDate = todayStr;
    detectedBadges.push(`Due: Today`);
    working = working.replace(/(?:^|\s)today(?=\s|$)/i, ' ');
  } else {
    const inDaysMatch = working.match(/(?:^|\s)in\s+(\d+)d(?=\s|$)/i);
    if (inDaysMatch) {
      const n = Math.min(365, Math.max(0, Number(inDaysMatch[1]) || 0));
      dueDate = addDaysToIso(todayStr, n);
      detectedBadges.push(`Due: ${dueDate} (+${n}d)`);
      working = working.replace(inDaysMatch[0], ' ');
    }
  }

  const cleanTitle = working.replace(/\s+/g, ' ').trim() || raw.trim();

  return {
    title: cleanTitle,
    priority,
    important,
    dueDate,
    category,
    estimatedPomodoros,
    hasTokens: detectedBadges.length > 0,
    detectedBadges,
  };
}

export function addDaysIso(isoDate: string, days: number): string {
  return addDaysToIso(isoDate, days);
}
