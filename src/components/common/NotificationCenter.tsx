import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Dumbbell,
  Info,
  Sparkles,
  Timer,
  Users,
  Wallet,
  XCircle,
  Settings2,
  CheckCheck,
  Trash2,
  Clock,
  CreditCard,
  Flame,
  Layers,
  ExternalLink,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { getFirebaseIdToken } from '../../lib/firebase.ts';
import type { SmartNotificationCategory, SmartNotificationRecord } from '../../types/notifications.ts';
import { useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { MOTION_DURATION, MOTION_EASING } from '../../theme/motionTokens.ts';
import { ThemeBadge } from '../ui/ThemePrimitives.tsx';

type NotificationFilter = 'all' | 'unread' | SmartNotificationCategory;

function mapLegacyCategoryToSmart(cat: string): SmartNotificationCategory {
  if (cat === 'study') return 'study';
  if (cat === 'focus') return 'focus';
  if (cat === 'habit') return 'fitness';
  if (cat === 'bill' || cat === 'budget') return 'finance';
  return 'study';
}

export const NotificationCenter: React.FC = () => {
  const {
    firebaseUser,
    activeNotifications,
    readNotificationIds,
    unreadNotificationCount,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    clearNotifications,
    setCurrentTab,
    showToast,
  } = useApp();

  const { isDisabled, profile } = useMotionPreferences();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [serverItems, setServerItems] = useState<SmartNotificationRecord[]>([]);
  const [serverUnreadCount, setServerUnreadCount] = useState(0);
  const [serverHasMore, setServerHasMore] = useState(false);
  const [loadingServer, setLoadingServer] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const serverItemsRef = useRef<SmartNotificationRecord[]>([]);
  useEffect(() => {
    serverItemsRef.current = serverItems;
  }, [serverItems]);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [panelPos, setPanelPos] = useState<{ top: number; right: number; isMobile: boolean }>({
    top: 68,
    right: 12,
    isMobile: false,
  });
  const prevUnreadRef = useRef(unreadNotificationCount);
  const [bellRingKey, setBellRingKey] = useState(0);

  const updatePanelPosition = useCallback(() => {
    const isMobile = window.innerWidth < 640;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) {
      setPanelPos({ top: 68, right: 8, isMobile });
      return;
    }
    setPanelPos({
      top: Math.max(56, Math.round(rect.bottom + 8)),
      right: Math.max(8, Math.round(window.innerWidth - rect.right)),
      isMobile,
    });
  }, []);

  useEffect(() => {
    if (unreadNotificationCount > prevUnreadRef.current && !isDisabled) {
      setBellRingKey((k) => k + 1);
    }
    prevUnreadRef.current = unreadNotificationCount;
  }, [unreadNotificationCount, isDisabled]);

  // Close on click outside or Escape, and track trigger rect while open (portaled outside header backdrop-filter)
  useEffect(() => {
    if (!open) return;
    updatePanelPosition();
    const onOutsideClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutsideClick);
    document.addEventListener('touchstart', onOutsideClick, { passive: true });
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updatePanelPosition);
    window.addEventListener('scroll', updatePanelPosition, { passive: true });
    return () => {
      document.removeEventListener('mousedown', onOutsideClick);
      document.removeEventListener('touchstart', onOutsideClick);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updatePanelPosition);
      window.removeEventListener('scroll', updatePanelPosition);
    };
  }, [open, updatePanelPosition]);

  const fetchServerNotifications = useCallback(
    async (append = false) => {
      if (!firebaseUser || firebaseUser.isAnonymous) {
        setServerItems([]);
        setServerUnreadCount(0);
        setServerHasMore(false);
        setServerError(null);
        return;
      }
      const idToken = await getFirebaseIdToken();
      if (!idToken) return;
      const reqId = ++requestSeqRef.current;
      setLoadingServer(true);
      if (!append) setServerError(null);
      try {
        const currentItems = serverItemsRef.current;
        const lastCreatedAt = append && currentItems.length > 0 ? currentItems[currentItems.length - 1].createdAt : '';
        const params = new URLSearchParams({ limit: '20' });
        if (lastCreatedAt) params.set('beforeCreatedAt', lastCreatedAt);
        const res = await fetch(`/api/notifications?${params.toString()}`, {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        // Discard stale responses from superseded requests
        if (reqId !== requestSeqRef.current) return;
        if (!res.ok) {
          setServerError(`Unable to refresh notifications (HTTP ${res.status}).`);
          return;
        }
        const data = (await res.json()) as {
          items?: SmartNotificationRecord[];
          unreadCount?: number;
          hasMore?: boolean;
        };
        if (reqId !== requestSeqRef.current) return;
        const nextItems = Array.isArray(data.items) ? data.items : [];
        setServerItems((prev) => {
          if (!append) return nextItems;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...nextItems.filter((n) => !seen.has(n.id))];
        });
        setServerUnreadCount(Number(data.unreadCount) || 0);
        setServerHasMore(Boolean(data.hasMore));
        setServerError(null);
      } catch {
        if (reqId === requestSeqRef.current) {
          setServerError('Network error refreshing notifications.');
        }
      } finally {
        if (reqId === requestSeqRef.current) {
          setLoadingServer(false);
        }
      }
    },
    [firebaseUser]
  );

  useEffect(() => {
    void fetchServerNotifications(false);
  }, [firebaseUser?.uid, fetchServerNotifications]);

  useEffect(() => {
    if (open) {
      void fetchServerNotifications(false);
    }
  }, [open, fetchServerNotifications]);

  // Event-driven refresh: foreground push, progression updates, manual refresh signal, tab visibility & focus
  useEffect(() => {
    const onForegroundPush = (e: Event) => {
      const detail = (e as CustomEvent<{ title?: string; body?: string }>).detail;
      if (detail?.title) {
        showToast(detail.body ? `${detail.title}: ${detail.body}` : detail.title, 'info');
      }
      void fetchServerNotifications(false);
    };
    const onRefreshSignal = () => {
      void fetchServerNotifications(false);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchServerNotifications(false);
      }
    };
    const onFocus = () => {
      void fetchServerNotifications(false);
    };

    window.addEventListener('ff:foreground-push', onForegroundPush);
    window.addEventListener('ff:notifications-refresh', onRefreshSignal);
    window.addEventListener('ff:progression-updated', onRefreshSignal);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);

    // Conservative 45s visible-only polling fallback (Firebase Spark friendly — no permanent Firestore listeners)
    const intervalId =
      firebaseUser && !firebaseUser.isAnonymous
        ? window.setInterval(() => {
            if (document.visibilityState === 'visible') {
              void fetchServerNotifications(false);
            }
          }, 45_000)
        : null;

    return () => {
      window.removeEventListener('ff:foreground-push', onForegroundPush);
      window.removeEventListener('ff:notifications-refresh', onRefreshSignal);
      window.removeEventListener('ff:progression-updated', onRefreshSignal);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [firebaseUser, fetchServerNotifications, showToast]);

  const totalUnreadCount = unreadNotificationCount + serverUnreadCount;

  const unifiedNotifications = useMemo(() => {
    const serverMapped = serverItems.map((n) => ({
      id: n.id,
      source: 'server' as const,
      category: n.category,
      severity: n.severity,
      title: n.title,
      message: n.body,
      targetTab: n.targetTab || 'dashboard',
      actionLabel: 'Open',
      isRead: n.read,
      createdAt: n.createdAt,
    }));
    const localMapped = activeNotifications.map((n) => ({
      id: n.id,
      source: 'local' as const,
      category: mapLegacyCategoryToSmart(n.category),
      severity: n.severity,
      title: n.title,
      message: n.message,
      targetTab: n.targetTab,
      actionLabel: n.actionLabel,
      isRead: readNotificationIds.includes(n.id),
      createdAt: null as string | null,
    }));
    return [...serverMapped, ...localMapped];
  }, [serverItems, activeNotifications, readNotificationIds]);

  // Filtered notifications
  const displayedNotifications = useMemo(() => {
    return unifiedNotifications.filter((n) => {
      if (filter === 'unread') return !n.isRead;
      if (filter === 'all') return true;
      return n.category === filter;
    });
  }, [unifiedNotifications, filter]);

  const urgentCount = unifiedNotifications.filter(
    (n) => (n.severity === 'danger' || n.severity === 'warning') && !n.isRead
  ).length;

  const getCategoryIcon = (category: string, severity: string) => {
    if (category === 'study') return <BookOpen className="w-4 h-4 text-indigo-400" />;
    if (category === 'focus') return <Timer className="w-4 h-4 text-cyan-400" />;
    if (category === 'rpg') return <Sparkles className="w-4 h-4 text-amber-400" />;
    if (category === 'fitness') return <Dumbbell className="w-4 h-4 text-emerald-400" />;
    if (category === 'finance') return <Wallet className="w-4 h-4 text-emerald-500" />;
    if (category === 'social') return <Users className="w-4 h-4 text-pink-400" />;
    if (category === 'task') return <Clock className="w-4 h-4 text-[var(--ff-accent-text)]" />;
    if (category === 'bill') return <CreditCard className="w-4 h-4 text-rose-500" />;
    if (category === 'habit') return <Flame className="w-4 h-4 text-amber-500" />;
    if (category === 'budget') return <Layers className="w-4 h-4 text-purple-500" />;

    if (severity === 'danger') return <XCircle className="w-4 h-4 text-[var(--ff-danger)]" />;
    if (severity === 'warning') return <AlertTriangle className="w-4 h-4 text-[var(--ff-warning)]" />;
    if (severity === 'success') return <CheckCircle2 className="w-4 h-4 text-[var(--ff-success)]" />;
    return <Info className="w-4 h-4 text-[var(--ff-accent-text)]" />;
  };

  const handleMarkItemRead = async (item: { id: string; source: 'server' | 'local'; isRead: boolean }) => {
    if (item.source === 'local') {
      markNotificationAsRead(item.id);
      return;
    }
    if (!item.isRead) {
      setServerItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, read: true } : x)));
      setServerUnreadCount((c) => Math.max(0, c - 1));
      const idToken = await getFirebaseIdToken();
      if (idToken) {
        await fetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => {});
      }
    }
  };

  const handleDeleteServerItem = async (id: string) => {
    const target = serverItems.find((x) => x.id === id);
    setServerItems((prev) => prev.filter((x) => x.id !== id));
    if (target && !target.read) {
      setServerUnreadCount((c) => Math.max(0, c - 1));
    }
    const idToken = await getFirebaseIdToken();
    if (idToken) {
      await fetch(`/api/notifications/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      }).catch(() => {});
    }
  };

  const handleOpenServerItem = async (item: { id: string; source: 'server' | 'local'; isRead: boolean }) => {
    await handleMarkItemRead(item);
    if (item.source === 'server') {
      const idToken = await getFirebaseIdToken();
      if (idToken) {
        await fetch(`/api/notifications/${encodeURIComponent(item.id)}/open`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => {});
      }
    }
  };

  const handleSnoozeServerItem = async (id: string, option: '10m' | '30m' | 'tomorrow') => {
    const idToken = await getFirebaseIdToken();
    if (!idToken) return;
    const res = await fetch(`/api/notifications/${encodeURIComponent(id)}/snooze`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ option }),
    }).catch(() => null);
    if (res?.ok) {
      showToast(`Snoozed notification (${option})`, 'info');
    }
  };

  const handleMarkAllRead = async () => {
    markAllNotificationsAsRead();
    setServerItems((prev) => prev.map((x) => ({ ...x, read: true })));
    setServerUnreadCount(0);
    const idToken = await getFirebaseIdToken();
    if (idToken) {
      await fetch('/api/notifications/mark-all-read', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      }).catch(() => {});
    }
    showToast('All notifications marked as read', 'info');
  };

  const handleClearAll = async () => {
    if (!window.confirm('Clear all notifications?')) return;
    clearNotifications();
    setServerItems([]);
    setServerUnreadCount(0);
    setServerHasMore(false);
    const idToken = await getFirebaseIdToken();
    if (idToken) {
      await fetch('/api/notifications', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      }).catch(() => {});
    }
    showToast('All notifications cleared', 'info');
  };

  return (
    <div ref={containerRef} className="relative">
      {/* Bell Trigger Button */}
      <motion.button
        ref={triggerRef}
        type="button"
        whileTap={isDisabled ? undefined : { scale: profile.tapScale }}
        transition={profile.microSpring}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="relative p-2 min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg border border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)] transition-colors"
        aria-label="Open notifications center"
        title="Notifications & System Alerts"
      >
        <motion.span
          key={bellRingKey}
          initial={bellRingKey > 0 && !isDisabled ? { rotate: 0 } : false}
          animate={bellRingKey > 0 && !isDisabled ? { rotate: [0, -14, 12, -8, 4, 0] } : { rotate: 0 }}
          transition={{ duration: 0.45, ease: MOTION_EASING.decelerate }}
          className="inline-flex"
        >
          <Bell className="w-4 h-4" />
        </motion.span>
        <AnimatePresence>
          {totalUnreadCount > 0 && (
            <motion.span
              key="unread-badge"
              initial={isDisabled ? { opacity: 1 } : { scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={isDisabled ? { opacity: 0 } : { scale: 0.5, opacity: 0 }}
              transition={profile.microSpring}
              className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums"
              style={{
                background: urgentCount > 0 ? 'var(--ff-danger)' : 'var(--ff-accent)',
                color: '#ffffff',
              }}
            >
              {totalUnreadCount > 9 ? '9+' : totalUnreadCount}
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>

      {/* Portaled Dropdown Panel & Mobile Backdrop (escapes header backdrop-filter containing block) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <>
                {/* Mobile Backdrop for clean tap-outside dismissal */}
                <motion.div
                  key="notif-mobile-backdrop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs z-[70] sm:hidden"
                  onClick={() => setOpen(false)}
                  aria-hidden="true"
                />

                <motion.div
                  ref={panelRef}
                  role="dialog"
                  aria-label="Notification Center"
                  initial={isDisabled ? false : { opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
                  transition={profile.modal}
                  className="ff-card-elevated fixed flex flex-col z-[75] overflow-hidden shadow-2xl border border-[var(--ff-border-color)]"
                  style={{
                    position: 'fixed',
                    top: `${panelPos.top}px`,
                    ...(panelPos.isMobile
                      ? { left: '0.5rem', right: '0.5rem', width: 'auto' }
                      : { right: `${panelPos.right}px`, width: 'min(24rem, calc(100vw - 1rem))' }),
                    maxHeight: `calc(100dvh - ${panelPos.top + 16}px - env(safe-area-inset-bottom))`,
                    backgroundColor: 'color-mix(in oklab, var(--ff-bg-canvas, #0f172a) 92%, var(--ff-surface-elevated, #18181c))',
                    backdropFilter: 'blur(20px)',
                    WebkitBackdropFilter: 'blur(20px)',
                    boxShadow: '0 24px 48px -12px rgba(0, 0, 0, 0.58), 0 0 0 1px var(--ff-border-color)',
                  }}
                >
            {/* Panel Header */}
            <div className="shrink-0 p-3.5 border-b border-[var(--ff-border-color)] bg-black/15">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                    Notification Center
                  </h3>
                  {totalUnreadCount > 0 && (
                    <ThemeBadge tone="accent">{totalUnreadCount} new</ThemeBadge>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {totalUnreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllRead()}
                      className="p-1 rounded text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)] text-xs flex items-center gap-1"
                      title="Mark all as read"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {unifiedNotifications.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleClearAll()}
                      className="p-1 rounded text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)] hover:bg-[var(--ff-surface-hover)] text-xs flex items-center gap-1"
                      title="Clear notifications"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Filter Tabs with shared-layout active pill */}
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--ff-surface-muted)] overflow-x-auto no-scrollbar">
                {(['all', 'unread', 'study', 'focus', 'rpg', 'fitness', 'finance', 'social'] as const).map((tab) => {
                  const isActive = filter === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setFilter(tab)}
                      className={`relative px-2 py-1 text-[11px] font-semibold rounded-md capitalize whitespace-nowrap transition-colors ${
                        isActive
                          ? 'text-[var(--ff-text-primary)]'
                          : 'text-[var(--ff-text-muted)] hover:text-[var(--ff-text-secondary)]'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="notif-filter-pill"
                          transition={profile.spring}
                          className="absolute inset-0 rounded-md bg-[var(--ff-surface-card)] shadow-sm pointer-events-none"
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10">
                        {tab === 'rpg' ? 'RPG' : tab}
                        {tab === 'unread' && totalUnreadCount > 0 && (
                          <span className="ml-1 text-[10px] text-[var(--ff-accent-text)]">
                            ({totalUnreadCount})
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Notification Items List */}
            <div className="flex-1 min-h-0 max-h-80 overflow-y-auto overscroll-contain divide-y divide-[var(--ff-border-color)]">
              {loadingServer && unifiedNotifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[var(--ff-text-muted)]">
                  Loading notifications...
                </div>
              ) : displayedNotifications.length === 0 ? (
                <div className="px-4 py-10 text-center space-y-1.5">
                  <CheckCircle2 className="w-7 h-7 mx-auto text-[var(--ff-success)] opacity-80" />
                  <div className="text-xs font-bold text-[var(--ff-text-primary)]">
                    {filter === 'unread'
                      ? 'No unread notifications'
                      : 'All caught up!'}
                  </div>
                  <p className="text-[11px] text-[var(--ff-text-muted)] max-w-xs mx-auto">
                    {filter === 'unread'
                      ? 'You have read all your system alerts and reminders.'
                      : 'No overdue bills, due tasks, or category notifications.'}
                  </p>
                  {serverError && (
                    <div className="pt-2 space-y-1">
                      <p className="text-[11px] text-rose-400">{serverError}</p>
                      <button
                        type="button"
                        onClick={() => void fetchServerNotifications(false)}
                        className="text-[11px] font-semibold text-[var(--ff-accent-text)] hover:underline"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {displayedNotifications.map((item) => {
                    const isRead = item.isRead;
                    return (
                      <div
                        key={item.id}
                        className={`px-4 py-3 flex items-start gap-3 transition-colors ${
                          isRead ? 'opacity-70 hover:opacity-100' : 'bg-[var(--ff-accent-soft)]/10 hover:bg-[var(--ff-surface-hover)]'
                        }`}
                      >
                        {/* Icon */}
                        <div className="mt-0.5 shrink-0">
                          {getCategoryIcon(item.category, item.severity)}
                        </div>

                        {/* Content */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <p className={`text-xs ${isRead ? 'font-medium' : 'font-bold'} text-[var(--ff-text-primary)] truncate`}>
                              {item.title}
                            </p>
                            {!isRead && (
                              <span className="w-2 h-2 rounded-full bg-[var(--ff-accent)] shrink-0" />
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--ff-text-secondary)] mt-0.5 leading-relaxed">
                            {item.message}
                          </p>
                          {item.createdAt && (
                            <p className="text-[10px] text-[var(--ff-text-muted)] mt-0.5">
                              {new Date(item.createdAt).toLocaleString()}
                            </p>
                          )}

                          <div className="flex items-center justify-between gap-2 mt-2 pt-1 border-t border-[var(--ff-border-color)]/30">
                            <button
                              type="button"
                              onClick={() => {
                                void handleOpenServerItem(item);
                                setOpen(false);
                                setCurrentTab(item.targetTab as Parameters<typeof setCurrentTab>[0]);
                              }}
                              className="text-[11px] font-bold text-[var(--ff-accent-text)] hover:underline inline-flex items-center gap-1"
                            >
                              <span>{item.actionLabel}</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>

                            <div className="flex items-center gap-2">
                              {item.source === 'server' && (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleSnoozeServerItem(item.id, '10m')}
                                    className="text-[10px] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
                                  >
                                    10m
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleSnoozeServerItem(item.id, '30m')}
                                    className="text-[10px] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
                                  >
                                    30m
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleSnoozeServerItem(item.id, 'tomorrow')}
                                    className="text-[10px] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
                                  >
                                    Tomorrow
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleMarkItemRead(item)}
                                className="text-[10px] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
                              >
                                {isRead ? 'Read' : 'Mark as read'}
                              </button>
                              {item.source === 'server' && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteServerItem(item.id)}
                                  className="text-[10px] text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                                  aria-label={`Delete ${item.title}`}
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {serverHasMore && (
                    <div className="p-2 text-center">
                      <button
                        type="button"
                        disabled={loadingServer}
                        onClick={() => void fetchServerNotifications(true)}
                        className="text-[11px] font-semibold text-[var(--ff-accent-text)] hover:underline"
                      >
                        {loadingServer ? 'Loading...' : 'Load older notifications'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Panel Footer */}
            <div className="shrink-0 px-4 py-2.5 border-t border-[var(--ff-border-color)] bg-black/15 flex items-center justify-between text-xs">
              <span className="text-[10px] text-[var(--ff-text-muted)]">
                {unifiedNotifications.length} notifications
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setCurrentTab('settings');
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] hover:underline"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Notification Settings</span>
              </button>
            </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
