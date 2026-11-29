# FocusFlow Digital Wellbeing 2.0 — External Validation Package

**Release Candidate Version:** Web `1.8.0` | Extension `2.0.0` | Desktop Companion `2.0.1`  
**Baseline Commit:** `ae0d6917583bcd8048d25583fc6514e7f30df74c` (`main` + frozen Phase 12 RC)  
**Freeze Status:** FROZEN — Do not modify RC artifacts, `firestore.rules`, or production Firebase config.

---

## 1. Frozen Artifacts & SHA-256 Checksums

| Artifact | Path | SHA-256 |
|---|---|---|
| Chrome extension ZIP | `public/focusflow-wellbeing-chrome.zip` | `e5d523a767a5b25e1eb85f0d50673ed8683261bdf26f691373a079ccc9760dc` |
| Edge extension ZIP | `public/focusflow-wellbeing-edge.zip` | `e5d523a767a5b25e1eb85f0d50673ed8683261bdf26f691373a079ccc9760dc` |
| Web build (`index.html`) | `dist/index.html` | `e07727543b47073c6fb3394e73c6cce7b393a4b048d794d935bb988c9ed17a72` |
| Server bundle (`api/index.js`) | `api/index.js` | `f0a84b5c6b1d3ed0058285b8ae9d16d8298ea9ce684db5a43ebcf2ed3ce40407` |
| macOS companion binary | `desktop-companion/src-tauri/target/release/focusflow-wellbeing-companion` | `fdabf695b6b3a74ac300d68bbd3e014061538682df61353a617603811639dd12` |
| macOS `.app` binary | `desktop-companion/src-tauri/target/release/bundle/macos/FocusFlow Digital Wellbeing.app/Contents/MacOS/focusflow-wellbeing-companion` | `fdabf695b6b3a74ac300d68bbd3e014061538682df61353a617603811639dd12` |
| Windows kit runner | `desktop-companion/windows-validation/run-all.ps1` | `679423c52dcf8f5fc57a7580373dc08077a3afe128d8086cb6a2af87fe979518` |
| Windows preflight | `desktop-companion/windows-validation/preflight.ps1` | `ad25822ef9dd18a25efed092ec118790b8cbcc631a87f3b38743b1794f67a116` |
| Windows toolchain check | `desktop-companion/windows-validation/validate-toolchain.ps1` | `833ca958e35a4b692e322af6255f959528d4e5a310598f527e15c61656c406ed` |
| Windows protocol test | `desktop-companion/windows-validation/validate-host-protocol.ps1` | `1f809e27fe12e720e3a976838f099b3896c3f7961486ca2e7a1947dc4ac212b0` |
| Windows registry test | `desktop-companion/windows-validation/validate-host-registration.ps1` | `5e0dd7ddd668e09ab21bee695423443b27d9608864c4aef68f53c7f2a81b4d43` |
| Windows cleanup test | `desktop-companion/windows-validation/validate-host-cleanup.ps1` | `7ce1309ef05ed765c1e9cc22a2186f81788bf7a4617eaf22637178e3db23f373` |
| Windows report schema | `desktop-companion/windows-validation/report-schema.json` | `9d1041d6ff98bc914245fc6c036018135efef552a64ad3128c5a08c907f2de9e` |

*Technical Note:* `focusflow-wellbeing-chrome.zip` and `focusflow-wellbeing-edge.zip` are intentionally identical Chromium MV3 archives (`12` files). `background.js` detects `Edg/` at runtime (`platform: 'edge' | 'chrome'`), while browser/store separation is handled at the Native Messaging host manifest & Registry layer (`com.focusflow.wellbeing.chrome.json` vs `.edge.json`, `HKCU:\Software\Google\Chrome\...` vs `HKCU:\Software\Microsoft\Edge\...`).

---

## 2. Target Environments & Prerequisites

### Windows 10/11 (`x64` or `arm64`)
- Windows 10 (19041+) or Windows 11
- Windows PowerShell 5.1+ (or PowerShell 7+)
- Rust MSVC toolchain (`stable-x86_64-pc-windows-msvc` or `aarch64-pc-windows-msvc`) + Visual Studio Build Tools 2022 (C++)
- Microsoft Edge WebView2 Runtime
- Google Chrome and/or Microsoft Edge

### macOS + Microsoft Edge
- macOS (`arm64` or `x64`) with official Microsoft Edge installed (`/Applications/Microsoft Edge.app`)
- Rebuilt macOS companion binary (`FocusFlow Digital Wellbeing.app/Contents/MacOS/focusflow-wellbeing-companion`)

---

## 3. Exact Validation Commands & Procedures

### Windows 10/11 (Automated Kit + Live Browser)
1. Verify artifact SHA-256 checksums (`Get-FileHash -Algorithm SHA256`).
2. Run the automated validation kit from repository root:
   ```powershell
   .\desktop-companion\windows-validation\run-all.ps1
   ```
   Covers: `preflight.ps1`, `validate-toolchain.ps1` (`cargo check`, `cargo test`, `cargo build --release`), `validate-host-protocol.ps1` (4-byte LE UTF-8 framing, non-ASCII `日本語 🚀`, duplicate replay, forbidden keys), `validate-host-registration.ps1` (`HKCU` `.phase9test.` Chrome & Edge keys), and `validate-host-cleanup.ps1`.
3. Build & launch Tauri desktop app (`npx @tauri-apps/cli@2.13.0 build` in `desktop-companion/src-tauri`), verify foreground app & idle detection, and SQLite persistence in `%LOCALAPPDATA%\FocusFlow\DigitalWellbeing\companion.db`.
4. Load `chrome-extension/` unpacked in Chrome/Edge (`chrome://extensions` / `edge://extensions`), note the assigned ID, register via `.\desktop-companion\scripts\register-windows-host.ps1 -Browser <chrome|edge> -ExtensionId <id>`, test handshake/event/duplicate/disconnect/restart, and clean up with `unregister-windows-host.ps1`.

### macOS + Microsoft Edge
1. Record `sw_vers` and `/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge --version`.
2. Launch Edge with a disposable `--user-data-dir=/tmp/ff-edge-test`, load `chrome-extension/` unpacked, and record the Edge extension ID.
3. Register dev host in `<userDataDir>/NativeMessagingHosts/com.focusflow.wellbeing.json` (or `~/Library/Application Support/Microsoft Edge/NativeMessagingHosts/`):
   ```bash
   node desktop-companion/scripts/register-dev-host.mjs --browser edge --extension-id <edge-ext-id> --manifest-dir <edge-nm-dir>
   ```
4. Inspect service worker (`background.js`), verify `ping -> pong`, synthetic `wellbeing_event -> ack`, duplicate replay `duplicate: true`, disconnect/reconnect, Edge restart recovery, invalid sender/ID rejection, and Chrome config isolation.
5. Clean up:
   ```bash
   node desktop-companion/scripts/unregister-dev-host.mjs --browser edge --manifest-dir <edge-nm-dir>
   ```

---

## 4. Tester Isolation, Safety & Failure Rules
- Use **only** disposable browser profiles, synthetic events (`synthetic_test: true`), and `.phase9test.` test Registry keys.
- Never touch production Firebase, `firestore.rules`, `HKLM:`, or personal browser profiles/data.
- On any failure: record exact command, exit code, stdout/stderr, and environment details; mark failed/blocked items honestly in `DIGITAL_WELLBEING_EXTERNAL_TEST_RESULT_TEMPLATE.md` without modifying frozen RC artifacts.

## 5. Evidence Submission & Acceptance Criteria
Submit completed `DIGITAL_WELLBEING_EXTERNAL_TEST_RESULT_TEMPLATE.md`, `phase9-windows-report.json`, and privacy-safe logs. Evidence is accepted **only** when SHA-256 matches, real OS/browser versions & exit codes are recorded, and zero mocks/simulations are used.

