import type { ExpenseTransaction, FocusSession, Habit, Task } from '../types/index.ts';

/**
 * Generates an Obsidian / Notion-ready Markdown Daily Note with YAML frontmatter.
 */
export function buildObsidianDailyNoteMarkdown(params: {
  dateStr: string;
  tasks: Task[];
  sessions: FocusSession[];
  habits: Habit[];
  expenses: ExpenseTransaction[];
  currencySymbol?: string;
}): string {
  const { dateStr, tasks, sessions, habits, expenses, currencySymbol = '₹' } = params;

  const todaySessions = sessions.filter(
    (s) => s.completed !== false && s.mode === 'work' && (s.endedAt || s.startedAt || '').startsWith(dateStr)
  );
  const focusMins = todaySessions.reduce((a, s) => a + (s.durationMinutes || 0), 0);

  const completedTasks = tasks.filter(
    (t) => !t.deletedAt && t.status === 'completed' && (t.completedAt || t.updatedAt || '').startsWith(dateStr)
  );
  const openTasks = tasks.filter((t) => !t.deletedAt && t.status !== 'completed' && t.dueDate === dateStr);

  const doneHabits = habits.filter((h) => !h.deletedAt && (h.completedDates || []).includes(dateStr));
  const todayExpenses = expenses.filter((e) => !e.deletedAt && e.date === dateStr);
  const totalSpent = todayExpenses.reduce((a, e) => a + (e.amountPaise || 0), 0) / 100;

  const lines: string[] = [
    '---',
    `date: ${dateStr}`,
    'source: FocusFlow & Finance',
    `focus_minutes: ${focusMins}`,
    `tasks_completed: ${completedTasks.length}`,
    `habits_done: ${doneHabits.length}`,
    `daily_spend: ${totalSpent.toFixed(2)}`,
    'tags: [daily-note, focusflow]',
    '---',
    '',
    `# Daily Note — ${dateStr}`,
    '',
    '## Deep Focus',
    `- **Total Focus:** ${Math.floor(focusMins / 60)}h ${focusMins % 60}m (${todaySessions.length} sessions)`,
    '',
    '## Tasks Shipped',
    ...(completedTasks.length > 0
      ? completedTasks.map((t) => `- [x] ${t.title}`)
      : ['- _No tasks completed yet today._']),
    '',
    '## Still Open (Due Today)',
    ...(openTasks.length > 0
      ? openTasks.map((t) => `- [ ] ${t.title}`)
      : ['- _All due tasks cleared._']),
    '',
    '## Habits Completed',
    ...(doneHabits.length > 0 ? doneHabits.map((h) => `- [x] ${h.title}`) : ['- _None logged yet._']),
    '',
    '## Finance Ledger',
    `- **Total Spend Today:** ${currencySymbol}${totalSpent.toFixed(2)}`,
    ...todayExpenses.map(
      (e) => `- ${currencySymbol}${((e.amountPaise || 0) / 100).toFixed(2)} — ${e.description || 'Expense'}`
    ),
    '',
  ];

  return lines.join('\n');
}
