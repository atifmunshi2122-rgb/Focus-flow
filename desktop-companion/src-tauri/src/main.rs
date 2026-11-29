mod contracts;
mod macos_adapter;
mod native_messaging;
mod sqlite_store;
mod windows_adapter;

use macos_adapter::PlatformSnapshot;

#[tauri::command]
fn sample_foreground_activity() -> PlatformSnapshot {
    #[cfg(target_os = "macos")]
    {
        return macos_adapter::sample_macos_foreground();
    }
    #[cfg(target_os = "windows")]
    {
        return windows_adapter::sample_windows_foreground();
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        macos_adapter::sample_macos_foreground()
    }
}

fn resolve_app_data_dir() -> Option<std::path::PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            if !local_app_data.trim().is_empty() {
                let dir = std::path::PathBuf::from(local_app_data).join("FocusFlow").join("DigitalWellbeing");
                let _ = std::fs::create_dir_all(&dir);
                return Some(dir);
            }
        }
    }
    if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
        if !home.trim().is_empty() {
            let dir = std::path::PathBuf::from(home).join(".focusflow-wellbeing");
            let _ = std::fs::create_dir_all(&dir);
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
            }
            return Some(dir);
        }
    }
    None
}

fn resolve_sqlite_db_path() -> String {
    if let Ok(custom) = std::env::var("FOCUSFLOW_DB_PATH") {
        if !custom.trim().is_empty() {
            return custom;
        }
    }
    if let Some(dir) = resolve_app_data_dir() {
        return dir.join("companion.db").to_string_lossy().to_string();
    }
    ":memory:".to_string()
}

fn handle_validated_message(
    env: &contracts::NativeBridgeEnvelope,
    store: Option<&sqlite_store::SqliteWellbeingStore>,
) -> serde_json::Value {
    if env.msg_type == "wellbeing_event" {
        let event_id = env.payload.get("event_id").and_then(|v| v.as_str()).unwrap_or(&env.message_id);
        let device_id = env.payload.get("device_id").and_then(|v| v.as_str()).unwrap_or("dev_local");
        let app_name = env.payload.get("domain")
            .or_else(|| env.payload.get("app_name"))
            .and_then(|v| v.as_str())
            .unwrap_or("unknown");
        let duration_seconds = env.payload.get("duration_seconds").and_then(|v| v.as_u64()).unwrap_or(0).min(86_400);
        let started_at = env.payload.get("started_at_utc").and_then(|v| v.as_str()).unwrap_or("1970-01-01T00:00:00Z");
        let ended_at = env.payload.get("ended_at_utc").and_then(|v| v.as_str()).unwrap_or(started_at);

        let ev = contracts::DesktopActivityEvent {
            event_id: event_id.to_string(),
            // Browser messages may NEVER inject arbitrary owner_uid
            owner_uid: None,
            device_id: device_id.to_string(),
            platform: env.platform.clone(),
            app_name: app_name.to_string(),
            bundle_or_process_id: None,
            state: contracts::ActivityState::BrowserForeground,
            media_state: contracts::MediaPlaybackState::PlaybackUnknown,
            started_at_utc: started_at.to_string(),
            ended_at_utc: ended_at.to_string(),
            duration_seconds,
            deletion_generation: 0,
        };

        if let Some(db) = store {
            match db.insert_event_idempotent(&ev) {
                Ok(inserted) => {
                    return serde_json::json!({
                        "ok": true,
                        "protocol": contracts::PROTOCOL_VERSION,
                        "message_id": env.message_id,
                        "msg_type": "ack",
                        "persisted": true,
                        "duplicate": !inserted
                    });
                }
                Err(err) => {
                    eprintln!("[focusflow-native-host] sqlite insert error: {err}");
                    return serde_json::json!({
                        "ok": false,
                        "protocol": contracts::PROTOCOL_VERSION,
                        "message_id": env.message_id,
                        "msg_type": "error",
                        "error": "SQLITE_WRITE_FAILED"
                    });
                }
            }
        }
    }

    serde_json::json!({
        "ok": true,
        "protocol": contracts::PROTOCOL_VERSION,
        "message_id": env.message_id,
        "msg_type": if env.msg_type == "ping" { "pong" } else { "ack" }
    })
}

fn run_native_messaging_stdio() {
    let db_path = resolve_sqlite_db_path();
    let store = match sqlite_store::SqliteWellbeingStore::open(&db_path) {
        Ok(s) => Some(s),
        Err(err) => {
            eprintln!("[focusflow-native-host] failed to open sqlite store ({db_path}): {err}");
            None
        }
    };

    // Rust std::io::stdin()/stdout() use raw Win32 ReadFile/WriteFile handles on Windows
    // (no CRT text-mode CRLF translation), preserving binary 4-byte LE framing.
    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    let mut reader = stdin.lock();
    let mut writer = stdout.lock();

    loop {
        match native_messaging::read_framed_message(&mut reader) {
            Ok(Some(raw)) => {
                let reply = match native_messaging::validate_native_envelope(&raw, &[]) {
                    Ok(env) => handle_validated_message(&env, store.as_ref()),
                    Err(code) => serde_json::json!({
                        "ok": false,
                        "protocol": contracts::PROTOCOL_VERSION,
                        "msg_type": "error",
                        "error": code
                    }),
                };
                let bytes = serde_json::to_vec(&reply).unwrap_or_default();
                if native_messaging::write_framed_message(&mut writer, &bytes).is_err() {
                    break;
                }
            }
            Ok(None) => break, // Clean EOF
            Err(err) => {
                eprintln!("[focusflow-native-host] frame read error: {err}");
                break;
            }
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut native_mode = false;
    let mut caller_ext_id: Option<String> = None;

    let mut i = 0;
    while i < args.len() {
        let arg = &args[i];
        if arg == "--native-messaging" {
            native_mode = true;
        } else if arg.starts_with("chrome-extension://") {
            native_mode = true;
            match native_messaging::extract_extension_id_from_origin(arg) {
                Some(id) => caller_ext_id = Some(id.to_string()),
                None => {
                    eprintln!("[focusflow-native-host] invalid caller extension origin: {arg}");
                    std::process::exit(2);
                }
            }
        } else if arg.starts_with("--parent-window=") {
            // Chrome/Edge may pass --parent-window=<hwnd>
        } else if arg == "--parent-window" {
            i += 1; // consume value
        } else if native_mode {
            eprintln!("[focusflow-native-host] unknown argument in native messaging mode: {arg}");
            std::process::exit(2);
        }
        i += 1;
    }

    if let Some(ref ext_id) = caller_ext_id {
        let allow_raw = std::env::var("FOCUSFLOW_ALLOWED_EXT_IDS").ok().or_else(|| {
            let dir = resolve_app_data_dir()?;
            let p = dir.join("dev_allowed_ext_ids.txt");
            std::fs::read_to_string(p).ok()
        });
        if let Some(raw) = allow_raw {
            let allow: Vec<&str> = raw.split([',', '\n', '\r']).map(|s| s.trim()).filter(|s| !s.is_empty()).collect();
            if !native_messaging::is_extension_id_allowed(ext_id, &allow) {
                eprintln!("[focusflow-native-host] unauthorized extension id: {ext_id}");
                std::process::exit(3);
            }
        }
    }

    if native_mode {
        run_native_messaging_stdio();
        return;
    }

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![sample_foreground_activity])
        .run(tauri::generate_context!())
        .expect("error while running FocusFlow Digital Wellbeing Companion");
}

