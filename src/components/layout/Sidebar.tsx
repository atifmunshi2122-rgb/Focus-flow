import React from 'react';
import { AI_FEATURES_ENABLED } from '../../config/aiFeatureFlag.ts';
import { AnimatePresence, motion } from 'motion/react';
import { useApp, NavTab } from '../../context/AppContext.tsx';
import { useTimerStore } from '../../context/timerStore.ts';
import { getStyleDefinition } from '../../theme/stylesRegistry.ts';
import {
  WORKSPACE_MODES,
  isTabVisibleInWorkspaceMode,
  loadWorkspaceMode,
  saveWorkspaceMode,
  type WorkspaceModeId,
} from '../../lib/workspaceModes.ts';
import { prefetchRouteChunk } from '../../lib/routePrefetcher.ts';
import { useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import {
  MOTION_DURATION,
  MOTION_EASING,
  getIntensityFactor,
  getSpringTransition,
} from '../../theme/motionTokens.ts';
import {
  LayoutDashboard,
  Timer,
  CheckSquare,
  Wallet,
  Banknote,
  ReceiptText,
  CreditCard,
  BarChart3,
  Settings,
  ChevronDown,
  ChevronLeft,
  Flame,
  Sun,
  Moon,
  Palette,
  Calendar,
  Clock,
  Layers,
  Brain,
  BookmarkCheck,
  Bot,
  Compass,
  Repeat,
  Heart,
  ShieldAlert,
  ShieldCheck,
  Star,
  GraduationCap,
  Target,
  Trophy,
  Download,
  FileSpreadsheet,
  X,
  Users,
  Sparkles,
  Swords,
  Home,
  Dumbbell,
  BookOpen,
  Briefcase,
  QrCode,
} from 'lucide-react';

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
}

interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tag?: string;
  section: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen,
}) => {
  const {
    isRunning,
    timeLeft,
    totalDuration,
    stopwatchElapsed,
    timerEngine,
    timerMode,
  } = useTimerStore();
  const {
    currentTab,
    setCurrentTab,
    user,
    firebaseUser,
    signInWithGoogle,
    theme,
    toggleTheme,
    effectiveThemeConfig,
    favoriteTabs,
    toggleFavoriteTab,
  } = useApp();

  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const [workspaceMode, setWorkspaceMode] = React.useState<WorkspaceModeId>(() => loadWorkspaceMode(uid));
  React.useEffect(() => {
    setWorkspaceMode(loadWorkspaceMode(uid));
  }, [uid]);

  const handleWorkspaceModeChange = (modeId: WorkspaceModeId) => {
    setWorkspaceMode(modeId);
    saveWorkspaceMode(uid, modeId);
  };

  const [hoveredTab, setHoveredTab] = React.useState<NavTab | null>(null);
  const [collapsedSections, setCollapsedSections] = React.useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('ff_sidebar_collapsed_sections_v1');
      return raw
        ? JSON.parse(raw)
        : { 'Gamification & Worlds': true, 'System & Intelligence': true, 'Data & Integrations': true };
    } catch {
      return { 'Gamification & Worlds': true, 'System & Intelligence': true, 'Data & Integrations': true };
    }
  });
  const toggleSection = (section: string) => {
    setCollapsedSections((prev) => {
      const next = { ...prev, [section]: !prev[section] };
      try {
        localStorage.setItem('ff_sidebar_collapsed_sections_v1', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const { isDisabled, intensity } = useMotionPreferences();
  const activeStyle = getStyleDefinition(effectiveThemeConfig.styleId);
  const factor = getIntensityFactor(intensity);
  const isExpanded = !collapsed || mobileOpen;

  const isPaused = !isRunning && (
    timerEngine === 'stopwatch'
      ? stopwatchElapsed > 0
      : timeLeft < totalDuration && timeLeft > 0
  );

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, section: 'Overview' },
    { id: 'daily_missions', label: 'Daily Missions', icon: Target, section: 'Overview', tag: 'HUD' },
    { id: 'calendar', label: 'Calendar', icon: Calendar, section: 'Overview' },
    {
      id: 'focus',
      label: 'Focus Timer',
      icon: Timer,
      section: 'Focus & Productivity',
    },
    { id: 'clock', label: 'Real Clock', icon: Clock, section: 'Focus & Productivity' },
    { id: 'wellbeing', label: 'Digital Wellbeing', icon: ShieldCheck, section: 'Focus & Productivity', tag: '2.0' },
    { id: 'timeblocks', label: 'Time Blocks', icon: Clock, section: 'Focus & Productivity' },
    { id: 'tasks', label: 'Tasks', icon: CheckSquare, section: 'Focus & Productivity' },
    { id: 'habits', label: 'Habits & Streaks', icon: Flame, section: 'Focus & Productivity' },
    { id: 'fitness', label: 'Fitness & Health', icon: Dumbbell, section: 'Focus & Productivity', tag: 'New' },
    { id: 'diary', label: 'Personal Diary', icon: BookOpen, section: 'Focus & Productivity', tag: 'New' },
    { id: 'environment_studio', label: 'Environment Studio', icon: Layers, section: 'Focus & Productivity', tag: 'New' },
    { id: 'opportunity_os', label: 'Opportunity OS', icon: Compass, section: 'Focus & Productivity', tag: 'New' },
    { id: 'mistake_memory', label: 'Mistake Memory', icon: Brain, section: 'Focus & Productivity', tag: 'New' },
    { id: 'personal_memory', label: 'Personal Memory', icon: BookmarkCheck, section: 'Focus & Productivity', tag: 'New' },
    ...(AI_FEATURES_ENABLED
      ? [
          { id: 'son_gemini' as NavTab, label: 'Son Gemini AI', icon: Bot, section: 'Focus & Productivity', tag: 'Off' },
          { id: 'ai_command' as NavTab, label: 'AI Command', icon: Sparkles, section: 'Focus & Productivity', tag: 'AI' },
        ]
      : []),
    { id: 'study', label: 'Study OS', icon: GraduationCap, section: 'Focus & Productivity' },
    { id: 'career', label: 'Career & DSA OS', icon: Briefcase, section: 'Focus & Productivity', tag: 'New' },
    { id: 'planner', label: 'Smart Planner', icon: Calendar, section: 'Focus & Productivity', tag: 'Auto' },
    { id: 'leaderboard', label: 'Leaderboard', icon: Trophy, section: 'Gamification & Worlds', tag: 'Live' },
    { id: 'gamification', label: 'Study RPG', icon: Trophy, section: 'Gamification & Worlds', tag: 'XP' },
    { id: 'hunter_system', label: 'Hunter System', icon: Swords, section: 'Gamification & Worlds', tag: 'Solo' },
    { id: 'achievement_passport', label: 'Achievement Passport', icon: QrCode, section: 'Gamification & Worlds', tag: 'QR' },
    { id: 'social', label: 'Social & Squads', icon: Users, section: 'Gamification & Worlds', tag: 'New' },
    { id: 'my_home', label: 'My Home', icon: Home, section: 'Gamification & Worlds', tag: '3D' },
    { id: 'avatar_studio', label: 'Avatar Studio', icon: Sparkles, section: 'Gamification & Worlds', tag: '3D' },
    { id: 'finance', label: 'Finance Overview', icon: Wallet, section: 'Wealth & Finance' },
    { id: 'allowance', label: 'Monthly Allowance', icon: Banknote, section: 'Wealth & Finance', tag: 'New' },
    { id: 'vaults', label: 'Couple Vaults', icon: Heart, section: 'Wealth & Finance', tag: 'New' },
    { id: 'transactions', label: 'Transactions', icon: ReceiptText, section: 'Wealth & Finance' },
    { id: 'bills', label: 'Bills & Payments', icon: CreditCard, section: 'Wealth & Finance' },
    { id: 'envelopes', label: 'Envelope Budgets', icon: Layers, section: 'Wealth & Finance' },
    { id: 'subscriptions', label: 'Subscriptions', icon: Repeat, section: 'Wealth & Finance' },
    { id: 'analytics', label: 'Analytics', icon: BarChart3, section: 'System & Intelligence' },
    { id: 'exports', label: 'Export Center', icon: Download, section: 'System & Intelligence' },
    { id: 'recovery', label: 'Data Recovery', icon: ShieldAlert, section: 'System & Intelligence' },
    { id: 'settings', label: 'Settings', icon: Settings, section: 'System & Intelligence' },
    { id: 'sheet_hub', label: 'Sheet Sync Hub', icon: FileSpreadsheet, section: 'Data & Integrations', tag: 'New' },
  ];

  const handleNavClick = (tab: NavTab) => {
    setCurrentTab(tab);
    setMobileOpen(false);
  };

  return (
    <>
      {/* Mobile Backdrop */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            key="sidebar-mobile-backdrop"
            initial={isDisabled ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={isDisabled ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: MOTION_DURATION.dropdown, ease: MOTION_EASING.standard }}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-40 lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* Sidebar Container */}
      <aside
        className={`ff-sidebar fixed lg:sticky top-0 left-0 z-50 h-[100dvh] flex flex-col select-none transition-[transform,width] duration-300 ease-out w-72 ${
          collapsed ? 'lg:w-20' : 'lg:w-72'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Top Header / Brand */}
        <div
          className={`flex items-center justify-between min-h-[4rem] border-b shrink-0 pt-[env(safe-area-inset-top)] lg:pt-0 ${
            isExpanded ? 'px-4' : 'flex-col gap-1.5 py-2.5 px-2'
          }`}
          style={{ borderColor: 'var(--ff-border-color)' }}
        >
          <div className="flex items-center gap-3 overflow-hidden">
            <motion.div
              whileHover={isDisabled ? undefined : { scale: 1.05, rotate: -4 }}
              whileTap={isDisabled ? undefined : { scale: 0.95 }}
              transition={{ duration: MOTION_DURATION.micro, ease: MOTION_EASING.standard }}
              className="w-10 h-10 flex items-center justify-center overflow-hidden shrink-0 bg-black"
              style={{
                borderRadius: 'var(--ff-radius-button)',
                boxShadow: 'var(--ff-shadow-button)',
              }}
            >
              <img
                src="/logo.png"
                alt="FocusFlow & Finance Logo"
                className="w-full h-full object-cover"
              />
            </motion.div>
            {isExpanded && (
              <div className="flex flex-col min-w-0">
                <span className="ff-heading font-bold text-base truncate">
                  FocusFlow
                </span>
                <span className="ff-sidebar-muted text-[11px] font-medium text-[var(--ff-text-muted)] truncate">
                  &amp; Finance Command
                </span>
              </div>
            )}
          </div>

          {/* Desktop Collapse Toggle */}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="hidden lg:flex items-center justify-center w-9 h-9 rounded-lg text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)]"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label="Toggle sidebar collapse"
          >
            <motion.span
              animate={{ rotate: collapsed ? 180 : 0 }}
              transition={{ duration: isDisabled ? 0.01 : MOTION_DURATION.control, ease: MOTION_EASING.standard }}
              className="inline-flex"
            >
              <ChevronLeft className="w-4 h-4" />
            </motion.span>
          </button>

          {/* Mobile Close Button (>= 44x44px touch target) */}
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)] transition-colors"
            aria-label="Close navigation drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Timer Pill in Sidebar when running or paused */}
        <AnimatePresence initial={false}>
          {(isRunning || isPaused) && (
            <motion.div
              key="sidebar-live-timer"
              initial={isDisabled ? false : { opacity: 0, height: 0, y: -6 }}
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={isDisabled ? { opacity: 0 } : { opacity: 0, height: 0, y: -6 }}
              transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01), ease: MOTION_EASING.decelerate }}
              className="px-3 pt-3 overflow-hidden shrink-0"
            >
              <button
                type="button"
                onClick={() => handleNavClick('focus')}
                className="w-full text-left p-2.5 transition-all flex items-center gap-2.5 border hover:brightness-105 shadow-sm"
                style={{
                  borderRadius: 'var(--ff-radius-button)',
                  background: isPaused
                    ? 'rgba(245, 158, 11, 0.14)'
                    : timerMode === 'work'
                    ? 'var(--ff-accent-soft)'
                    : 'var(--ff-success-soft)',
                  borderColor: isPaused
                    ? 'rgba(245, 158, 11, 0.45)'
                    : timerMode === 'work'
                    ? 'var(--ff-accent-border)'
                    : 'var(--ff-success)',
                  color: isPaused
                    ? '#f59e0b'
                    : timerMode === 'work'
                    ? 'var(--ff-accent-text)'
                    : 'var(--ff-success)',
                }}
              >
                <Timer
                  className={`w-4 h-4 shrink-0 ${isRunning && !isDisabled ? 'animate-spin' : ''}`}
                  style={{ animationDuration: '4s' }}
                />
                {isExpanded && (
                  <div className="flex-1 truncate">
                    <div className="text-[11px] font-semibold uppercase tracking-wider">
                      {isPaused ? 'Paused' : timerMode === 'work' ? 'Focusing' : 'On Break'}
                    </div>
                    <div className="text-xs font-mono font-medium opacity-80">
                      {isPaused ? 'Resume Session' : 'Timer Running'}
                    </div>
                  </div>
                )}
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Nav Items List */}
        <nav aria-label="Primary Sidebar" className="flex-1 px-3 py-3 space-y-1 overflow-y-auto scrollbar-thin">
          {/* 1-Click Workspace Mode Switcher */}
          {isExpanded && (
            <div className="mb-2.5 pb-2 border-b border-[var(--ff-border-color)]/60">
              <div className="px-1.5 mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                <span>Workspace Mode</span>
                <span className="text-[var(--ff-accent-text)]">{WORKSPACE_MODES.find((m) => m.id === workspaceMode)?.shortLabel}</span>
              </div>
              <div className="flex flex-wrap gap-1 px-1">
                {WORKSPACE_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleWorkspaceModeChange(m.id)}
                    title={m.description}
                    className={`cursor-pointer px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                      workspaceMode === m.id
                        ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)]'
                        : 'bg-[var(--ff-surface-muted)]/60 border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
                    }`}
                  >
                    {m.shortLabel}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Pinned Favorites Quick Dock */}
          {isExpanded && favoriteTabs.length > 0 && (
            <div className="mb-3 pb-2.5 border-b border-[var(--ff-border-color)]/60">
              <div className="px-2.5 mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-400/90 select-none">
                <span className="inline-flex items-center gap-1">
                  <Star className="w-3 h-3 fill-amber-400 text-amber-400" /> Pinned
                </span>
                <span className="font-mono opacity-75">{favoriteTabs.length}</span>
              </div>
              <div className="flex flex-wrap gap-1 px-1">
                {favoriteTabs
                  .map((tabId) => navItems.find((n) => n.id === tabId))
                  .filter((n): n is NavItem => Boolean(n))
                  .map((fav) => {
                    const FavIcon = fav.icon;
                    const active = currentTab === fav.id;
                    return (
                      <button
                        key={`pin-${fav.id}`}
                        type="button"
                        onClick={() => handleNavClick(fav.id)}
                        className={`cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[44px] lg:min-h-[30px] rounded-lg text-[11px] font-semibold border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)] ${
                          active
                            ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)]'
                            : 'bg-[var(--ff-surface-muted)]/70 border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] hover:border-[var(--ff-border-strong)]'
                        }`}
                      >
                        <FavIcon className="w-3 h-3 shrink-0" />
                        <span className="whitespace-nowrap">{fav.label}</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {(() => {
            const visibleItems = navItems.filter(
              (n) => isTabVisibleInWorkspaceMode(n.id, workspaceMode) || n.id === currentTab
            );
            const activeSection = visibleItems.find((n) => n.id === currentTab)?.section;
            return visibleItems.map((item, index) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            const isFirstOfSection = index === 0 || visibleItems[index - 1].section !== item.section;
            const isSectionCollapsed =
              isExpanded && Boolean(collapsedSections[item.section]) && activeSection !== item.section;

            return (
              <React.Fragment key={item.id}>
                {/* Collapsible Section Header when Expanded */}
                {isExpanded && isFirstOfSection && (
                  <button
                    type="button"
                    onClick={() => toggleSection(item.section)}
                    aria-expanded={!isSectionCollapsed}
                    className={`cursor-pointer w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold uppercase tracking-[0.08em] text-[var(--ff-text-primary)] bg-[var(--ff-surface-subtle)]/55 border border-[var(--ff-border-color)]/40 hover:bg-[var(--ff-surface-hover)]/80 select-none transition ${
                      index === 0 ? 'mb-1' : 'mt-3 mb-1'
                    }`}
                  >
                    <span>{item.section}</span>
                    <ChevronDown
                      className={`w-3 h-3 transition-transform duration-200 ${
                        isSectionCollapsed ? '-rotate-90 opacity-60' : 'opacity-80'
                      }`}
                    />
                  </button>
                )}

                {/* Subtle Divider when Collapsed */}
                {!isExpanded && index > 0 && isFirstOfSection && (
                  <div className="my-1.5 mx-2 border-t border-[var(--ff-border-color)] opacity-40" />
                )}

                {!isSectionCollapsed && (

                <div
                  data-active={isActive ? 'true' : 'false'}
                  onMouseEnter={() => {
                    setHoveredTab(item.id);
                    prefetchRouteChunk(item.id);
                  }}
                  onMouseLeave={() => setHoveredTab(null)}
                  className="ff-sidebar-item group relative w-full flex items-center text-sm font-medium transition-colors hover:bg-[var(--ff-surface-hover)]"
                  style={{
                    borderRadius: 'var(--ff-radius-button)',
                    color: isActive ? 'var(--ff-accent-text)' : 'var(--ff-text-secondary)',
                    fontWeight: isActive ? 700 : 500,
                  }}
                >
                  {/* Floating Tooltip when Collapsed */}
                  {!isExpanded && hoveredTab === item.id && !isDisabled && (
                    <motion.div
                      initial={{ opacity: 0, x: 6, scale: 0.96 }}
                      animate={{ opacity: 1, x: 12, scale: 1 }}
                      exit={{ opacity: 0, x: 6, scale: 0.96 }}
                      transition={{ duration: 0.15 }}
                      className="hidden lg:flex items-center gap-1.5 absolute left-full top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 text-xs font-semibold rounded-lg shadow-xl pointer-events-none whitespace-nowrap border"
                      style={{
                        background: 'var(--ff-surface-elevated)',
                        color: 'var(--ff-text-primary)',
                        borderColor: 'var(--ff-border-color)',
                        boxShadow: 'var(--ff-shadow-elevated)',
                      }}
                    >
                      <span>{item.label}</span>
                      {item.tag && (
                        <span className="text-[9px] px-1.5 py-0.2 rounded-full font-bold bg-[var(--ff-accent)] text-[var(--ff-accent-contrast)]">
                          {item.tag}
                        </span>
                      )}
                    </motion.div>
                  )}

                  {/* Scoped Active Highlight & Left Accent Bar (strictly inside button bounds) */}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 pointer-events-none z-0 overflow-hidden"
                      style={{
                        borderRadius: 'var(--ff-radius-button)',
                        background: 'color-mix(in oklab, var(--ff-accent) 15%, var(--ff-surface-card))',
                        border: '1px solid var(--ff-accent-border)',
                        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
                      }}
                    >
                      <span
                        className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full"
                        style={{
                          backgroundColor: 'var(--ff-accent)',
                        }}
                      />
                    </span>
                  )}

                  <motion.button
                    type="button"
                    data-tab={item.id}
                    data-nav-id={item.id}
                    data-active={isActive ? 'true' : 'false'}
                    onClick={() => handleNavClick(item.id)}
                    onFocus={() => prefetchRouteChunk(item.id)}
                    whileTap={isDisabled ? undefined : { scale: 0.98 }}
                    transition={{ duration: MOTION_DURATION.micro, ease: MOTION_EASING.standard }}
                    className={`group relative z-10 flex-1 min-w-0 flex items-center gap-2.5 py-2 text-left rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)] ${
                      isExpanded ? 'pl-2.5 pr-1.5' : 'justify-center px-1.5'
                    }`}
                    title={!isExpanded ? item.label : undefined}
                  >
                    {/* Icon Box */}
                    <span
                      className="w-7 h-7 flex items-center justify-center shrink-0 rounded-md transition-all group-hover:scale-110"
                      style={{
                        color: isActive ? 'var(--ff-accent)' : 'inherit',
                        background: isActive ? 'var(--ff-accent-soft)' : 'transparent',
                      }}
                    >
                      <Icon className="w-4 h-4 transition-transform group-hover:scale-105" />
                    </span>

                    {/* Text Label */}
                    {isExpanded && (
                      <span
                        className="flex-1 text-left whitespace-nowrap text-xs transition-colors shrink-0"
                        style={{
                          color: isActive ? 'var(--ff-accent-text)' : 'inherit',
                          fontWeight: isActive ? 700 : 500,
                        }}
                      >
                        {item.label}
                      </span>
                    )}

                    {/* Compact Tag Badge */}
                    {isExpanded && item.tag && (
                      <span
                        className={`px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider rounded shrink-0 flex items-center gap-1 ${
                          item.tag === 'Live' && !isPaused
                            ? 'bg-red-500/15 text-red-500 border border-red-500/30'
                            : ''
                        }`}
                        style={
                          item.tag === 'Live' && !isPaused
                            ? undefined
                            : {
                                background: isPaused ? 'rgba(245, 158, 11, 0.2)' : 'var(--ff-accent-soft)',
                                color: isPaused ? '#f59e0b' : 'var(--ff-accent-text)',
                              }
                        }
                      >
                        {item.tag === 'Live' && !isPaused ? (
                          <span className="relative flex w-1.5 h-1.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                            <span className="relative inline-flex rounded-full w-1.5 h-1.5 bg-red-500" />
                          </span>
                        ) : (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isPaused ? 'bg-amber-500' : 'bg-[var(--ff-accent)] animate-pulse'
                            }`}
                          />
                        )}
                        <span className={item.tag === 'Live' && !isPaused ? 'animate-pulse' : undefined}>
                          {item.tag}
                        </span>
                      </span>
                    )}
                  </motion.button>

                  {/* Favorite Pinned Star */}
                  {isExpanded && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavoriteTab(item.id);
                      }}
                      className={`relative z-10 mr-1.5 min-w-[44px] min-h-[44px] lg:min-w-[28px] lg:min-h-[28px] flex items-center justify-center rounded hover:bg-[var(--ff-surface-hover)] transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)] ${
                        favoriteTabs.includes(item.id)
                          ? 'opacity-100 text-amber-400'
                          : 'opacity-0 group-hover:opacity-60 text-[var(--ff-text-muted)] hover:text-amber-400'
                      }`}
                      title={favoriteTabs.includes(item.id) ? 'Pinned favorite' : 'Pin to favorites'}
                      aria-label={
                        favoriteTabs.includes(item.id)
                          ? `Unpin ${item.label} from favorites`
                          : `Pin ${item.label} to favorites`
                      }
                      aria-pressed={favoriteTabs.includes(item.id)}
                    >
                      <Star className={`w-3 h-3 ${favoriteTabs.includes(item.id) ? 'fill-amber-400' : ''}`} />
                    </button>
                  )}
                </div>
                )}
              </React.Fragment>
            );
          });
          })()}
        </nav>

        {/* Footer / User Profile */}
        <div
          className="p-3 border-t shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          style={{ borderColor: 'var(--ff-border-color)' }}
        >
          {/* User mini badge */}
          <div
            role={!firebaseUser ? 'button' : undefined}
            tabIndex={!firebaseUser ? 0 : undefined}
            onClick={!firebaseUser ? () => void signInWithGoogle() : undefined}
            onKeyDown={
              !firebaseUser
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void signInWithGoogle();
                    }
                  }
                : undefined
            }
            className={`flex items-center gap-2.5 p-2 ${!isExpanded ? 'justify-center' : ''} ${
              !firebaseUser ? 'cursor-pointer hover:opacity-90 transition-opacity' : ''
            }`}
            style={{
              borderRadius: 'var(--ff-radius-button)',
              background: 'var(--ff-surface-muted)',
            }}
            title={!firebaseUser ? 'Sign in with Google to sync cloud data' : undefined}
          >
            <div
              className="w-8 h-8 aspect-square rounded-full flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden"
              style={{
                background: 'var(--ff-accent)',
                color: 'var(--ff-accent-contrast)',
              }}
            >
              {firebaseUser?.photoURL ? (
                <img
                  src={firebaseUser.photoURL}
                  alt={firebaseUser.displayName || user?.name || 'User'}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>
                  {(firebaseUser
                    ? firebaseUser.displayName || user?.name || 'User'
                    : 'Guest Mode'
                  )
                    .split(' ')
                    .map((n) => n[0])
                    .filter(Boolean)
                    .slice(0, 2)
                    .join('')
                    .toUpperCase() || 'G'}
                </span>
              )}
            </div>
            {isExpanded && (
              <div className="flex-1 min-w-0 pr-1">
                <p
                  className="text-xs font-semibold truncate text-[var(--ff-text-primary)]"
                  title={firebaseUser ? firebaseUser.displayName || user?.name || 'Signed In' : 'Guest Mode'}
                >
                  {firebaseUser ? firebaseUser.displayName || user?.name || 'Signed In' : 'Guest Mode'}
                </p>
                <div className="ff-sidebar-muted flex items-center gap-1 text-[11px] text-[var(--ff-text-muted)] truncate">
                  <Flame className="w-3 h-3" style={{ color: 'var(--ff-warning)' }} />
                  <span>{firebaseUser ? 'Cloud Synced' : 'Sign in to sync'}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  );
};
