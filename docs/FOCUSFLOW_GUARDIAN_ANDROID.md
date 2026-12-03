# FocusFlow Guardian — Stage 3: Android Companion Architecture

## 1. System Architecture

FocusFlow Guardian uses a **hub-and-companion** architecture:

- **Central Guardian Dashboard**: Existing FocusFlow & Finance PWA (`src/components/guardian/`), served from the existing Firebase + Express/Vercel deployment.
- **Shared Identity & Backend**: Existing Firebase Authentication project and Express API (`server/routes/guardianRoutes.ts`, `server/guardianService.ts`). No separate Firebase project is created.
- **Android Companion (`android-guardian/`)**: Native Kotlin Android application providing `UsageStatsManager` insights, explicit Usage Access onboarding, Keystore-backed credential storage, and `WorkManager` periodic synchronization.

```
┌───────────────────────────┐        HTTPS + Firebase ID Token         ┌──────────────────────────────────┐
│  Android Companion App    │ ───────────────────────────────────────▶ │  FocusFlow Guardian Backend      │
│  (android-guardian/)      │   + Device Session Secret (X-Device-...) │  (server/routes/guardianRoutes)  │
│                           │                                          │  (server/guardianService.ts)     │
│  • UsageStatsManager      │ ◀─────────────────────────────────────── │                                  │
│  • Keystore SecureStore   │        JSON Workspace / Ack / Revoke     │  • SHA-256 secret verification   │
│  • WorkManager Sync       │                                          │  • Idempotent daily usage upsert │
│  • Offline Pending Queue  │                                          │  • Family & device ownership     │
└───────────────────────────┘                                          └───────────────┬──────────────────┘
                                                                                       │
                                                                                       ▼
┌───────────────────────────┐        Firestore / Guardian API          ┌──────────────────────────────────┐
│  FocusFlow PWA Dashboard  │ ◀─────────────────────────────────────── │  Cloud Firestore (Server-Written)│
│  • Screen Time            │                                          │  • guardianDevices               │
│  • App Insights           │                                          │  • guardianDeviceUsageDaily      │
│  • My Devices             │                                          │  • guardianAuditEvents           │
└───────────────────────────┘                                          └──────────────────────────────────┘
```

## 2. Authentication & Device Credential Model

1. **User Authentication**: The Android device authenticates the user via Firebase Auth ID token (or enters an authenticated session token from their FocusFlow account) — never with embedded Firebase Admin SDK or service-account credentials.
2. **Stage 2 Pairing Reuse**: The Guardian initiates a 10-minute single-use pairing session in the PWA (`POST /api/guardian/families/:familyId/pairing-sessions`). The Android companion scans the QR code or enters the manual pairing code and calls `POST /api/guardian/pairing/approve` with explicit consent (`consentAccepted: true`).
3. **Device Session Secret**: On approval, the backend issues a high-entropy `deviceSessionSecret` (stored in the backend only as a SHA-256 hash `deviceSessionHash`). The Android app stores `deviceId`, `familyId`, and `deviceSessionSecret` in **Android Keystore-backed `EncryptedSharedPreferences`** (`AES256_GCM` + `MasterKey`).
4. **Every Companion Request**: Verified against:
   - Authenticated Firebase user (`req.auth.userId`, non-guest)
   - Device existence & `ownerUid === actor.uid`
   - Active family membership (`guardianMemberships`)
   - Non-revoked device status (`status !== 'revoked'`)
   - Constant-time SHA-256 check on `deviceSessionSecret`

## 3. Android Permissions & Privacy Boundaries

### Required Permissions
- `android.permission.INTERNET` — Communicate with FocusFlow Guardian APIs.
- `android.permission.ACCESS_NETWORK_STATE` — `WorkManager` network constraint checks.
- `android.permission.PACKAGE_USAGE_STATS` (protected signature/appops permission) — Read aggregated foreground app usage via `UsageStatsManager` **only after explicit user grant in System Settings (`Settings.ACTION_USAGE_ACCESS_SETTINGS`)**.

### Package Visibility (Android 11+ / API 30+)
- Uses `QUERY_ALL_PACKAGES` only if Google Play policy permits, OR resolves installed launchable app labels via `PackageManager.queryIntentActivities(MAIN/LAUNCHER)` + `getApplicationInfo` fallback to package name when visibility is restricted. Our manifest declares `<queries>` for `Intent.ACTION_MAIN` + `Intent.CATEGORY_LAUNCHER` (Play-policy friendly, avoids broad `QUERY_ALL_PACKAGES` unless explicitly needed).

### Strictly Excluded (Never Collected)
- Message content, notifications text, keystrokes/passwords
- Browser history or URLs
- Screenshots, screen recording, camera, or microphone
- Background GPS location
- Device Owner / Accessibility Service / hidden stealth mode

## 4. Usage Data Model (`guardianDeviceUsageDaily`)

Aggregated daily records keyed deterministically as `${deviceId}_${dateStr}` (e.g., `gdev_abc123_2026-12-02`) for idempotent synchronization:

- `id`: `${deviceId}_${dateStr}`
- `familyId`: Family ID (derived server-side from verified device record, never trusted from client)
- `deviceId`: Verified Guardian device ID
- `ownerUid`: Device owner UID
- `dateStr`: `YYYY-MM-DD` (device local calendar date)
- `timezone`: IANA timezone string (e.g. `Asia/Kolkata`)
- `totalForegroundMs`: Total foreground usage duration in milliseconds (clamped `>= 0`, `<= 86_400_000`)
- `firstObservedAt`: ISO timestamp of earliest foreground usage on `dateStr` (nullable)
- `lastObservedAt`: ISO timestamp of latest foreground usage on `dateStr` (nullable)
- `apps`: Top N (max 50) aggregated per-app summaries:
  - `packageName`: Android application ID (e.g. `com.google.android.youtube`)
  - `appName`: Human-readable label when resolvable, else sanitized package name
  - `foregroundMs`: Foreground duration in ms
  - `category`: Reliable Android `ApplicationInfo.category` mapping (`productivity`, `social`, `video`, `games`, `education`, `communication`, `other`, or `unknown`) — only populated when metadata exists
  - `lastUsedAt`: ISO timestamp (nullable)
- `idempotencyKey`: Client sync key (e.g. `${deviceId}:${dateStr}:${bucketHash}`)
- `aggregatedAt`: ISO timestamp when Android computed the summary
- `syncedAt`: Server ISO timestamp when persisted

### Data Retention & Deletion
- Revoking a device (`POST /api/guardian/devices/:deviceId/revoke`) immediately blocks future syncs (`DEVICE_REVOKED`).
- Deleting/clearing usage data (`DELETE /api/guardian/devices/:deviceId/usage`) allows the device owner or family owner/guardian to purge stored `guardianDeviceUsageDaily` records for that device.

## 5. Backend Endpoints (Stage 3 Additions)

- `POST /api/guardian/devices/:deviceId/capabilities` — Register Android platform capabilities, OS/SDK version, and Usage Access permission state (`granted` | `denied` | `unknown`).
- `POST /api/guardian/devices/:deviceId/usage-sync` — Idempotent upload of aggregated daily usage summaries (supports batch of up to 14 days for offline catch-up).
- `GET /api/guardian/families/:familyId/usage` — Query daily usage history, today's total, trends, and per-app insights for a family (optional `?deviceId=...&days=14`).
- `DELETE /api/guardian/devices/:deviceId/usage` — Delete stored usage history for a device (owner or family guardian/owner).

## 6. Background Sync (`WorkManager`)

- **PeriodicWorkRequest**: Runs every 6 hours (or user-configured 2–12h interval, respecting Android's 15-minute minimum and Doze/App Standby) with `NetworkType.CONNECTED` constraint.
- **Exponential Backoff**: `BackoffPolicy.EXPONENTIAL` starting at 30 seconds for transient network/5xx errors.
- **Offline Queue**: Failed sync payloads are stored in a bounded local pending-sync queue (max 30 daily snapshots) and replayed idempotently on next connection.
- **Revocation Handling**: If the server returns `403 DEVICE_REVOKED`, the worker stops retrying, marks local state as `revoked`, and clears the pending queue.

## 7. Firebase Android Setup & Real-Device Checklist (Stage 3.2)

- **Firebase Project ID**: `focus-flow-by-atif`
- **Release Application ID**: `com.focusflow.guardian`
- **Debug Application ID**: `com.focusflow.guardian.debug`
- **Local Config File (Git-ignored)**: `android-guardian/app/google-services.json`

### Steps to Enable Native Auth on a Physical Device
1. Open Firebase Console → Project `focus-flow-by-atif` → **Project settings** → **Add app** → **Android**.
2. Register `com.focusflow.guardian.debug` (for debug builds) and `com.focusflow.guardian` (for release builds) with your keystore SHA-1 and SHA-256 fingerprints.
3. Enable **Email/Password** and **Google** sign-in providers under **Authentication → Sign-in method** (matching the FocusFlow PWA identity).
4. Download `google-services.json` and place it at `android-guardian/app/google-services.json` (excluded from Git via `android-guardian/.gitignore`).
5. Connect a physical Android device (`adb devices -l`), build and install (`./gradlew :app:installDebug`), then verify QR pairing, Usage Access toggle, real `UsageStatsManager` sync, PWA Screen Time / App Insights, device revocation, and usage history deletion.
