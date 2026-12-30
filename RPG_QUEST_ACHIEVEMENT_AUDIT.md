# FocusFlow — RPG Quest & Achievement Audit

**Audit Scope:** `hunterSystemEngine.ts`, `rewardTitlesEngine.ts`, `public/data/reward-titles-10000.json`, `unifiedRpgPhase7_8` tests. Zero code modified.

- **Quests:** Daily/weekly Unified Quests respect IST midnight (`18:29 UTC` vs `18:31 UTC` verified in `unified_rpg_phase7_8_quests_migration.test.ts`). Legacy `syncAndClaimDailyQuests` (`hunterSystemEngine.ts:1082`) verifies `pomodorosDone >= 4`, `verifiedTodayExpenseCount >= 1`, `verifiedTodayCompletedTaskCount >= 1` once per local day.
- **10,000-Title Catalog (`public/data/reward-titles-10000.json`):** `10,000` total (`2,625` activatable `act: 1`, `7,375` pending `act: 0`, `625` secret `sec: 1`). Pending-source titles are strictly blocked from unlocking (`rewardTitlesEngine.ts:297`).
- **Issue (`RPG2-02`, P2):** Users browsing all 10,000 titles cannot immediately filter "Unlockable Now (`2,625`)" vs "Upcoming Sources (`7,375`)".
  - **Acceptance Criteria:** `TitleCollectionView.tsx` clearly separates unlockable vs pending titles.
