# FocusFlow Digital Wellbeing 2.0 — External Test Evidence Inventory

**Audit Date:** 2026-11-30  
**Baseline Commit:** `ae0d6917583bcd8048d25583fc6514e7f30df74c` (`main` + frozen Phase 11 RC)  

## 1. Release Candidate Artifact SHA-256 Checksums

| Artifact | SHA-256 |
|---|---|
| `public/focusflow-wellbeing-chrome.zip` | `e5d523a767a5b25e1eb85f0d50673ed8683261bdf26f691373a079ccc9760dc` |
| `public/focusflow-wellbeing-edge.zip` | `e5d523a767a5b25e1eb85f0d50673ed8683261bdf26f691373a079ccc9760dc` |
| `dist/index.html` | `e07727543b47073c6fb3394e73c6cce7b393a4b048d794d935bb988c9ed17a72` |
| `api/index.js` | `f0a84b5c6b1d3ed0058285b8ae9d16d8298ea9ce684db5a43ebcf2ed3ce40407` |
| `desktop-companion/src-tauri/target/release/focusflow-wellbeing-companion` | `fdabf695b6b3a74ac300d68bbd3e014061538682df61353a617603811639dd12` |
| `FocusFlow Digital Wellbeing.app/Contents/MacOS/focusflow-wellbeing-companion` | `fdabf695b6b3a74ac300d68bbd3e014061538682df61353a617603811639dd12` |
| `desktop-companion/windows-validation/preflight.ps1` | `ad25822ef9dd18a25efed092ec118790b8cbcc631a87f3b38743b1794f67a116` |
| `desktop-companion/windows-validation/run-all.ps1` | `679423c52dcf8f5fc57a7580373dc08077a3afe128d8086cb6a2af87fe979518` |
| `desktop-companion/windows-validation/validate-host-cleanup.ps1` | `7ce1309ef05ed765c1e9cc22a2186f81788bf7a4617eaf22637178e3db23f373` |
| `desktop-companion/windows-validation/validate-host-protocol.ps1` | `1f809e27fe12e720e3a976838f099b3896c3f7961486ca2e7a1947dc4ac212b0` |
| `desktop-companion/windows-validation/validate-host-registration.ps1` | `5e0dd7ddd668e09ab21bee695423443b27d9608864c4aef68f53c7f2a81b4d43` |
| `desktop-companion/windows-validation/validate-toolchain.ps1` | `833ca958e35a4b25f959527e322af6255f959528d4e5a310598f527e15c61656` |
| `desktop-companion/windows-validation/report-schema.json` | `9d1041d6ff98bc914245fc6c036018135efef552a64ad3128c5a08c907f2de9e` |

## 2. Evidence Mapping

| Test Scope | Evidence | Status |
|---|---|---|
| Chrome/macOS Live Native Messaging | Chrome for Testing `158.0.8127.88` CDP E2E (`1..10`: `pong`, `ack`, `duplicate: true`, SQLite `COUNT(*) = 1`, wrong host rejected, disconnect/reconnect, restart recovery, clean unregister) | **PASSED** |
| Web Build & Unit Suite | `npm run build` (`dist/index.html`, `api/index.js`) & `npm test` (`1222` passed, `0` failed, `43` Emulator skipped) | **PASSED** |
| macOS Rust & Companion | `cargo check && cargo test` (`7/7` passed) + `.app` binary executed by Chrome for Testing | **PASSED** |
| Firebase Emulator Integration | `npm run test:all-rules` (`29/29` passed; `firestore.rules` diff empty) | **PASSED** |
| Windows Validation Kit Execution | `desktop-companion/windows-validation/phase9-windows-report.json` | **NOT RUN** (no Windows host/`pwsh`) |
| Edge/macOS Live Native Messaging | Edge browser E2E log | **NOT RUN** (`/Applications/Microsoft Edge.app` absent) |
