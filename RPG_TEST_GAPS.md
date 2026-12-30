# FocusFlow — RPG Test Gaps

**Audit Scope:** `test/unified_rpg_*.test.ts`, `test/hunter_*.test.ts`, `test/reward_titles_10000.test.ts`. Zero code modified.

- **Executed & Passed:**
  - Unified RPG Phase 1–8 + Core + v2 Systems: **28 passed, 0 failed**.
  - Hunter System + 10k Titles + Sync Diagnostics + Baseline Reconciliation: **44 passed, 0 failed** (from prior run).
- **Unexecuted / Missing Test Coverage:**
  1. Multi-user Firebase Emulator stress tests for concurrent Boss damage & Dungeon floor claims.
  2. Browser E2E tests for Skill Tree node unlock -> Boss damage increase and 10k Title equip -> Passport reflect flow.
  3. Squad Weekly Challenge XP claim idempotency tests (pending `RPG2-05`).
  4. Timestamp-floor replay rejection test for >500 local Hunter events (`RPG2-06`).
