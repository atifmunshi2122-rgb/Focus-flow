# Achievement Passport Firebase Cost & Spark Report

## 1. Firestore Operations Per Action

| Action | Firestore Reads | Firestore Writes | Firestore Deletes | Notes |
|---|---|---|---|---|
| Normal App Startup | **0** | **0** | **0** | Uses local Hunter state + `clientDataCache` only |
| Open `achievement_passport` Tab | **0** | **0** | **0** | Zero listeners, zero `firestoreService` calls |
| `Check Passport Status` (Explicit Click) | **1** | **0** | **0** | Point lookup on `users/<uid>/privateSettings/achievementPassport` |
| `Publish` / `Rotate QR` | **1** (tx) | **2** (tx) | **0–1** (tx) | Updates owner doc + creates new public doc (+ deletes old hash if present) |
| `Update Snapshot` | **1** (tx) | **2** (tx) | **0** | Updates existing public doc in place |
| `Revoke` | **1** (tx) | **1** (tx) | **0–1** (tx) | Marks owner inactive + deletes public lookup doc |
| Public QR Scan (`GET /api/public/achievement-passport/:token`) | **1** | **0** | **0** | Single point lookup by `tokenHash`; non-GET returns 405 with 0 reads |

## 2. Spark Compliance Guarantees

- Zero `onSnapshot` listeners.
- Zero polling.
- Zero per-scan Firestore writes.
- `firestore.rules` untouched.
