use crate::contracts::ActivityState;
use crate::macos_adapter::PlatformSnapshot;

/// Public Win32 foreground window & GetLastInputInfo idle reader.
/// Never captures typed input, window contents, screenshots, or clipboard.
#[cfg(target_os = "windows")]
pub fn sample_windows_foreground() -> PlatformSnapshot {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0 == std::ptr::null_mut() {
            return PlatformSnapshot {
                platform: "windows",
                app_name: None,
                bundle_id: None,
                idle_seconds: None,
                state: ActivityState::UnknownUnobserved,
                capability_note: "No foreground window detected.",
            };
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let mut app_name = None;
        if pid != 0 {
            if let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                let mut buf = [0u16; 260];
                let mut len = buf.len() as u32;
                if QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut len).is_ok() {
                    let full = String::from_utf16_lossy(&buf[..len as usize]);
                    app_name = full.rsplit('\\').next().map(|s| s.to_string());
                }
                let _ = CloseHandle(handle);
            }
        }

        let mut lii = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        let idle_seconds = if GetLastInputInfo(&mut lii).as_bool() {
            let now_ticks = GetTickCount();
            Some(now_ticks.wrapping_sub(lii.dwTime) as u64 / 1000)
        } else {
            None
        };

        let state = match (app_name.is_some(), idle_seconds) {
            (_, Some(idle)) if idle >= 300 => ActivityState::Idle,
            (true, _) => ActivityState::DesktopForegroundApp,
            (false, _) => ActivityState::UnknownUnobserved,
        };

        PlatformSnapshot {
            platform: "windows",
            app_name: app_name.clone(),
            bundle_id: app_name,
            idle_seconds,
            state,
            capability_note: "Public Win32 GetForegroundWindow + GetLastInputInfo only; zero keystrokes or window content.",
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn sample_windows_foreground() -> PlatformSnapshot {
    PlatformSnapshot {
        platform: "windows",
        app_name: None,
        bundle_id: None,
        idle_seconds: None,
        state: ActivityState::Unsupported,
        capability_note: "Windows adapter unavailable on non-Windows host.",
    }
}

