# Global Progression Reset — Production Readiness & Disaster Recovery Runbook

> **PRODUCTION STATUS: NOT EXECUTED — EXPLICIT HUMAN AUTHORIZATION REQUIRED.**
> This document is a pre-execution readiness package. No production backup, dry-run, reset, restore, or deployment has been executed.

---

## 1. Approved Reset Scope

Implemented in `scripts/globalProgressionReset.ts` (`resetSingleUserAtomic`):

| Document / Field Path | Action | Target Value |
|---|---|---|
| `users/{uid}/gamification/state.unifiedState.character.overallXp` | Reset | `0` |
| `users/{uid}/gamification/state.unifiedState.character.overallLevel` | Reset | `1` |
| `users/{uid}/gamification/state.unifiedState.character.currentStageId` | Reset | `'E_MINUS'` |
| `users/{uid}/gamification/state.profile.totalXP` | Reset | `0` |
| `users/{uid}/gamification/state.profile.level` | Reset | `1` |
| `users/{uid}/gamification/state.profile.unlockedAchievements` | Reset | `[]` |
| `users/{uid}/gamification/state.unifiedState.xpLedger.recentEntries` | Append (non-destructive) | Prepends `compensating_adjustment` (`source: 'progression_reset'`, `finalXp: -previousXp`), preserves up to 200 recent entries |
| `users/{uid}/gamification/state.unifiedState.xpLedger.processedEventIds` | Append | Appends `progression_reset:<migrationVersion>:<uid>` (idempotency guard, max 500) |
| `users/{uid}/gamification/state.unifiedState.xpLedger.totalEntriesCount` | Increment | `+1` |
| `users/{uid}/gamification/state.profile.achievementAuditHistory` | Append | Appends `{ migrationVersion, archivedAt, unlockedAchievements: previousAchievements }` |

---

## 2. Protected Fields and Collections

The following data is **never** modified or deleted by `resetSingleUserAtomic`:

- `users/{uid}/gamification/state.unifiedState.wallet` (coins, `lifetimeEarned`, `lifetimeSpent`, `transactions`, `processedEventIds`)
- `users/{uid}/gamification/state.unifiedState.inventory` (`ownedItemIds`, `equippedBySlot`)
- `users/{uid}/gamification/state.unifiedState.rpgState` (`relicInventory` including `gaming_token` and `boss_ticket`, `unlockedSkillIds`)
- `users/{uid}/gamification/state.unifiedState.character` non-reset fields (`completedTrialStageIds`, `skillPointsTotal`, `skillPointsSpent`, `branchStats`, `questProgress`, `bossProgress`, `lifetimeUniqueSourceKeys`, `processedEventIds`)
- `users/{uid}/gamification/state.profile` unrelated fields (`customTitle`, `achievementAuditHistory` prior entries, timestamps/metadata)
- `users/{uid}/gamification/state/xp_ledger/*` (archived historical XP ledger subcollection)
- `users/{uid}/gamification/state/xp_idempotency/*` (lifetime deduplication shards)
- `users/{uid}` root document and all other user subcollections (`tasks`, `expenses`, `study_topics`, `habits`, `bills`, etc.)

---

## 3. Pre-Execution Checklist

- [ ] Verify target Firebase project ID from service-account metadata (`--project=<EXPECTED_PROJECT_ID>`).
- [ ] Confirm `FIRESTORE_EMULATOR_HOST` is **unset** when targeting production (and **set** during any rehearsal).
- [ ] Confirm `--migration-version` is unique and agreed upon (default: `v2_global_fresh_start`).
- [ ] Run `--dry-run` first and review `totalUsersScanned`, `eligibleForResetCount`, `totalPreResetXp`, and `totalUnlockedAchievements`.
- [ ] Create a verified streaming NDJSON backup (`--backup`, `schemaVersion: 3`) to durable local/off-host storage.
- [ ] Verify backup integrity (`recordCount`, `projectId`, `sha256` digest) before proceeding.
- [ ] Obtain explicit human release authorization before running `--execute`.

---

## 4. Backup Creation Procedure

Creates a streaming NDJSON v3 backup of every `users/{uid}/gamification/*` document and nested subcollection (`xp_ledger`, `xp_idempotency`, etc.) via atomic temp-file write + `fsync` + `atomicRenameWithDirSync` (parent-directory `fsync`):

```bash
# NOT EXECUTED (Production example — requires service-account credentials)
npx tsx scripts/globalProgressionReset.ts \
  --backup \
  --project=<PRODUCTION_PROJECT_ID> \
  --migration-version=v2_global_fresh_start \
  --backup-file=./backups/reset_v2_global_fresh_start.ndjson \
  --batch-size=100
```

---

## 5. Backup Verification Procedure

`createVerifiedBackup` automatically calls `verifyBackupIntegrity` on the final renamed file before returning. `executeGlobalProgressionReset` and `restoreFromBackup` also call `verifyBackupIntegrity` fail-closed before any database mutation:

- Enforces `projectId === expectedProjectId`.
- Enforces `schemaVersion` (`2` or `3`).
- Validates unique document paths (rejects duplicates and malformed records).
- Validates `recordCount === actualCount` and incremental `SHA-256` digest match.
- Rejects missing files, missing header/footer, truncated lines, or unsupported `__ffType` markers.

---

## 6. Isolated Restore Rehearsal Results

Executed in the Firestore Emulator (`test/global_progression_reset_rehearsal_emulator.test.ts`) using synthetic users `reset_drill_user_001`, `reset_drill_user_002`, and `reset_drill_user_003`:

- **Original full user tree record count:** `9`
- **Original gamification backup record count:** `4` (including 2-level nested `xp_ledger` and `xp_idempotency` docs)
- **Reset-state record count:** `9` (0 non-gamification docs modified)
- **Restored full user tree record count:** `9`
- **Restored gamification record count:** `4`
- **Missing paths:** `0` (`[]`)
- **Unexpected paths:** `0` (`[]`)
- **Changed protected or reset values after restore:** `0` (`[]`)
- **Type mismatches (`Timestamp`, `GeoPoint`, `DocumentReference`, `Bytes`, arrays, nested objects, `null`):** `0`
- **Negative restore checks:** Wrong `--project`, corrupted `SHA-256`, and missing backup file all rejected before any Firestore write.

---

## 7. Production Project Verification Requirements

`assertExpectedProject` and `assertFirestoreAvailable` enforce:

1. `--project=<expectedProjectId>` is mandatory (missing value fails closed).
2. Expected project must strictly equal the resolved service-account project (`getServiceAccountInfo().projectId`, or `GCLOUD_PROJECT` / `FIREBASE_PROJECT_ID`).
3. Outside the Firestore Emulator (`!FIRESTORE_EMULATOR_HOST`), `hasServiceAccountCredentials()` must be true; there is no fallback to unauthenticated or mismatched credentials.

---

## 8. Lockfile Inspection and Recovery

`executeGlobalProgressionReset` acquires an exclusive `O_EXCL` lockfile at `<checkpointFile>.lock` containing `{ runId, pid, hostname, createdAt }`.

- **Active contention:** Fails closed with `Concurrent execution blocked`.
- **Ownership release:** `releaseExclusiveLock(lockPath, runId)` only unlinks the lock if `runId` matches.
- **Stale lock recovery (confirmed dead same-host PID only):**

```bash
# NOT EXECUTED against production
npx tsx scripts/globalProgressionReset.ts \
  --recover-stale-lock \
  --migration-version=v2_global_fresh_start \
  --checkpoint-file=./backups/checkpoint_v2_global_fresh_start.json
```

Foreign-host and malformed locks are **not** automatically removed (`stale: false`).

---

## 9. Failure-Journal Recovery

- Failed UIDs are durably appended (`fs.writeSync` + `fs.fsyncSync`) to `<checkpointFile>.failures.ndjson` **before** `lastProcessedUid` advances.
- On resume, **Phase 1** reads `readPendingFailureUids(failuresLogFile)` and retries all failed UIDs before scanning forward from `lastProcessedUid`.
- A corrupt trailing partial line in `.failures.ndjson` is tolerated while preserving all valid earlier records; a corrupt middle line fails closed.
- Successfully retried UIDs are compacted atomically via `rewriteFailuresLogAtomic` (`fsync` + `atomicRenameWithDirSync`).

---

## 10. Dry-Run Procedure

Read-only inventory (zero Firestore writes):

```bash
# NOT EXECUTED (Production example — read-only inventory)
npx tsx scripts/globalProgressionReset.ts \
  --dry-run \
  --project=<PRODUCTION_PROJECT_ID> \
  --migration-version=v2_global_fresh_start \
  --batch-size=100
```

---

## 11. Production Execution Authorization Requirements

Outside `FIRESTORE_EMULATOR_HOST`, `--execute` fails closed unless **all** of the following are explicitly provided:

- `--project=<PRODUCTION_PROJECT_ID>`
- `--migration-version=<VERSION>`
- `--backup-file=<VERIFIED_BACKUP_PATH>`
- `--confirm-reset=YES`
- `--authorize-production-reset=I_AUTHORIZE_PRODUCTION_RESET`

```bash
# NOT EXECUTED — DO NOT RUN WITHOUT EXPLICIT HUMAN AUTHORIZATION & VERIFIED BACKUP
npx tsx scripts/globalProgressionReset.ts \
  --execute \
  --project=<PRODUCTION_PROJECT_ID> \
  --migration-version=v2_global_fresh_start \
  --backup-file=./backups/reset_v2_global_fresh_start.ndjson \
  --checkpoint-file=./backups/checkpoint_v2_global_fresh_start.json \
  --batch-size=100 \
  --confirm-reset=YES \
  --authorize-production-reset=I_AUTHORIZE_PRODUCTION_RESET
```

---

## 12. Post-Reset Verification

1. Confirm execution JSON summary reports `failedCount: 0` and checkpoint `status: "completed"`.
2. Re-run `--dry-run` and verify `eligibleForResetCount === 0`, `totalPreResetXp === 0`, `totalUnlockedAchievements === 0`.
3. Spot-check sample users for preserved `wallet.coins`, `inventory.ownedItemIds`, `rpgState.relicInventory`, `xp_ledger`, and `achievementAuditHistory`.

---

## 13. Rollback and Disaster Recovery Procedure

If an unexpected regression occurs after `--execute`, restore all backed-up `gamification` documents and nested subcollections from the verified NDJSON backup:

```bash
# NOT EXECUTED — Disaster Recovery Restore
npx tsx scripts/globalProgressionReset.ts \
  --restore \
  --project=<PRODUCTION_PROJECT_ID> \
  --backup-file=./backups/reset_v2_global_fresh_start.ndjson
```

`restoreFromBackup` verifies backup integrity (`projectId`, `recordCount`, `SHA-256`) before writing any document.

---

## 14. Known Limitations

- **PID reuse:** Same-host lock inspection uses `process.kill(pid, 0)`. If the OS recycles the exact PID of a crashed process before `--recover-stale-lock` runs, `inspectLockStatus` conservatively reports `process_alive`.
- **Single-host lockfile:** The lockfile coordinates processes on the same host filesystem; multi-host operators must coordinate externally.
- **Backup scope:** `--backup` snapshots `users/{uid}/gamification/*` and all nested subcollections under `gamification` (the exact subtree touched by the reset), not unrelated collections such as `tasks` or `expenses`.
- **Production credentials:** Execution requires valid Firebase Admin service-account credentials; CLI flags alone never constitute human approval.

---

## 15. Guest Mode Invariant & Client Migration Behavior

- **Guest XP = 0 Invariant:** Guest/local sessions (`usr_guest`, `gst_*`, `guest_*`, `guest`, `default_user`) have no Firestore user profile, no server-side achievements, and `src/features/gamification/progressionDispatcher.ts` skips unified server XP delivery (`!isGuestOrLocalUid(uid)`). `src/lib/guestLocalStore.ts` has no `gamification` bucket.
- **No Synthetic Guest Ledger:** `src/features/gamification/guestProgressionReset.ts` preserves the `Guest XP = 0` invariant without inventing guest XP history or synthetic compensating XP ledger transactions.
- **No Unnecessary Boot Writes:** If Guest state is already at baseline (`xp = 0`, `overallXp = 0`, `level = 1`, `currentStageId = 'E_MINUS'`) and has no stale caches/queues, no progression keys are rewritten.
- **Stale Local Cleanup (If Present):** If stale local Hunter/Unified progression (`ff_hunter_system_v1_<uid>`, `ff_unified_rpg_v1_<uid>`, `ff_unified_auth_xp_cache_v1_<uid>`) or stale progression retry/outbox entries (`ff_progression_retry_queue_v1_<uid>`, `ff_firestore_outbox_v1_<uid>`) exist, they are reset/cleared once per `v2_global_fresh_start` marker while preserving `coins`, `shopInventory`, `loot`, and all unrelated local data (`tasks`, `expenses`, `habits`, `study`, `settings`).
