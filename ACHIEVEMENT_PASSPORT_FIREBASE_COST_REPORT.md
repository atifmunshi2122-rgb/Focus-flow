# FocusFlow Achievement Passport — Firebase Spark Cost Report

## Spark Quota Compliance Summary
- **Real-time Firestore listeners (`onSnapshot`):** `0`
- **Startup Firestore reads (app load / Hunter tab load):** `0`
- **Background polling or auto-publish loops:** `0`
- **Client-side Firestore SDK calls from Passport UI:** `0` (all persistence is server-side via Firebase Admin SDK on explicit user action)

## Measured Firestore Operations Per Action
Verified via `InMemoryPassportFirestore` operation counters in `test/achievement_passport.test.ts` and transaction inspection of `server/routes/achievementPassport.routes.ts`:

| Operation | Firestore Reads | Firestore Writes | Firestore Deletes | Notes |
|---|---:|---:|---:|---|
| App startup / Hunter Status tab open | 0 | 0 | 0 | Reads only local browser state; sharing is OFF by default. |
| Public QR scan (`GET /api/public/achievement-passport/:token`) | 1 | 0 | 0 | Single point-lookup on `publicAchievementPassports/{tokenHash}`. Malformed tokens fail before Firestore (`0` reads). |
| Owner Publish (`POST /api/achievement-passport/publish`) | 1 | 2 | 0–1 | Single transaction: reads `privateSettings/achievementPassport`, writes new public doc + owner pointer, deletes prior public doc if one existed. |
| Owner Update (`POST /api/achievement-passport/update`) | 1 | 2 | 0 | Single transaction: verifies active `tokenHash`, overwrites same public doc + updates owner `updatedAt`. |
| Owner Rotate (`POST /api/achievement-passport/rotate`) | 1 | 2 | 1 | Single transaction: atomically deletes previous `publicAchievementPassports/{oldHash}`, writes new public doc + updates owner pointer. |
| Owner Revoke (`POST /api/achievement-passport/revoke`) | 1 | 1 | 0–1 | Idempotent transaction: deletes active public doc (if present) and marks owner config `active: false, tokenHash: null`. |

## Spark Tier Headroom
- On Firebase Spark (50,000 reads/day, 20,000 writes/day, 20,000 deletes/day), 1,000 public QR scans consume **1,000 reads (2% of daily free reads)** and **0 writes**.
- Payload cap of **25 KB** per public document keeps storage and network egress minimal.
