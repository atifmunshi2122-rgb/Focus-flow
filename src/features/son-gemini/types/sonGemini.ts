/**
 * Son Gemini AI — Core Types & Defaults
 * Default operational state is ALWAYS DEACTIVATED.
 * Missing, invalid, or unverified activation records MUST resolve to OFF.
 */

export type SonGeminiActivationStatus =
  | 'DEACTIVATED'
  | 'VERIFYING'
  | 'ACTIVATED'
  | 'ERROR';

export type SonGeminiProviderId = 'gemini' | 'freeai';

export type SonGeminiProviderStatus =
  | 'NOT_CONFIGURED'
  | 'CONFIGURED'
  | 'AVAILABLE'
  | 'ERROR'
  | 'DISABLED';

export interface SonGeminiProviderPreference {
  provider: SonGeminiProviderId;
  freeaiModel?: string;
  geminiModel?: string;
}

export interface SonGeminiModelInfo {
  id: string;
  name?: string;
  ownedBy?: string;
  supportsTools?: boolean;
}

export interface SonGeminiConnectionTestResult {
  ok: boolean;
  provider: SonGeminiProviderId;
  configured?: boolean;
  configuredModel: string;
  returnedModel?: string;
  modelsCount?: number;
  latencyMs?: number;
  message?: string;
  error?: string;
  testedAt?: string;
}

export type SonGeminiExecutionStatus =
  | 'IDLE'
  | 'PLANNING'
  | 'READING'
  | 'VALIDATING'
  | 'WAITING_FOR_APPROVAL'
  | 'EXECUTING'
  | 'SUCCESS'
  | 'PARTIAL_SUCCESS'
  | 'FAILED'
  | 'CANCELLED';

export type ToolOperationType = 'READ' | 'CREATE' | 'UPDATE' | 'DELETE';

export type SonGeminiModuleId =
  | 'dashboard'
  | 'tasks'
  | 'finance'
  | 'study'
  | 'habits'
  | 'focus'
  | 'fitness'
  | 'career'
  | 'wellbeing'
  | 'calendar'
  | 'social'
  | 'gamification'
  | 'my_home'
  | 'study_room'
  | 'theme_studio'
  | 'graph_studio'
  | 'exports'
  | 'sheet_hub'
  | 'personal_memory'
  | 'recovery';

export interface ModulePermissionRule {
  read: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
}

export interface SonGeminiAutonomySettings {
  allowRoutineAutonomousActions: boolean;
  requireConfirmationForDestructive: boolean;
  allowArchiveOperations: boolean;
  allowBackupOperations: boolean;
}

export interface SonGeminiPermissions {
  modules: Record<SonGeminiModuleId, ModulePermissionRule>;
  autonomy: SonGeminiAutonomySettings;
}

export interface SonGeminiActivationState {
  status: SonGeminiActivationStatus;
  activated: boolean;
  uid: string | null;
  activatedAt: string | null;
  deactivatedAt: string | null;
  activationVersion: number;
  lastError: string | null;
  syncError: string | null;
  updatedAt: string;
}

export interface SonGeminiToolDefinition {
  name: string;
  description: string;
  module: SonGeminiModuleId;
  operation: ToolOperationType;
  requiresConfirmation: boolean;
  isBulkOrDestructive: boolean;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: string; description: string; required?: boolean; enum?: string[] }>;
    required?: string[];
  };
  outputDescription: string;
  validate: (args: Record<string, unknown>) => { valid: boolean; reason?: string };
  execute: (
    args: Record<string, unknown>,
    context: SonGeminiToolContext
  ) => Promise<SonGeminiToolResult>;
}

export interface SonGeminiToolContext {
  authenticatedUid: string;
  operationId: string;
  signal: AbortSignal;
  isActivated: boolean;
  permissions: SonGeminiPermissions;
  isGuest?: boolean;
}

export interface SonGeminiToolResult {
  ok: boolean;
  toolName: string;
  module: SonGeminiModuleId;
  operation: ToolOperationType;
  recordIds?: string[];
  data?: unknown;
  summary: string;
  error?: string;
}

export interface SonGeminiExecutionStep {
  stepNumber: number;
  label: string;
  status: SonGeminiExecutionStatus;
  toolName?: string;
  timestamp: string;
  detail?: string;
}

export interface SonGeminiPendingApproval {
  id: string;
  operationId: string;
  toolName: string;
  module: SonGeminiModuleId;
  operation: ToolOperationType;
  args: Record<string, unknown>;
  reason: string;
  createdAt: string;
}

export interface SonGeminiActivityEntry {
  id: string;
  operationId: string;
  uid: string;
  requestSummary: string;
  toolNames: string[];
  targetModules: SonGeminiModuleId[];
  recordIds: string[];
  operationTypes: ToolOperationType[];
  startedAt: string;
  completedAt: string | null;
  status: SonGeminiExecutionStatus;
  confirmationStatus: 'NOT_REQUIRED' | 'APPROVED' | 'DENIED' | 'PENDING';
  failureReason?: string;
}

export interface SonGeminiChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  executionSteps?: SonGeminiExecutionStep[];
  status?: SonGeminiExecutionStatus;
  providerStatus?: SonGeminiProviderStatus;
}

export interface SonGeminiLimits {
  maxToolCallsPerRequest: number;
  maxExecutionDurationMs: number;
  maxArgBytes: number;
  maxPaginationLimit: number;
  maxRetries: number;
}

export const SON_GEMINI_LIMITS: SonGeminiLimits = {
  maxToolCallsPerRequest: 10,
  maxExecutionDurationMs: 30_000,
  maxArgBytes: 32_768,
  maxPaginationLimit: 100,
  maxRetries: 2,
};

export const DEFAULT_ACTIVATION_STATE: SonGeminiActivationState = {
  status: 'DEACTIVATED',
  activated: false,
  uid: null,
  activatedAt: null,
  deactivatedAt: null,
  activationVersion: 0,
  lastError: null,
  syncError: null,
  updatedAt: new Date(0).toISOString(),
};

export const ALL_SON_GEMINI_MODULES: readonly SonGeminiModuleId[] = [
  'dashboard',
  'tasks',
  'finance',
  'study',
  'habits',
  'focus',
  'fitness',
  'career',
  'wellbeing',
  'calendar',
  'social',
  'gamification',
  'my_home',
  'study_room',
  'theme_studio',
  'graph_studio',
  'exports',
  'sheet_hub',
  'personal_memory',
  'recovery',
] as const;

export const SON_GEMINI_MODULE_LABELS: Record<SonGeminiModuleId, string> = {
  dashboard: 'Dashboard',
  tasks: 'Tasks',
  finance: 'Finance & Wealth',
  study: 'Study OS',
  habits: 'Habits & Streaks',
  focus: 'Focus Timer',
  fitness: 'Fitness & Health',
  career: 'Career & DSA OS',
  wellbeing: 'Digital Wellbeing',
  calendar: 'Calendar & Time Blocks',
  social: 'Social & Squads',
  gamification: 'Gamification & RPG',
  my_home: 'My Home',
  study_room: 'Study Room',
  theme_studio: 'Theme Studio',
  graph_studio: 'Graph Studio',
  exports: 'Export Center',
  sheet_hub: 'Sheet Sync Hub',
  personal_memory: 'Personal Memory OS',
  recovery: 'Data Recovery & Trash',
};

export function createDefaultPermissions(): SonGeminiPermissions {
  const modules = {} as Record<SonGeminiModuleId, ModulePermissionRule>;
  for (const id of ALL_SON_GEMINI_MODULES) {
    modules[id] = {
      read: true,
      create: true,
      update: true,
      // Default delete off for extra safety on financial/account-sensitive modules
      delete: id !== 'finance' && id !== 'recovery' && id !== 'sheet_hub',
    };
  }
  return {
    modules,
    autonomy: {
      allowRoutineAutonomousActions: true,
      requireConfirmationForDestructive: true,
      allowArchiveOperations: false,
      allowBackupOperations: false,
    },
  };
}
