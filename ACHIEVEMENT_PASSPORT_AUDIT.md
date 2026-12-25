# FocusFlow Achievement Passport — Architecture & Implementation Audit

## Scope & Summary
Implemented the **FocusFlow Premium Achievement Passport** as an opt-in, read-only public QR showcase built on a strict allowlist snapshot model, cryptographic hashed tokens, and server-only Firebase Admin SDK persistence.

## Architecture Decisions
- **Standalone Public Route (`/passport/:token`):** `src/App.tsx` checks `window.location.pathname` against `/^\/passport\/([^/?#]+)\/?$/` **before** `configurationError` and **before** `AppProvider`, lazy-loading `PublicAchievementPassportView`. Public visitors never mount the private FocusFlow shell, auth context, or Firestore client SDK.
- **Vercel SPA Rewrite Compatibility:** Existing `vercel.json` already routes `/api/(.*)` to `/api/index.js` and `/((?!api/|assets/).*)` to `/index.html`, so `/passport/:token` works without editing `vercel.json`.
- **Router Mount Separation (`server/routes/index.ts`):**
  - `achievementPassportPublicRouter` (`GET /api/public/achievement-passport/:token`) is mounted **before** `requireUserContext`.
  - `achievementPassportOwnerRouter` (`POST /api/achievement-passport/{publish,update,rotate,revoke}`) is mounted **after** `requireUserContext` and additionally rejects guest sessions (`isGuest`, `usr_guest*`, `gst_*`).
- **Truthful Metric Provenance (`metricTrust: 'owner-published'`):** Because FocusFlow Hunter System state is stored local-first (`ff_hunter_system_v1_<uid>`), every published snapshot explicitly stamps `metricTrust: 'owner-published'` and the public view displays `"Owner-published FocusFlow snapshot"` rather than claiming server-verified metrics.
- **Owner Controls (`AchievementPassportQrCard.tsx`):** Mounted in the `status` tab of `HunterSystemView.tsx`. Sharing starts **OFF** by default, builds its preview and publish payload from already-loaded local Hunter state + user profile (zero new Firestore reads), renders QR codes via the existing `qrcode` package, and stores the owner's local QR link reference in `localStorage` with clear browser-storage disclosure.
- **Public Presentation (`PublicAchievementPassportView.tsx`):** Styled using the 5 registered `GameThemeId` palettes (`solo_leveling`, `jujutsu_kaisen`, `soulsborne`, `cyberpunk`, `minimal_rpg`), respects `useReducedMotion()` via `motion/react`, and provides semantic headings, keyboard accessibility, and retry handling.

## Files Created & Modified
- **Created:**
  - `src/features/achievement-passport/types.ts`
  - `src/features/achievement-passport/publicProjection.ts`
  - `server/achievementPassportToken.ts`
  - `server/routes/achievementPassport.routes.ts`
  - `src/components/gamification/PublicAchievementPassportView.tsx`
  - `src/components/gamification/AchievementPassportQrCard.tsx`
  - `test/achievement_passport.test.ts`
- **Modified:**
  - `server/routes/index.ts`
  - `src/lib/api.ts`
  - `src/App.tsx`
  - `src/components/gamification/HunterSystemView.tsx`
  - `api/index.js` (rebuilt serverless bundle from `npm run build`)
- **Untouched (Verified):** `firestore.rules`, `vercel.json`, Firebase client/project configs, and `package.json` (zero new dependencies added).
