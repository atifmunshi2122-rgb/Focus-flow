# Achievement Passport Test Report

**Date**: 2026-12-25  
**Test File**: `test/achievement_passport.test.ts`

## 1. Results

- `test/achievement_passport.test.ts`: **15/15 passed, 0 failed, 0 skipped**.
- `npm run typecheck`: **PASS** (0 errors).
- `npm run build`: **PASS** (`dist/assets/AchievementPassportModuleView-B3uNC1x7.js`, `api/index.js` 942.9kb).
- Full `npm test`: **1,339 tests across 244 suites — 1,296 passed, 0 failed, 43 skipped** (pre-existing Firestore-emulator-gated tests).

## 2. Coverage Highlights

- Verified focus minutes calculation (`actualDurationSeconds`, break/manual/interrupted exclusion, unrecorded legacy state omission).
- Hunter verified focus accumulation, `totalCompletedQuests`, `titleUnlockDates` preservation, and `HUNTER_TITLES` rarity.
- Study & Habit aggregates (`clientDataCache`, deleted/duplicate exclusion, no `0%` fabrication).
- Historical items without recorded dates omit `unlockedAtMonth` / `occurredAtMonth`.
- `GET /api/achievement-passport/status` owner-only access, cross-UID isolation, guest 401 rejection, `resolvePublicOrigin` host validation, `referrerPolicy="no-referrer"`, and standalone public route isolation.

## 3. Browser QA Status

- Live browser QR scanning and production Firebase Admin execution were **NOT RUN** in this CLI/sandbox session (no live Firebase Admin service account credentials or interactive browser session).
