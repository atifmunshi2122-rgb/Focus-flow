# UNIFIED_RPG_MIGRATION_PREVIEW_REPORT.md

## Safety Guarantee
- **`writePerformed`: `false`**
- **`requiresApproval`: `true`**
- No production Firestore, IndexedDB, or `localStorage` records were modified by the preview generator.

## Reconciliation Policy (Aligned with Current Source Code)
1. **Authoritative Overall XP Baseline:** Candidate starting `overallXp` is the user's authoritative **Study RPG `totalXP`** (e.g. Level 10 baseline = `13,500+ XP` — never hardcoded; read live at migration time).
2. **NO Blind Summing:** Study RPG XP, Hunter Combat XP, and Hunter Academic XP are **never** added together (`naiveSumXpWarning` is reported for audit transparency).
3. **Deduplicated Verified Branch Statistics (`buildUnifiedMigrationPreview`):**
   - `academic.topicsMastered`: union of Study RPG + Hunter Academic completed topic IDs (overlaps counted & deduplicated).
   - `academic.goalsCompleted`: union of Study RPG + Hunter Academic goal IDs.
   - `academic.revisionsCompleted`: conservative `max(studyRpg.revisionCount, hunterAcademic.revisionsCompleted)`.
   - `academic.studySessionsCompleted`: union of Study OS session IDs and Hunter Academic session count.
   - `combat.verifiedFocusSessions`: strictly `mergedFocusIds.size` (verified source IDs ONLY — unverified legacy `hunterCombat.totalPomodoros` counts are excluded and surfaced in the discrepancy report).
   - `combat.habitsCompleted`: unique verified habit completion IDs (`habit:<id>:<YYYY-MM-DD>`).
   - `combat.streakMilestones`: unique streak milestone day set.
4. **Preserved Assets & Metadata:**
   - Legacy Hunter Coin imports are capped server-side against verified historical DB activity (`computeVerifiedLegacyCoinCap`) and require explicit `reviewedImport: true` confirmation (no unrestricted client coin minting).
   - `preservedAchievementCount` & `preservedTitleCount` + `equippedTitleId`.
   - `archivedTopicCount` & `undatedTopicCount` surfaced explicitly without fabricating dates or awarding new XP.
5. **Retroactive Skill Points:** `Math.floor(authoritativeBaselineLevel / 2)` (e.g., `5` Skill Points at Level 10).

## Open Discrepancies Surfaced in Preview
- Unverified legacy `hunterCombat.totalPomodoros` counts without matching verified focus session IDs are intentionally excluded from `combat.verifiedFocusSessions` and flagged for transparency.
- Legacy Academic milestones without verifiable source IDs are preserved in read-only archive form rather than promoted into new XP awards.
