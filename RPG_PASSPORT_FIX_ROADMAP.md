# FocusFlow — Hunter RPG & Achievement Passport Fix Roadmap

**Audit Scope:** Prioritized remediation plan (zero code changes made during audit).

---

## P1 — High Priority (Security, Expiration & Sync Integrity)

1. **`PASS-01` — Add Token Expiration / TTL Support to Achievement Passport**
   - **Files:** `server/achievementPassportToken.ts`, `server/routes/achievementPassport.routes.ts`
   - **Dependencies:** None.
   - **Recommended Fix:** Support optional `expiresAt` on `publicAchievementPassports/{tokenHash}` with preset TTL options (e.g., `30d`, `90d`, `never`) and reject expired tokens with generic `404` + `Cache-Control: no-store`.
   - **Acceptance Criteria:** Unit & integration tests confirm expired tokens return `404` and cannot read snapshots.

2. **`RPG-01` / `INT-02` — Unify Primary Rank & Level Display Across Hunter System and Passport**
   - **Files:** `src/features/gamification/hunterSystemEngine.ts`, `src/features/gamification/unified/unifiedRpgViewModel.ts`, `src/components/gamification/HunterSystemView.tsx`
   - **Dependencies:** None.
   - **Recommended Fix:** Use `unifiedRpgViewModel.ts` as the single primary source for Level and 21-stage Rank across Hunter Hub and Passport; label Pomodoro-count ranks as Focus Mastery Tier where shown.
   - **Acceptance Criteria:** Hunter Hub and Achievement Passport show identical primary level and rank for the same user state.

3. **`INT-01` — Surface "Snapshot Out of Date" Indicator on Published Passports**
   - **Files:** `src/components/gamification/AchievementPassportModuleView.tsx`
   - **Dependencies:** None.
   - **Recommended Fix:** Compare current verified achievements/rank against the last published snapshot timestamp/counts and show a non-intrusive "Update Public Snapshot" prompt.
   - **Acceptance Criteria:** Earning a new achievement while a Passport is active prompts the user to update the public snapshot.

---

## P2 — Medium Priority (Server Authority, Catalog Clarity & Cloud Sync)

4. **`PASS-02` — Derive Canonical Passport Metrics Server-Side in `defaultBuildOwnerSnapshot`**
   - **Files:** `server/routes/achievementPassport.routes.ts`, `src/features/achievement-passport/publicProjection.ts`
   - **Dependencies:** Unified RPG Firestore profile hydration.
   - **Recommended Fix:** Override client-supplied `req.body.source` canonical XP/level/rank fields with authoritative server Firestore values when available.
   - **Acceptance Criteria:** Tampered `req.body.source` XP/rank payloads cannot inflate published public Passport snapshots.

5. **`RPG-02` — Clarify Pending (`7,375`) vs Activatable (`2,625`) Titles in Title Collection UI**
   - **Files:** `src/components/gamification/titles/TitleCollectionView.tsx`, `src/features/gamification/rewardTitlesEngine.ts`
   - **Dependencies:** None.
   - **Recommended Fix:** Add an explicit filter/badge for "Unlockable Now (2,625)" vs "Upcoming Sources (7,375)" so users are not confused by `act: 0` titles.
   - **Acceptance Criteria:** Filter accurately partitions the 10,000-title catalog into `2,625` unlockable and `7,375` pending.

6. **`RPG-03` — Migrate Remaining Local Hunter Subsystems to Unified RPG Cloud Persistence**
   - **Files:** `src/features/gamification/hunterSystemEngine.ts`, `server/unifiedRpgServerService.ts`
   - **Dependencies:** `RPG-01`.
   - **Recommended Fix:** Sync Shadow Soldiers and local Hunter coin/dungeon state via Unified RPG server endpoints so cross-device logins preserve 100% of RPG state.
   - **Acceptance Criteria:** Clearing `localStorage` and signing in on a second device restores full Hunter RPG state.

---

## P3 — Low Priority (Hardening & E2E Coverage)

7. **`PASS-03` — Add Emulator-Backed Playwright E2E for Public Passport QR & Revocation Flow**
   - **Files:** `e2e/`
   - **Dependencies:** `PASS-01`.
   - **Recommended Fix:** Add E2E spec testing `publish -> /passport/:token -> rotate -> old 404 -> revoke -> 404`.
   - **Acceptance Criteria:** Passes in CI alongside existing E2E specs.

8. **`RPG-04` — Add Timestamp Floor Check to `HUNTER_PROCESSED_EVENT_LIMIT` Ledger**
   - **Files:** `src/features/gamification/hunterSystemEngine.ts`
   - **Dependencies:** None.
   - **Recommended Fix:** Track oldest retained event timestamp alongside the 500-item ID ring buffer so older historical events cannot be replayed.
   - **Acceptance Criteria:** Unit test confirms event #501 with older timestamp is rejected.
