# FocusFlow Digital Wellbeing 2.0 — Release Candidate Manifest

**Baseline Commit:** `ae0d6917583bcd8048d25583fc6514e7f30df74c` (`main` + local Phase 1–11 RC changes)  
**Audit Date:** 2026-11-30  

| Component | Artifact | Version | Platform | Verification | Release Status |
|---|---|---|---|---|---|
| Web application | `dist/index.html` (`5.0K`), `api/index.js` (`808K`) | `1.8.0` | Web / Node 22 | `npm run build`, `npm test` (`1222` passed, `0` failed, `43` Emulator skipped) | **VERIFIED — READY** |
| Chrome extension | `public/focusflow-wellbeing-chrome.zip` (`61K`, `12` files) | `2.0.0` | Chrome MV3 | Static archive/secret audit + live Chrome for Testing `158.0.8127.88` E2E | **VERIFIED — READY** (store ID pending publication) |
| Edge extension | `public/focusflow-wellbeing-edge.zip` (`61K`, `12` files) | `2.0.0` | Edge MV3 | Static archive/secret audit + `nativeClient` unit tests; live Edge E2E **NOT RUN** | **PARTIALLY VERIFIED — NOT READY** |
| macOS Desktop Companion | `desktop-companion/src-tauri/target/release/bundle/macos/FocusFlow Digital Wellbeing.app` (`11.62 MiB`) | `2.0.1` | macOS `arm64` | `cargo check`, `cargo test` (`7/7`), live Chrome for Testing E2E | **VERIFIED (unsigned local RC) — READY for RC review** (signing/notarization pending) |
| Windows Desktop Companion | `desktop-companion/src-tauri/` + `desktop-companion/windows-validation/` | `2.0.1` | Windows 10/11 | Source audit + `wellbeing_installer.test.ts`; Windows build/runtime **NOT RUN** | **NOT RUN — NOT READY** |
| Native Messaging Host Manifests | `desktop-companion/native-messaging/com.focusflow.wellbeing.{chrome,edge}.json` | `ff-wb-2.0` | macOS / Windows | Dev scripts verified; production manifests retain store ID placeholders | **BLOCKED on Store IDs** |
| Firebase & Firestore Rules | `docs/DIGITAL_WELLBEING_FIRESTORE_RULES_PROPOSAL.rules` (prod `firestore.rules` unchanged) | `schemaVersion: 2` | Firebase | `npm run test:all-rules` (`29/29` passed in Firestore Emulator) | **VERIFIED — READY for authorized rules review** |

