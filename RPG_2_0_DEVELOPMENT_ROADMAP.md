# FocusFlow — Hunter RPG 2.0 Development Roadmap

**Audit Scope:** Prioritized roadmap (zero code modified during audit).

## Phase 1 — Authority Unification & Squad XP (`P1`)
1. **`RPG2-01`:** Consolidate remaining legacy `hunterSystemEngine.ts` rank/XP displays onto `unifiedRpgViewModel.ts` for signed-in users, keeping clear Guest/local labels when offline.
2. **`RPG2-05`:** Add `POST /social/squads/:id/challenges/:challengeId/claim` wired to `unifiedRpgServerService` with weekly idempotency keys.

## Phase 2 — Catalog Clarity, Skill Tree & Seasonal Archives (`P2`)
3. **`RPG2-02`:** Add "Unlockable Now (2,625)" vs "Upcoming Sources (7,375)" filter in `TitleCollectionView.tsx` and optional Firestore sync for `earned` titles.
4. **`RPG2-03`:** Add optional Skill Tree respec (coin-cost, zero XP bonus) with confirmation.
5. **`RPG2-04`:** Archive weekly/monthly leaderboard top ranks into historical season snapshots.

## Phase 3 — Hardening & E2E (`P3`)
6. **`RPG2-06`:** Add timestamp floor check to `HUNTER_PROCESSED_EVENT_LIMIT = 500` and add Playwright E2E coverage for Skill Tree + 10k Title + Passport sync.
