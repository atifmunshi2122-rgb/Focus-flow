use serde::{Deserialize, Serialize};

pub const PROTOCOL_VERSION: &str = "ff-wb-2.0";
pub const MAX_NATIVE_MESSAGE_BYTES: usize = 65_536;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ActivityState {
    BrowserForeground,
    BrowserBackgroundTab,
    DesktopForegroundApp,
    BrowserMediaAudible,
    Idle,
    SystemLocked,
    SystemSleep,
    TrackingPaused,
    UnknownUnobserved,
    Unsupported,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MediaPlaybackState {
    AppActive,
    BrowserTabActive,
    BackgroundAudibleTab,
    PlaybackConfirmed,
    PlaybackUnknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopActivityEvent {
    pub event_id: String,
    pub owner_uid: Option<String>,
    pub device_id: String,
    pub platform: String, // "macos" | "windows"
    pub app_name: String,
    pub bundle_or_process_id: Option<String>,
    pub state: ActivityState,
    pub media_state: MediaPlaybackState,
    pub started_at_utc: String,
    pub ended_at_utc: String,
    pub duration_seconds: u64,
    pub deletion_generation: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeBridgeEnvelope {
    pub protocol: String,
    pub msg_type: String,
    pub message_id: String,
    pub browser_profile_id: String,
    pub platform: String, // "chrome" | "edge"
    pub payload: serde_json::Value,
}

