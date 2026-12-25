# Achievement Passport Security Review

## 1. Token & Storage Security

- **Bearer Token**: 32-byte CSPRNG (`ffp_` + base64url) in `server/achievementPassportToken.ts`.
- **Server Storage**: Only SHA-256 hex digest (`tokenHash`) is stored in Firestore (`users/<uid>/privateSettings/achievementPassport` and `publicAchievementPassports/<tokenHash>`). Raw tokens are never stored in Firestore or logs.
- **Owner Recovery (`GET /api/achievement-passport/status`)**: Authenticated, non-guest owner-only endpoint. Reads only `users/<uid>/privateSettings/achievementPassport` and returns `{ active, publishedAt, updatedAt }` — never returns `token` or `tokenHash`.
- **Recovery Flow**: If browser storage is cleared while `active: true`, the owner can trigger `Check Passport Status` and either **Rotate & Recover QR** (atomically invalidating the previous token) or **Revoke Public Passport** (with explicit confirmation).

## 2. Public Origin & Referrer Protection

- **Origin Validation (`resolvePublicOrigin`)**: Prefers configured `APP_URL` / `PUBLIC_APP_ORIGIN` / `VERCEL_PROJECT_PRODUCTION_URL`. Otherwise validates `Host` against allowlisted hostnames (`localhost`, `127.0.0.1`, `*.vercel.app`, `*.web.app`, `*.firebaseapp.com`, or `ALLOWED_PUBLIC_ORIGINS`) and rejects untrusted/attacker-controlled hosts with HTTP `400`.
- **Avatar Referrer Protection**: External avatar `<img>` elements in `PublicAchievementPassportView.tsx` and `AchievementPassportModuleView.tsx` set `referrerPolicy="no-referrer"` and only accept `https://` or `/assets/` URLs.
- **Public API Headers**: `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.

## 3. Rate Limiter Limitation

- The public `rateLimiter` (`30` requests / `60s`) uses **in-memory process state**. On Vercel serverless, limits are best-effort per warm function instance and are **not** globally shared across cold-started instances. This avoids adding per-scan Firestore writes on the Spark plan.
