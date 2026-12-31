import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  Gamepad2,
  Gift,
  History,
  Medal,
  RotateCcw,
  Shield,
  Sparkles,
  Target,
  Trophy,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { SystemQuestsSection } from './SystemQuestsSection.tsx';
import { UnifiedRpgOverviewPanel } from './UnifiedRpgOverviewPanel.tsx';
import {
  getUnifiedRpgViewModel,
  saveCachedAuthoritativeStudyXp,
} from '../../features/gamification/unified/unifiedRpgViewModel.ts';
import {
  loadUnifiedServerSnapshot,
  saveUnifiedServerSnapshot,
  UNIFIED_RPG_UPDATED_EVENT,
  type UnifiedServerHydrationSnapshot,
} from '../../features/gamification/unified/unifiedRpgStore.ts';
import {
  crossReferenceStudyRpgAchievements,
  crossReferenceStudySkillNodes,
  loadHunterState,
  STUDY_STREAK_MILESTONES,
} from '../../features/gamification/hunterSystemEngine.ts';
import {
  emitVerifiedProgressionEvent,
  PROGRESSION_UPDATED_EVENT,
  retryPendingProgressionEvents,
} from '../../features/gamification/progressionDispatcher.ts';
import { buildStableProgressionEventId } from '../../features/gamification/progressionEvents.ts';
import { isStudyRpgEventProcessed } from '../../features/gamification/studyRpgConsumer.ts';
import {
  loadGameModeSettings,
  shouldTrackAcademicEvent,
} from '../../features/gamification/gameMode/gameModeStore.ts';
import { buildStudySkillTreesFromSyllabus } from '../../lib/skillTreeEngine.ts';
import type { FocusSession, Task } from '../../types/index.ts';
import type { StudyRevision, StudyTopic } from '../../types/study.ts';
import type {
  Achievement,
  AchievementCategory,
  AchievementRarity,
  GamificationLeaderboardCategory,
  UserGamificationProfile,
  XPProgress,
  XPTransaction,
} from '../../features/gamification/types.ts';
import { calculateXPProgress } from '../../features/gamification/xp-calculator.ts';
import {
  computeGamificationFromRealData,
  computeLeaderboardEntriesFromProfiles,
} from '../../features/gamification/firestoreGamification.ts';
import {
  fetchSquadMemberProfiles,
  getLeaderboardProfile,
  listUserSquads,
  subscribeGlobalLeaderboard,
} from '../../lib/leaderboardService.ts';
import { LEVEL_MILESTONES, XP_REWARDS } from '../../features/gamification/reward-config.ts';
import {
  claimDailyMission,
  computeDailyMissions,
  getClaimedMissionTransactions,
  loadVirusNotifications,
  loadVirusPrefs,
  pushVirusNotification,
  saveVirusNotifications,
  saveVirusPrefs,
  syncSmartNotifications,
  type DailyMission,
  type VirusNotification,
  type VirusPersonalizationPrefs,
} from '../../features/gamification/virusRpgEngine.ts';
import {
  addDays,
  DEFAULT_TIMEZONE,
  formatDateInTimezone,
  getTodayDateString,
} from '../../lib/dateTime.ts';
import { triggerMicroConfetti } from '../../lib/microConfetti.ts';
import { useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { getVirusAccentStyle, VIRUS_UI } from './virusTheme.ts';
import GamificationHUD from './GamificationHUD.tsx';
import AchievementCard, { getAchievementProgressStats } from './AchievementCard.tsx';
import AchievementDetailModal from './AchievementDetailModal.tsx';
import Leaderboard, { type LeaderboardEntry } from './Leaderboard.tsx';
import GamingZoneView from './GamingZoneView.tsx';
import XPHistorySection from './XPHistorySection.tsx';
import StudyStreaksSection from './StudyStreaksSection.tsx';
import DailyMissionsPanel from './DailyMissionsPanel.tsx';
import NotificationCenterModal from './NotificationCenterPopover.tsx';
import RankEvolutionSection from './RankEvolutionSection.tsx';
import PersonalizationModal from './PersonalizationModal.tsx';
import TrophyRoomSection from './TrophyRoomSection.tsx';
import { TrophyArtIcon } from './TrophyArtIcons.tsx';
import { TitleCollectionView } from './titles/TitleCollectionView.tsx';

type GamificationSubTab =
  | 'overview'
  | 'gaming_zone'
  | 'achievements'
  | 'titles'
  | 'trophy_room'
  | 'rank_evolution'
  | 'leaderboard'
  | 'history'
  | 'streaks';

const CATEGORY_OPTIONS: Array<{ id: GamificationLeaderboardCategory; label: string }> = [
  { id: 'global', label: 'Global' },
  { id: 'friends', label: 'Friends' },
  { id: 'squad', label: 'Squad' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'all_time', label: 'All Time' },
];

export const GamificationHubView: React.FC = () => {
  const { user, firebaseUser, habits, settings, refreshKey, setCurrentTab, showToast } = useApp();
  const { isDisabled } = useMotionPreferences();
  const currentUserId = firebaseUser?.uid || user?.id || 'usr_guest';
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(tz), [tz]);

  const cacheKey = `focusflow_rpg_cache_${currentUserId}`;
  const celebrationKey = `focusflow_rpg_seen_${currentUserId}`;

  const cachedSnapshot = useMemo(() => {
    try {
      const raw = localStorage.getItem(cacheKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [cacheKey]);

  const [subTab, setSubTab] = useState<GamificationSubTab>('overview');
  const [loading, setLoading] = useState(!cachedSnapshot);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserGamificationProfile | null>(
    () => cachedSnapshot?.profile ?? null
  );
  const [progress, setProgress] = useState<XPProgress>(
    () => cachedSnapshot?.progress ?? calculateXPProgress(0)
  );
  const [achievements, setAchievements] = useState<Achievement[]>(
    () => cachedSnapshot?.achievements ?? []
  );
  const [transactions, setTransactions] = useState<XPTransaction[]>(
    () => cachedSnapshot?.transactions ?? []
  );
  const [dailyActivityMap, setDailyActivityMap] = useState<
    Record<string, { xp: number; count: number }>
  >(() => cachedSnapshot?.dailyActivityMap ?? {});
  const [rawTasks, setRawTasks] = useState<Task[]>([]);
  const [rawSessions, setRawSessions] = useState<FocusSession[]>([]);
  const [rawTopics, setRawTopics] = useState<StudyTopic[]>([]);
  const [rawRevisions, setRawRevisions] = useState<StudyRevision[]>([]);
  const [serverComparableXp, setServerComparableXp] = useState<number | null>(() =>
    typeof cachedSnapshot?.serverComparableXp === 'number'
      ? cachedSnapshot.serverComparableXp
      : null
  );
  const [localMissionBonusXp, setLocalMissionBonusXp] = useState<number>(() =>
    typeof cachedSnapshot?.localMissionBonusXp === 'number'
      ? cachedSnapshot.localMissionBonusXp
      : 0
  );

  // Virus Personalization, Notifications & Mission claim revision counter
  const [virusPrefs, setVirusPrefs] = useState<VirusPersonalizationPrefs>(() =>
    loadVirusPrefs(currentUserId)
  );
  const [notifications, setNotifications] = useState<VirusNotification[]>(() =>
    loadVirusNotifications(currentUserId)
  );
  const [notifOpen, setNotifOpen] = useState(false);
  const [personalizeOpen, setPersonalizeOpen] = useState(false);
  const [missionVersion, setMissionVersion] = useState(0);

  // Sync per-user preferences, notifications, and cached RPG snapshot when user switches account
  const prevCacheKeyRef = useRef(cacheKey);
  useEffect(() => {
    setVirusPrefs(loadVirusPrefs(currentUserId));
    setNotifications(loadVirusNotifications(currentUserId));
    if (prevCacheKeyRef.current !== cacheKey) {
      prevCacheKeyRef.current = cacheKey;
      setProfile(cachedSnapshot?.profile ?? null);
      setProgress(cachedSnapshot?.progress ?? calculateXPProgress(0));
      setAchievements(cachedSnapshot?.achievements ?? []);
      setTransactions(cachedSnapshot?.transactions ?? []);
      setDailyActivityMap(cachedSnapshot?.dailyActivityMap ?? {});
      setRawTasks([]);
      setRawSessions([]);
      setRawTopics([]);
      setRawRevisions([]);
      setServerComparableXp(
        typeof cachedSnapshot?.serverComparableXp === 'number'
          ? cachedSnapshot.serverComparableXp
          : null
      );
      setLocalMissionBonusXp(
        typeof cachedSnapshot?.localMissionBonusXp === 'number'
          ? cachedSnapshot.localMissionBonusXp
          : 0
      );
      setCelebrationBanner(null);
      setLbEntries([]);
      setLbCurrentUserRank(null);
      setLoading(!cachedSnapshot);
    }
  }, [currentUserId, cacheKey, cachedSnapshot]);

  const updateVirusPrefs = useCallback(
    (next: VirusPersonalizationPrefs) => {
      setVirusPrefs(next);
      saveVirusPrefs(currentUserId, next);
    },
    [currentUserId]
  );

  const handleToggleFavorite = useCallback(
    (achId: string) => {
      const exists = virusPrefs.favoriteAchievementIds.includes(achId);
      if (!exists && virusPrefs.favoriteAchievementIds.length >= 4) {
        showToast?.('You can pin up to 4 favourite achievements.', 'info');
        return;
      }
      const nextIds = exists
        ? virusPrefs.favoriteAchievementIds.filter((x) => x !== achId)
        : [...virusPrefs.favoriteAchievementIds, achId];
      updateVirusPrefs({ ...virusPrefs, favoriteAchievementIds: nextIds });
    },
    [virusPrefs, updateVirusPrefs, showToast]
  );

  // Interactive chart hover state
  const [hoveredChartDay, setHoveredChartDay] = useState<{
    date: string;
    dayLabel: string;
    xp: number;
    count: number;
  } | null>(null);

  // Achievement filters, search, sort, pagination & modal
  const [achStatusFilter, setAchStatusFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [achCategoryFilter, setAchCategoryFilter] = useState<'all' | AchievementCategory>('all');
  const [achRarityFilter, setAchRarityFilter] = useState<'all' | AchievementRarity>('all');
  const [achSearchQuery, setAchSearchQuery] = useState('');
  const [achSortBy, setAchSortBy] = useState<'closest' | 'unlocked' | 'xp'>('closest');
  const [achVisibleCount, setAchVisibleCount] = useState(24);
  const [selectedAchievement, setSelectedAchievement] = useState<Achievement | null>(null);
  const [celebrationBanner, setCelebrationBanner] = useState<{
    kind: 'level' | 'achievement';
    title: string;
    subtitle: string;
  } | null>(null);

  // Leaderboard state
  const [lbCategory, setLbCategory] = useState<GamificationLeaderboardCategory>('all_time');
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [lbPage, setLbPage] = useState(1);
  const [lbHasMore, setLbHasMore] = useState(false);
  const [lbCurrentUserRank, setLbCurrentUserRank] = useState<number | null>(null);
  const [lbLoading, setLbLoading] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [
        tasks,
        focusSessions,
        subjects,
        studyTopics,
        studyPlanTasks,
        studyRevisions,
        studyGoals,
        freshHabits,
        bills,
        savingsGoals,
        lbProfile,
      ] = await Promise.all([
        api.getTasks().catch(() => []),
        api.getFocusSessions().catch(() => []),
        api.getStudySubjects().catch(() => []),
        api.getStudyTopicsForXp().catch(() => []),
        api.getStudyPlanTasks().catch(() => []),
        api.getStudyRevisions().catch(() => []),
        api.getStudyGoals().catch(() => []),
        api.getHabits().catch(() => habits || []),
        api.getBills().catch(() => []),
        api.getSavingsGoals().catch(() => []),
        firebaseUser?.uid
          ? getLeaderboardProfile(firebaseUser.uid).catch(() => null)
          : Promise.resolve(null),
      ]);

      const resolvedHabits =
        Array.isArray(freshHabits) && freshHabits.length > 0
          ? freshHabits
          : Array.isArray(habits)
            ? habits
            : [];

      const missionTxs = getClaimedMissionTransactions(currentUserId);
      const missionBonusSum = missionTxs.reduce(
        (sum, tx) => sum + (Number(tx.amount) > 0 ? Math.floor(tx.amount) : 0),
        0
      );
      const safeTasks = Array.isArray(tasks) ? tasks : [];
      const safeSessions = Array.isArray(focusSessions) ? focusSessions : [];
      const safeSubjects = Array.isArray(subjects) ? subjects : [];
      const safeStudyTopics = Array.isArray(studyTopics) ? studyTopics : [];
      const safePlanTasks = Array.isArray(studyPlanTasks) ? studyPlanTasks : [];
      const safeRevisions = Array.isArray(studyRevisions) ? studyRevisions : [];
      const safeGoals = Array.isArray(studyGoals) ? studyGoals : [];
      const safeBills = Array.isArray(bills) ? bills : [];
      const safeSavingsGoals = Array.isArray(savingsGoals) ? savingsGoals : [];

      const computed = computeGamificationFromRealData({
        userId: currentUserId,
        tasks: safeTasks,
        focusSessions: safeSessions,
        subjects: safeSubjects,
        topics: safeStudyTopics,
        studyPlanTasks: safePlanTasks,
        studyRevisions: safeRevisions,
        studyGoals: safeGoals,
        habits: resolvedHabits,
        bills: safeBills,
        savingsGoals: safeSavingsGoals,
        leaderboardProfile: lbProfile,
        extraTransactions: missionTxs,
        timezone: settings?.timezone,
      });

      // Exact Firestore-only total for zero-trust parity with the server baseline
      // (excludes browser-only localStorage claimed Daily Missions and optional leaderboard overrides).
      const serverOnlyComputed =
        missionTxs.length > 0 || lbProfile !== null
          ? computeGamificationFromRealData({
              userId: currentUserId,
              tasks: safeTasks,
              focusSessions: safeSessions,
              subjects: safeSubjects,
              topics: safeStudyTopics,
              studyPlanTasks: safePlanTasks,
              studyRevisions: safeRevisions,
              studyGoals: safeGoals,
              habits: resolvedHabits,
              bills: safeBills,
              savingsGoals: safeSavingsGoals,
              timezone: settings?.timezone,
            })
          : computed;

      const activeSnap = loadUnifiedServerSnapshot(currentUserId);
      const isPostResetC2 =
        Boolean(activeSnap) &&
        activeSnap!.ownerUid === currentUserId &&
        activeSnap!.progressionModelVersion === 'c2_policy_c_v1';

      const mergedDailyMap = computed.dailyActivityMap;
      const mergedProgress = isPostResetC2
        ? {
            totalXP: activeSnap!.overallXp,
            level: activeSnap!.overallLevel,
            currentLevelXP: activeSnap!.currentLevelXp ?? 0,
            nextLevelXP: activeSnap!.levelXpRequired ?? 100,
            levelXPRequired: activeSnap!.levelXpRequired ?? 100,
            progressPercent: activeSnap!.progressPercent ?? 0,
          }
        : computed.progress;
      const mergedProfile = isPostResetC2
        ? {
            ...computed.profile,
            totalXP: activeSnap!.overallXp,
            level: activeSnap!.overallLevel,
            unlockedAchievementIds: [],
          }
        : computed.profile;
      const effectiveAchievements = isPostResetC2
        ? computed.achievements.map((a) => ({
            ...a,
            unlocked: false,
            progress: 0,
            unlockedAt: undefined,
          }))
        : computed.achievements;
      const mergedTxs = isPostResetC2 ? [] : computed.transactions;

      setRawTasks(safeTasks);
      setRawSessions(safeSessions);
      setRawTopics(safeStudyTopics);
      setRawRevisions(safeRevisions);
      setServerComparableXp(
        isPostResetC2 ? activeSnap!.overallXp : serverOnlyComputed.progress.totalXP
      );
      setLocalMissionBonusXp(isPostResetC2 ? 0 : missionBonusSum);
      setProfile(mergedProfile);
      setProgress(mergedProgress);
      setAchievements(effectiveAchievements);
      setTransactions(mergedTxs);
      setDailyActivityMap(mergedDailyMap);

      // Celebrations + Smart Notifications
      const activePrefs = loadVirusPrefs(currentUserId);
      try {
        const seenRaw = localStorage.getItem(celebrationKey);
        const unlockedIds = computed.achievements.filter((a) => a.unlocked).map((a) => a.id);
        if (seenRaw) {
          const seen = JSON.parse(seenRaw) as { level?: number; unlockedIds?: string[] };
          const prevLevel = Number(seen.level || 1);
          const prevUnlocked = new Set(Array.isArray(seen.unlockedIds) ? seen.unlockedIds : []);
          const newlyUnlocked = computed.achievements.find(
            (a) => a.unlocked && !prevUnlocked.has(a.id)
          );

          if (mergedProgress.level > prevLevel) {
            setCelebrationBanner({
              kind: 'level',
              title: `Level ${mergedProgress.level} Reached`,
              subtitle: `You climbed to Level ${mergedProgress.level} with ${mergedProgress.totalXP.toLocaleString()} total XP.`,
            });
            if (activePrefs.notificationPrefs.levelUps) {
              pushVirusNotification(currentUserId, {
                id: `lvl_${mergedProgress.level}`,
                type: 'level_up',
                title: `Level ${mergedProgress.level} Unlocked`,
                message: `You reached Level ${mergedProgress.level} (${mergedProgress.totalXP.toLocaleString()} total XP).`,
                createdAt: Date.now(),
              });
            }
            if (!isDisabled) triggerMicroConfetti({ particleCount: 32 });
          } else if (newlyUnlocked) {
            setCelebrationBanner({
              kind: 'achievement',
              title: `Achievement Unlocked: ${newlyUnlocked.title}`,
              subtitle: `${newlyUnlocked.description} (+${newlyUnlocked.rewardXP} XP)`,
            });
            if (activePrefs.notificationPrefs.achievements) {
              pushVirusNotification(currentUserId, {
                id: `ach_${newlyUnlocked.id}`,
                type: 'achievement',
                title: `Achievement: ${newlyUnlocked.title}`,
                message: `${newlyUnlocked.description} (+${newlyUnlocked.rewardXP} XP)`,
                createdAt: Date.now(),
              });
            }
            if (!isDisabled) triggerMicroConfetti({ particleCount: 24 });
          }
        }
        localStorage.setItem(
          celebrationKey,
          JSON.stringify({ level: mergedProgress.level, unlockedIds })
        );
      } catch {
        // ignore storage quota errors
      }

      // Sync streak warning & weekly performance report notifications
      const todayMins = Math.round(
        (Array.isArray(focusSessions) ? focusSessions : [])
          .filter(
            (s) =>
              (s.mode === 'work' || !s.mode) &&
              (s.status === 'completed' || (s as unknown as { completed?: boolean }).completed === true) &&
              formatDateInTimezone(s.endedAt || s.startedAt, tz) === todayStr
          )
          .reduce(
            (acc, s) =>
              acc +
              (typeof s.actualDurationSeconds === 'number' && s.actualDurationSeconds > 0
                ? s.actualDurationSeconds
                : s.durationSeconds || (s.durationMinutes || 0) * 60),
            0
          ) / 60
      );

      const syncedNotifs = syncSmartNotifications({
        userId: currentUserId,
        prefs: activePrefs.notificationPrefs,
        currentStreak: mergedProfile.currentStreak,
        todayFocusMinutes: todayMins,
        weeklyXP: mergedProfile.weeklyXP,
        todayStr,
        timezone: tz,
      });
      setNotifications(syncedNotifs);

      crossReferenceStudyRpgAchievements(currentUserId, computed.achievements, todayStr);

      if (safeSubjects.length > 0 && safeStudyTopics.length > 0) {
        const topicMap = new Map(safeStudyTopics.map((t) => [t.id, t]));
        const skillNodes = buildStudySkillTreesFromSyllabus(safeSubjects, safeStudyTopics).subjectTrees.flatMap(
          (tr) => tr.nodes
        );
        const completedSkillInputs = skillNodes
          .filter((n) => n.status === 'completed' && n.totalTopics > 0 && n.masteredTopics >= n.totalTopics)
          .map((n) => {
            const latestMs = n.topicIds
              .map((tid) => Date.parse(topicMap.get(tid)?.updatedAt || ''))
              .filter((ms) => Number.isFinite(ms) && ms > 0)
              .sort((a, b) => b - a)[0];
            return {
              id: n.id,
              title: n.title,
              subjectCode: n.subjectCode,
              subjectName: n.subjectName,
              status: n.status,
              masteredTopics: n.masteredTopics,
              totalTopics: n.totalTopics,
              ...(latestMs ? { unlockedAt: new Date(latestMs).toISOString() } : {}),
            };
          });
        crossReferenceStudySkillNodes(currentUserId, completedSkillInputs, todayStr);
      }

      const hunterBeforeStreak = loadHunterState(currentUserId, todayStr);
      const processedAcademicSet = new Set(hunterBeforeStreak.academic?.processedAcademicEventIds || []);
      const shouldRecordHunter = shouldTrackAcademicEvent(
        loadGameModeSettings(currentUserId)
      ).recordAcademicStats;
      for (const days of STUDY_STREAK_MILESTONES) {
        if (mergedProfile.currentStreak < days) continue;
        const streakEventId = buildStableProgressionEventId(
          'STUDY_STREAK_MILESTONE',
          currentUserId,
          String(days),
          days
        );
        const studyRpgDone = isStudyRpgEventProcessed(currentUserId, streakEventId);
        const hunterDone = !shouldRecordHunter || processedAcademicSet.has(streakEventId);
        if (studyRpgDone && hunterDone) continue;
        const streakTx = mergedTxs.find((tx) => tx.id === `xp_streak_${days}`);
        const occurredIso =
          streakTx && Number.isFinite(streakTx.createdAt)
            ? new Date(streakTx.createdAt).toISOString()
            : `${todayStr}T12:00:00.000Z`;
        void emitVerifiedProgressionEvent({
          ownerUid: currentUserId,
          eventType: 'STUDY_STREAK_MILESTONE',
          sourceModule: 'streak_engine',
          sourceRecordId: String(days),
          occurredAt: occurredIso,
          evidence: {
            streakDays: days,
            timezone: tz,
            verified: true,
          },
        });
      }

      try {
        localStorage.setItem(
          cacheKey,
          JSON.stringify({
            profile: mergedProfile,
            progress: mergedProgress,
            achievements: computed.achievements,
            transactions: mergedTxs.slice(0, 60),
            dailyActivityMap: mergedDailyMap,
            serverComparableXp: serverOnlyComputed.progress.totalXP,
            localMissionBonusXp: missionBonusSum,
          })
        );
      } catch {
        // ignore storage quota errors
      }
    } catch {
      setLoadError('Unable to compute Virus Study RPG progress right now. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [
    currentUserId,
    cacheKey,
    celebrationKey,
    firebaseUser?.uid,
    habits,
    settings?.timezone,
    refreshKey,
    missionVersion,
    isDisabled,
    todayStr,
    tz,
  ]);

  const loadLeaderboard = useCallback(
    async (cat: GamificationLeaderboardCategory, pageNum: number, _append: boolean) => {
      setLbLoading(true);
      const timeframeUserXP =
        cat === 'weekly'
          ? (profile?.weeklyXP ?? 0)
          : cat === 'monthly'
            ? (profile?.monthlyXP ?? 0)
            : progress.totalXP;
      try {
        if (!firebaseUser?.uid) {
          const guestEntry: LeaderboardEntry = {
            userId: currentUserId,
            displayName: user?.name || 'You (Local)',
            level: calculateXPProgress(timeframeUserXP).level,
            totalXP: timeframeUserXP,
            streak: profile?.currentStreak ?? 0,
            rank: 1,
          };
          setLbEntries([guestEntry]);
          setLbHasMore(false);
          setLbCurrentUserRank(1);
          return;
        }

        if (cat === 'squad') {
          const userSquads = await listUserSquads(firebaseUser.uid).catch(() => []);
          const memberUids = Array.from(
            new Set(userSquads.flatMap((s) => s.memberUids || []))
          );
          const profiles = memberUids.length
            ? await fetchSquadMemberProfiles(memberUids).catch(() => [])
            : [];
          const ranked = computeLeaderboardEntriesFromProfiles({
            profiles,
            category: cat,
            currentUid: firebaseUser.uid,
            currentUserXP: timeframeUserXP,
            timezone: settings?.timezone,
          });
          setLbEntries(ranked.slice(0, pageNum * 10));
          setLbHasMore(ranked.length > pageNum * 10);
          const myRank = ranked.find((e) => e.userId === firebaseUser.uid)?.rank ?? null;
          setLbCurrentUserRank(myRank);
          return;
        }

        const friendUids = new Set<string>([firebaseUser.uid]);
        if (cat === 'friends') {
          const [overviewRes, userSquads] = await Promise.all([
            api.getSocialOverview().catch(() => null),
            listUserSquads(firebaseUser.uid).catch(() => []),
          ]);
          const socialFriends = Array.isArray(overviewRes?.friends) ? overviewRes.friends : [];
          for (const f of socialFriends) {
            if (f?.userId) friendUids.add(f.userId);
          }
          for (const sq of userSquads) {
            for (const mUid of sq.memberUids || []) {
              if (mUid) friendUids.add(mUid);
            }
          }
        }

        await new Promise<void>((resolve) => {
          let settled = false;
          let unsub: (() => void) | null = null;
          let shouldUnsubImmediately = false;
          const safeUnsub = () => {
            if (unsub) {
              unsub();
            } else {
              shouldUnsubImmediately = true;
            }
          };

          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              safeUnsub();
              resolve();
            }
          }, 3000);

          unsub = subscribeGlobalLeaderboard(
            (profiles) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              const filteredProfiles =
                cat === 'friends' ? profiles.filter((p) => friendUids.has(p.uid)) : profiles;
              const ranked = computeLeaderboardEntriesFromProfiles({
                profiles: filteredProfiles,
                category: cat,
                currentUid: firebaseUser.uid,
                currentUserXP: timeframeUserXP,
                timezone: settings?.timezone,
              });
              setLbEntries(ranked.slice(0, pageNum * 10));
              setLbHasMore(ranked.length > pageNum * 10);
              const myRank = ranked.find((e) => e.userId === firebaseUser.uid)?.rank ?? null;
              setLbCurrentUserRank(myRank);
              safeUnsub();
              resolve();
            },
            () => {
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                safeUnsub();
                resolve();
              }
            }
          );

          if (shouldUnsubImmediately) {
            unsub();
          }
        });
      } finally {
        setLbLoading(false);
      }
    },
    [
      currentUserId,
      firebaseUser?.uid,
      profile?.currentStreak,
      profile?.weeklyXP,
      profile?.monthlyXP,
      progress.totalXP,
      settings?.timezone,
      user?.name,
    ]
  );

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const [progressionVersion, setProgressionVersion] = useState(0);

  useEffect(() => {
    void retryPendingProgressionEvents(currentUserId);
  }, [currentUserId]);

  useEffect(() => {
    const onProgressionUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ eventType?: string }>).detail;
      setProgressionVersion((v) => v + 1);
      if (detail?.eventType === 'STUDY_STREAK_MILESTONE') return;
      void loadProfile();
    };
    window.addEventListener(PROGRESSION_UPDATED_EVENT, onProgressionUpdated);
    return () => window.removeEventListener(PROGRESSION_UPDATED_EVENT, onProgressionUpdated);
  }, [loadProfile]);

  const [unifiedServerSnap, setUnifiedServerSnap] = useState<UnifiedServerHydrationSnapshot | null>(() =>
    loadUnifiedServerSnapshot(currentUserId)
  );
  const [unifiedProfileError, setUnifiedProfileError] = useState<string | null>(null);
  const [unifiedProfileLoading, setUnifiedProfileLoading] = useState(false);
  const [unifiedProfileVerified, setUnifiedProfileVerified] = useState(false);
  const [unifiedRetrySeq, setUnifiedRetrySeq] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setUnifiedServerSnap(loadUnifiedServerSnapshot(currentUserId));
    setUnifiedProfileVerified(false);
    setUnifiedProfileError(null);
    if (firebaseUser?.uid) {
      setUnifiedProfileLoading(true);
      void api
        .getUnifiedRpgProfile()
        .then((prof) => {
          if (cancelled) return;
          if (!prof) {
            setUnifiedProfileVerified(false);
            setUnifiedProfileError('Unified RPG profile response was empty.');
            return;
          }
          if (prof.ownerUid !== firebaseUser.uid) {
            setUnifiedProfileVerified(false);
            setUnifiedProfileError('Server profile owner UID did not match the signed-in account.');
            return;
          }
          if (typeof prof.overallXp !== 'number' || !Number.isFinite(prof.overallXp) || prof.overallXp < 0) {
            setUnifiedProfileVerified(false);
            setUnifiedProfileError('Server profile returned an invalid overall XP value.');
            return;
          }
          setUnifiedProfileError(null);
          setUnifiedServerSnap(prof);
          saveUnifiedServerSnapshot(firebaseUser.uid, prof);
          setUnifiedProfileVerified(true);
        })
        .catch((err) => {
          if (cancelled) return;
          setUnifiedProfileVerified(false);
          setUnifiedProfileError(
            err instanceof Error ? err.message : 'Could not load the Unified RPG profile.'
          );
        })
        .finally(() => {
          if (!cancelled) setUnifiedProfileLoading(false);
        });
    } else {
      setUnifiedProfileLoading(false);
    }
    const onUnified = () => setUnifiedServerSnap(loadUnifiedServerSnapshot(currentUserId));
    window.addEventListener(UNIFIED_RPG_UPDATED_EVENT, onUnified);
    return () => {
      cancelled = true;
      window.removeEventListener(UNIFIED_RPG_UPDATED_EVENT, onUnified);
    };
  }, [currentUserId, firebaseUser?.uid, refreshKey, unifiedRetrySeq]);

  const hunterAcademicSummary = useMemo(() => {
    const h = loadHunterState(currentUserId, todayStr);
    return {
      hunter: h,
      coins: h.coins ?? 0,
      topicsCount: h.academic?.completedTopicsCount ?? 0,
    };
  }, [currentUserId, todayStr, refreshKey, progressionVersion]);

  const unifiedVm = useMemo(
    () =>
      getUnifiedRpgViewModel({
        uid: currentUserId,
        authoritativeStudyXp: serverComparableXp,
        authoritativeHydrated: !loading && serverComparableXp !== null,
        hunterState: hunterAcademicSummary.hunter,
        serverSnapshot: unifiedServerSnap,
        serverSnapshotVerified: unifiedProfileVerified,
      }),
    [currentUserId, serverComparableXp, loading, hunterAcademicSummary.hunter, unifiedServerSnap, unifiedProfileVerified]
  );

  useEffect(() => {
    if (
      !loading &&
      typeof serverComparableXp === 'number' &&
      Number.isFinite(serverComparableXp) &&
      serverComparableXp >= 0
    ) {
      saveCachedAuthoritativeStudyXp(currentUserId, serverComparableXp, {
        allowLowerServerCorrection: true,
      });
    }
  }, [currentUserId, loading, serverComparableXp]);

  useEffect(() => {
    setLbPage(1);
    void loadLeaderboard(lbCategory, 1, false);
  }, [lbCategory, loadLeaderboard]);

  const dailyMissionState = useMemo(
    () =>
      computeDailyMissions({
        userId: currentUserId,
        tasks: rawTasks,
        focusSessions: rawSessions,
        topics: rawTopics,
        revisions: rawRevisions,
        timezone: tz,
      }),
    [currentUserId, rawTasks, rawSessions, rawTopics, rawRevisions, tz, missionVersion]
  );

  // Retired duplicate legacy XP minting: verified XP comes solely from source activities,
  // and quest coin rewards are claimed in the Unified Quest Center below.
  const handleClaimMission = useCallback(
    (mission: DailyMission) => {
      if (mission.current < mission.target) {
        showToast?.('Complete the verified activity first.', 'info');
        return;
      }
      showToast?.(
        'Verified activity tracked! Claim your Universal Coins in the Unified Quest Center below (0 duplicate XP).',
        'info'
      );
    },
    [showToast]
  );

  const unlockedCount = useMemo(
    () => achievements.filter((a) => getAchievementProgressStats(a).isCompleted).length,
    [achievements]
  );

  const favoriteAchievements = useMemo(() => {
    const favSet = new Set(virusPrefs.favoriteAchievementIds);
    return achievements.filter(
      (a) => favSet.has(a.id) && getAchievementProgressStats(a).isCompleted
    );
  }, [achievements, virusPrefs.favoriteAchievementIds]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const weeklyXpChart = useMemo(() => {
    const days: Array<{
      date: string;
      dayLabel: string;
      xp: number;
      count: number;
      isToday: boolean;
    }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(todayStr, -i);
      const parsed = new Date(`${d}T12:00:00Z`);
      const dayLabel = Number.isNaN(parsed.getTime())
        ? d.slice(5)
        : parsed.toLocaleDateString(undefined, { weekday: 'short' });
      const entry = dailyActivityMap[d] || { xp: 0, count: 0 };
      days.push({
        date: d,
        dayLabel,
        xp: entry.xp,
        count: entry.count,
        isToday: d === todayStr,
      });
    }
    const maxXp = Math.max(50, ...days.map((d) => d.xp));
    return { days, maxXp };
  }, [dailyActivityMap, todayStr]);

  const dailyStudyGoal = useMemo(() => {
    const targetMinutes = Math.max(15, settings?.dailyFocusGoalMinutes || 100);
    const todayMinutes = Math.round(
      rawSessions
        .filter(
          (s) =>
            (s.mode === 'work' || !s.mode) &&
            (s.status === 'completed' || (s as unknown as { completed?: boolean }).completed === true) &&
            formatDateInTimezone(s.endedAt || s.startedAt, tz) === todayStr
        )
        .reduce(
          (acc, s) =>
            acc +
            (typeof s.actualDurationSeconds === 'number' && s.actualDurationSeconds > 0
              ? s.actualDurationSeconds
              : s.durationSeconds || (s.durationMinutes || 0) * 60),
          0
        ) / 60
    );
    const pct = Math.min(100, Math.round((todayMinutes / targetMinutes) * 100));
    return { todayMinutes, targetMinutes, pct };
  }, [rawSessions, settings?.dailyFocusGoalMinutes, tz, todayStr]);

  const personalStats = useMemo(() => {
    const completedWorkSessions = rawSessions.filter(
      (s) =>
        (s.mode === 'work' || !s.mode) &&
        (s.status === 'completed' || (s as unknown as { completed?: boolean }).completed === true)
    );
    const totalFocusMinutes = Math.round(
      completedWorkSessions.reduce(
        (acc, s) =>
          acc +
          (typeof s.actualDurationSeconds === 'number' && s.actualDurationSeconds > 0
            ? s.actualDurationSeconds
            : s.durationSeconds || (s.durationMinutes || 0) * 60),
        0
      ) / 60
    );
    const longestSessionMins = completedWorkSessions.reduce((max, s) => {
      const m = Math.round(
        (typeof s.actualDurationSeconds === 'number' && s.actualDurationSeconds > 0
          ? s.actualDurationSeconds
          : s.durationSeconds || (s.durationMinutes || 0) * 60) / 60
      );
      return m > max ? m : max;
    }, 0);
    const bestDayXp = Object.values(dailyActivityMap).reduce(
      (max, d) => (d.xp > max ? d.xp : max),
      0
    );
    const completedTasksCount = rawTasks.filter(
      (t) => !t.deletedAt && (t.status === 'completed' || (t as unknown as { completed?: boolean }).completed === true)
    ).length;
    const masteredTopicsCount = rawTopics.filter(
      (t) => !t.deletedAt && Boolean(t.theory && t.practice)
    ).length;
    const avgDailyXp7d = Math.round((profile?.weeklyXP ?? 0) / 7);
    return {
      totalFocusHours: (totalFocusMinutes / 60).toFixed(1),
      longestSessionMins,
      bestDayXp,
      completedTasksCount,
      masteredTopicsCount,
      avgDailyXp7d,
    };
  }, [rawSessions, rawTasks, rawTopics, profile?.weeklyXP, dailyActivityMap]);

  const upcomingMilestones = useMemo(() => {
    const lockedAch = achievements
      .map((a) => ({ a, stats: getAchievementProgressStats(a) }))
      .filter(({ stats }) => !stats.isCompleted)
      .sort((x, y) => y.stats.percent - x.stats.percent)[0]?.a;

    const nextLevelMilestone = LEVEL_MILESTONES.find((m) => m.level > progress.level) || null;
    return { lockedAch, nextLevelMilestone };
  }, [achievements, progress.level]);

  const filteredAchievements = useMemo(() => {
    const q = achSearchQuery.trim().toLowerCase();
    const list = achievements.filter((ach) => {
      const { isCompleted } = getAchievementProgressStats(ach);
      if (achStatusFilter === 'unlocked' && !isCompleted) return false;
      if (achStatusFilter === 'locked' && isCompleted) return false;
      if (achCategoryFilter !== 'all' && ach.category !== achCategoryFilter) return false;
      if (achRarityFilter !== 'all' && ach.rarity !== achRarityFilter) return false;
      if (q && !ach.title.toLowerCase().includes(q) && !ach.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const sa = getAchievementProgressStats(a);
      const sb = getAchievementProgressStats(b);
      if (achSortBy === 'unlocked') {
        if (sa.isCompleted !== sb.isCompleted) return sa.isCompleted ? -1 : 1;
        return sb.percent - sa.percent;
      }
      if (achSortBy === 'xp') {
        return b.rewardXP - a.rewardXP;
      }
      if (sa.isCompleted !== sb.isCompleted) return sa.isCompleted ? 1 : -1;
      return sb.percent - sa.percent;
    });
  }, [achievements, achStatusFilter, achCategoryFilter, achRarityFilter, achSearchQuery, achSortBy]);

  const totalAchievementXpEarned = useMemo(
    () =>
      achievements
        .filter((a) => getAchievementProgressStats(a).isCompleted)
        .reduce((sum, a) => sum + a.rewardXP, 0),
    [achievements]
  );

  return (
    <div
      style={getVirusAccentStyle(virusPrefs.accentId)}
      className={`${VIRUS_UI.canvas} relative overflow-hidden rounded-2xl border border-violet-400/15 p-3.5 sm:p-6 space-y-5 shadow-[0_20px_50px_-24px_rgba(0,0,0,0.9)]`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_at_top,rgba(139,92,246,0.12),transparent_68%)]"
      />
      {/* Celebration Banner */}
      <AnimatePresence>
        {celebrationBanner && (
          <motion.div
            initial={isDisabled ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: isDisabled ? 0 : 0.2 }}
            role="status"
            className="rounded-xl p-4 bg-[#182238] border border-[var(--virus-accent-border,rgba(152,120,255,0.45))] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-[#0B1020] border border-[var(--virus-accent-border,rgba(152,120,255,0.35))] flex items-center justify-center shrink-0">
                <TrophyArtIcon
                  variant={celebrationBanner.kind === 'level' ? 'apex_trophy' : 'gold_trophy'}
                  className="w-9 h-9"
                />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#F4F5FA] truncate">
                  {celebrationBanner.title}
                </div>
                <div className="text-xs text-[#929CB1] truncate">{celebrationBanner.subtitle}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCelebrationBanner(null)}
              className="cursor-pointer p-1.5 rounded-lg text-[#929CB1] hover:text-[#F4F5FA] hover:bg-[#121A2B] shrink-0"
              aria-label="Dismiss celebration"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Error State Banner */}
      {loadError && (
        <div className="rounded-xl p-4 bg-amber-500/10 border border-amber-400/30 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadProfile()}
            className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#182238] border border-[#24324F] font-semibold text-[#F4F5FA]"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      )}

      {/* 1. Primary Hero: Unified Character Identity */}
      <UnifiedRpgOverviewPanel
        authoritativeStudyXp={serverComparableXp}
        authoritativeHydrated={!loading && serverComparableXp !== null}
        localMissionBonusXp={localMissionBonusXp}
        hunterState={hunterAcademicSummary.hunter}
        legacyCoins={hunterAcademicSummary.coins}
        serverSnapshotVerified={unifiedProfileVerified}
        serverProfileError={unifiedProfileError}
        serverProfileLoading={unifiedProfileLoading}
        onRetryServerProfile={() => setUnifiedRetrySeq((n) => n + 1)}
        onOpenPassport={() => setCurrentTab('achievement_passport')}
      />

      {/* Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Virus Study RPG sections"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar bg-[#0B1021]/95 p-1 rounded-xl border border-[#1E2942] max-w-full"
        >
          {(
            [
              { id: 'overview', label: 'Overview', icon: Sparkles },
              { id: 'gaming_zone', label: 'Gaming Zone', icon: Gamepad2 },
              {
                id: 'achievements',
                label: `Achievements (${unlockedCount}/${achievements.length})`,
                icon: Award,
              },
              { id: 'titles', label: 'Reward Titles (10K)', icon: Sparkles },
              { id: 'trophy_room', label: 'Trophy Room', icon: Medal },
              { id: 'rank_evolution', label: 'Ranks', icon: Shield },
              { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
              { id: 'history', label: 'XP History', icon: History },
              { id: 'streaks', label: 'Streaks', icon: Flame },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setSubTab(t.id)}
                className={`cursor-pointer px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--virus-accent,#9878FF)] text-[#060913]'
                    : 'text-[#929CB1] hover:text-[#F4F5FA] hover:bg-[#131B33]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCurrentTab('hunter_system')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs ${VIRUS_UI.subtleButton}`}
            title="Open Unified Hunter World View"
          >
            <span>
              Academic Branch ·{' '}
              {unifiedVm.sourceAuthority === 'server_unified_rpg'
                ? unifiedVm.academic.topicsMastered
                : hunterAcademicSummary.topicsCount}{' '}
              topics
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCurrentTab('leaderboard')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs ${VIRUS_UI.subtleButton}`}
          >
            <span>Open 3D Study Room</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 2. Study RPG & Quick Actions Strip */}
      {loading && !profile ? (
        <div className="h-32 rounded-2xl border border-[#1E2942] bg-[#0B1021] animate-pulse" />
      ) : (
        <GamificationHUD
          progress={progress}
          streak={profile?.currentStreak ?? 0}
          dailyXP={profile?.dailyXP ?? 0}
          leaderboardRank={lbCurrentUserRank}
          playerName={firebaseUser?.displayName || user?.name}
          playerAvatarUrl={firebaseUser?.photoURL || user?.avatarUrl}
          customTitle={virusPrefs.customTitle}
          favoriteAchievements={favoriteAchievements}
          unreadNotifications={unreadNotifications}
          onOpenAchievements={() => setSubTab('achievements')}
          onOpenLeaderboard={() => setSubTab('leaderboard')}
          onOpenNotifications={() => setNotifOpen(true)}
          onOpenPersonalize={() => setPersonalizeOpen(true)}
          onSelectAchievement={setSelectedAchievement}
        />
      )}

      {/* Section Stage */}
      <AnimatePresence mode="wait">
        <motion.div
          key={subTab}
          initial={isDisabled ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
          transition={{ duration: isDisabled ? 0 : 0.16 }}
        >
          {/* OVERVIEW */}
          {subTab === 'overview' && (
            <div className="space-y-4">
              {/* Daily Missions Strip (if enabled in Personalization) */}
              {virusPrefs.dashboardHighlights.showDailyMissions && (
                <DailyMissionsPanel
                  missions={dailyMissionState.missions}
                  resetIn={dailyMissionState.resetIn}
                  claimedTodayXP={dailyMissionState.claimedTodayXP}
                  onClaim={handleClaimMission}
                  onOpenQuestCenter={() => {
                    document
                      .getElementById('unified-quest-center')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                />
              )}

              {/* Row 1: XP Breakdown + Weekly XP Analytics + Daily Study & Upcoming Milestones */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                {/* XP Breakdown */}
                <div
                  className={`${
                    virusPrefs.dashboardHighlights.showWeeklyChart ? 'xl:col-span-4' : 'xl:col-span-6'
                  } ${VIRUS_UI.card} p-4 sm:p-5 flex flex-col justify-between gap-4 min-w-0`}
                >
                  <div className="space-y-3">
                    <h2 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[var(--virus-accent-soft,#B8A0FF)]" />
                      XP Breakdown
                    </h2>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className={`${VIRUS_UI.elevated} p-3`}>
                        <div className="text-[#929CB1]">Today</div>
                        <div className="mt-0.5 text-lg font-bold font-mono text-emerald-400 tabular-nums">
                          +{profile?.dailyXP ?? 0}
                        </div>
                      </div>
                      <div className={`${VIRUS_UI.elevated} p-3`}>
                        <div className="text-[#929CB1]">7 Days</div>
                        <div className="mt-0.5 text-lg font-bold font-mono text-[#F4F5FA] tabular-nums">
                          {(profile?.weeklyXP ?? 0).toLocaleString()}
                        </div>
                      </div>
                      <div className={`${VIRUS_UI.elevated} p-3`}>
                        <div className="text-[#929CB1]">30 Days</div>
                        <div className="mt-0.5 text-lg font-bold font-mono text-[#F4F5FA] tabular-nums">
                          {(profile?.monthlyXP ?? 0).toLocaleString()}
                        </div>
                      </div>
                      <div className={`${VIRUS_UI.elevated} p-3 border-[var(--virus-accent-border,rgba(152,120,255,0.3))]`}>
                        <div className="text-[#929CB1]">Lifetime</div>
                        <div className="mt-0.5 text-lg font-bold font-mono text-[var(--virus-accent-soft,#B8A0FF)] tabular-nums">
                          {progress.totalXP.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#1E2942] grid grid-cols-2 gap-1.5 text-[11px] text-[#929CB1]">
                    <span>Task: +{XP_REWARDS.task_completion} XP</span>
                    <span>Focus: +{XP_REWARDS.focus_session} XP</span>
                    <span>Topic: +{XP_REWARDS.topic_completion} XP</span>
                    <span>Goal: +{XP_REWARDS.daily_goal} XP</span>
                  </div>
                </div>

                {/* Interactive Weekly XP Analytics Chart */}
                {virusPrefs.dashboardHighlights.showWeeklyChart && (
                  <div className={`xl:col-span-5 ${VIRUS_UI.card} p-4 sm:p-5 flex flex-col justify-between gap-4 min-w-0`}>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
                          <BarChart3 className="w-4 h-4 text-[var(--virus-accent-soft,#B8A0FF)]" />
                          Weekly XP Analytics
                        </h2>
                        <p className="text-[11px] text-[#929CB1]">
                          {hoveredChartDay
                            ? `${hoveredChartDay.dayLabel} (${hoveredChartDay.date}): +${hoveredChartDay.xp} XP · ${hoveredChartDay.count} activities`
                            : 'Hover or tap any bar to inspect daily XP'}
                        </p>
                      </div>
                      <span className="text-xs font-mono font-semibold text-[var(--virus-accent-soft,#B8A0FF)] tabular-nums">
                        {(profile?.weeklyXP ?? 0).toLocaleString()} XP
                      </span>
                    </div>

                    <div className="flex items-end justify-between gap-2 h-36 pt-4 px-1 border-b border-[#1E2942]">
                      {weeklyXpChart.days.map((d) => {
                        const heightPct = Math.max(8, Math.round((d.xp / weeklyXpChart.maxXp) * 100));
                        const isHovered = hoveredChartDay?.date === d.date;
                        return (
                          <button
                            key={d.date}
                            type="button"
                            onMouseEnter={() => setHoveredChartDay(d)}
                            onFocus={() => setHoveredChartDay(d)}
                            onMouseLeave={() => setHoveredChartDay(null)}
                            onBlur={() => setHoveredChartDay(null)}
                            onClick={() => setHoveredChartDay(d)}
                            className="cursor-pointer flex-1 flex flex-col items-center gap-1.5 group focus:outline-none"
                            aria-label={`${d.date}: ${d.xp} XP`}
                          >
                            <span
                              className={`text-[10px] font-mono tabular-nums transition-colors ${
                                isHovered || d.isToday
                                  ? 'text-[var(--virus-accent-soft,#B8A0FF)]'
                                  : 'text-[#929CB1]'
                              }`}
                            >
                              {d.xp}
                            </span>
                            <div className="w-full max-w-[34px] h-24 flex items-end">
                              <div
                                className="w-full rounded-t-md transition-all duration-300"
                                style={{
                                  height: `${heightPct}%`,
                                  backgroundColor: d.isToday
                                    ? 'var(--virus-accent, #9878FF)'
                                    : isHovered
                                      ? 'var(--virus-accent-soft, #B8A0FF)'
                                      : d.xp > 0
                                        ? 'var(--virus-accent-border, rgba(152,120,255,0.45))'
                                        : '#182238',
                                }}
                              />
                            </div>
                            <span
                              className={`text-[10px] font-semibold ${
                                d.isToday ? 'text-[#F4F5FA]' : 'text-[#929CB1]'
                              }`}
                            >
                              {d.dayLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Daily Study Progress + Upcoming Milestones */}
                <div
                  className={`${
                    virusPrefs.dashboardHighlights.showWeeklyChart ? 'xl:col-span-3' : 'xl:col-span-6'
                  } flex flex-col gap-4 min-w-0`}
                >
                  <div className={`${VIRUS_UI.card} p-4 space-y-3 flex-1`}>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-1.5">
                        <Target className="w-4 h-4 text-emerald-400" />
                        Daily Study Goal
                      </h2>
                      <span className="text-xs font-mono font-bold text-emerald-400 tabular-nums">
                        {dailyStudyGoal.pct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#182238] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                        style={{ width: `${dailyStudyGoal.pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#929CB1]">
                      <span className="font-mono tabular-nums">
                        {dailyStudyGoal.todayMinutes} / {dailyStudyGoal.targetMinutes} min
                      </span>
                      <button
                        type="button"
                        onClick={() => setCurrentTab('focus')}
                        className="cursor-pointer text-[var(--virus-accent-soft,#B8A0FF)] hover:text-[#F4F5FA] font-semibold"
                      >
                        Start Focus →
                      </button>
                    </div>
                  </div>

                  {/* Upcoming Milestones */}
                  <div className={`${VIRUS_UI.card} p-4 space-y-2.5`}>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#929CB1]">
                        Upcoming Milestones
                      </span>
                      <button
                        type="button"
                        onClick={() => setSubTab('rank_evolution')}
                        className="cursor-pointer text-[11px] text-[var(--virus-accent-soft,#B8A0FF)] hover:text-[#F4F5FA]"
                      >
                        Ranks →
                      </button>
                    </div>

                    {upcomingMilestones.nextLevelMilestone && (
                      <div className={`${VIRUS_UI.elevated} px-3 py-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs`}>
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Gift className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="truncate text-[#F4F5FA]">
                            Lv.{upcomingMilestones.nextLevelMilestone.level}{' '}
                            {upcomingMilestones.nextLevelMilestone.title}
                          </span>
                        </div>
                        <span className="text-[10px] text-[var(--virus-accent-soft,#B8A0FF)] font-medium text-right shrink-0 max-w-full truncate">
                          {upcomingMilestones.nextLevelMilestone.reward}
                        </span>
                      </div>
                    )}

                    {upcomingMilestones.lockedAch && (
                      <button
                        type="button"
                        onClick={() => setSelectedAchievement(upcomingMilestones.lockedAch!)}
                        className={`cursor-pointer w-full text-left ${VIRUS_UI.elevated} hover:border-[var(--virus-accent-border,rgba(152,120,255,0.45))] px-3 py-2 space-y-1.5 transition-colors`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F4F5FA] truncate min-w-0">
                            {upcomingMilestones.lockedAch.title}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--virus-accent-soft,#B8A0FF)] tabular-nums shrink-0 whitespace-nowrap">
                            +{upcomingMilestones.lockedAch.rewardXP} XP
                          </span>
                        </div>
                        {(() => {
                          const st = getAchievementProgressStats(upcomingMilestones.lockedAch!);
                          return (
                            <div className="h-1.5 rounded-full bg-[#121A2B] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[var(--virus-accent,#9878FF)]"
                                style={{ width: `${st.percent}%` }}
                              />
                            </div>
                          );
                        })()}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 2: Personal Records & Performance Statistics */}
              {virusPrefs.dashboardHighlights.showPersonalRecords && (
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
                  <div className={`${VIRUS_UI.card} p-3.5 flex items-center justify-between gap-2`}>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#929CB1] truncate">Focus Time</div>
                      <div className="mt-1 text-lg font-bold font-mono text-[#F4F5FA] tabular-nums">
                        {personalStats.totalFocusHours}h
                      </div>
                    </div>
                    <Clock className="w-4 h-4 text-[var(--virus-accent-soft,#B8A0FF)] shrink-0" />
                  </div>

                  <div className={`${VIRUS_UI.card} p-3.5 flex items-center justify-between gap-2`}>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#929CB1] truncate">Best Session</div>
                      <div className="mt-1 text-lg font-bold font-mono text-[#F4F5FA] tabular-nums">
                        {personalStats.longestSessionMins}m
                      </div>
                    </div>
                    <Crown className="w-4 h-4 text-amber-400 shrink-0" />
                  </div>

                  <div className={`${VIRUS_UI.card} p-3.5 flex items-center justify-between gap-2`}>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#929CB1] truncate">Best Day XP</div>
                      <div className="mt-1 text-lg font-bold font-mono text-emerald-400 tabular-nums">
                        +{personalStats.bestDayXp}
                      </div>
                    </div>
                    <Trophy className="w-4 h-4 text-emerald-400 shrink-0" />
                  </div>

                  <div className={`${VIRUS_UI.card} p-3.5 flex items-center justify-between gap-2`}>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#929CB1] truncate">Tasks Done</div>
                      <div className="mt-1 text-lg font-bold font-mono text-emerald-400 tabular-nums">
                        {personalStats.completedTasksCount}
                      </div>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  </div>

                  <div className={`${VIRUS_UI.card} p-3.5 flex items-center justify-between gap-2`}>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#929CB1] truncate">Topics</div>
                      <div className="mt-1 text-lg font-bold font-mono text-[#F4F5FA] tabular-nums">
                        {personalStats.masteredTopicsCount}
                      </div>
                    </div>
                    <BookOpen className="w-4 h-4 text-[var(--virus-accent,#9878FF)] shrink-0" />
                  </div>

                  <div className={`${VIRUS_UI.card} p-3.5 flex items-center justify-between gap-2`}>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#929CB1] truncate">7d Avg XP</div>
                      <div className="mt-1 text-lg font-bold font-mono text-amber-400 tabular-nums">
                        +{personalStats.avgDailyXp7d}
                      </div>
                    </div>
                    <Flame className="w-4 h-4 text-amber-400 shrink-0" />
                  </div>
                </div>
              )}

              {/* Row 3: Featured Achievements + Recent Activities */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                <div
                  className={`${
                    virusPrefs.dashboardHighlights.showRecentActivities ? 'xl:col-span-7' : 'xl:col-span-12'
                  } ${VIRUS_UI.card} p-4 sm:p-5 space-y-3 min-w-0`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
                      <Award className="w-4 h-4 text-[var(--virus-accent-soft,#B8A0FF)]" />
                      Featured Achievements
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSubTab('achievements')}
                      className="cursor-pointer text-xs font-semibold text-[var(--virus-accent-soft,#B8A0FF)] hover:text-[#F4F5FA]"
                    >
                      View All ({achievements.length}) →
                    </button>
                  </div>
                  {loading && achievements.length === 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {[1, 2, 3, 4].map((i) => (
                        <div key={i} className="h-28 rounded-xl bg-[#182238] animate-pulse" />
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(favoriteAchievements.length > 0
                        ? [
                            ...favoriteAchievements,
                            ...achievements.filter(
                              (a) => !virusPrefs.favoriteAchievementIds.includes(a.id)
                            ),
                          ]
                        : achievements
                      )
                        .slice(0, 4)
                        .map((ach) => (
                          <AchievementCard
                            key={ach.id}
                            achievement={ach}
                            onSelect={setSelectedAchievement}
                            isFavorite={virusPrefs.favoriteAchievementIds.includes(ach.id)}
                            onToggleFavorite={handleToggleFavorite}
                          />
                        ))}
                    </div>
                  )}
                </div>

                {virusPrefs.dashboardHighlights.showRecentActivities && (
                  <div className={`xl:col-span-5 ${VIRUS_UI.card} p-4 sm:p-5 space-y-3 min-w-0`}>
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
                        <History className="w-4 h-4 text-emerald-400" />
                        Recent Activities
                      </h3>
                      <button
                        type="button"
                        onClick={() => setSubTab('history')}
                        className="cursor-pointer text-xs font-semibold text-[var(--virus-accent-soft,#B8A0FF)] hover:text-[#F4F5FA]"
                      >
                        Full Timeline →
                      </button>
                    </div>

                    {transactions.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[#929CB1]">
                        Complete a task or verified focus session to see live XP entries here.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {transactions.slice(0, 6).map((tx) => (
                          <div
                            key={tx.id}
                            className={`${VIRUS_UI.elevated} px-3 py-2.5 flex items-center justify-between gap-2 text-xs`}
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-[#F4F5FA] truncate">
                                {tx.description}
                              </div>
                              <div className="text-[10px] text-[#929CB1]">
                                {new Date(tx.createdAt).toLocaleDateString(undefined, {
                                  month: 'short',
                                  day: 'numeric',
                                })}
                              </div>
                            </div>
                            <span className="font-mono font-semibold text-emerald-400 shrink-0 tabular-nums">
                              +{tx.amount} XP
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* GAMING ZONE */}
          {subTab === 'gaming_zone' && (
            <GamingZoneView
              userId={currentUserId}
              tasks={rawTasks}
              focusSessions={rawSessions}
              topics={rawTopics}
              dailyTargetPct={dailyStudyGoal.pct}
              onNotify={(msg, type) => showToast?.(msg, type || 'info')}
            />
          )}

          {/* ACHIEVEMENTS */}
          {subTab === 'achievements' && (
            <div className="space-y-4">
              <div className={`${VIRUS_UI.card} p-4 space-y-3`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-[#F4F5FA]">
                      {unlockedCount} / {achievements.length} Unlocked (
                      {achievements.length > 0
                        ? Math.round((unlockedCount / achievements.length) * 100)
                        : 0}
                      %)
                    </span>
                    <span className="text-[#929CB1]">·</span>
                    <span className="font-mono text-[var(--virus-accent-soft,#B8A0FF)] font-semibold tabular-nums">
                      +{totalAchievementXpEarned.toLocaleString()} Achievement XP
                    </span>
                    <span className="text-[#929CB1]">·</span>
                    <span className="text-[#929CB1]">
                      Showing {Math.min(achVisibleCount, filteredAchievements.length)} of{' '}
                      {filteredAchievements.length}
                    </span>
                  </div>

                  <input
                    type="text"
                    value={achSearchQuery}
                    onChange={(e) => {
                      setAchSearchQuery(e.target.value);
                      setAchVisibleCount(24);
                    }}
                    placeholder="Search 110 achievements..."
                    aria-label="Search achievements"
                    className="w-full sm:w-56 px-3 py-1.5 text-xs rounded-xl bg-[#182238] border border-[#24324F] text-[#F4F5FA] placeholder:text-[#929CB1]/60 focus:outline-none focus:border-[var(--virus-accent,#9878FF)]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="flex rounded-lg bg-[#182238] p-0.5 border border-[#24324F]">
                    {(['all', 'unlocked', 'locked'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          setAchStatusFilter(st);
                          setAchVisibleCount(24);
                        }}
                        className={`cursor-pointer px-2.5 py-1 rounded-md font-semibold capitalize transition-colors ${
                          achStatusFilter === st
                            ? 'bg-[var(--virus-accent,#9878FF)] text-[#0B1020]'
                            : 'text-[#929CB1] hover:text-[#F4F5FA]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>

                  <select
                    value={achCategoryFilter}
                    onChange={(e) => {
                      setAchCategoryFilter(e.target.value as 'all' | AchievementCategory);
                      setAchVisibleCount(24);
                    }}
                    aria-label="Filter achievements by category"
                    className="px-2.5 py-1.5 rounded-lg bg-[#182238] border border-[#24324F] text-[#F4F5FA] focus:outline-none focus:border-[var(--virus-accent,#9878FF)]"
                  >
                    <option value="all">All Categories (7)</option>
                    <option value="tasks">Tasks</option>
                    <option value="focus">Focus &amp; Deep Work</option>
                    <option value="streaks">Streaks &amp; Active Days</option>
                    <option value="academics">Academics &amp; Revisions</option>
                    <option value="habits">Habits</option>
                    <option value="finance">Finance Discipline</option>
                    <option value="milestones">XP Milestones</option>
                  </select>

                  <select
                    value={achRarityFilter}
                    onChange={(e) => {
                      setAchRarityFilter(e.target.value as 'all' | AchievementRarity);
                      setAchVisibleCount(24);
                    }}
                    aria-label="Filter achievements by rarity"
                    className="px-2.5 py-1.5 rounded-lg bg-[#182238] border border-[#24324F] text-[#F4F5FA] focus:outline-none focus:border-[var(--virus-accent,#9878FF)]"
                  >
                    <option value="all">All Rarities</option>
                    <option value="common">Common</option>
                    <option value="rare">Rare</option>
                    <option value="epic">Epic</option>
                    <option value="legendary">Legendary</option>
                  </select>

                  <select
                    value={achSortBy}
                    onChange={(e) => setAchSortBy(e.target.value as 'closest' | 'unlocked' | 'xp')}
                    aria-label="Sort achievements"
                    className="px-2.5 py-1.5 rounded-lg bg-[#182238] border border-[#24324F] text-[#F4F5FA] focus:outline-none focus:border-[var(--virus-accent,#9878FF)]"
                  >
                    <option value="closest">Sort: Closest to Unlock</option>
                    <option value="unlocked">Sort: Unlocked First</option>
                    <option value="xp">Sort: Highest XP Reward</option>
                  </select>
                </div>
              </div>

              {filteredAchievements.length === 0 ? (
                <div className={`${VIRUS_UI.card} p-10 text-center space-y-2`}>
                  <Award className="w-7 h-7 text-[#929CB1] mx-auto" />
                  <p className="text-sm font-semibold text-[#F4F5FA]">
                    No achievements match these filters
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setAchStatusFilter('all');
                      setAchCategoryFilter('all');
                      setAchRarityFilter('all');
                      setAchSearchQuery('');
                      setAchVisibleCount(24);
                    }}
                    className="cursor-pointer text-xs font-semibold text-[var(--virus-accent-soft,#B8A0FF)] hover:text-[#F4F5FA]"
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {filteredAchievements.slice(0, achVisibleCount).map((ach) => (
                      <AchievementCard
                        key={ach.id}
                        achievement={ach}
                        onSelect={setSelectedAchievement}
                        isFavorite={virusPrefs.favoriteAchievementIds.includes(ach.id)}
                        onToggleFavorite={handleToggleFavorite}
                      />
                    ))}
                  </div>
                  {filteredAchievements.length > achVisibleCount && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={() => setAchVisibleCount((c) => c + 24)}
                        className={`px-4 py-2 rounded-xl text-xs ${VIRUS_UI.subtleButton}`}
                      >
                        Load More ({filteredAchievements.length - achVisibleCount} remaining)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* REWARD TITLES (10,000 STATIC CATALOG) */}
          {subTab === 'titles' && (
            <TitleCollectionView
              uid={currentUserId}
              metrics={{
                completed_sessions: rawSessions.filter((s) => s.status === 'completed' || s.completed).length,
                total_focus_minutes: Math.round(
                  rawSessions
                    .filter((s) => s.status === 'completed' || s.completed)
                    .reduce((sum, s) => sum + (s.durationMinutes || 0), 0)
                ),
                long_focus_sessions: rawSessions.filter(
                  (s) => (s.status === 'completed' || s.completed) && (s.durationMinutes || 0) >= 45
                ).length,
                study_sessions: rawSessions.filter(
                  (s) => (s.status === 'completed' || s.completed) && Boolean(s.subjectCode || s.topicId)
                ).length,
                completed_topics: rawTopics.filter(
                  (t) => !t.deletedAt && Boolean(t.theory && t.practice)
                ).length,
                completed_tasks: rawTasks.filter(
                  (t) => !t.deletedAt && (t.status === 'completed' || (t as unknown as { completed?: boolean }).completed === true)
                ).length,
                habit_checkins: habits.reduce(
                  (sum, h) => sum + (Array.isArray(h.completedDates) ? h.completedDates.length : 0),
                  0
                ),
                active_days: Object.keys(dailyActivityMap).length,
                active_weeks: Math.floor(Object.keys(dailyActivityMap).length / 7),
                streak_days: profile?.longestStreak ?? 0,
              }}
              onNotify={(msg, tone) => showToast?.(msg, tone || 'info')}
            />
          )}

          {/* TROPHY ROOM */}
          {subTab === 'trophy_room' && (
            <TrophyRoomSection
              achievements={achievements}
              favoriteIds={virusPrefs.favoriteAchievementIds}
              onToggleFavorite={handleToggleFavorite}
              onSelectAchievement={setSelectedAchievement}
              onOpenAchievements={() => setSubTab('achievements')}
            />
          )}

          {/* RANK EVOLUTION */}
          {subTab === 'rank_evolution' && (
            <RankEvolutionSection
              currentLevel={unifiedVm.overallLevel}
              totalXP={unifiedVm.overallXp}
              unifiedRankLabel={unifiedVm.rankLabel}
              unifiedStageOrder={unifiedVm.rankStageOrder}
              activeCustomTitle={virusPrefs.customTitle}
              onSelectTitle={(title) => {
                updateVirusPrefs({ ...virusPrefs, customTitle: title });
                showToast?.(
                  title ? `Equipped rank title: ${title}` : 'Using automatic highest rank title',
                  'success'
                );
              }}
            />
          )}

          {/* LEADERBOARD */}
          {subTab === 'leaderboard' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {CATEGORY_OPTIONS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setLbCategory(cat.id)}
                    className={`cursor-pointer px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                      lbCategory === cat.id
                        ? 'bg-[var(--virus-accent,#9878FF)] text-[#0B1020] border-[var(--virus-accent,#9878FF)]'
                        : 'bg-[#121A2B] text-[#929CB1] border-[#1E2942] hover:text-[#F4F5FA]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <Leaderboard
                entries={lbEntries}
                currentUserId={currentUserId}
                loading={lbLoading}
                hasMore={lbHasMore}
                currentUserRank={lbCurrentUserRank}
                onLoadMore={() => {
                  const nextPage = lbPage + 1;
                  setLbPage(nextPage);
                  void loadLeaderboard(lbCategory, nextPage, true);
                }}
              />
            </div>
          )}

          {/* XP HISTORY */}
          {subTab === 'history' && (
            <XPHistorySection transactions={transactions} timezone={tz} />
          )}

          {/* STUDY STREAKS */}
          {subTab === 'streaks' && (
            <StudyStreaksSection
              currentStreak={profile?.currentStreak ?? 0}
              longestStreak={profile?.longestStreak ?? 0}
              currentLevel={progress.level}
              dailyActivityMap={dailyActivityMap}
              timezone={tz}
            />
          )}
        </motion.div>
      </AnimatePresence>

      {/* Modals */}
      <AchievementDetailModal
        achievement={selectedAchievement}
        onClose={() => setSelectedAchievement(null)}
        isFavorite={
          selectedAchievement
            ? virusPrefs.favoriteAchievementIds.includes(selectedAchievement.id)
            : false
        }
        onToggleFavorite={handleToggleFavorite}
        onNavigateTab={(targetTab) => setCurrentTab(targetTab)}
      />

      <NotificationCenterModal
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        notifications={notifications}
        onMarkRead={(id) => {
          const next = notifications.map((n) => (n.id === id ? { ...n, read: true } : n));
          setNotifications(next);
          saveVirusNotifications(currentUserId, next);
        }}
        onMarkAllRead={() => {
          const next = notifications.map((n) => ({ ...n, read: true }));
          setNotifications(next);
          saveVirusNotifications(currentUserId, next);
        }}
        onClearAll={() => {
          setNotifications([]);
          saveVirusNotifications(currentUserId, []);
        }}
      />

      <SystemQuestsSection
        canonicalXp={progress.totalXP}
        canonicalHydrated={!loading}
      />

      <PersonalizationModal
        open={personalizeOpen}
        onClose={() => setPersonalizeOpen(false)}
        prefs={virusPrefs}
        currentLevel={progress.level}
        achievements={achievements}
        onChangePrefs={updateVirusPrefs}
      />
    </div>
  );
};

export default GamificationHubView;
