# FocusFlow — Social Gamification & Community Engagement Audit

**Audit Scope:** `server/socialService.ts:909-978`, `src/lib/leaderboardService.ts`, `src/components/study/StudyLeaderboardView.tsx`. Zero code modified.

- **Verified Fair Calculation (`PASS`):**
  - `getSquadWeeklyChallenges` (`server/socialService.ts:909-978`) computes `Focus Together` (20h, only `completed && mode === 'work'`), `Task Masters` (100 tasks, `!deletedAt && status === 'completed'`), and `Topic Hunters` (30 topics, `theory && practice`) across squad members.
  - Global Leaderboard (`leaderboardService.ts:946`) queries only `isPublic == true` profiles (`limit(50)`).
- **Gap (`SADV-01`, P1):** `getSquadWeeklyChallenges` returns `rewardXP` (`150`, `200`, `250`), **but there is no claim/award endpoint connecting completed squad challenges to `unifiedRpgServerService`**, so challenge XP is display-only until wired with weekly idempotency keys.
- **No Duplicate XP System:** Squads should reuse `unifiedRpgServerService` rather than introducing a separate squad XP curve.
