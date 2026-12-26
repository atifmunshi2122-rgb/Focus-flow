# UNIFIED_RPG_MIGRATION_PREVIEW_REPORT.md

## Safety Guarantee
- **`writePerformed`: `false`**
- **`requiresApproval`: `true`**
- No production Firestore, IndexedDB, or `localStorage` records were modified.

## Reconciliation Policy
1. **Authoritative Overall XP Baseline:** Candidate starting `overallXp` is the user's authoritative **Study RPG `totalXP`** (e.g. Level 10 baseline = `13,500+ XP` — never hardcoded; read live at migration time).
2. **NO Blind Summing:** Study RPG XP, Hunter Combat XP, and Hunter Academic XP are **never** added together (`naiveSumXpWarning` is reported for audit transparency).
3. **Deduplicated Branch Statistics (`buildUnifiedMigrationPreview`):**
   - `academic.topicsMastered`: union of Study RPG + Hunter Academic completed topic IDs (overlaps counted & deduplicated).
   - `academic.goalsCompleted`: union of Study RPG + Hunter Academic goal IDs.
   - `academic.revisionsCompleted`: conservative `max(studyRpg.revisionCount, hunterAcademic.revisionsCompleted)`.
   - `academic.studySessionsCompleted`: union of Study OS session IDs and Hunter Academic session count.
   - `combat.verifiedFocusSessions`: `max(mergedFocusIds.size, hunterCombat.totalPomodoros)`.
   - `combat.habitsCompleted`: unique verified habit completion IDs (`habit:<id>:<YYYY-MM-DD>`).
   - `combat.streakMilestones`: unique streak milestone day set.
4. **Preserved Assets & Metadata:**
   - `preservedLegacyCoins` (migrated once via permanent `legacyCoinsMigrated` flag; `0` does not block a later genuine import).
   - `preservedAchievementCount` & `preservedTitleCount` + `equippedTitleId`.
   - `archivedTopicCount` & `undatedTopicCount` surfaced explicitly without fabricating dates or awarding new XP.
5. **Retroactive Skill Points:** `Math.floor(authoritativeBaselineLevel / 2)` (e.g., `5` Skill Points at Level 10).

## Open Discrepancies Requiring Approval Before Live Migration
- Confirm whether `hunterCombat.totalPomodoros` historical count contains only verified live sessions before using `max(mergedFocusIds.size, totalPomodoros)`.
- Confirm whether 17 legacy Academic milestones in Hunter Academic have verifiable source IDs before promoting them into Unified Achievement records.
- Confirm server-authoritative persistence path for Unified Overall XP & Universal Coin Wallet before flipping `unifiedRpgEnabled` on for production users.
