# Achievement Passport 3.0 — Privacy & Security Audit

## Security Controls Verified

- **Read-only public portal:** `PublicAchievementPassportView.tsx` performs a single `GET /api/public/achievement-passport/:token` with `credentials: 'omit'` and `cache: 'no-store'`.
- **Zero private SDK exposure:** All 12 Passport 3.0 public/shared components have zero imports of `firestoreService`, `onSnapshot`, or `AppContext` (verified by Test 19).
- **Strict allowlist projection:** Unknown fields (e.g., `email`, `privateStudyNotes`, `uid`, finance data, diary, mistakes) are stripped by `buildPublicPassportProjection()`.
- **Opt-in defaults for new sections:** `rankShowcase`, `rankHistory`, `personalRecords`, `academicArchive`, and `expandedStats` all default to `false` and are excluded unless explicitly enabled by the owner.
- **Referrer protection:** External avatar `<img>` tags keep `referrerPolicy="no-referrer"`.
- **Asset safety:** `RankArtworkLoader` rejects external URLs and path traversal (`..`), allowing only validated `/assets/` paths when `assetAvailable === true`.
- **Data honesty:** Missing historical rank transitions, missing unlock dates, and missing focus durations are never fabricated.
- **Token & rules unchanged:** `server/achievementPassportToken.ts`, `server/routes/achievementPassport.routes.ts`, and `firestore.rules` were not modified.

## Firebase Spark Cost Impact

- **New Firestore collections:** `0`
- **New Firestore listeners:** `0`
- **Extra reads/writes on Passport 3.0 UI:** `0` (all filtering, searching, and timeline expansion run client-side against the single fetched snapshot).
