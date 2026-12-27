import { clientDataCache } from '../../lib/dataCache.ts';
import { loadUnifiedServerSnapshot } from '../gamification/unified/unifiedRpgStore.ts';
import { CORE_UNIFIED_QUESTS } from '../gamification/unified/unifiedSystemsEngine.ts';
import type { IntelligenceModeId } from './intelligenceTypes.ts';

/**
 * Builds a compact, read-only, module-specific context summary from already-cached
 * FocusFlow data. NEVER reads Firestore, NEVER sends passwords/tokens/API keys,
 * and NEVER sends the entire database. Clearly marks unavailable data.
 */
export function buildCompactIntelligenceContext(params: {
  uid: string;
  mode: IntelligenceModeId;
  todayStr: string;
  timezone: string;
}): string {
  const { uid, mode, todayStr, timezone } = params;
  const lines: string[] = [`Date: ${todayStr} (${timezone})`, `Active Mode: ${mode}`];

  const tasks = clientDataCache.getTasks();
  if (Array.isArray(tasks)) {
    const open = tasks.filter((t) => t.status !== 'completed' && !t.deletedAt);
    const overdue = open.filter((t) => typeof t.dueDate === 'string' && t.dueDate.slice(0, 10) < todayStr);
    const dueToday = open.filter((t) => typeof t.dueDate === 'string' && t.dueDate.slice(0, 10) === todayStr);
    lines.push(
      `Tasks: ${open.length} open (${overdue.length} overdue, ${dueToday.length} due today).`
    );
    if (mode === 'tasks' || mode === 'daily' || mode === 'chat' || mode === 'voice') {
      const topTitles = open.slice(0, 8).map((t) => {
        const due = t.dueDate ? ` [due ${t.dueDate.slice(0, 10)}]` : '';
        return `- ${t.title} (${t.priority || 'low'}${due})`;
      });
      if (topTitles.length > 0) {
        lines.push('Top open tasks:\n' + topTitles.join('\n'));
      }
    }
  } else if (mode === 'tasks' || mode === 'daily' || mode === 'chat') {
    lines.push('Tasks: unavailable in local cache right now.');
  }

  if (mode === 'quests' || mode === 'daily' || mode === 'analytics' || mode === 'chat') {
    const snap = loadUnifiedServerSnapshot(uid);
    if (snap) {
      lines.push(`Unified RPG: Lv.${snap.overallLevel}, ${snap.overallXp} XP, Rank ${snap.rankStageId}.`);
      const questLines = CORE_UNIFIED_QUESTS.filter((q) => q.verificationSource === 'verified_event').map((q) => {
        const entry = snap.quests?.[q.id];
        return `- ${q.title}: ${entry?.progress ?? 0}/${q.target} (${entry?.status ?? 'active'}, +${q.rewardCoins} Coins)`;
      });
      lines.push('Unified Quests:\n' + questLines.join('\n'));
    } else {
      lines.push('Unified RPG: unavailable (not yet hydrated from server).');
    }
  }

  if (mode === 'finance') {
    const tx = clientDataCache.getTransactions();
    if (tx) {
      const incPaise = tx.incomes.filter((i) => !i.deletedAt).reduce((s, i) => s + (i.amountPaise || 0), 0);
      const expPaise = tx.expenses.filter((e) => !e.deletedAt).reduce((s, e) => s + (e.amountPaise || 0), 0);
      lines.push(
        `Finance (recorded totals, read-only): Income ₹${(incPaise / 100).toFixed(2)}, Expenses ₹${(expPaise / 100).toFixed(2)}, Net ₹${((incPaise - expPaise) / 100).toFixed(2)}.`
      );
    } else {
      lines.push('Finance: unavailable in local cache right now (never invent amounts).');
    }
  }

  if (mode === 'health') {
    lines.push('Health: private local check-in details are intentionally omitted unless explicitly typed by the user.');
  }

  return lines.join('\n').slice(0, 5000);
}
