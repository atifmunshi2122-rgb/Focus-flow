# FocusFlow Guardian — Stage 1 Architecture & Safety Audit

> **Status:** Stage 1 (PWA Foundation Only)  
> **Branch:** `feat/focusflow-guardian-foundation`  
> **Package Version:** `1.8.0`

## 1. Stage 1A — Verified Repository Safety Audit

### 1.1 Navigation & Routing Architecture
- **State & Hash/Query Routing:** `src/context/AppContext.tsx` defines `NavTab` (union of all workspace tabs), `VALID_NAV_TABS`, and `resolveNavTabFromLocation(search, hash)` supporting `#<tab>` hash routes and `?tab=<tab>` query parameters.
- **Desktop Navigation:** `src/components/layout/Sidebar.tsx` renders `navItems` grouped by collapsible sections (`Overview`, `Focus & Productivity`, `Wealth & Finance`, `System & Intelligence`, `Data & Integrations`).
- **Main Route Rendering:** `src/App.tsx` lazily loads workspace views using `lazyWithRetry(...)` inside `<Suspense>` and `<LazyChunkErrorBoundary>`.
- **Mobile Navigation:** `src/App.tsx` renders 4 primary bottom tabs (`PRIMARY_MOBILE_TABS`: `dashboard`, `focus`, `tasks`, `finance`) plus a 5th `More` overflow sheet (`MOBILE_MORE_SECTIONS` + `MOBILE_ACTIVE_TAB_META`).

### 1.2 Authentication & Backend Architecture
- **Frontend Auth:** Firebase Authentication (`src/lib/firebase.ts`, `src/context/AppContext.tsx`) with Google Sign-In and guest fallback.
- **Express Backend & Serverless Entry:** `server.ts` mounts `apiRouter` (`server/routes.ts`) under `/api`, wrapped by `securityHeaders` and `corsHandler` (`server/security.ts`). `server/serverless.ts` exports the Vercel serverless handler (`api/index.js`).
- **API Auth Middleware:** `requireUserContext` (`server/auth.ts`) verifies Firebase ID tokens via `firebaseAdmin.ts` and enforces user isolation.
- **Push Notifications:** `server/routes/pushRoutes.ts` and `server/integrations/pushNotificationService.ts` manage FCM device registration (`/api/devices/fcm/*`) and notifications (`/api/notifications/*`), requiring authenticated non-guest users and Firebase Admin credentials.

### 1.3 Firestore Ownership & Security Rules
- `firestore.rules` enforces strict `isOwner(userId)` isolation on `users/{userId}/...` subcollections, including `digitalWellbeing/settings` and `digitalWellbeing/dailySummaries/days/{dateKey}`.
- Shared collections (`sharedVaults`, `study_squads`, `study_dms`) enforce membership and role checks.
- Stage 1 introduces **zero changes** to `firestore.rules` and **zero weakening** of existing ownership boundaries.

### 1.4 PWA Manifest, Service Worker & Offline Behavior
- **Manifest (`public/manifest.webmanifest`):** Defines `start_url: "/"`, `display: "standalone"`, `share_target`, and 4 `shortcuts` (`focus`, `expense`, `task`, `study`).
- **Service Worker (`public/sw.js`):** Versioned caches (`focusflow-shell-v3`, `focusflow-assets-v3`). Explicitly **skips** cross-origin requests and `/api/*` requests so authenticated financial/personal API responses are never cached.
- **Registration (`src/main.tsx`):** Unregisters SW in `DEV` and registers `/sw.js` in production.
- **Protection Guarantee:** Stage 1 leaves `public/manifest.webmanifest`, `public/sw.js`, and `src/main.tsx` untouched.

### 1.5 Digital Wellbeing & Companion Integrations
- **Chrome Extension (`chrome-extension/`):** Tracks browser tab activity and syncs via strict-origin `window.postMessage` bridge (`FocusWellbeingMonitor.tsx`) and `/api/wellbeing/connect/*`.
- **Desktop Companion (`desktop-companion/`):** Tauri native messaging host for Chrome/Edge companion validation.
- **Native Mobile:** No Android (`android/`) or iOS (`ios/`) native project currently exists in the repository; therefore native device controls are represented honestly as `permission_required`, `entitlement_required`, `conditional`, or `unsupported` in the capability registry until native stages are built.

### 1.6 Reusable UI Components & Design Tokens
- Shared primitives in `src/components/ui/ThemePrimitives.tsx` (`ThemeCard`, `ThemeBadge`, `ThemeButton`) and `src/components/ui/MotionPrimitives.tsx` (`MotionPage`, `useMotionPreferences`).
- CSS variables (`--ff-surface`, `--ff-surface-subtle`, `--ff-border-color`, `--ff-text-primary`, `--ff-text-secondary`, `--ff-text-muted`, `--ff-accent`, `--ff-accent-text`) preserve light/dark and preset theme consistency.

---

## 2. Stage 1 Implementation Plan & Architecture Decisions

1. **Isolated Module (`src/components/guardian/`):**
   - `types.ts`: Defines the 13 Guardian sections, capability status enum (`supported`, `permission_required`, `entitlement_required`, `conditional`, `unsupported`, `unavailable`, `error`), and zero-fabrication state types.
   - `capabilityRegistry.ts`: Central typed registry evaluating actual PWA runtime permissions (Notification API, Geolocation API, Service Worker availability) without requesting hidden permissions, while accurately documenting Android, iOS, and Windows native companion requirements.
   - `GuardianEmptyState.tsx`: Honest empty-state component (zero fake device counts, screen-time stats, family members, or coordinates).
   - `GuardianCapabilities.tsx`: Platform capability matrix UI (`Existing PWA`, `Android`, `iOS`, `Windows`) that never renders active controls for unsupported capabilities.
   - `GuardianNavigation.tsx`: Responsive 13-section navigation rail (desktop sidebar rail + mobile/tablet horizontal pill bar).
   - `GuardianOverview.tsx`: Guardian introduction, live detected device/family empty overview, capability status summary, quick section navigation, setup guidance, and explicit consent/privacy commitments.
   - `GuardianModuleView.tsx`: Root lazy-loaded workspace integrating all 13 sections cleanly.
2. **Navigation Integration:**
   - Add `'guardian'` to `NavTab` and `VALID_NAV_TABS` (`src/context/AppContext.tsx`).
   - Add `FocusFlow Guardian` to `Sidebar.tsx` (`Focus & Productivity` section).
   - Lazy-load `GuardianModuleView` in `src/App.tsx` and add `guardian` to `MOBILE_MORE_SECTIONS` while keeping `PRIMARY_MOBILE_TABS` untouched.
3. **Privacy & Safety Guarantees:**
   - Zero hidden camera/mic/screen recording, zero covert location tracking, zero password/message collection, and complete isolation from Finance, Study OS, Tasks, and Google Sheets.

