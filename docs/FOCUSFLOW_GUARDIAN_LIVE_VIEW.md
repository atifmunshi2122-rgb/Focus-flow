# FocusFlow Guardian — Stage 3.3: Live Screen Sharing & Live Camera View Architecture

## 1. Phase 0 Audit: Platform Mismatch Fix (`PWA · MACINTEL`)

### Root Cause
During browser testing, a Guardian created a pairing session with `targetPlatform: 'android'` in `GuardianDevicesView.tsx` and pasted the manual code into the browser's **"Approve Pairing on This Device"** form (which submits `platform: 'pwa'` and `osVersion: navigator.platform` = `MacIntel`). Because `approveDevicePairing` in `server/guardianService.ts` did not verify `session.targetPlatform === input.platform`, it registered a `PWA · MACINTEL` device with `PAIRED` status under an Android pairing session.

### Resolution
1. **Strict Target Platform Enforcement (`server/guardianService.ts`)**: `approveDevicePairing` now enforces `session.targetPlatform === input.platform` and rejects mismatches with `400 PLATFORM_MISMATCH`.
2. **Browser OS Spoof Guard**: If `input.platform === 'android'`, desktop browser `osVersion` strings (`MacIntel`, `Win32`, `X11`) are rejected (`400 INVALID_PLATFORM_CONTEXT`).
3. **PWA UI Clarification (`GuardianDevicesView.tsx`)**: The in-browser approval form clearly states it approves **Web / PWA** sessions only; Android sessions must be approved inside the Android Companion app.
4. **Live View Capability Gate**: `screen_share` and `camera_view` requests are strictly rejected (`400 UNSUPPORTED_PLATFORM_FOR_LIVE_VIEW`) for `pwa` devices; only verified `android` devices with active heartbeats (`status === 'connected'`) can host Live View sessions.

## 2. Real-Time WebRTC Architecture

```
┌─────────────────────────┐    HTTPS (Auth + Device Secret)    ┌──────────────────────────────────┐
│  FocusFlow Guardian PWA │ ◀────────────────────────────────▶ │  FocusFlow Guardian Backend      │
│  (RTCPeerConnection)    │    POST /live-sessions             │  (server/guardianService.ts)     │
│  • GuardianLiveView     │    POST /live-sessions/:id/signal  │  • Session state machine         │
│  • GuardianLivePlayer   │    GET  /live-sessions/:id         │  • Ephemeral TURN creds (HMAC)   │
└────────────▲────────────┘                                    └────────────────▲─────────────────┘
             │                                                                  │
             │ DTLS-SRTP Video-Only Media (P2P / STUN / TURN)                   │ HTTPS Signaling
             │ (Never relayed through Express or Firestore)                     │
             ▼                                                                  ▼
┌─────────────────────────┐                                    ┌──────────────────────────────────┐
│  Android Companion      │ ◀──────────────────────────────────│  Cloud Firestore (Server-Only)   │
│  • MediaProjection      │   Explicit per-session user consent│  • guardianLiveSessions          │
│  • Camera2Capturer      │   + Foreground Service Notification│  • guardianAuditEvents           │
│  • WebRTC VideoTrack    │                                    └──────────────────────────────────┘
└─────────────────────────┘
```

## 3. Independent Session Types

### `screen_share` (Android `MediaProjection`)
- Uses `MediaProjectionManager.createScreenCaptureIntent()` for **every** new session (never reuses a `MediaProjection` token across sessions, complying with Android 14+).
- Starts `GuardianScreenCaptureService` (`foregroundServiceType="mediaProjection"`, `FOREGROUND_SERVICE_MEDIA_PROJECTION`) **only after** explicit in-app acceptance AND Android system consent.
- Registers `MediaProjection.Callback.onStop()` and screen-lock/off broadcast handling (`ACTION_SCREEN_OFF`) to immediately tear down `VirtualDisplay`, `SurfaceTextureHelper`, `ScreenCapturerAndroid`, and `PeerConnection` on Android 14/15+.
- Never bypasses `FLAG_SECURE` or protected content.

### `camera_view` (Android `Camera2Capturer` / Camera)
- Video-only (`audio` disabled, no `RECORD_AUDIO` permission).
- Requires explicit in-app user acceptance **and** runtime `Manifest.permission.CAMERA` grant.
- Starts `GuardianCameraCaptureService` (`foregroundServiceType="camera"`, `FOREGROUND_SERVICE_CAMERA`) only from visible user interaction (never covertly from background).
- Shows a live local preview on the Android device alongside a visible `Camera sharing active` notification with a **Stop** action and front/back camera switcher.
- Defaults to conservative mobile bandwidth: **480p @ 15 FPS** (adapts via WebRTC `RtpSender` parameters).

## 4. STUN / TURN Credential Security

- Public STUN (`stun:stun.l.google.com:19302`) is used for direct P2P traversal.
- When `TURN_URL` and `TURN_SECRET` are configured on the server, `createEphemeralTurnCredentials()` generates short-lived (15-minute TTL) RFC 5389/TURN-REST HMAC-SHA1 credentials per authorized session.
- Permanent TURN credentials are **never** embedded in the PWA or Android app.

## 5. Backend Endpoints & Session State Machine

- `POST /api/guardian/live-sessions` — Guardian creates a `screen_share` or `camera_view` request (`status: 'requested'`, 2-minute accept window, 30-minute max live window).
- `GET /api/guardian/live-sessions` — List active/recent live sessions for a family (or incoming requests for a companion device).
- `GET /api/guardian/live-sessions/:sessionId` — Poll/fetch session status, ICE servers, and signaling messages (offer/answer/ICE candidates).
- `POST /api/guardian/live-sessions/:sessionId/respond` — Device holder explicitly accepts (`accepted` / `connecting`) or rejects (`rejected`), or reports `permission_required`.
- `POST /api/guardian/live-sessions/:sessionId/signal` — Exchange SDP `offer`, SDP `answer`, or `ice_candidate` between verified requester and verified device owner.
- `POST /api/guardian/live-sessions/:sessionId/heartbeat` — Keepalive while `connecting`/`live` (auto-expires stale sessions).
- `POST /api/guardian/live-sessions/:sessionId/end` — Immediate termination by Guardian or Device user (`ended` / `revoked` / `failed`).
- `DELETE /api/guardian/families/:familyId/live-sessions` — Clear historical live-session metadata (owner/guardian only).
- `POST /api/guardian/live-sessions/:sessionId/screenshot` — Single-use upload of an approved one-shot screenshot (or `capture_blocked` status for `FLAG_SECURE` / protected content).
- `GET /api/guardian/live-sessions/:sessionId/screenshot` — Retrieve ephemeral screenshot (5-minute TTL, in-memory only, never persisted to Firestore).
- `DELETE /api/guardian/live-sessions/:sessionId/screenshot` — Clear ephemeral screenshot immediately.

## 6. Stage 3.3 Addendum: Live Microphone & On-Demand Screenshot

- **`microphone_audio` (`GuardianMicrophoneService`)**: `FOREGROUND_SERVICE_MICROPHONE`, runtime `RECORD_AUDIO`, foreground-only start (Android 14+ compliant), independent from `camera_view` (default OFF, separate consent), persistent `"Microphone sharing active"` notification with Stop action, viewer Mute/Unmute, zero audio recording.
- **`screenshot` (`GuardianScreenshotService`)**: One-shot `MediaProjection` + `ImageReader` (`FOREGROUND_SERVICE_MEDIA_PROJECTION`), requires explicit per-request approval + fresh Android screen-capture consent, respects `FLAG_SECURE` (`capture_blocked`), immediately releases `VirtualDisplay`, `ImageReader`, and `MediaProjection`.

### Verification Classification
- **Implemented**: Android WebRTC (`ScreenCapturerAndroid`, `Camera2Capturer`, `JavaAudioDeviceModule` audio, `ImageReader` one-shot screenshot), PWA 4-card Live View (`GuardianLiveView`, `GuardianLivePlayer`, `GuardianLiveSessionControls`, `GuardianLiveSessionHistory`), backend signaling & ephemeral screenshot endpoints, Firestore rules.
- **Build Verified**: `npm run typecheck` & `npm run build` (PWA + serverless bundle).
- **Integration Tested**: `test/guardian_stage3_3.test.ts`, `test/guardian_stage3_3_addendum.test.ts`, `npm run test:all-rules`, and `npm test`.
- **Physical-Device Verified**: Pending (no physical Android device / `adb` attached in this environment).
