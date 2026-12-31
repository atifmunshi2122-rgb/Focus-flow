# FocusFlow Hunter RPG — Global Fresh-Start Progression Reset Addendum

**Status:** USER APPROVED — SPECIFICATION UPDATE ONLY  
**Approval Date:** 2026-12-30  
**Execution Status:** NOT EXECUTED — No production user data may be reset until a separate explicit authorization is given.  
**Scope:** Every user account in the new Hunter RPG progression system (`Focus-flow-ai-lock`).

---

## 1. Authoritative Global Fresh-Start Decision

The user explicitly approved a global fresh start for the new Hunter RPG progression. At the new Hunter RPG cutover (Stage F), every user's progression state must begin with:

- **Total XP:** `0`
- **Level:** `1`
- **All Achievements:** `LOCKED`
- **Rank / Stage:** recomputed from the new Level 1 / zero-XP state (do not retain a rank derived from old progression)
- **Future Progression:** follows the new Unified XP System

This decision supersedes all prior specification statements that required preserving existing XP, Level, Rank/stage, or achievement unlock states. This is a progression reset, **not** an instruction to delete user accounts or wipe unrelated user data.

---

## 2. Explicitly Preserved Records (Out of Scope for Reset)

The reset must **NOT** delete, reset, or alter:

- User accounts, authentication identity, profile identity, settings, and timezone.
- Immutable historical XP ledger entries and permanent event-ID / idempotency archives.
- Coins and wallet balances.
- Gaming Tokens.
- Boss Tickets.
- Shadow Stones, inventory, and purchased items (including INT stat and Monarch Aura cosmetic ownership).
- Achievement definitions/catalogue and historical achievement-earned audit records.
- Health, Study, Habit, Finance, Focus, and other unrelated user records.

Current progression views must show `0 XP` and `Level 1` while older immutable XP ledger entries remain queryable as pre-reset audit history. Historical XP must never be replayed into the new zero-XP balance.

---

## 3. Safe Append-Only Ledger & Epoch Representation

The XP ledger remains strictly append-only. Never delete, rewrite, or mutate historical award entries. Implement the reset as an auditable, deterministic progression-epoch transition:

1. Record `previousBalance`, `newBalance: 0`, `migrationVersion`, and `cutoverAt` in an immutable migration record.
2. Use a deterministic per-user reset event ID (`progression_reset:<migrationVersion>:<uid>`) with permanent idempotency.
3. Ensure retries, partial batches, and reruns cannot reset twice, duplicate adjustments, or restore old XP.
4. Ensure current progression reads evaluate only the post-reset epoch (from the reset baseline forward) rather than summing pre-reset historical awards.
5. Clearly distinguish pre-reset audit history from new-epoch progress in history views.
6. Apply XP reset, Level 1 reset, Rank/stage recalculation, and achievement relocking atomically per user where supported.
7. Never accept client-supplied values as the authoritative previous balance or reset result.

---

## 4. Achievement Relocking

- Reset current achievement unlock flags/state to `LOCKED` for every user.
- Preserve historical achievement-earned records in immutable audit form.
- Do not automatically replay old achievement rewards during reset.
- New-epoch achievement unlocks must use epoch-scoped event IDs that cannot collide with permanently deduplicated pre-reset IDs, awarding at most once in the new epoch.

---

## 5. Rank, Stage, and Dependent Progression

- Recalculate Rank/stage from `0 XP` and `Level 1` using the canonical rank mapping.
- Inspect all fields derived from Level, XP, or achievements (`skillPointsTotal`, `unlockedSkillIds`, `titles`, `cosmetics`, `stats`, `profile.totalXP`) before migration; do not silently reset ambiguous dependent fields without explicit approval.

---

## 6. Cutover and Migration Safety

1. Keep the migration specification-only until separate explicit user authorization is given after Stages A–F pass verification.
2. Inventory all affected collections/documents and all XP/achievement writers before execution.
3. Generate a privacy-safe dry-run report (user counts, XP/Level distribution, achievement counts, expected post-reset values) making zero writes.
4. Take and verify a recoverable backup/snapshot before mutation.
5. Execute in bounded, resumable batches with per-user atomic updates and versioned idempotency markers (never one unbounded cross-user transaction).
6. Block legacy XP writers and old achievement-unlock flows at cutover.
7. Verify post-migration invariants (`Total XP = 0`, `Level = 1`, achievements `LOCKED`, Rank/stage recomputed, wallet/tokens/tickets/inventory/purchases unchanged) and maintain a rollback plan that never replays old XP.

---

## 7. Acceptance Tests

Tests (against isolated fixtures / Firestore Emulator only) must prove:
- Nonzero XP, high Level, high Rank, unlocked achievements -> `0 XP`, `Level 1`, baseline Rank/stage, all achievements `LOCKED`.
- Independent per-user reset with zero cross-user leakage.
- Idempotency on rerun of the same `migrationVersion` and safe resumability after partial batch failure.
- Historical XP and achievement audit records remain immutable and queryable without replaying into current balance.
- Old achievement rewards are not reissued; new-epoch unlocks earn once without colliding with pre-reset event IDs.
- Coins, Gaming Tokens, Boss Tickets, inventory, purchases, and unrelated profile data remain unchanged.
- Legacy writers cannot repopulate old progression post-cutover; dry-run mode performs zero writes.

---

## 8. Supplemental Approved Rule — Dynamic Habit XP System

Replaces the legacy flat `5 XP` per habit completion:

- **Base reward:** `5 XP` per qualifying completed Habit.
- **Daily maximum:** `100 XP` per user per account-local day.
- Let `H` = number of qualifying Habits **actually completed** on that account-local day (never created/configured habits).
- **XP per completed Habit:** `min(5, 100 / H)` (when `H > 0`; `0` when `H = 0`).
- **Total daily Habit XP:** `min(5 * H, 100)`.
- **Examples:** `H=1 -> 5 XP`; `H=10 -> 50 XP`; `H=20 -> 100 XP`; `H=25 -> 100 XP total`; `H=100 -> 100 XP total`.
- **Rules:**
  - Duplicate completion of one Habit on the same local day cannot award XP twice (`habit_completion:<YYYY-MM-DD>:<habitId>`).
  - Habit tracking itself has no artificial limit.
  - Habit XP is separate from the `260 XP` Health cap.
  - Habit Completion is **excluded from Double XP**.
  - Habit Streak rewards must remain distinct from Study Streak rewards unless separately approved.
  - **Settlement & Precision:** Provisional intra-day display is permitted, but final daily settlement (`habit_daily_pool:<YYYY-MM-DD>`) must use deterministic fractional precision, server-derived account-local timezone boundaries, and append-only ledger/adjustment mechanics without rewriting confirmed entries or altering the `100 XP` daily maximum.

---

## 9. Non-Authorization Notice

This addendum updates the product specification only. It does **NOT** authorize any production reset, live user-data mutation, deployment, or Stage B implementation.

---

## 10. Hardened CLI Operational Mechanics (`scripts/globalProgressionReset.ts`)

1. **O(1) Cursor & Failed-UID Recovery:**
   - Execution maintains an O(1) `lastProcessedUid` cursor in the checkpoint file (`schemaVersion: 2`).
   - Failed per-user transactions are appended to `<checkpointFile>.failures.ndjson`.
   - On resume, **Phase 1** retries all unresolved UIDs from `.failures.ndjson` (safely ignoring any incomplete/corrupt trailing JSON lines) *before* **Phase 2** continues scanning from `lastProcessedUid`. Thus failed UIDs are never permanently skipped even after cursor advancement.
2. **Streaming Bounded-Memory Backup (`schemaVersion: 3` NDJSON):**
   - `--backup` streams `users/{uid}/gamification/*` and all nested subcollections (`xp_ledger`, `xp_idempotency`, etc.) line-by-line into a temporary NDJSON file with lossless `Timestamp`/`Date`/`Bytes` serialization and incremental SHA-256 hashing, then atomically renames on completion.
   - `verifyBackupIntegrity` and `--restore` support both `schemaVersion: 3` (streaming) and `schemaVersion: 2` (legacy JSON), validating `projectId`, `recordCount`, unique document `path`s, and SHA-256 before any restore write.
3. **Lockfile Ownership & Stale-Lock Recovery:**
   - `--execute` acquires `<checkpointFile>.lock` (`wx`) containing `{ runId, pid, hostname, createdAt }` and verifies `runId` before unlinking on exit.
   - Active locks, foreign-host locks, and malformed locks fail closed. Only confirmed same-host dead-PID locks (`ESRCH`) may be cleared manually via `--recover-stale-lock`.
4. **Production Safety Gate:**
   - Production reset has **NOT** been executed. Outside `FIRESTORE_EMULATOR_HOST`, `--execute` fails closed unless `--project=<id>`, `--confirm-reset=YES`, and `--authorize-production-reset=I_AUTHORIZE_PRODUCTION_RESET` are all explicitly provided.
5. **Guest Mode Behavior (`src/features/gamification/guestProgressionReset.ts`):**
   - **Guest Mode XP = 0 Invariant:** Guest/local UIDs (`usr_guest`, `gst_*`, `guest_*`, `guest`, `default_user`) have no server profile, no server-side achievements, and `progressionDispatcher.ts` skips unified server XP delivery (`!isGuestOrLocalUid(uid)`). `guestLocalStore.ts` has no `gamification` bucket.
   - **Scoped Local Guard:** When the updated app runs on a browser/client, `runGuestProgressionResetMigration` skips unnecessary writes when Guest state is already at baseline (`xp = 0`, `overallXp = 0`, `level = 1`, `currentStageId = 'E_MINUS'`). Only if stale local progression (`ff_hunter_system_v1_<uid>`, `ff_unified_rpg_v1_<uid>`, `ff_unified_auth_xp_cache_v1_<uid>`) or stale retry/outbox items (`ff_progression_retry_queue_v1_<uid>`, `ff_firestore_outbox_v1_<uid>`) exist does it reset those fields and clear pre-reset XP retries, preserving `coins`, `shopInventory`, `loot`, and unrelated local data without inventing synthetic compensating XP ledger entries.
