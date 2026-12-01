import React from 'react';
import {
  Award,
  BarChart3,
  Bell,
  CheckCheck,
  Flame,
  Gift,
  Target,
  Trash2,
  Trophy,
} from 'lucide-react';
import type {
  VirusNotification,
  VirusNotificationType,
} from '../../features/gamification/virusRpgEngine.ts';
import { VirusModal } from './VirusPrimitives.tsx';
import { VIRUS_UI } from './virusTheme.ts';

interface NotificationCenterModalProps {
  open: boolean;
  onClose: () => void;
  notifications: VirusNotification[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
}

const NOTIF_META: Record<
  VirusNotificationType,
  { icon: React.ComponentType<{ className?: string }>; toneClass: string }
> = {
  achievement: {
    icon: Award,
    toneClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  },
  level_up: {
    icon: Trophy,
    toneClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
  },
  mission: {
    icon: Target,
    toneClass: 'bg-[var(--virus-accent-bg,rgba(152,120,255,0.14))] text-[var(--virus-accent-soft,#B8A0FF)] border-[var(--virus-accent-border,rgba(152,120,255,0.34))]',
  },
  streak_warning: {
    icon: Flame,
    toneClass: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
  },
  weekly_report: {
    icon: BarChart3,
    toneClass: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
  },
  reward: {
    icon: Gift,
    toneClass: 'bg-[var(--virus-accent-bg,rgba(152,120,255,0.14))] text-[var(--virus-accent-soft,#B8A0FF)] border-[var(--virus-accent-border,rgba(152,120,255,0.34))]',
  },
};

export const NotificationCenterModal: React.FC<NotificationCenterModalProps> = ({
  open,
  onClose,
  notifications,
  onMarkRead,
  onMarkAllRead,
  onClearAll,
}) => {
  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <VirusModal
      open={open}
      onClose={onClose}
      title="Notification Center"
      subtitle={
        unreadCount > 0
          ? `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}`
          : 'All caught up'
      }
      maxWidthClass="max-w-lg"
    >
      {notifications.length > 0 && (
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1E2942]">
          <button
            type="button"
            disabled={unreadCount === 0}
            onClick={onMarkAllRead}
            className="cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--virus-accent-soft,#B8A0FF)] hover:text-[#F4F5FA] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark all read
          </button>
          <button
            type="button"
            onClick={onClearAll}
            className="cursor-pointer inline-flex items-center gap-1.5 text-xs font-medium text-[#929CB1] hover:text-rose-300 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear all
          </button>
        </div>
      )}

      {notifications.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <Bell className="w-7 h-7 text-[#929CB1]/60 mx-auto" />
          <p className="text-sm font-semibold text-[#F4F5FA]">No notifications yet</p>
          <p className="text-xs text-[#929CB1]">
            Level ups, unlocked achievements, claimed missions, and streak reminders will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {notifications.map((n) => {
            const meta = NOTIF_META[n.type] || NOTIF_META.reward;
            const Icon = meta.icon;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onMarkRead(n.id)}
                className={`cursor-pointer w-full text-left ${VIRUS_UI.elevated} p-3.5 flex items-start gap-3 transition-colors ${
                  n.read ? 'opacity-70 hover:opacity-100' : 'border-[var(--virus-accent-border,rgba(152,120,255,0.4))]'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${meta.toneClass}`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F4F5FA] truncate">{n.title}</span>
                    {!n.read && (
                      <span
                        className="w-2 h-2 rounded-full bg-[var(--virus-accent,#9878FF)] shrink-0"
                        aria-label="Unread"
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-[#929CB1] mt-0.5 leading-relaxed">{n.message}</p>
                  <div className="text-[10px] text-[#929CB1]/80 mt-1">
                    {new Date(n.createdAt).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </VirusModal>
  );
};

export default NotificationCenterModal;
