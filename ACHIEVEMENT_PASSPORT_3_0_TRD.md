# Achievement Passport 3.0 — Technical Requirements Document (TRD)

## Architecture

Both the standalone public portal (`PublicAchievementPassportView.tsx`) and the In-App Forge live preview (`AchievementPassportModuleView.tsx`) render the single shared `IdentityRevealPanel.tsx` orchestrator.

### New Modules

- `src/components/gamification/passport/artwork/RankArtworkManifest.ts`
- `src/components/gamification/passport/artwork/RankArtworkFallback.tsx`
- `src/components/gamification/passport/artwork/RankArtworkLoader.tsx`
- `src/components/gamification/passport/artwork/RankArtworkFrame.tsx`
- `src/components/gamification/passport/PassportIdentityHero.tsx`
- `src/components/gamification/passport/HunterRankShowcase.tsx`
- `src/components/gamification/passport/PassportProgressionTelemetry.tsx`
- `src/components/gamification/passport/PassportPersonalRecords.tsx`
- `src/components/gamification/passport/PassportAchievementGallery.tsx`
- `src/components/gamification/passport/PassportAcademicArchive.tsx`
- `src/components/gamification/passport/PassportMilestoneChronicle.tsx`
- `src/components/gamification/passport/PassportIdentityShareCard.tsx`

### Data Contract Extensions

- `src/features/achievement-passport/types.ts`: added 5 optional owner-controlled visibility flags (`rankShowcase`, `rankHistory`, `personalRecords`, `academicArchive`, `expandedStats`), all defaulting to `false`.
- `src/features/achievement-passport/publicProjection.ts`: backward-compatible `validateVisibilityOptions()` (original 11 keys required booleans; 5 new keys optional booleans) and strict allowlist projection enforcing the 25 KB payload cap.

### Motion & Performance

- Uses existing `motion/react` dependency and `usePassportMotion()` / `useReducedMotion()`.
- Zero CLS on rank emblem slots via explicit `aspect-square` fixed dimensions.
- Zero extra API calls for milestone expansion (`INITIAL_VISIBLE_COUNT = 5`) or achievement filtering/search.
- Zero new Firestore collections, listeners, or polling loops.
