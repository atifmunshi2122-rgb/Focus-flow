/**
 * Module B — Personal Environment Studio Types
 * Standalone digital workspace context & layout configurator (distinct from My Home 3D & Theme Studio).
 */

export type EnvironmentCategory =
  | 'focus'
  | 'coding'
  | 'creative'
  | 'reading'
  | 'minimal'
  | 'relaxation'
  | 'gaming'
  | 'custom';

export type EnvironmentWidgetType =
  | 'clock'
  | 'calendar'
  | 'tasks'
  | 'focus_timer'
  | 'notes'
  | 'ambient_controls'
  | 'shortcuts';

export interface EnvironmentWidgetConfig {
  id: string;
  type: EnvironmentWidgetType;
  label: string;
  size: 'compact' | 'wide';
  hidden: boolean;
  order: number;
}

export interface EnvironmentScheduleRule {
  id: string;
  environmentId: string;
  startTime: string; // HH:MM
  endTime: string;   // HH:MM
  enabled: boolean;
  days: number[]; // 0-6
}

export interface EnvironmentProfile {
  id: string;
  name: string;
  description: string;
  category: EnvironmentCategory;
  collection: string;
  backgroundStyle: 'glass_dark' | 'aurora' | 'minimal_slate' | 'warm_paper' | 'forest_mist';
  accentColor: string;
  ambientPreset: 'off' | 'rain' | 'drone' | 'ocean' | 'cafe';
  reducedMotionPreferred: boolean;
  favourite: boolean;
  archived: boolean;
  widgets: EnvironmentWidgetConfig[];
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnvironmentStudioStore {
  environments: EnvironmentProfile[];
  activeEnvironmentId: string | null;
  collections: string[];
  schedules: EnvironmentScheduleRule[];
  schemaVersion: 1;
}
