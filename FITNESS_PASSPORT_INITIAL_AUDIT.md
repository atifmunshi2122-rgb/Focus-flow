# Fitness Passport & Activity Stamp Collection — Initial Audit

**Date:** 2026-12-24  
**Branch:** `main`  

## Existing Architecture Reused
- `src/lib/homeWorkoutEngine.ts` — `HomeWorkoutStore.sessions`, `customRoutines`, `getTodayKey`
- `src/lib/fitness/sportsActivityEngine.ts` — `SportsStore.sessions` (12 sports + custom)
- `src/lib/fitness/mobilityEngine.ts` — `MobilityStore.history`
- `src/components/fitness/HomeWorkoutHubView.tsx` — primary workout completion hook (`logCompletedRoutine`)
- `src/components/ui/ThemePrimitives.tsx` — `ThemeCard`, `ThemeButton`, `ThemeBadge`, `ThemeInput`, `ThemeModal`

## Persistence & Privacy
- Storage key: `ff_fit_passport_v1_<uid>` (UID-scoped, zero Firestore schema or `firestore.rules` modifications).
- Export strips internal `userId` and private notes.
- Zero AI APIs; all unlock rules are pure deterministic TypeScript.
