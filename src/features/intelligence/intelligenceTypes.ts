export type IntelligenceModeId =
  | 'chat'
  | 'daily'
  | 'study'
  | 'tasks'
  | 'analytics'
  | 'finance'
  | 'health'
  | 'quests'
  | 'voice';

export type IntelligenceProtocol = 'chat' | 'responses' | 'messages';

export type IntelligencePermissionTier = 'READ' | 'SUGGEST' | 'ACTION';

export interface IntelligenceMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode: IntelligenceModeId;
  model?: string;
  protocol?: IntelligenceProtocol;
  createdAt: string;
  error?: boolean;
}

export interface IntelligenceStatusDTO {
  configured: boolean;
  available: boolean;
  isLoopback: boolean;
  isProduction: boolean;
  reason?: string;
  defaultModel: string;
  fastModel: string;
  embeddingModel: string;
  supportedProtocols: readonly IntelligenceProtocol[];
  modelsCount?: number;
}

export interface IntelligenceModeSpec {
  id: IntelligenceModeId;
  label: string;
  shortLabel: string;
  description: string;
  permission: IntelligencePermissionTier;
  suggestedPrompt: string;
}

export const INTELLIGENCE_MODES: readonly IntelligenceModeSpec[] = [
  {
    id: 'chat',
    label: 'AI Chat',
    shortLabel: 'Chat',
    description: 'General assistant aware of your authorized FocusFlow context.',
    permission: 'READ',
    suggestedPrompt: 'Based on my real pending work, what is the single smartest thing I should do next?',
  },
  {
    id: 'daily',
    label: 'Daily Intelligence',
    shortLabel: 'Daily',
    description: 'Daily briefing from your real tasks, focus sessions, study, and quests.',
    permission: 'READ',
    suggestedPrompt: 'Give me a crisp daily briefing and a realistic plan for the rest of today.',
  },
  {
    id: 'study',
    label: 'Study Tutor',
    shortLabel: 'Study',
    description: 'Simple English/Bengali explanations, revision notes, flashcards & practice Q&A.',
    permission: 'SUGGEST',
    suggestedPrompt: 'Explain my toughest topic simply with 3 practice questions and 3 flashcards.',
  },
  {
    id: 'tasks',
    label: 'Mission Planner',
    shortLabel: 'Tasks',
    description: 'Break large tasks into subtasks, prioritize, and suggest schedules for approval.',
    permission: 'SUGGEST',
    suggestedPrompt: 'Help me break down my highest-priority unfinished tasks into achievable subtasks.',
  },
  {
    id: 'analytics',
    label: 'Progress Analyst',
    shortLabel: 'Analytics',
    description: 'Analyze focus trends, task completion, and quest consistency (zero fake scores).',
    permission: 'READ',
    suggestedPrompt: 'Analyze my available progress metrics honestly and point out one bottleneck.',
  },
  {
    id: 'finance',
    label: 'Finance Assistant',
    shortLabel: 'Finance',
    description: 'Explain recorded income, expenses, budgets, and savings goals (read-only).',
    permission: 'READ',
    suggestedPrompt: 'Explain my available financial summary in simple language without inventing numbers.',
  },
  {
    id: 'health',
    label: 'Wellness Assistant',
    shortLabel: 'Wellness',
    description: 'General healthy routine guidance only (no medical diagnoses or restrictive plans).',
    permission: 'READ',
    suggestedPrompt: 'Suggest a gentle, realistic daily wellness routine I can pair with deep study.',
  },
  {
    id: 'quests',
    label: 'Quest Strategist',
    shortLabel: 'Quests',
    description: 'Plan how to complete real Unified RPG missions (cannot award XP or Coins).',
    permission: 'READ',
    suggestedPrompt: 'Which Unified RPG missions am I closest to completing and how should I finish them?',
  },
  {
    id: 'voice',
    label: 'Voice Assistant',
    shortLabel: 'Voice',
    description: 'Short, spoken-friendly answers paired with browser speech playback.',
    permission: 'READ',
    suggestedPrompt: 'Summarize my top 3 priorities today in 3 short spoken sentences.',
  },
];
