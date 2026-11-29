# FocusFlow Digital Wellbeing Desktop Companion (macOS & Windows)

Modular Tauri 2 + Rust + SQLite companion isolated from FocusFlow's web Finance, Study, Tasks, Habits, and SheetHub modules.

## Build Instructions

### macOS (Apple Silicon / Intel)
```bash
cd desktop-companion/src-tauri
cargo tauri build --target universal-apple-darwin
```
- **Permissions:** Accessibility / Automation permission only if querying frontmost app metadata (`System Events`). Zero keystroke logging, zero screenshots, zero clipboard reads.

### Windows (10 / 11 x64)
```powershell
cd desktop-companion\src-tauri
cargo tauri build --target x86_64-pc-windows-msvc
```
- Uses public Win32 APIs (`GetForegroundWindow`, `GetWindowThreadProcessId`, `QueryFullProcessImageNameW`, `GetLastInputInfo`).

## Native Messaging Host Installation
- **Chrome (macOS):** Copy `native-messaging/com.focusflow.wellbeing.chrome.json` to `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.focusflow.wellbeing.json` after replacing `REPLACE_WITH_PUBLISHED_CHROME_EXTENSION_ID`.
- **Edge (macOS):** Copy `native-messaging/com.focusflow.wellbeing.edge.json` to `~/Library/Application Support/Microsoft Edge/NativeMessagingHosts/com.focusflow.wellbeing.json`.
- **Chrome / Edge (Windows):** Register the JSON manifest path under `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.focusflow.wellbeing` and `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.focusflow.wellbeing`.

## Known Limitations
- Tauri bundle compilation requires `tauri-cli` and platform SDKs; in this workspace `desktop-companion/src-tauri` was authored as modular Rust source without running `cargo tauri build` (marked `NOT RUN` / `PARTIALLY IMPLEMENTED` until `cargo tauri build` runs with network crate resolution).
- Media playback (`VLC`, local players) is reported as `playback_unknown` unless a documented player IPC adapter confirms active playback.

