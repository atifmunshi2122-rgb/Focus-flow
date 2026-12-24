/**
 * Module B — Personal Environment Studio Deterministic Engine (Zero AI)
 */

import type {
  EnvironmentProfile,
  EnvironmentScheduleRule,
  EnvironmentStudioStore,
  EnvironmentWidgetConfig,
} from '../../types/environmentStudio.ts';

const ENV_STORAGE_PREFIX = 'ff_env_studio_v1_';

export const DEFAULT_WIDGETS: EnvironmentWidgetConfig[] = [
  { id: 'w_clock', type: 'clock', label: 'Clock Widget', size: 'compact', hidden: false, order: 0 },
  { id: 'w_timer', type: 'focus_timer', label: 'Focus Timer', size: 'compact', hidden: false, order: 1 },
  { id: 'w_tasks', type: 'tasks', label: 'Priority Tasks', size: 'wide', hidden: false, order: 2 },
  { id: 'w_notes', type: 'notes', label: 'Quick Notes', size: 'compact', hidden: false, order: 3 },
  { id: 'w_ambient', type: 'ambient_controls', label: 'Ambient Controls', size: 'compact', hidden: false, order: 4 },
  { id: 'w_calendar', type: 'calendar', label: 'Calendar Preview', size: 'compact', hidden: true, order: 5 },
  { id: 'w_shortcuts', type: 'shortcuts', label: 'Shortcuts', size: 'compact', hidden: true, order: 6 },
];

export const BUILT_IN_ENVIRONMENTS: EnvironmentProfile[] = [
  {
    id: 'env_focus',
    name: 'Deep Focus Workspace',
    description: 'Low-distraction dark glass workspace tuned for deep study sprints.',
    category: 'focus',
    collection: 'Study Collection',
    backgroundStyle: 'glass_dark',
    accentColor: '#6366f1',
    ambientPreset: 'rain',
    reducedMotionPreferred: false,
    favourite: true,
    archived: false,
    widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })),
    lastUsedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'env_coding',
    name: 'Coding Workspace',
    description: 'Clean slate layout with quick timer and priority task board.',
    category: 'coding',
    collection: 'Study Collection',
    backgroundStyle: 'minimal_slate',
    accentColor: '#38bdf8',
    ambientPreset: 'drone',
    reducedMotionPreferred: false,
    favourite: false,
    archived: false,
    widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })),
    lastUsedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'env_creative',
    name: 'Creative Studio',
    description: 'Aurora glass backdrop with notes, shortcuts & cafe ambience.',
    category: 'creative',
    collection: 'Creative Collection',
    backgroundStyle: 'aurora',
    accentColor: '#a78bfa',
    ambientPreset: 'cafe',
    reducedMotionPreferred: false,
    favourite: false,
    archived: false,
    widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })),
    lastUsedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'env_reading',
    name: 'Reading Environment',
    description: 'Warm, calm reading space with reduced motion enabled.',
    category: 'reading',
    collection: 'Personal Collection',
    backgroundStyle: 'warm_paper',
    accentColor: '#f59e0b',
    ambientPreset: 'ocean',
    reducedMotionPreferred: true,
    favourite: false,
    archived: false,
    widgets: DEFAULT_WIDGETS.map((w) => ({
      ...w,
      hidden: w.type !== 'clock' && w.type !== 'notes' && w.type !== 'ambient_controls',
    })),
    lastUsedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'env_minimal',
    name: 'Minimal Workspace',
    description: 'Only clock & focus timer visible for maximum clarity.',
    category: 'minimal',
    collection: 'Personal Collection',
    backgroundStyle: 'minimal_slate',
    accentColor: '#10b981',
    ambientPreset: 'off',
    reducedMotionPreferred: true,
    favourite: false,
    archived: false,
    widgets: DEFAULT_WIDGETS.map((w) => ({
      ...w,
      hidden: w.type !== 'clock' && w.type !== 'focus_timer',
    })),
    lastUsedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'env_relax',
    name: 'Relaxation Workspace',
    description: 'Forest mist calm atmosphere for wind-down sessions.',
    category: 'relaxation',
    collection: 'Personal Collection',
    backgroundStyle: 'forest_mist',
    accentColor: '#34d399',
    ambientPreset: 'ocean',
    reducedMotionPreferred: true,
    favourite: false,
    archived: false,
    widgets: DEFAULT_WIDGETS.map((w) => ({
      ...w,
      hidden: w.type !== 'clock' && w.type !== 'ambient_controls',
    })),
    lastUsedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'env_gaming',
    name: 'Gaming Environment',
    description: 'High-contrast energetic accent layout for break hours.',
    category: 'gaming',
    collection: 'Personal Collection',
    backgroundStyle: 'aurora',
    accentColor: '#fb7185',
    ambientPreset: 'off',
    reducedMotionPreferred: false,
    favourite: false,
    archived: false,
    widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })),
    lastUsedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function defaultEnvironmentStudioStore(): EnvironmentStudioStore {
  return {
    environments: BUILT_IN_ENVIRONMENTS.map((e) => ({
      ...e,
      widgets: e.widgets.map((w) => ({ ...w })),
    })),
    activeEnvironmentId: 'env_focus',
    collections: ['Study Collection', 'Creative Collection', 'Personal Collection'],
    schedules: [],
    schemaVersion: 1,
  };
}

export function loadEnvironmentStudioStore(uid?: string | null): EnvironmentStudioStore {
  if (typeof window === 'undefined') return defaultEnvironmentStudioStore();
  try {
    const raw = window.localStorage.getItem(`${ENV_STORAGE_PREFIX}${uid || 'usr_guest'}`);
    if (!raw) return defaultEnvironmentStudioStore();
    const parsed = JSON.parse(raw) as Partial<EnvironmentStudioStore>;
    const defaults = defaultEnvironmentStudioStore();
    return {
      environments:
        Array.isArray(parsed.environments) && parsed.environments.length > 0
          ? parsed.environments
          : defaults.environments,
      activeEnvironmentId: parsed.activeEnvironmentId ?? defaults.activeEnvironmentId,
      collections:
        Array.isArray(parsed.collections) && parsed.collections.length > 0
          ? parsed.collections
          : defaults.collections,
      schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
      schemaVersion: 1,
    };
  } catch {
    return defaultEnvironmentStudioStore();
  }
}

export function saveEnvironmentStudioStore(
  uid: string | null | undefined,
  store: EnvironmentStudioStore
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${ENV_STORAGE_PREFIX}${uid || 'usr_guest'}`,
      JSON.stringify(store)
    );
  } catch {
    // ignore quota errors
  }
}

export function duplicateEnvironment(env: EnvironmentProfile): EnvironmentProfile {
  const now = new Date().toISOString();
  return {
    ...env,
    id: `env_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${env.name} (Copy)`,
    favourite: false,
    widgets: env.widgets.map((w) => ({ ...w })),
    lastUsedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function moveWidgetOrder(
  widgets: EnvironmentWidgetConfig[],
  widgetId: string,
  direction: -1 | 1
): EnvironmentWidgetConfig[] {
  const sorted = [...widgets].sort((a, b) => a.order - b.order);
  const idx = sorted.findIndex((w) => w.id === widgetId);
  const target = idx + direction;
  if (idx === -1 || target < 0 || target >= sorted.length) return widgets;
  const copy = [...sorted];
  const [moved] = copy.splice(idx, 1);
  copy.splice(target, 0, moved);
  return copy.map((w, i) => ({ ...w, order: i }));
}

export function resolveScheduledEnvironment(
  schedules: EnvironmentScheduleRule[],
  timeHHMM: string,
  dayOfWeek: number
): string | null {
  for (const rule of schedules) {
    if (!rule.enabled) continue;
    if (!rule.days.includes(dayOfWeek)) continue;
    if (timeHHMM >= rule.startTime && timeHHMM < rule.endTime) {
      return rule.environmentId;
    }
  }
  return null;
}

export function validateEnvironmentImport(raw: unknown): {
  ok: true;
  environment: EnvironmentProfile;
} | {
  ok: false;
  error: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid environment preset JSON.' };
  }
  const rec = raw as Partial<EnvironmentProfile>;
  if (typeof rec.name !== 'string' || !rec.name.trim()) {
    return { ok: false, error: 'Preset must include a valid name.' };
  }
  const now = new Date().toISOString();
  return {
    ok: true,
    environment: {
      id: `env_imp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: rec.name.trim(),
      description: typeof rec.description === 'string' ? rec.description : '',
      category: rec.category || 'custom',
      collection: typeof rec.collection === 'string' ? rec.collection : 'Personal Collection',
      backgroundStyle: rec.backgroundStyle || 'glass_dark',
      accentColor: typeof rec.accentColor === 'string' ? rec.accentColor : '#6366f1',
      ambientPreset: rec.ambientPreset || 'off',
      reducedMotionPreferred: Boolean(rec.reducedMotionPreferred),
      favourite: false,
      archived: false,
      widgets: Array.isArray(rec.widgets) && rec.widgets.length > 0
        ? rec.widgets
        : DEFAULT_WIDGETS.map((w) => ({ ...w })),
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
    },
  };
}
