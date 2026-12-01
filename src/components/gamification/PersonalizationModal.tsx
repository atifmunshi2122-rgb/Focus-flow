import React from 'react';
import { Bell, Check, LayoutGrid, Palette, Shield, Star } from 'lucide-react';
import type { Achievement } from '../../features/gamification/types.ts';
import {
  getUnlockedRankTitles,
  type VirusPersonalizationPrefs,
} from '../../features/gamification/virusRpgEngine.ts';
import { getAchievementProgressStats } from './AchievementCard.tsx';
import { VirusModal } from './VirusPrimitives.tsx';
import {
  VIRUS_ACCENT_THEMES,
  VIRUS_UI,
  type VirusAccentId,
} from './virusTheme.ts';

interface PersonalizationModalProps {
  open: boolean;
  onClose: () => void;
  prefs: VirusPersonalizationPrefs;
  currentLevel: number;
  achievements: Achievement[];
  onChangePrefs: (next: VirusPersonalizationPrefs) => void;
}

export const PersonalizationModal: React.FC<PersonalizationModalProps> = ({
  open,
  onClose,
  prefs,
  currentLevel,
  achievements,
  onChangePrefs,
}) => {
  const unlockedTitles = getUnlockedRankTitles(currentLevel);
  const unlockedAchievements = achievements.filter(
    (a) => getAchievementProgressStats(a).isCompleted
  );

  const toggleFavorite = (id: string) => {
    const exists = prefs.favoriteAchievementIds.includes(id);
    const nextIds = exists
      ? prefs.favoriteAchievementIds.filter((x) => x !== id)
      : [...prefs.favoriteAchievementIds, id].slice(0, 4);
    onChangePrefs({ ...prefs, favoriteAchievementIds: nextIds });
  };

  return (
    <VirusModal
      open={open}
      onClose={onClose}
      title="Personalize Virus RPG"
      subtitle="Customize your profile accent, unlocked title, favourite showcase, and alerts."
      maxWidthClass="max-w-xl"
    >
      {/* 1. Profile Accent Theme */}
      <div className="space-y-2.5">
        <div className="text-xs font-semibold text-[#F4F5FA] flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5 text-[var(--virus-accent-soft,#B8A0FF)]" />
          Profile Accent Theme
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {(Object.keys(VIRUS_ACCENT_THEMES) as VirusAccentId[]).map((id) => {
            const theme = VIRUS_ACCENT_THEMES[id];
            const selected = prefs.accentId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChangePrefs({ ...prefs, accentId: id })}
                className={`cursor-pointer text-left p-3 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                  selected
                    ? 'bg-[#182238] border-[#F4F5FA]/40'
                    : 'bg-[#121A2B] border-[#1E2942] hover:bg-[#182238]/60'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-4 h-4 rounded-full shrink-0 border border-white/20"
                    style={{ backgroundColor: theme.primary }}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F4F5FA] truncate">{theme.name}</div>
                    <div className="text-[10px] text-[#929CB1] truncate">{theme.description}</div>
                  </div>
                </div>
                {selected && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Player Title (Unlocked Ranks Only) */}
      <div className="space-y-2">
        <label
          htmlFor="virus-custom-title-select"
          className="text-xs font-semibold text-[#F4F5FA] flex items-center gap-1.5"
        >
          <Shield className="w-3.5 h-3.5 text-[var(--virus-accent-soft,#B8A0FF)]" />
          Player Rank Title (Unlocked Ranks)
        </label>
        <select
          id="virus-custom-title-select"
          value={prefs.customTitle || '__auto__'}
          onChange={(e) =>
            onChangePrefs({
              ...prefs,
              customTitle: e.target.value === '__auto__' ? null : e.target.value,
            })
          }
          className="w-full px-3 py-2 text-xs rounded-xl bg-[#182238] border border-[#24324F] text-[#F4F5FA] focus:outline-none focus:border-[var(--virus-accent,#9878FF)]"
        >
          <option value="__auto__">Automatic (Highest Unlocked Rank)</option>
          {unlockedTitles.map((t) => (
            <option key={t.level} value={t.title}>
              Lv.{t.level} — {t.title}
            </option>
          ))}
        </select>
      </div>

      {/* 3. Favourite Achievement Showcase (Up to 4) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#F4F5FA] flex items-center gap-1.5">
            <Star className="w-3.5 h-3.5 text-amber-400" />
            Favourite Achievements ({prefs.favoriteAchievementIds.length}/4)
          </span>
          <span className="text-[11px] text-[#929CB1]">Pinned on Hero &amp; Trophy Room</span>
        </div>
        {unlockedAchievements.length === 0 ? (
          <div className={`${VIRUS_UI.elevated} p-3 text-xs text-[#929CB1]`}>
            Unlock achievements first to pin up to 4 favourites on your Player Hero.
          </div>
        ) : (
          <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
            {unlockedAchievements.map((ach) => {
              const pinned = prefs.favoriteAchievementIds.includes(ach.id);
              const disabled = !pinned && prefs.favoriteAchievementIds.length >= 4;
              return (
                <button
                  key={ach.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleFavorite(ach.id)}
                  className={`cursor-pointer text-left px-2.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 transition-colors disabled:opacity-40 ${
                    pinned
                      ? 'bg-amber-500/15 border-amber-400/35 text-[#F4F5FA]'
                      : 'bg-[#182238] border-[#24324F] text-[#929CB1] hover:text-[#F4F5FA]'
                  }`}
                >
                  <span className="truncate font-medium">{ach.title}</span>
                  <Star
                    className={`w-3.5 h-3.5 shrink-0 ${
                      pinned ? 'text-amber-400 fill-amber-400' : 'text-[#929CB1]'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Dashboard Highlights */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-[#F4F5FA] flex items-center gap-1.5">
          <LayoutGrid className="w-3.5 h-3.5 text-[var(--virus-accent-soft,#B8A0FF)]" />
          Overview Dashboard Highlights
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          {(
            [
              { key: 'showDailyMissions', label: 'Daily Missions Panel' },
              { key: 'showWeeklyChart', label: 'Weekly XP Analytics' },
              { key: 'showPersonalRecords', label: 'Personal Records' },
              { key: 'showRecentActivities', label: 'Recent Activities' },
            ] as const
          ).map((item) => {
            const checked = prefs.dashboardHighlights[item.key];
            return (
              <label
                key={item.key}
                className={`cursor-pointer ${VIRUS_UI.elevated} px-3 py-2 flex items-center justify-between gap-2`}
              >
                <span className="text-[#F4F5FA]">{item.label}</span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) =>
                    onChangePrefs({
                      ...prefs,
                      dashboardHighlights: {
                        ...prefs.dashboardHighlights,
                        [item.key]: e.target.checked,
                      },
                    })
                  }
                  className="accent-[#9878FF] w-3.5 h-3.5 cursor-pointer"
                />
              </label>
            );
          })}
        </div>
      </div>

      {/* 5. Notification Preferences */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-[#F4F5FA] flex items-center gap-1.5">
          <Bell className="w-3.5 h-3.5 text-[var(--virus-accent-soft,#B8A0FF)]" />
          Smart Notifications
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          {(
            [
              { key: 'achievements', label: 'Achievement Unlocks' },
              { key: 'levelUps', label: 'Level-Up Alerts' },
              { key: 'missions', label: 'Mission Claims' },
              { key: 'streakWarnings', label: 'Streak Warnings' },
              { key: 'weeklyReports', label: 'Weekly XP Reports' },
            ] as const
          ).map((item) => {
            const checked = prefs.notificationPrefs[item.key];
            return (
              <label
                key={item.key}
                className={`cursor-pointer ${VIRUS_UI.elevated} px-3 py-2 flex items-center justify-between gap-2`}
              >
                <span className="text-[#F4F5FA]">{item.label}</span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) =>
                    onChangePrefs({
                      ...prefs,
                      notificationPrefs: {
                        ...prefs.notificationPrefs,
                        [item.key]: e.target.checked,
                      },
                    })
                  }
                  className="accent-[#9878FF] w-3.5 h-3.5 cursor-pointer"
                />
              </label>
            );
          })}
        </div>
      </div>
    </VirusModal>
  );
};

export default PersonalizationModal;
