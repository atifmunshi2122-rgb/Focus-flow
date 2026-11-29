# Expected Results — Windows Validation Kit

1. `preflight.ps1`: Reports Windows edition/version, architecture, PowerShell >= 5.1, `rustc`, `cargo`, MSVC `cl.exe`, WebView2 runtime, Chrome/Edge availability, and free disk space without modifying system state.
2. `validate-toolchain.ps1`: `cargo check`, `cargo test` (7/7), and `cargo build --release` exit `0`, producing `focusflow-wellbeing-companion.exe`.
3. `validate-host-protocol.ps1`:
   - `ping` -> `pong` (`ff-wb-2.0`).
   - Non-ASCII UTF-8 `wellbeing_event` (`"Study 日本語 🚀"` + `\n`) -> `ack` (`persisted: true, duplicate: false`).
   - Duplicate replay -> `ack` (`duplicate: true`).
   - Forbidden key (`fullUrl`) -> `error: FORBIDDEN_PAYLOAD_FIELD`.
   - Unknown `msg_type` -> `error: UNKNOWN_MSG_TYPE`.
   - Unauthorized extension ID -> exit code `3`.
4. `validate-host-registration.ps1`: Registers Chrome and Edge `.phase9test.` keys under `HKCU:\Software\...\NativeMessagingHosts\`, verifies default registry values point to temp manifests, verifies unrelated hosts remain untouched.
5. `validate-host-cleanup.ps1`: Removes `.phase9test.` registry keys and temp manifests; readback confirms absence (`Test-Path` = `$false`); repeated execution succeeds idempotently.

