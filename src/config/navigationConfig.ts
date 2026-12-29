import type { NavTab } from '../context/AppContext.tsx';
import { AI_FEATURES_ENABLED } from './aiFeatureFlag.ts';

export type NavAreaId =
  | 'home'
  | 'plan_schedule'
  | 'focus_wellness'
  | 'study_career'
  | 'personal_memory'
  | 'rpg_community'
  | 'finance_os'
  | 'insights_system';

export type NavIconKey =
  | 'LayoutDashboard'
  | 'Target'
  | 'Calendar'
  | 'Clock'
  | 'CheckSquare'
  | 'Timer'
  | 'ShieldCheck'
  | 'Flame'
  | 'Dumbbell'
  | 'Layers'
  | 'GraduationCap'
  | 'Briefcase'
  | 'Compass'
  | 'Brain'
  | 'BookOpen'
  | 'BookmarkCheck'
  | 'Trophy'
  | 'Swords'
  | 'QrCode'
  | 'Users'
  | 'Home'
  | 'Sparkles'
  | 'Wallet'
  | 'Banknote'
  | 'ReceiptText'
  | 'CreditCard'
  | 'Repeat'
  | 'Heart'
  | 'BarChart3'
  | 'FileSpreadsheet'
  | 'Download'
  | 'ShieldAlert'
  | 'Settings'
  | 'Bot';

export interface NavAreaDefinition {
  id: NavAreaId;
  label: string;
  shortLabel: string;
  defaultExpanded?: boolean;
}

export interface NavigationItemDefinition {
  id: NavTab;
  label: string;
  shortLabel: string;
  description: string;
  keywords: string[];
  area: NavAreaId;
  iconKey: NavIconKey;
  tag?: string;
  shortcut?: string;
  mobilePrimary?: boolean;
  mobileMore?: boolean;
  utility?: boolean;
  favoriteEligible?: boolean;
  featureFlag?: 'ai' | 'dev';
}

export const NAV_AREAS: readonly NavAreaDefinition[] = [
  { id: 'home', label: 'Home', shortLabel: 'Home', defaultExpanded: true },
  { id: 'plan_schedule', label: 'Plan & Schedule', shortLabel: 'Plan', defaultExpanded: true },
  { id: 'focus_wellness', label: 'Focus & Wellness', shortLabel: 'Focus', defaultExpanded: true },
  { id: 'study_career', label: 'Study & Career', shortLabel: 'Study', defaultExpanded: true },
  { id: 'personal_memory', label: 'Personal & Memory', shortLabel: 'Memory', defaultExpanded: false },
  { id: 'rpg_community', label: 'RPG & Community', shortLabel: 'RPG', defaultExpanded: false },
  { id: 'finance_os', label: 'Finance OS', shortLabel: 'Finance', defaultExpanded: true },
  { id: 'insights_system', label: 'Insights & System', shortLabel: 'System', defaultExpanded: false },
] as const;

export const PRIMARY_MOBILE_TABS: readonly NavTab[] = [
  'dashboard',
  'planner',
  'focus',
  'study',
] as const;

export const NAVIGATION_ITEMS: readonly NavigationItemDefinition[] = [
  // 1. Home
  {
    id: 'dashboard',
    label: 'Dashboard',
    shortLabel: 'Home',
    description: 'Executive daily command center & workspace overview',
    keywords: ['home', 'overview', 'command center', 'briefing'],
    area: 'home',
    iconKey: 'LayoutDashboard',
    shortcut: 'Alt+1',
    mobilePrimary: true,
    mobileMore: false,
    favoriteEligible: true,
  },

  // 2. Plan & Schedule
  {
    id: 'daily_missions',
    label: 'Daily Missions',
    shortLabel: 'Missions',
    description: 'Daily missions HUD, College Schedule, Personal Routine & Quick Busy',
    keywords: ['missions', 'hud', 'college', 'schedule', 'routine', 'busy'],
    area: 'plan_schedule',
    iconKey: 'Target',
    tag: 'HUD',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'planner',
    label: 'Smart Planner',
    shortLabel: 'Plan',
    description: 'Long-term planning workspace with shortcuts to tasks, blocks & missions',
    keywords: ['planner', 'plan', 'roadmap', 'schedule'],
    area: 'plan_schedule',
    iconKey: 'Calendar',
    tag: 'Auto',
    mobilePrimary: true,
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'calendar',
    label: 'Calendar',
    shortLabel: 'Calendar',
    description: 'Schedule activities & financial transaction calendar',
    keywords: ['calendar', 'month', 'events', 'schedule'],
    area: 'plan_schedule',
    iconKey: 'Calendar',
    shortcut: 'Alt+C',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'timeblocks',
    label: 'Time Blocks',
    shortLabel: 'Blocks',
    description: 'Hourly schedule timeline & task distribution',
    keywords: ['timeblocks', 'timeline', 'hourly', 'blocks'],
    area: 'plan_schedule',
    iconKey: 'Clock',
    shortcut: 'Alt+B',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'tasks',
    label: 'Tasks',
    shortLabel: 'Tasks',
    description: 'Priority matrix, checklists & drag-and-drop tasks',
    keywords: ['tasks', 'todo', 'checklist', 'priority'],
    area: 'plan_schedule',
    iconKey: 'CheckSquare',
    shortcut: 'Alt+3',
    mobileMore: true,
    favoriteEligible: true,
  },

  // 3. Focus & Wellness
  {
    id: 'focus',
    label: 'Focus Timer',
    shortLabel: 'Focus',
    description: 'Deep work sessions, break intervals & focus analytics',
    keywords: ['focus', 'pomodoro', 'timer', 'deep work'],
    area: 'focus_wellness',
    iconKey: 'Timer',
    shortcut: 'Alt+2',
    mobilePrimary: true,
    mobileMore: false,
    favoriteEligible: true,
  },
  {
    id: 'clock',
    label: 'Real Clock',
    shortLabel: 'Clock',
    description: 'Live analog & digital clock, sweep hand & world timezones',
    keywords: ['clock', 'world time', 'timezone', 'watch'],
    area: 'focus_wellness',
    iconKey: 'Clock',
    shortcut: 'Alt+0',
    mobileMore: true,
    utility: true,
    favoriteEligible: true,
  },
  {
    id: 'wellbeing',
    label: 'Digital Wellbeing',
    shortLabel: 'Wellbeing',
    description: 'Screen time limits, focus hygiene & digital balance',
    keywords: ['wellbeing', 'screen time', 'digital balance'],
    area: 'focus_wellness',
    iconKey: 'ShieldCheck',
    tag: '2.0',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'habits',
    label: 'Habits & Streaks',
    shortLabel: 'Habits',
    description: 'Daily completion calendar & consistency scores',
    keywords: ['habits', 'streaks', 'consistency', 'routines'],
    area: 'focus_wellness',
    iconKey: 'Flame',
    shortcut: 'Alt+H',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'fitness',
    label: 'Fitness & Health',
    shortLabel: 'Fitness',
    description: 'Workouts, health logs, sleep & recovery metrics',
    keywords: ['fitness', 'health', 'workout', 'exercise', 'sleep'],
    area: 'focus_wellness',
    iconKey: 'Dumbbell',
    tag: 'New',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'environment_studio',
    label: 'Environment Studio',
    shortLabel: 'Studio',
    description: 'Ambient soundscapes, focus rooms & atmosphere presets',
    keywords: ['environment', 'ambient', 'soundscape', 'atmosphere'],
    area: 'focus_wellness',
    iconKey: 'Layers',
    tag: 'New',
    mobileMore: true,
    favoriteEligible: true,
  },

  // 4. Study & Career
  {
    id: 'study',
    label: 'Study OS',
    shortLabel: 'Study',
    description: 'Syllabus mastery, Ebbinghaus spaced repetitions & Learning Hub',
    keywords: ['study', 'syllabus', 'revisions', 'flashcards', 'learning hub'],
    area: 'study_career',
    iconKey: 'GraduationCap',
    shortcut: 'Alt+9',
    mobilePrimary: true,
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'career',
    label: 'Career & DSA OS',
    shortLabel: 'Career',
    description: 'Internship/job Kanban pipeline, company prep notes & daily DSA sheet',
    keywords: ['career', 'dsa', 'placements', 'jobs', 'internships'],
    area: 'study_career',
    iconKey: 'Briefcase',
    tag: 'New',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'opportunity_os',
    label: 'Opportunity OS',
    shortLabel: 'Opportunities',
    description: 'Track scholarships, hackathons, fellowships & deadlines',
    keywords: ['opportunity', 'scholarships', 'hackathons', 'fellowships'],
    area: 'study_career',
    iconKey: 'Compass',
    tag: 'New',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'mistake_memory',
    label: 'Mistake Memory',
    shortLabel: 'Mistakes',
    description: 'Recurring error patterns, root causes & correction strategies',
    keywords: ['mistakes', 'errors', 'root cause', 'correction'],
    area: 'study_career',
    iconKey: 'Brain',
    tag: 'New',
    mobileMore: true,
    favoriteEligible: true,
  },

  // 5. Personal & Memory
  {
    id: 'diary',
    label: 'Personal Diary',
    shortLabel: 'Diary',
    description: 'Daily journal entries, reflections & life notes',
    keywords: ['diary', 'journal', 'notes', 'reflections'],
    area: 'personal_memory',
    iconKey: 'BookOpen',
    tag: 'New',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'personal_memory',
    label: 'Personal Memory',
    shortLabel: 'Memory',
    description: 'Confirmed facts, lessons learned, memory inbox & timeline',
    keywords: ['personal memory', 'lessons', 'inbox', 'knowledge', 'reflections'],
    area: 'personal_memory',
    iconKey: 'BookmarkCheck',
    tag: 'New',
    mobileMore: true,
    favoriteEligible: true,
  },

  // 6. RPG & Community
  {
    id: 'gamification',
    label: 'Study RPG',
    shortLabel: 'Study RPG',
    description: 'Authoritative XP, Skill Tree, Daily Missions & character identity',
    keywords: ['rpg', 'xp', 'skill tree', 'gamification', 'character'],
    area: 'rpg_community',
    iconKey: 'Trophy',
    tag: 'XP',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'hunter_system',
    label: 'Hunter System',
    shortLabel: 'Hunter',
    description: 'Hunter ranks, quests, coin shop, titles & Sunday replay',
    keywords: ['hunter', 'solo leveling', 'quests', 'ranks', 'titles'],
    area: 'rpg_community',
    iconKey: 'Swords',
    tag: 'Solo',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'leaderboard',
    label: 'Leaderboard',
    shortLabel: 'Ranks',
    description: 'Private study squads, live presence, weekly challenges & subject rankings',
    keywords: ['leaderboard', 'ranks', 'squads', 'challenges'],
    area: 'rpg_community',
    iconKey: 'Trophy',
    tag: 'Live',
    shortcut: 'Alt+L',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'achievement_passport',
    label: 'Achievement Passport',
    shortLabel: 'Passport',
    description: 'Verified badges, milestones & shareable QR passport',
    keywords: ['passport', 'qr', 'achievements', 'badges'],
    area: 'rpg_community',
    iconKey: 'QrCode',
    tag: 'QR',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'social',
    label: 'Social & Squads',
    shortLabel: 'Social',
    description: 'Accountability squads, squad chat & live study rooms',
    keywords: ['social', 'squads', 'friends', 'study room'],
    area: 'rpg_community',
    iconKey: 'Users',
    tag: 'New',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'my_home',
    label: 'My Home',
    shortLabel: 'Home 3D',
    description: 'Interactive 3D apartment synced with your live focus & daily schedule',
    keywords: ['my home', '3d room', 'apartment', 'virtual room'],
    area: 'rpg_community',
    iconKey: 'Home',
    tag: '3D',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'avatar_studio',
    label: 'Avatar Studio',
    shortLabel: 'Avatar',
    description: 'Customize your 3D study & home character appearance',
    keywords: ['avatar', '3d', 'character', 'studio'],
    area: 'rpg_community',
    iconKey: 'Sparkles',
    tag: '3D',
    mobileMore: true,
    favoriteEligible: true,
  },

  // 7. Finance OS
  {
    id: 'finance',
    label: 'Finance Overview',
    shortLabel: 'Finance',
    description: 'Daily expense tracker, cashflow & category breakdown',
    keywords: ['finance', 'money', 'cashflow', 'expenses'],
    area: 'finance_os',
    iconKey: 'Wallet',
    shortcut: 'Alt+4',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'allowance',
    label: 'Monthly Allowance',
    shortLabel: 'Allowance',
    description: 'Monthly allowance allocation, spending pace & remaining balance',
    keywords: ['allowance', 'monthly', 'budget', 'pace'],
    area: 'finance_os',
    iconKey: 'Banknote',
    tag: 'New',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'transactions',
    label: 'Transactions',
    shortLabel: 'Ledger',
    description: 'Full searchable transaction history & CSV exports',
    keywords: ['transactions', 'ledger', 'income', 'expense'],
    area: 'finance_os',
    iconKey: 'ReceiptText',
    shortcut: 'Alt+5',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'bills',
    label: 'Bills & Payments',
    shortLabel: 'Bills',
    description: 'Due dates, recurring schedules & payment status',
    keywords: ['bills', 'payments', 'due dates'],
    area: 'finance_os',
    iconKey: 'CreditCard',
    shortcut: 'Alt+6',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'envelopes',
    label: 'Envelope Budgets',
    shortLabel: 'Envelopes',
    description: 'Category-wise spending caps & real-time utilization',
    keywords: ['envelopes', 'budgets', 'caps'],
    area: 'finance_os',
    iconKey: 'Layers',
    shortcut: 'Alt+E',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'subscriptions',
    label: 'Subscriptions',
    shortLabel: 'Subs',
    description: 'Monthly renewals, subscription audits & leak alerts',
    keywords: ['subscriptions', 'renewals', 'recurring'],
    area: 'finance_os',
    iconKey: 'Repeat',
    shortcut: 'Alt+S',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'vaults',
    label: 'Couple Vaults',
    shortLabel: 'Vaults',
    description: 'Shared savings goals, partner splits & contributions',
    keywords: ['vaults', 'couple', 'shared', 'savings'],
    area: 'finance_os',
    iconKey: 'Heart',
    tag: 'New',
    mobileMore: true,
    favoriteEligible: true,
  },

  // 8. Insights & System
  {
    id: 'analytics',
    label: 'Analytics',
    shortLabel: 'Analytics',
    description: '12-month trend charts, savings rates, financial analytics & KPI reports',
    keywords: ['analytics', 'charts', 'trends', 'kpi'],
    area: 'insights_system',
    iconKey: 'BarChart3',
    shortcut: 'Alt+7',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'sheet_hub',
    label: 'Sheet Sync Hub',
    shortLabel: 'Sheets',
    description: 'Connect Google Sheets, two-way habit sync & live sheet views',
    keywords: ['sheets', 'google sheets', 'sync', 'spreadsheet'],
    area: 'insights_system',
    iconKey: 'FileSpreadsheet',
    tag: 'Sync',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'exports',
    label: 'Export Center',
    shortLabel: 'Exports',
    description: 'PDF, CSV, Markdown & executive report exports',
    keywords: ['exports', 'pdf', 'csv', 'reports'],
    area: 'insights_system',
    iconKey: 'Download',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'recovery',
    label: 'Data Recovery',
    shortLabel: 'Recovery',
    description: 'Snapshot backups, restore bin & sync diagnosis',
    keywords: ['recovery', 'backup', 'restore', 'sync'],
    area: 'insights_system',
    iconKey: 'ShieldAlert',
    shortcut: 'Alt+R',
    mobileMore: true,
    favoriteEligible: true,
  },
  {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    description: 'Custom 3D themes, physics, palettes & preferences',
    keywords: ['settings', 'preferences', 'theme', 'studio'],
    area: 'insights_system',
    iconKey: 'Settings',
    shortcut: 'Alt+8',
    mobileMore: true,
    favoriteEligible: true,
  },

  // Conditional / Feature-Flagged & Dev-Only Routes (Preserved, Never Broadened)
  {
    id: 'son_gemini',
    label: 'Son Gemini AI',
    shortLabel: 'Son Gemini',
    description: 'AI workspace assistant (currently locked)',
    keywords: ['ai', 'gemini'],
    area: 'insights_system',
    iconKey: 'Bot',
    tag: 'Off',
    featureFlag: 'ai',
  },
  {
    id: 'ai_command',
    label: 'AI Command',
    shortLabel: 'AI Cmd',
    description: 'AI command center (currently locked)',
    keywords: ['ai', 'command'],
    area: 'insights_system',
    iconKey: 'Sparkles',
    tag: 'AI',
    featureFlag: 'ai',
  },
  {
    id: 'avatar_qa',
    label: 'Avatar Visual QA',
    shortLabel: 'Avatar QA',
    description: 'Development-only 3D avatar visual QA harness',
    keywords: ['avatar', 'qa', 'dev'],
    area: 'rpg_community',
    iconKey: 'Sparkles',
    tag: 'Dev',
    featureFlag: 'dev',
  },
] as const;

export function isNavigationItemEnabled(
  item: NavigationItemDefinition,
  opts?: { includeAi?: boolean; includeDev?: boolean }
): boolean {
  if (item.featureFlag === 'ai') {
    return opts?.includeAi ?? AI_FEATURES_ENABLED;
  }
  if (item.featureFlag === 'dev') {
    const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
    return opts?.includeDev ?? isDev;
  }
  return true;
}

export function getVisibleNavigationItems(opts?: {
  includeAi?: boolean;
  includeDev?: boolean;
}): NavigationItemDefinition[] {
  return NAVIGATION_ITEMS.filter((item) => isNavigationItemEnabled(item, opts));
}

export function getNavigationAreasWithItems(opts?: {
  includeAi?: boolean;
  includeDev?: boolean;
}): Array<{ area: NavAreaDefinition; items: NavigationItemDefinition[] }> {
  const visible = getVisibleNavigationItems(opts);
  return NAV_AREAS.map((area) => ({
    area,
    items: visible.filter((item) => item.area === area.id),
  })).filter((group) => group.items.length > 0);
}

export function getMobileMoreSections(opts?: {
  includeAi?: boolean;
  includeDev?: boolean;
}): Array<{ area: NavAreaDefinition; items: NavigationItemDefinition[] }> {
  const visible = getVisibleNavigationItems(opts).filter((item) => item.mobileMore);
  return NAV_AREAS.map((area) => ({
    area,
    items: visible.filter((item) => item.area === area.id),
  })).filter((group) => group.items.length > 0);
}

export function getNavigationItem(tab: NavTab): NavigationItemDefinition | undefined {
  return NAVIGATION_ITEMS.find((item) => item.id === tab);
}
