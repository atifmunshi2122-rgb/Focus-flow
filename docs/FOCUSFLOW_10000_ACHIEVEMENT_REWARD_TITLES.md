# FocusFlow — 10,000 Achievement Reward Titles

**Reviewable CSV:** [FocusFlow_10000_Achievement_Reward_Titles.csv](./FocusFlow_10000_Achievement_Reward_Titles.csv)  
**Runtime Static Asset:** `public/data/reward-titles-10000.json` (3.4 MB, lazy-loaded on demand; **0 KB** added to main JS bundle, **0** Firestore documents)

## 1. Architecture Summary

- **Engine:** `src/features/gamification/rewardTitlesEngine.ts`
- **UI Components:**
  - `src/components/gamification/titles/TitleCollectionView.tsx` (48-item paginated grid, indexed search, category/rarity/ownership filters, sorting, preview modal, equip/unequip controls)
  - `src/components/gamification/titles/RewardTitleRevealModal.tsx` (rarity-styled unlock reveal modal, reduced-motion aware)
- **Integration:** Added as the `Reward Titles (10K)` sub-tab inside `src/components/gamification/GamificationHubView.tsx` without modifying any existing tab, theme, or any of the 110 existing `ACHIEVEMENT_CATALOG` definitions.
- **Persistence:** Only earned title records and the single active equipped title ID persist in UID-scoped `localStorage` (`ff_reward_titles_v1_<uid>`).

## 2. Category Distribution (16 × 625 = 10,000)

1. Focus Mastery — 625
2. Study Excellence — 625
3. Academic Champion — 625
4. Task Completion — 625
5. Habit Discipline — 625
6. Consistency & Streaks — 625
7. Time Management — 625
8. Productivity Mastery — 625
9. Hunter Progression — 625
10. Combat & RPG Progression — 625
11. Exploration & Discovery — 625
12. Personal Growth — 625
13. Finance Discipline — 625
14. Long-Term Dedication — 625
15. Legendary Accomplishments — 625
16. Special Hidden Achievements — 625

## 3. Rarity Distribution

| Rarity | Count |
|---|---:|
| Common | 2,000 |
| Uncommon | 1,600 |
| Rare | 1,600 |
| Epic | 1,600 |
| Legendary | 1,600 |
| Mythic | 1,125 |
| Transcendent | 400 |
| Secret | 75 |
| **Total** | **10,000** |

## 4. Verified Event Sources vs Pending Sources

- **Activatable NOW (2,625 titles):** Bound strictly to existing verified FocusFlow metrics:
  - `completed_sessions` (125), `total_focus_minutes` (125), `long_focus_sessions` (125)
  - `study_sessions` (125), `completed_topics` (125)
  - `completed_tasks` (375), `habit_checkins` (125)
  - `active_days` (250), `active_weeks` (125), `streak_days` (375)
  - `completed_goals` (375), `hunter_pomodoros` (125), `completed_quests` (125), `paid_bills` (125)
- **Pending Event Source (7,375 titles):** Marked `activatable: false` (`act: 0`) so they can **never** unlock from fake or unverified data.

## 5. Honest Naming Quality Audit

The uploaded spreadsheet (`FocusFlow_10000_Achievement_Reward_Titles.csv`) contains:
- **10,000** globally unique `Title ID`s (`FF-TITLE-01-01-01` .. `FF-TITLE-16-25-25`)
- **10,000** globally unique `Reward Title` names
- **0** placeholder names (`Achievement 001`, `Reward 500`, etc.)
- **Known limitation:** All 10,000 titles in the uploaded CSV follow the `"The <Adjective> <Noun> of <Domain>"` template (`10,000/10,000` start with `"The "`). The exact user-supplied titles were preserved verbatim to keep 1:1 parity with the spreadsheet; they can be refined editorially in a future catalog version without changing `titleId`s.

## 6. Equip System & Privacy

- Locked titles **cannot** be equipped (enforced in `equipRewardTitle()`).
- Secret titles hide their name and unlock description while locked and cannot be leaked via search.
- `getEquippedRewardTitleForPassport()` returns only the earned equipped title, rarity, and linked achievement description.
- **Firebase Spark impact:** `0` Firestore documents, `0` reads, `0` writes, `0` listeners.
