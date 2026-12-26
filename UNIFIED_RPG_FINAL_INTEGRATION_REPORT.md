# UNIFIED_RPG_FINAL_INTEGRATION_REPORT.md

## 1. Base Commit & Scope
- **Branch:** `main`
- **Pushed Baseline Commit:** `18dad15` (`v2.0.0`, CI green — 1,419/1,419 tests passing)
- **Current Pass (Phases 1–4):** P0 Security Hardening (Habit Date Verification & Streak Milestone Allowlist) + P1 Timezone-Aware Quests & Server Timestamps + Phase 2 Single XP Policy Parity + Phase 3 One Currency (Exact Legacy Cap, Reviewed Import UI, Relic Exchange on Universal Wallet) + Phase 4 Unified RPG Extended State Server Sync (Skill Tree, Boss, Dungeon, Legion, Relics). Local uncommitted changes; no commit, push, or deploy performed.

## 2. Phase 1 — P0 Security, Timezone & Server Timestamps
1. **P0 Habit Date Verification (`server/unifiedRpgServerService.ts`, `server/routes/gamification.routes.ts`):**
   - `HABIT_COMPLETED` now verifies exact `YYYY-MM-DD` membership in persisted `habit.completedDates` (never mints a canonical key from an unverified client date).
   - Forged or missing dates are rejected with `403 unverified_habit_date`; valid dates apply once and deduplicate on replay.
2. **P0 Streak Milestone Allowlist (`server/unifiedRpgServerService.ts`):**
   - `STREAK_MILESTONE_REACHED` strictly validates `sourceRecordId` against canonical `STREAK_REWARDS` keys (`3`, `7`, `30`).
   - Arbitrary integers (e.g., `1`, `5`, `15`) are rejected with `403 invalid_streak_milestone`.
3. **P1 Timezone-Aware Quests & Server Timestamps (`unifiedSystemsEngine.ts`, `server/unifiedRpgServerService.ts`, `server/routes/gamification.routes.ts`):**
   - Daily (`YYYY-MM-DD`) and Weekly (`YYYY-Www`) quest period keys now compute in the user's configured timezone (`db.userSettings`, default `Asia/Kolkata`) instead of UTC-only.
   - `POST /gamification/unified-event` ignores client-supplied `occurredAt` and derives timestamps strictly from persisted DB records / server clock.

## 3. Phase 2 — One Progression Authority (Single XP Policy)
- `resolveUnifiedActivityPolicy` in `src/features/gamification/unified/unifiedRpgEngine.ts` now imports canonical `XP_REWARDS`, `STREAK_REWARDS`, and `calculateFocusSessionXP` directly from `reward-config.ts` and `xp-calculator.ts`:
  - `STUDY_TOPIC_MASTERED`: **30 XP** (matches `XP_REWARDS.topic_completion`)
  - `STUDY_GOAL_COMPLETED`: **25 XP** (matches `XP_REWARDS.daily_goal`)
  - `TASK_COMPLETED`: **10 XP** (matches `XP_REWARDS.task_completion`)
  - `ACHIEVEMENT_UNLOCKED`: **50 XP** (matches `XP_REWARDS.achievement`)
  - `STREAK_MILESTONE_REACHED`: **30 / 75 / 300 XP** for `3 / 7 / 30` days (matches `STREAK_REWARDS`)
  - `VERIFIED_FOCUS_SESSION_COMPLETED` / `VERIFIED_STUDY_SESSION_COMPLETED`: `calculateFocusSessionXP(durationMinutes)` (`25m = 20 XP`, `30m = 24 XP`).

## 4. Phase 3 — One Currency (Single Universal Coin Wallet)
1. **Exact Legacy Coin Cap (`server/unifiedRpgServerService.ts`):** `computeVerifiedLegacyCoinCap` updated to `verifiedFocus * 25 + verifiedTopics * 20 + verifiedTasks * 10` (capped at 2,500) matching legacy Hunter's 25 Coins/focus rate, and exposed as `wallet.maxAllowedLegacyCoins` in `GET /gamification/unified-profile` and `GET /gamification/unified-wallet`.
2. **Reviewed Legacy Coin Import UI (`src/lib/api.ts`, `UnifiedRpgOverviewPanel.tsx`):** `api.migrateLegacyHunterCoins(legacyCoins, reviewedImport: boolean)` now requires explicit confirmation (no silent default `true`), and `UnifiedRpgOverviewPanel.tsx` exposes a user-facing **Review & Import Legacy Coins** banner showing local balance vs server-verified cap before one-time import.
3. **Relic Exchange on Universal Wallet (`server/unifiedRpgServerService.ts`, `gamification.routes.ts`, `api.ts`, `HunterSystemView.tsx`):** Added `POST /gamification/unified-wallet/purchase-relic` (`purchaseServerRelicItem`) and wired Tab 5 Relic Exchange in `HunterSystemView.tsx` to spend from the Universal Coin Wallet when signed in (keeping `buyHunterShopItem` strictly as guest/offline fallback).

## 5. Phase 4 — Unified RPG State Server Sync (Zero New Collections)
- Extended `unifiedState` inside the existing `users/{uid}/gamification/state` document with `rpgState: UnifiedRpgExtendedState`:
  - `unlockedSkillIds` (persisted via `POST /gamification/unified-skills/unlock` — spends retroactive/earned SP and enforces prerequisite nodes)
  - `activeBoss` & `activeDungeon` (auto-advance on verified activity events)
  - `legionSoldiers` (persisted via `POST /gamification/unified-rpg/summon-ally`, consuming `shadow_stone` from `rpgState.relicInventory`)
  - `relicInventory` (updated atomically on Universal Wallet Relic Exchange purchases)
- Added a compact collapsible **Unified Skill Tree & Server RPG Sync** section in `UnifiedRpgOverviewPanel.tsx`.

## 6. Verification & Remaining Manual QA
- Automated verification run locally after Phase 1–4 edits: `npm run typecheck`, Unified RPG & Gamification unit test suites (including new Phase 1–4 regression tests in `test/unified_rpg_cutover.test.ts`), `npm run build`, and `git diff --check`.
- **Still Pending:** Interactive authenticated browser walkthrough across mobile (`360×800`, `390×844`) and desktop (`1024px`, `1440px`) viewports.
- **Untouched:** `firestore.rules`, Firebase config, `vercel.json`, `package.json`. No commit, push, or deploy performed.
