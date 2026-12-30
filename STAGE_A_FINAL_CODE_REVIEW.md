# Stage A Final Code Review — Canonical XP Ledger & Global Active Session Lock

**Decision:** **FAIL** (Blocked on Critical/High bugs and missing Firestore Emulator concurrency & transition-validation tests)  
**Branch / Commit Reviewed:** `feat/hunter-xp-stage-a` (`2540518`, synced with `origin/main`)  
**Workspace:** `/Users/munshimdatif/Downloads/Focus-flow-ai-lock`  
**Review Date:** 2026-12-30  

---

## 1. Confirmed Findings (Verified Working)

1. **Authenticated UID Ownership on Stage A Routes** (`server/routes/gamification.routes.ts:898-1009`):
   - `GET /gamification/xp-ledger`, `GET /gamification/session-lock`, `POST /gamification/session-lock/acquire`, and `POST /gamification/session-lock/transition` all derive `userId` strictly from `getAuth(req)` and return `401` when absent. Client-supplied UIDs are not accepted.
2. **No Client-Callable Raw XP Minting Endpoint** (`server/routes/gamification.routes.ts:895-1009`):
   - `recordServerXpLedgerEvent` and `recordServerCompensatingXpAdjustment` are server-internal only and are not exposed via HTTP routes.
3. **Firestore Rules Isolation** (`firestore.rules:2178-2180`):
   - `match /gamification/{docId}` denies all direct client reads/writes (`allow read, write: if false;`), and unmatched subcollections (`xp_ledger`, `xp_idempotency`) default to deny.
4. **Bounded Main Document & Overflow Archival Plumbing** (`server/unifiedRpgServerService.ts:170-210, 843-947`):
   - `compactXpLedgerWithOverflow` caps inline `recentEntries` at `MAX_INLINE_XP_LEDGER_ENTRIES` (`200`) and `processedEventIds` at `MAX_INLINE_XP_EVENT_IDS` (`500`), archiving overflow entries to `stateRef.collection('xp_ledger')` and overflow event IDs to 16-sharded `stateRef.collection('xp_idempotency')` inside `adminDb.runTransaction`, guarded by `MAX_UNIFIED_STATE_DOC_BYTES` (`800_000`).
5. **Feature Flag Rollback Short-Circuit** (`server/unifiedRpgServerService.ts:173-175, 2659-2667, 2789-2797`):
   - When `XP_LEDGER_V2_ENABLED=false`, `recordServerXpLedgerEvent` and `recordServerCompensatingXpAdjustment` return `{ status: 'disabled', xpAwarded: 0 }` without mutating `overallXp` or `xpLedger`.

---

## 2. Critical & High-Priority Bugs

### Critical Bugs

1. **[CRITICAL] Firestore `runTransaction` mutates `db.gamificationProfiles` before commit, and Stage A XP writes diverge from `profile.totalXP`**
   - **Location:** `server/unifiedRpgServerService.ts:750-764`, `2727-2765`, `2858-2885`
   - **Details:**
     - Inside `adminDb.runTransaction`, lines `750-764` mutate the shared `db.gamificationProfiles` array mid-transaction. If Firestore aborts and retries the transaction under contention, the aborted attempt's in-memory mutation persists.
     - `recordServerXpLedgerEvent` and `recordServerCompensatingXpAdjustment` update `unifiedState.character.overallXp` on `users/{uid}/gamification/state`, but never update `profile.totalXP` on the same document (or `db.gamificationProfiles`). Subsequent reads of `profile.totalXP` (`runUnifiedStateMutation` hydration and `/api/gamification/profile`) diverge from `character.overallXp`.

2. **[CRITICAL] `transitionGlobalActiveSessionLock` lacks strict state-machine validation**
   - **Location:** `server/unifiedRpgServerService.ts:2981-3054` (specifically `3032-3043`)
   - **Details:**
     - Transitions blindly map `pause -> 'paused'`, `interrupt -> 'interrupted'`, `resume -> 'running'` without checking `existing.status`.
     - Invalid transitions succeed silently: e.g. `interrupted -> pause` overwrites an interrupted session to `paused`; `running -> resume`, `paused -> pause`, and `interrupted -> interrupt` succeed and mutate timestamps instead of returning an invalid-transition error.

### High-Priority Bugs

3. **[HIGH] `recordServerUnifiedEvent` omits `xpLedgerCheckEventId` when calling `runUnifiedStateMutation`**
   - **Location:** `server/unifiedRpgServerService.ts:1556-1607`
   - **Details:** `recordServerUnifiedEvent` checks `!currentLedger.processedEventIds.includes(normalizedEvent.eventId)` (line `1558`), but lines `1604-1607` only pass `lifetimeCheckSourceKey` and `coinIdempotencyCheckKey`. Once `processedEventIds` exceeds 500 and overflows into `xp_idempotency`, `recordServerUnifiedEvent` will not hydrate archived XP ledger event IDs.

4. **[HIGH] `recordServerCompensatingXpAdjustment` does not validate `adjustsEventId` or reconcile `skillPointsTotal`**
   - **Location:** `server/unifiedRpgServerService.ts:2776-2892`
   - **Details:** Accepts any non-empty `adjustsEventId` without verifying it exists in `xpLedger` (inline or `xp_ledger` archive). Also updates `overallLevel` without updating `skillPointsTotal` (unlike `recordServerXpLedgerEvent`).

5. **[HIGH] `getServerXpLedgerHistory` ignores archived `xp_ledger` subcollection entries**
   - **Location:** `server/unifiedRpgServerService.ts:2894-2907`
   - **Details:** Only reads `state.xpLedger.recentEntries` (max 200 inline). History beyond 200 entries is archived to `stateRef.collection('xp_ledger')` and cannot be retrieved.

6. **[HIGH] Non-deterministic `entryId` (`Math.random()`) on XP ledger entries**
   - **Location:** `server/unifiedRpgServerService.ts:1562, 2731, 2847`
   - **Details:** Uses `xpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}` instead of a deterministic ID derived from `eventId`, preventing document-key-level idempotency in `xp_ledger/{entryId}`.

7. **[HIGH] `acquireGlobalActiveSessionLock` `already_held` check ignores `activityType` and `deviceId`**
   - **Location:** `server/unifiedRpgServerService.ts:2944-2949`
   - **Details:** If `existing.sessionId === sessionId`, returns `already_held` even when `input.activityType !== existing.activityType` or `deviceId !== existing.deviceId`. Also does not validate `sessionId` against a server-side session record or enforce stale-lock TTL/recovery.

8. **[HIGH] `isProductionRuntime()` only checks Vercel environment variables**
   - **Location:** `server/unifiedRpgServerService.ts:275-277`
   - **Details:** `process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV)` returns `false` on non-Vercel production runtimes (e.g. Docker/Cloud Run with `NODE_ENV=production`), which would allow fallback to `MEMORY_UNIFIED_STATES` if service account credentials are missing.

9. **[MEDIUM] `firestore.rules` subcollection coverage should be explicit**
   - **Location:** `firestore.rules:2178-2180`
   - **Details:** `match /gamification/{docId}` relies on default-deny for nested subcollections (`xp_ledger`, `xp_idempotency`). Change to `match /gamification/{document=**}` for explicit recursive denial.

---

## 3. Missing Tests & Verification Executed

### Verification Run on `2540518`
- `npm run typecheck` (`tsc --noEmit`): **0 errors**
- `node --import tsx --import ./test/test_bootstrap.ts --test test/stage_a_xp_ledger_session_lock.test.ts`: **3 passed, 0 failed** (uses `MEMORY_UNIFIED_STATES` in-memory mock DB only — **does NOT exercise Firestore transactions**)
- `npm run test:rules` (`firebase emulators:exec --only firestore` running `firestore_emulator_rules.test.ts`, `joint_vault_keyless_emulator.test.ts`, `sheet_hub_rules_emulator.test.ts`): **24 passed, 0 failed** (none of these 24 tests cover Stage A `xpLedger`, `xp_ledger`, `xp_idempotency`, or `activeSessionLock`)

### Missing Tests (Required Before Stage A PASS)
1. **Firestore Emulator Concurrency Tests:** `runUnifiedStateMutation` (`server/unifiedRpgServerService.ts:710`) bypasses Firestore whenever `hasServiceAccountCredentials()` (`server/firebaseAdmin.ts:242-245`) is `false`, which includes `FIRESTORE_EMULATOR_HOST` without a service account JSON. As a result, **zero Firestore transaction concurrency/retry tests exist for Stage A**.
2. **Post-Archival Idempotency Test (>500 events):** No test actually overflows `MAX_INLINE_XP_EVENT_IDS` (`500`) into `xp_idempotency/shard_XX` in Firestore and verifies replay rejection.
3. **Invalid Session Lock Transition Tests:** No tests for `interrupted -> pause`, `running -> resume`, `paused -> pause`, or `acquire` with matching `sessionId` but mismatched `activityType`/`deviceId`.
4. **Cross-UID Firestore Rules Test for `xp_ledger` & `xp_idempotency`:** No emulator rules test verifying direct client access to `users/{uid}/gamification/state/xp_ledger/*` and `xp_idempotency/*` is denied.
5. **Compensating Adjustment Validation Tests:** No tests rejecting non-existent `adjustsEventId` or verifying `profile.totalXP` / `skillPointsTotal` consistency.

---

## 4. Required Fixes Before Stage B

1. Remove side-effecting mutation of `db.gamificationProfiles` inside `adminDb.runTransaction` (apply only post-commit), and atomically synchronize `profile.totalXP` alongside `unifiedState.character.overallXp` inside the same Firestore transaction.
2. Enforce an explicit state transition table in `transitionGlobalActiveSessionLock` (`running -> pause | interrupt | complete | abandon`; `paused -> resume | interrupt | complete | abandon`; `interrupted -> resume | complete | abandon`), rejecting invalid transitions with a distinct error status (`invalid_transition` -> HTTP `409`).
3. Validate `activityType` and `deviceId` on `already_held` in `acquireGlobalActiveSessionLock`, and document/enforce stale-lock recovery policy.
4. Pass `xpLedgerCheckEventId: normalizedEvent.eventId` in `recordServerUnifiedEvent` (`server/unifiedRpgServerService.ts:1604-1607`).
5. Validate `adjustsEventId` existence in `recordServerCompensatingXpAdjustment` and use deterministic `entryId`s derived from `eventId`.
6. Update `getServerXpLedgerHistory` to support paginated reads from `stateRef.collection('xp_ledger')` beyond the 200-entry inline window.
7. Harden `isProductionRuntime()` to also check `process.env.NODE_ENV === 'production'`, and update `firestore.rules:2178` to `match /gamification/{document=**}`.
8. Allow `FIRESTORE_EMULATOR_HOST` in test/emulator mode for `runUnifiedStateMutation` and add a dedicated `test/stage_a_emulator.test.ts` covering concurrent Firestore transactions, post-archival (>500) idempotency, cross-UID isolation, and invalid session-lock transitions.
