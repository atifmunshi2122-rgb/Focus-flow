# FocusFlow Digital Wellbeing 2.0 — Windows & Edge External Validation Handoff

## 1. Required Environment
- **OS:** Windows 10 (19041+) or Windows 11 (`x64` or `arm64`)
- **PowerShell:** Windows PowerShell 5.1+ (built-in) or PowerShell 7+
- **Rust / MSVC Toolchain:** `rustup` stable MSVC (`stable-x86_64-pc-windows-msvc` or `aarch64-pc-windows-msvc`) + Visual Studio Build Tools 2022 ("Desktop development with C++")
- **WebView2:** Microsoft Edge WebView2 Runtime (pre-installed on Windows 11)
- **Browsers:** Google Chrome and/or Microsoft Edge (with Developer Mode available on `chrome://extensions` / `edge://extensions`)

## 2. Single Reproducible Validation Command
Run from the repository root in PowerShell (no Administrator privileges required):
```powershell
.\desktop-companion\windows-validation\run-all.ps1
```
*(If ExecutionPolicy restricts local scripts: `powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop-companion\windows-validation\run-all.ps1`)*

## 3. What `run-all.ps1` Executes
1. **Preflight (`preflight.ps1`):** Captures Windows version, arch, PowerShell, `rustc`, `cargo`, MSVC `cl.exe`, WebView2, Chrome/Edge availability, and free disk space without modifying system state.
2. **Toolchain & Build (`validate-toolchain.ps1`):** Runs `cargo check`, `cargo test` (`7/7`), and `cargo build --release` producing `focusflow-wellbeing-companion.exe`.
3. **Native Messaging Binary Protocol (`validate-host-protocol.ps1`):** Launches `focusflow-wellbeing-companion.exe` with an isolated temp `FOCUSFLOW_DB_PATH` and verifies 4-byte LE UTF-8 framing (`ping -> pong`, non-ASCII `日本語 🚀` + newline `wellbeing_event -> ack`, duplicate replay `duplicate: true`, `fullUrl -> FORBIDDEN_PAYLOAD_FIELD`).
4. **Registry Registration (`validate-host-registration.ps1`):** Registers isolated `.phase9test.` keys under `HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.focusflow.wellbeing.phase9test.chrome` and `HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.focusflow.wellbeing.phase9test.edge`, verifying default manifest paths.
5. **Cleanup (`validate-host-cleanup.ps1`):** Removes only `.phase9test.` keys and `%TEMP%\ff-phase9-*` directories, leaving `%LOCALAPPDATA%\FocusFlow\DigitalWellbeing` and unrelated hosts untouched.

## 4. Manual Browser & Tauri App Verification
1. **Tauri App Launch:** Run `npx @tauri-apps/cli@2.13.0 build` in `desktop-companion/src-tauri`, launch the built app, verify UI loads, foreground app & idle detection work, and events persist in `%LOCALAPPDATA%\FocusFlow\DigitalWellbeing\companion.db` across restart.
2. **Live Chrome / Edge Native Messaging:** Load `chrome-extension/` unpacked in `chrome://extensions` or `edge://extensions`, note the browser-assigned extension ID, register via `.\desktop-companion\scripts\register-windows-host.ps1 -Browser <chrome|edge> -ExtensionId <id>`, run a synthetic handshake/event, and clean up with `.\desktop-companion\scripts\unregister-windows-host.ps1 -Browser <chrome|edge>`.

## 5. Report Submission
Attach the generated `desktop-companion/windows-validation/phase9-windows-report.json` (validated against `report-schema.json`) along with screenshots/logs of the live Chrome/Edge service worker handshake and Tauri app launch.

## 6. Phase 12 External Validation Status
- **Windows Host Execution:** **NOT RUN** (no Windows 10/11 machine or VM available on macOS `arm64` build host).
- **Edge/macOS Execution:** **NOT RUN** (`/Applications/Microsoft Edge.app` absent on build host).
- **Artifact Checksums:** Recorded in `DIGITAL_WELLBEING_EXTERNAL_TEST_EVIDENCE.md`.
