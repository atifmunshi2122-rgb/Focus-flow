# FocusFlow Achievement Passport — Security Review

## Threat Model & Implemented Mitigations

| Risk | Mitigation | Verification |
|---|---|---|
| Token guessing / enumeration | 32-byte `crypto.randomBytes(32)` base64url token prefixed with `ffp_` (`/^ffp_[A-Za-z0-9_-]{40,64}$/`). | Unit test #1 |
| Database leak exposing active share URLs | Raw token is **never** stored in Firestore. Only `SHA-256(token)` (`tokenHash`) is stored as the document ID in `publicAchievementPassports/{tokenHash}` and inside `users/{uid}/privateSettings/achievementPassport`. | Unit test #4 |
| Private data leakage (email, UID, finance, tasks, journals, mistakes, memory) | Strict allowlist projection (`buildPublicPassportProjection`) drops all unapproved keys, clamps counts, strips control characters, caps achievements at 40 and milestones at 20, formats dates to `YYYY-MM` only, and enforces a 25 KB payload ceiling. | Unit test #2 |
| XSS / SSRF via avatar URL | `safePassportAvatarUrl` accepts only `https://` URLs or local `/assets/` paths without `..`; rejects `javascript:`, `data:`, and `http://`. | Unit test #2 |
| Token status oracle / method tampering | Malformed, unknown, and revoked tokens all return an identical generic `404` (`{ error: 'Achievement Passport unavailable.' }`). Non-GET verbs on `/api/public/achievement-passport/:token` return `405` with `Allow: GET`. | Unit tests #4, #5 |
| Caching / referrer leakage of capability URL | Public GET responses explicitly set `Cache-Control: no-store` and `Referrer-Policy: no-referrer`. Rate limited via `rateLimiter` (30 req/min/IP). | Unit test #4 |
| Unauthorized or guest publishing | Owner routes require authenticated non-guest Firebase user context; unauthenticated and guest sessions (`isGuest`, `usr_guest*`, `gst_*`) receive `401`. | Unit test #6 |
| Cross-owner modification or revocation | Owner mutations operate strictly on `users/{req.auth.userId}/privateSettings/achievementPassport` inside a Firestore transaction; Owner A cannot read, rotate, or revoke Owner B's passport. | Unit test #8 |
| Ephemeral or insecure fallback when Admin SDK is unconfigured | `checkStorage` fails closed with `503` when `hasServiceAccountCredentials()` is false or Admin Firestore is unavailable. Never falls back to ephemeral local JSON or client-readable user docs. | Unit test #9 |
| Client-side private context exposure on public page | `/passport/:token` short-circuits before `AppProvider` and `configurationError`; `PublicAchievementPassportView` has zero imports of `AppContext` or `firestoreService`. | Static test #10 |

## Remaining Operational Note
- Production deployment requires valid Firebase Admin service account credentials in the serverless runtime environment so `hasServiceAccountCredentials()` returns `true`; otherwise endpoints intentionally fail closed with `503`.
