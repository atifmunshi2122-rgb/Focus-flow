use crate::contracts::ActivityState;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct PlatformSnapshot {
    pub platform: &'static str,
    pub app_name: Option<String>,
    pub bundle_id: Option<String>,
    pub idle_seconds: Option<u64>,
    pub state: ActivityState,
    pub capability_note: &'static str,
}

// Public-API macOS foreground app & HID idle reader.
// Uses Apple's documented CoreGraphics `CGEventSourceSecondsSinceLastEventType`
// instead of `IOHIDSystem`. Never captures keystrokes, screenshots, clipboard,
// passwords, or private documents.
#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventSourceSecondsSinceLastEventType(state_id: i32, event_type: u32) -> f64;
}

#[cfg(target_os = "macos")]
fn sanitize_idle_seconds(secs: f64) -> Option<u64> {
    if secs.is_finite() && secs >= 0.0 {
        Some(secs.floor() as u64)
    } else {
        None
    }
}

#[cfg(target_os = "macos")]
fn read_idle_seconds_coregraphics() -> Option<u64> {
    // kCGEventSourceStateCombinedSessionState = 0, kCGAnyInputEventType = !0u32
    const K_CG_EVENT_SOURCE_STATE_COMBINED_SESSION_STATE: i32 = 0;
    const K_CG_ANY_INPUT_EVENT_TYPE: u32 = u32::MAX;
    let secs = unsafe {
        CGEventSourceSecondsSinceLastEventType(
            K_CG_EVENT_SOURCE_STATE_COMBINED_SESSION_STATE,
            K_CG_ANY_INPUT_EVENT_TYPE,
        )
    };
    sanitize_idle_seconds(secs)
}

#[cfg(any(target_os = "macos", test))]
fn classify_macos_state(has_app: bool, idle_seconds: Option<u64>) -> ActivityState {
    match (has_app, idle_seconds) {
        (_, Some(idle)) if idle >= 300 => ActivityState::Idle,
        (true, _) => ActivityState::DesktopForegroundApp,
        (false, _) => ActivityState::UnknownUnobserved,
    }
}

#[cfg(not(target_os = "macos"))]
fn read_idle_seconds_coregraphics() -> Option<u64> {
    None
}
#[cfg(target_os = "macos")]
pub fn sample_macos_foreground() -> PlatformSnapshot {
    use std::process::Command;

    let app_output = Command::new("osascript")
        .args([
            "-e",
            "tell application \"System Events\" to get {name, bundle identifier} of first application process whose frontmost is true",
        ])
        .output();

    let (app_name, bundle_id) = match app_output {
        Ok(out) if out.status.success() => {
            let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let mut parts = text.splitn(2, ',');
            let name = parts.next().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            let bid = parts.next().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            (name, bid)
        }
        _ => (None, None),
    };

    let idle_seconds = read_idle_seconds_coregraphics();

    let state = classify_macos_state(app_name.is_some(), idle_seconds);

    PlatformSnapshot {
        platform: "macos",
        app_name,
        bundle_id,
        idle_seconds,
        state,
        capability_note: "Public macOS System Events + CoreGraphics CGEventSourceSecondsSinceLastEventType only; zero keystrokes/screenshots/clipboard.",
    }
}

#[cfg(not(target_os = "macos"))]
pub fn sample_macos_foreground() -> PlatformSnapshot {
    PlatformSnapshot {
        platform: "macos",
        app_name: None,
        bundle_id: None,
        idle_seconds: None,
        state: ActivityState::Unsupported,
        capability_note: "macOS adapter unavailable on non-macOS host.",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_idle_foreground_and_unknown_without_fabrication() {
        assert_eq!(classify_macos_state(true, Some(300)), ActivityState::Idle);
        assert_eq!(classify_macos_state(false, Some(450)), ActivityState::Idle);
        assert_eq!(classify_macos_state(true, Some(12)), ActivityState::DesktopForegroundApp);
        assert_eq!(classify_macos_state(false, Some(0)), ActivityState::UnknownUnobserved);
        assert_eq!(classify_macos_state(false, None), ActivityState::UnknownUnobserved);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn sanitizes_coregraphics_durations_and_reads_live_idle() {
        assert_eq!(sanitize_idle_seconds(-1.0), None);
        assert_eq!(sanitize_idle_seconds(f64::NAN), None);
        assert_eq!(sanitize_idle_seconds(f64::INFINITY), None);
        assert_eq!(sanitize_idle_seconds(42.9), Some(42));

        let idle = read_idle_seconds_coregraphics();
        assert!(idle.is_some(), "CoreGraphics idle API should return a valid duration on macOS");
        let snap = sample_macos_foreground();
        assert_eq!(snap.platform, "macos");
    }
}

