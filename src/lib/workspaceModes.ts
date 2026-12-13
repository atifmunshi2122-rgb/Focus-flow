import type { NavTab } from '../context/AppContext.tsx';

export type WorkspaceModeId = 'all' | 'exam' | 'career' | 'finance' | 'minimal';

export interface WorkspaceModeDefinition {
  id: WorkspaceModeId;
  label: string;
  shortLabel: string;
  description: string;
  allowedTabs: NavTab[] | null; // null = all tabs visible
}

export const WORKSPACE_MODES: WorkspaceModeDefinition[] = [
  {
    id: 'all',
    label: 'Full Workspace',
    shortLabel: 'All',
    description: 'Show all 30+ FocusFlow & Finance modules',
    allowedTabs: null,
  },
  {
    id: 'exam',
    label: 'Exam Mode',
    shortLabel: 'Exam',
    description: 'Study OS, Pomodoro, Time-Blocks, Tasks & Calendar only',
    allowedTabs: ['dashboard', 'study', 'focus', 'timeblocks', 'tasks', 'calendar', 'settings'],
  },
  {
    id: 'career',
    label: 'Career Grind',
    shortLabel: 'Career',
    description: 'Career OS, DSA Tracker, Focus, Tasks & Calendar',
    allowedTabs: ['dashboard', 'career', 'focus', 'tasks', 'calendar', 'settings'],
  },
  {
    id: 'finance',
    label: 'Finance Day',
    shortLabel: 'Finance',
    description: 'Finance Overview, Allowance, Ledger, Envelopes & Vaults',
    allowedTabs: ['dashboard', 'finance', 'allowance', 'transactions', 'bills', 'envelopes', 'vaults', 'settings'],
  },
  {
    id: 'minimal',
    label: 'Minimal Focus',
    shortLabel: 'Minimal',
    description: '4 essential views: Dashboard, Focus, Tasks, Finance',
    allowedTabs: ['dashboard', 'focus', 'tasks', 'finance', 'settings'],
  },
];

export function getWorkspaceMode(modeId: WorkspaceModeId): WorkspaceModeDefinition {
  return WORKSPACE_MODES.find((m) => m.id === modeId) || WORKSPACE_MODES[0];
}

export function isTabVisibleInWorkspaceMode(tab: NavTab, modeId: WorkspaceModeId): boolean {
  const mode = getWorkspaceMode(modeId);
  if (!mode.allowedTabs) return true;
  return mode.allowedTabs.includes(tab);
}

export function loadWorkspaceMode(uid: string): WorkspaceModeId {
  if (typeof window === 'undefined') return 'all';
  try {
    const raw = window.localStorage.getItem(`ff_workspace_mode_v1_${uid}`);
    if (raw === 'exam' || raw === 'career' || raw === 'finance' || raw === 'minimal' || raw === 'all') {
      return raw;
    }
    return 'all';
  } catch {
    return 'all';
  }
}

export function saveWorkspaceMode(uid: string, mode: WorkspaceModeId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`ff_workspace_mode_v1_${uid}`, mode);
  } catch {
    // ignore storage quota errors
  }
}
