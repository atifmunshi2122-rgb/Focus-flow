# FocusFlow — Achievement Passport Deep Audit

**Audit Scope:** Source-code-only inspection (zero code modifications).  
**Repository:** `/Users/munshimdatif/Downloads/Focus-flow-ai-lock` (`feat/health-system-p0-p7` / `ccd41d1`)

---

## 1. Security & Token Architecture Assessment

| Mechanism | Status | Evidence |
|---|---|---|
| Token Generation (`createPassportToken`) | **PASS** | `server/achievementPassportToken.ts:11-13` — 32-byte (`256-bit`) `randomBytes(32).toString('base64url')` prefixed with `ffp_`. |
| Token Hashing (`hashPassportToken`) | **PASS** | `server/achievementPassportToken.ts:27-32` — SHA-256 hex digest; raw tokens are never stored in Firestore. |
| Public Endpoint Isolation & Headers | **PASS** | `server/routes/achievementPassport.routes.ts:175-212` — Unauthenticated read-only `GET`, single-doc read by `tokenHash`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, generic `404` for invalid/unknown/revoked tokens, `405` for non-GET. |
| Owner Auth & Guest Gating | **PASS** | `server/routes/achievementPassport.routes.ts:42-55` — Rejects unauthenticated and guest users with `401`. |
| Token Rotation & Idempotent Revocation | **PASS** | `server/routes/achievementPassport.routes.ts:260-295, 424-455` — Transactional replace on rotate; deletes public lookup doc and marks `active: false, tokenHash: null` on revoke. |
| Strict Allowlist Projection & Size Cap | **PASS** | `src/features/achievement-passport/publicProjection.ts:23-27, 80-120` — Enforces `MAX_PASSPORT_ACHIEVEMENTS = 40`, `MAX_PASSPORT_MILESTONES = 20`, `MAX_PASSPORT_PAYLOAD_BYTES = 25 * 1024`, `https:`/`/assets/` avatar URL validation, and `YYYY-MM` date truncation (`safePassportMonth`). |
| Token Expiration (`expiresAt` / TTL) | **MISSING** | `server/achievementPassportToken.ts` & `server/routes/achievementPassport.routes.ts` — Active tokens have no expiration timestamp or TTL check. |

---

## 2. Confirmed Issues & Risks

### PASS-01 (P1) — No Token Expiration / TTL on Public Passport Links
- **File:** `server/achievementPassportToken.ts` (lines 1–32) and `server/routes/achievementPassport.routes.ts` (lines 175–210)
- **Problem:** Public Passport tokens remain valid indefinitely until the owner manually calls `/achievement-passport/rotate` or `/achievement-passport/revoke`.
- **Evidence:** `rg -n "expiresAt|ttl|expir"` across `server/achievementPassportToken.ts`, `server/routes/achievementPassport.routes.ts`, and `src/features/achievement-passport/` returned zero expiration checks.
- **Recommended Fix:** Add optional `expiresAt` (or configurable TTL preset, e.g. 30d / 90d / never) on `publicAchievementPassports/{tokenHash}` and enforce `Date.now() > Date.parse(data.expiresAt)` in the public `GET` handler (returning generic `404`).
- **Acceptance Criteria:** Expired tokens return `404` with `Cache-Control: no-store` and cannot expose snapshots.

### PASS-02 (P2) — Client-Supplied `req.body.source` Snapshot Input on Publish/Update
- **File:** `server/routes/achievementPassport.routes.ts` (lines 246–251, 367–372)
- **Problem:** `/achievement-passport/publish` and `/achievement-passport/update` pass `req.body?.source` into `deps.buildOwnerSnapshot(...)`. While `publicProjection.ts` sanitizes types, lengths, URLs, and bounds, any client-supplied metrics in `source` (not cross-checked against authoritative Firestore docs) could allow a user to publish inflated self-reported counts on their own public snapshot.
- **Evidence:** `req.body?.source as PassportSourceInput | undefined` at lines 249 and 370.
- **Recommended Fix:** For authenticated users with Unified RPG / Firestore records, derive `level`, `overallXp`, `rankStageId`, and verified counts directly from server Firestore state inside `defaultBuildOwnerSnapshot`, ignoring untrusted client overrides for canonical metrics.
- **Acceptance Criteria:** Publishing a Passport with tampered `req.body.source.overallXp` still publishes the server-verified XP and rank.

### PASS-03 (P3) — QR & Public Portal Live Browser E2E Coverage Gap
- **File:** `e2e/` (`test/achievement_passport.test.ts` covers API & unit checks)
- **Problem:** Unit and API router tests pass (21 assertions in `test/achievement_passport.test.ts`), but there is no Playwright E2E test scanning/opening `/passport/<token>` end-to-end against a live server + Firestore emulator.
- **Recommended Fix:** Add an emulator-backed Playwright E2E spec covering `publish -> open /passport/:token -> rotate -> old token 404 -> revoke -> 404`.
- **Acceptance Criteria:** E2E passes deterministically in CI.

---

## 3. Executed Tests
- `test/achievement_passport.test.ts` (21 tests): **21 passed, 0 failed** (verified token entropy/hashing, allowlist projection, visibility validation, `404`/`405`/`401`/`503` responses, publish/update/rotate/revoke lifecycle, cross-owner isolation, and zero-Firestore public components).
