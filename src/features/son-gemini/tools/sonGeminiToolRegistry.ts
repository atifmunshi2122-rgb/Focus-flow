/**
 * Son Gemini AI — Central Typed Application CRUD Tool Registry
 *
 * Every tool maps strictly to an EXISTING FocusFlow repository method (src/lib/api.ts
 * or src/features/personal-memory/engine/personalMemoryEngine.ts).
 *
 * Security invariants:
 * - Zero arbitrary JS / SQL / direct Firestore writes.
 * - Tools NEVER accept uid/userId/ownerUid overrides; auth comes solely from context.authenticatedUid.
 * - Destructive, bulk, and sensitive finance/recovery writes require explicit approval.
 */

import { api } from '../../../lib/api.ts';
import { SON_GEMINI_LIMITS, type SonGeminiToolDefinition } from '../types/sonGemini.ts';
import { wrapUntrustedData } from '../agent/sonGeminiExecutionGuard.ts';
import {
  addPersonalMemory,
  loadPersonalMemoryStore,
  savePersonalMemoryStore,
  savePersonalMemoryStoreAsync,
} from '../../personal-memory/engine/personalMemoryEngine.ts';
import { validateRecordForWrite } from '../../personal-memory/gatekeeper/memoryGatekeeper.ts';

function okStr(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function clampLimit(v: unknown, fallback = 25): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : fallback;
  return Math.max(1, Math.min(SON_GEMINI_LIMITS.maxPaginationLimit, n));
}

export const SON_GEMINI_TOOL_REGISTRY: readonly SonGeminiToolDefinition[] = [
  // ===================== DASHBOARD =====================
  {
    name: 'dashboard.getSummary',
    description: 'Read the authenticated user dashboard overview metrics.',
    module: 'dashboard',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: { type: 'object', properties: {} },
    outputDescription: 'Dashboard summary object wrapped as untrusted user data.',
    validate: () => ({ valid: true }),
    async execute(_args, ctx) {
      const data = await api.getDashboard();
      return {
        ok: true,
        toolName: 'dashboard.getSummary',
        module: 'dashboard',
        operation: 'READ',
        data: wrapUntrustedData('dashboard', data),
        summary: `Retrieved dashboard summary for ${ctx.authenticatedUid}.`,
      };
    },
  },

  // ===================== TASKS =====================
  {
    name: 'tasks.list',
    description: 'List or search tasks belonging to the signed-in user.',
    module: 'tasks',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional case-insensitive title filter.' },
        status: { type: 'string', description: 'Optional task status filter.' },
        limit: { type: 'number', description: 'Max tasks to return (1-100).' },
      },
    },
    outputDescription: 'Filtered array of user tasks.',
    validate: () => ({ valid: true }),
    async execute(args) {
      const all = await api.getTasks();
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const status = typeof args.status === 'string' ? args.status.trim().toLowerCase() : '';
      const filtered = all
        .filter((t) => !t.deletedAt)
        .filter((t) => (!query ? true : (t.title || '').toLowerCase().includes(query)))
        .filter((t) => (!status ? true : String(t.status || '').toLowerCase() === status))
        .slice(0, clampLimit(args.limit));
      return {
        ok: true,
        toolName: 'tasks.list',
        module: 'tasks',
        operation: 'READ',
        recordIds: filtered.map((t) => t.id),
        data: wrapUntrustedData('tasks', filtered),
        summary: `Found ${filtered.length} matching task(s).`,
      };
    },
  },
  {
    name: 'tasks.create',
    description: 'Create a new task for the signed-in user.',
    module: 'tasks',
    operation: 'CREATE',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task title.', required: true },
        description: { type: 'string', description: 'Optional task description.' },
        priority: { type: 'string', description: 'Priority level.', enum: ['low', 'medium', 'high'] },
        dueDate: { type: 'string', description: 'Optional YYYY-MM-DD due date.' },
      },
      required: ['title'],
    },
    outputDescription: 'Created task record.',
    validate: (args) =>
      okStr(args.title) ? { valid: true } : { valid: false, reason: 'Task title is required.' },
    async execute(args) {
      const created = await api.createTask({
        title: String(args.title).trim(),
        description: typeof args.description === 'string' ? args.description.trim() : '',
        priority:
          args.priority === 'low' ||
          args.priority === 'medium' ||
          args.priority === 'high'
            ? args.priority
            : 'medium',
        dueDate: typeof args.dueDate === 'string' && args.dueDate.trim() ? args.dueDate.trim() : undefined,
      });
      return {
        ok: true,
        toolName: 'tasks.create',
        module: 'tasks',
        operation: 'CREATE',
        recordIds: [created.id],
        data: created,
        summary: `Created task "${created.title}".`,
      };
    },
  },
  {
    name: 'tasks.update',
    description: 'Update an existing task title, description, status, or priority.',
    module: 'tasks',
    operation: 'UPDATE',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task ID.', required: true },
        title: { type: 'string', description: 'Updated title.' },
        description: { type: 'string', description: 'Updated description.' },
        status: { type: 'string', description: 'Updated status.', enum: ['todo', 'in_progress', 'done'] },
      },
      required: ['id'],
    },
    outputDescription: 'Updated task record.',
    validate: (args) =>
      okStr(args.id) ? { valid: true } : { valid: false, reason: 'Task id is required.' },
    async execute(args) {
      const id = String(args.id).trim();
      const patch: Record<string, unknown> = {};
      if (okStr(args.title)) patch.title = args.title.trim();
      if (typeof args.description === 'string') patch.description = args.description.trim();
      if (args.status === 'todo' || args.status === 'in_progress' || args.status === 'done') {
        patch.status = args.status;
      }
      const updated = await api.updateTask(id, patch);
      return {
        ok: true,
        toolName: 'tasks.update',
        module: 'tasks',
        operation: 'UPDATE',
        recordIds: [id],
        data: updated,
        summary: `Updated task ${id}.`,
      };
    },
  },
  {
    name: 'tasks.delete',
    description: 'Soft-delete a task (moves it to Trash for recovery).',
    module: 'tasks',
    operation: 'DELETE',
    requiresConfirmation: true,
    isBulkOrDestructive: true,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task ID to soft-delete.', required: true },
      },
      required: ['id'],
    },
    outputDescription: 'Deletion confirmation.',
    validate: (args) =>
      okStr(args.id) ? { valid: true } : { valid: false, reason: 'Task id is required.' },
    async execute(args) {
      const id = String(args.id).trim();
      await api.deleteTask(id);
      return {
        ok: true,
        toolName: 'tasks.delete',
        module: 'tasks',
        operation: 'DELETE',
        recordIds: [id],
        summary: `Moved task ${id} to Trash.`,
      };
    },
  },

  // ===================== HABITS =====================
  {
    name: 'habits.list',
    description: 'List all active habits for the signed-in user.',
    module: 'habits',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: { type: 'object', properties: {} },
    outputDescription: 'Array of user habits.',
    validate: () => ({ valid: true }),
    async execute() {
      const habits = await api.getHabits();
      return {
        ok: true,
        toolName: 'habits.list',
        module: 'habits',
        operation: 'READ',
        recordIds: habits.map((h) => h.id),
        data: wrapUntrustedData('habits', habits),
        summary: `Found ${habits.length} habit(s).`,
      };
    },
  },
  {
    name: 'habits.create',
    description: 'Create a new habit.',
    module: 'habits',
    operation: 'CREATE',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Habit name.', required: true },
        description: { type: 'string', description: 'Optional description.' },
      },
      required: ['title'],
    },
    outputDescription: 'Created habit.',
    validate: (args) =>
      okStr(args.title) ? { valid: true } : { valid: false, reason: 'Habit title is required.' },
    async execute(args) {
      const created = await api.createHabit({
        title: String(args.title).trim(),
        description: typeof args.description === 'string' ? args.description.trim() : '',
      });
      return {
        ok: true,
        toolName: 'habits.create',
        module: 'habits',
        operation: 'CREATE',
        recordIds: [created.id],
        data: created,
        summary: `Created habit "${created.title}".`,
      };
    },
  },
  {
    name: 'habits.delete',
    description: 'Delete a habit.',
    module: 'habits',
    operation: 'DELETE',
    requiresConfirmation: true,
    isBulkOrDestructive: true,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Habit ID.', required: true } },
      required: ['id'],
    },
    outputDescription: 'Deletion confirmation.',
    validate: (args) =>
      okStr(args.id) ? { valid: true } : { valid: false, reason: 'Habit id is required.' },
    async execute(args) {
      const id = String(args.id).trim();
      await api.deleteHabit(id);
      return {
        ok: true,
        toolName: 'habits.delete',
        module: 'habits',
        operation: 'DELETE',
        recordIds: [id],
        summary: `Deleted habit ${id}.`,
      };
    },
  },

  // ===================== FOCUS =====================
  {
    name: 'focus.getStats',
    description: 'Read focus timer statistics and recent sessions.',
    module: 'focus',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: { type: 'object', properties: {} },
    outputDescription: 'Focus statistics summary.',
    validate: () => ({ valid: true }),
    async execute() {
      const stats = await api.getFocusStats();
      return {
        ok: true,
        toolName: 'focus.getStats',
        module: 'focus',
        operation: 'READ',
        data: wrapUntrustedData('focus', stats),
        summary: 'Retrieved focus timer statistics.',
      };
    },
  },

  // ===================== CALENDAR / TIME BLOCKS =====================
  {
    name: 'calendar.listTimeBlocks',
    description: 'List time blocks for an optional YYYY-MM-DD date.',
    module: 'calendar',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'Optional YYYY-MM-DD date.' } },
    },
    outputDescription: 'List of time blocks.',
    validate: () => ({ valid: true }),
    async execute(args) {
      const date = okStr(args.date) ? args.date.trim() : undefined;
      const blocks = await api.getTimeBlocks(date);
      return {
        ok: true,
        toolName: 'calendar.listTimeBlocks',
        module: 'calendar',
        operation: 'READ',
        recordIds: blocks.map((b) => b.id),
        data: wrapUntrustedData('calendar', blocks),
        summary: `Found ${blocks.length} time block(s).`,
      };
    },
  },

  // ===================== FINANCE =====================
  {
    name: 'finance.getSummary',
    description: 'Read financial summary for a period.',
    module: 'finance',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: {
      type: 'object',
      properties: {
        filter: { type: 'string', description: 'Period filter (e.g. this_month, last_month).' },
      },
    },
    outputDescription: 'Finance summary object.',
    validate: () => ({ valid: true }),
    async execute(args) {
      const filter = okStr(args.filter) ? args.filter.trim() : 'this_month';
      const summary = await api.getFinanceSummary(filter);
      return {
        ok: true,
        toolName: 'finance.getSummary',
        module: 'finance',
        operation: 'READ',
        data: wrapUntrustedData('finance', summary),
        summary: `Retrieved finance summary (${filter}).`,
      };
    },
  },
  {
    name: 'finance.listExpenses',
    description: 'List recent expense transactions.',
    module: 'finance',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number', description: 'Max items (1-100).' } },
    },
    outputDescription: 'Array of expense transactions.',
    validate: () => ({ valid: true }),
    async execute(args) {
      const expenses = (await api.getExpenses()).filter((e) => !e.deletedAt).slice(0, clampLimit(args.limit));
      return {
        ok: true,
        toolName: 'finance.listExpenses',
        module: 'finance',
        operation: 'READ',
        recordIds: expenses.map((e) => e.id),
        data: wrapUntrustedData('finance', expenses),
        summary: `Found ${expenses.length} expense(s).`,
      };
    },
  },
  {
    name: 'finance.listBills',
    description: 'List bills and payment statuses.',
    module: 'finance',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: { type: 'object', properties: {} },
    outputDescription: 'Array of bills.',
    validate: () => ({ valid: true }),
    async execute() {
      const bills = await api.getBills();
      return {
        ok: true,
        toolName: 'finance.listBills',
        module: 'finance',
        operation: 'READ',
        recordIds: bills.map((b) => b.id),
        data: wrapUntrustedData('finance', bills),
        summary: `Found ${bills.length} bill(s).`,
      };
    },
  },
  {
    name: 'finance.deleteExpense',
    description: 'Soft-delete an expense record (protected action requiring user confirmation).',
    module: 'finance',
    operation: 'DELETE',
    requiresConfirmation: true,
    isBulkOrDestructive: true,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Expense ID.', required: true } },
      required: ['id'],
    },
    outputDescription: 'Soft-delete result.',
    validate: (args) =>
      okStr(args.id) ? { valid: true } : { valid: false, reason: 'Expense id is required.' },
    async execute(args) {
      const id = String(args.id).trim();
      await api.deleteExpense(id);
      return {
        ok: true,
        toolName: 'finance.deleteExpense',
        module: 'finance',
        operation: 'DELETE',
        recordIds: [id],
        summary: `Moved expense ${id} to Trash.`,
      };
    },
  },

  // ===================== STUDY OS =====================
  {
    name: 'study.listSubjects',
    description: 'List all Study OS subjects.',
    module: 'study',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: { type: 'object', properties: {} },
    outputDescription: 'Array of study subjects.',
    validate: () => ({ valid: true }),
    async execute() {
      const subjects = await api.getStudySubjects();
      return {
        ok: true,
        toolName: 'study.listSubjects',
        module: 'study',
        operation: 'READ',
        recordIds: subjects.map((s) => s.id),
        data: wrapUntrustedData('study', subjects),
        summary: `Found ${subjects.length} study subject(s).`,
      };
    },
  },
  {
    name: 'study.listMistakes',
    description: 'List Study OS recorded mistakes, optionally filtered by query.',
    module: 'study',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Optional filter text.' } },
    },
    outputDescription: 'Array of study mistakes.',
    validate: () => ({ valid: true }),
    async execute(args) {
      const all = await api.getStudyMistakes();
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const filtered = q
        ? all.filter((m) => JSON.stringify(m).toLowerCase().includes(q))
        : all;
      return {
        ok: true,
        toolName: 'study.listMistakes',
        module: 'study',
        operation: 'READ',
        recordIds: filtered.map((m) => m.id),
        data: wrapUntrustedData('study', filtered),
        summary: `Found ${filtered.length} study mistake(s).`,
      };
    },
  },
  {
    name: 'study.listRevisions',
    description: 'List scheduled Study OS spaced-repetition revisions.',
    module: 'study',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: { type: 'object', properties: {} },
    outputDescription: 'Array of revisions.',
    validate: () => ({ valid: true }),
    async execute() {
      const revisions = await api.getStudyRevisions();
      return {
        ok: true,
        toolName: 'study.listRevisions',
        module: 'study',
        operation: 'READ',
        recordIds: revisions.map((r) => r.id),
        data: wrapUntrustedData('study', revisions),
        summary: `Found ${revisions.length} revision record(s).`,
      };
    },
  },

  // ===================== PERSONAL MEMORY OS (GATEKEEPER-PROTECTED) =====================
  {
    name: 'personalMemory.search',
    description: 'Search Personal Memory OS memories, mistakes, and lessons for the signed-in user.',
    module: 'personal_memory',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Search keyword.' } },
    },
    outputDescription: 'Matching memories, mistakes, and lessons wrapped as untrusted data.',
    validate: () => ({ valid: true }),
    async execute(args, ctx) {
      const store = loadPersonalMemoryStore(ctx.authenticatedUid);
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const matches = <T extends object>(arr: T[]) =>
        q ? arr.filter((x) => JSON.stringify(x).toLowerCase().includes(q)) : arr;
      const memories = matches(store.memories);
      const lessons = matches(store.lessons);
      const inbox = matches(store.inbox);
      return {
        ok: true,
        toolName: 'personalMemory.search',
        module: 'personal_memory',
        operation: 'READ',
        recordIds: [...memories.map((m) => m.id), ...lessons.map((l) => l.id), ...inbox.map((i) => i.id)],
        data: wrapUntrustedData('personal_memory', { memories, lessons, inbox }),
        summary: `Found ${memories.length} memory item(s), ${lessons.length} lesson(s), ${inbox.length} inbox item(s).`,
      };
    },
  },
  {
    name: 'personalMemory.createMemory',
    description: 'Save a new entry in Personal Memory OS through the Memory Gatekeeper.',
    module: 'personal_memory',
    operation: 'CREATE',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Memory title.', required: true },
        content: { type: 'string', description: 'Memory content.', required: true },
        category: { type: 'string', description: 'Optional category.' },
      },
      required: ['title', 'content'],
    },
    outputDescription: 'Created Personal Memory record.',
    validate: (args) =>
      okStr(args.title) && okStr(args.content)
        ? { valid: true }
        : { valid: false, reason: 'Both title and content are required.' },
    async execute(args, ctx) {
      const store = loadPersonalMemoryStore(ctx.authenticatedUid);
      const todayStr = new Date().toISOString().slice(0, 10);
      const { store: nextStore, memory } = addPersonalMemory(
        store,
        ctx.authenticatedUid,
        {
          title: String(args.title).trim(),
          content: String(args.content).trim(),
          category: okStr(args.category) ? args.category.trim() : 'Important Information',
        },
        todayStr
      );
      const check = validateRecordForWrite({
        authenticatedUid: ctx.authenticatedUid,
        recordType: 'memory',
        record: memory,
      });
      if (!check.allowed) {
        return {
          ok: false,
          toolName: 'personalMemory.createMemory',
          module: 'personal_memory',
          operation: 'CREATE',
          error: `Memory Gatekeeper rejected write: ${check.reason}`,
          summary: `Blocked by Memory Gatekeeper (${check.decision}).`,
        };
      }
      if (typeof indexedDB !== 'undefined') {
        const saveRes = await savePersonalMemoryStoreAsync(ctx.authenticatedUid, nextStore);
        if (!saveRes.ok) {
          return {
            ok: false,
            toolName: 'personalMemory.createMemory',
            module: 'personal_memory',
            operation: 'CREATE',
            error: `Failed to persist memory: ${saveRes.error}`,
            summary: `Failed to persist memory "${memory.title}" to IndexedDB.`,
          };
        }
      } else {
        savePersonalMemoryStore(ctx.authenticatedUid, nextStore);
      }
      return {
        ok: true,
        toolName: 'personalMemory.createMemory',
        module: 'personal_memory',
        operation: 'CREATE',
        recordIds: [memory.id],
        data: memory,
        summary: `Saved memory "${memory.title}" via Memory Gatekeeper.`,
      };
    },
  },

  // ===================== RECOVERY / TRASH =====================
  {
    name: 'recovery.listTrash',
    description: 'List recoverable soft-deleted items in Trash.',
    module: 'recovery',
    operation: 'READ',
    requiresConfirmation: false,
    isBulkOrDestructive: false,
    inputSchema: { type: 'object', properties: {} },
    outputDescription: 'Trash records.',
    validate: () => ({ valid: true }),
    async execute() {
      const trash = await api.getTrash();
      return {
        ok: true,
        toolName: 'recovery.listTrash',
        module: 'recovery',
        operation: 'READ',
        recordIds: trash.map((t) => t.id),
        data: wrapUntrustedData('recovery', trash),
        summary: `Found ${trash.length} item(s) in Trash.`,
      };
    },
  },
  {
    name: 'recovery.permanentlyDelete',
    description: 'Permanently delete a Trash item (irreversible; requires explicit confirmation).',
    module: 'recovery',
    operation: 'DELETE',
    requiresConfirmation: true,
    isBulkOrDestructive: true,
    inputSchema: {
      type: 'object',
      properties: {
        entityType: { type: 'string', description: 'Entity type in Trash.', required: true },
        id: { type: 'string', description: 'Record ID.', required: true },
      },
      required: ['entityType', 'id'],
    },
    outputDescription: 'Permanent deletion result.',
    validate: (args) =>
      okStr(args.entityType) && okStr(args.id)
        ? { valid: true }
        : { valid: false, reason: 'Both entityType and id are required.' },
    async execute(args) {
      await api.permanentlyDeleteTrashItem(
        String(args.entityType) as Parameters<typeof api.permanentlyDeleteTrashItem>[0],
        String(args.id).trim()
      );
      return {
        ok: true,
        toolName: 'recovery.permanentlyDelete',
        module: 'recovery',
        operation: 'DELETE',
        recordIds: [String(args.id).trim()],
        summary: `Permanently deleted ${String(args.entityType)} ${String(args.id)}.`,
      };
    },
  },
];

export function getToolByName(name: string): SonGeminiToolDefinition | undefined {
  return SON_GEMINI_TOOL_REGISTRY.find((t) => t.name === name);
}

export function getToolDeclarations() {
  return SON_GEMINI_TOOL_REGISTRY.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.inputSchema,
  }));
}
