# FocusFlow Digital Wellbeing 2.0 — Cross-Platform Validation Matrix

| Capability | Chrome / macOS | Edge / macOS | Chrome / Windows | Edge / Windows |
|---|---|---|---|---|
| Extension loading | **PASSED** (Chrome for Testing `158.0.8127.88`) | **NOT RUN** (Edge not installed) | **NOT RUN** (no Windows host) | **NOT RUN** (no Windows host) |
| Extension identity | **PASSED** (`pgekoeeonaapfhpiofpnpnjgpgglmogk`) | **NOT RUN** | **NOT RUN** | **NOT RUN** |
| Host registration | **PASSED** (`register-dev-host.mjs` isolated) | **NOT RUN** (static/temp test only) | **NOT RUN** (`register-windows-host.ps1` created) | **NOT RUN** (`register-windows-host.ps1` created) |
| Native handshake | **PASSED** (`ping -> pong`, `ff-wb-2.0`) | **NOT RUN** | **NOT RUN** | **NOT RUN** |
| Binary framing | **PASSED** (4-byte LE + UTF-8 Rust `7/7`) | **NOT RUN** (Rust unit test only) | **NOT RUN** (`validate-host-protocol.ps1` ready) | **NOT RUN** (`validate-host-protocol.ps1` ready) |
| SQLite persistence | **PASSED** (`COUNT(*) = 1` readback) | **NOT RUN** | **NOT RUN** | **NOT RUN** |
| Duplicate handling | **PASSED** (`duplicate: true`) | **NOT RUN** | **NOT RUN** | **NOT RUN** |
| Disconnect / reconnect | **PASSED** (disconnect + browser restart) | **NOT RUN** | **NOT RUN** | **NOT RUN** |
| Account ownership | **PASSED** (`owner_uid=None` quarantine + Emulator `29/29`) | **NOT RUN** (static `nativeClient` test only) | **NOT RUN** | **NOT RUN** |
| Cleanup | **PASSED** (`unregister-dev-host.mjs` `existsAfter: false`) | **NOT RUN** | **NOT RUN** (`validate-host-cleanup.ps1` ready) | **NOT RUN** (`validate-host-cleanup.ps1` ready) |

