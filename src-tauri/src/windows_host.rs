use serde::Serialize;
use serde_json::{json, Value};
use std::sync::{Arc, RwLock};

#[derive(Clone, Serialize)]
pub struct UpdateInstallStatus {
    pub status: String, // "idle" | "downloading" | "installing" | "error"
    pub percent: u8,
    pub message: String,
    pub error: Option<String>,
}

impl Default for UpdateInstallStatus {
    fn default() -> Self {
        Self {
            status: "idle".to_string(),
            percent: 0,
            message: String::new(),
            error: None,
        }
    }
}

pub fn is_supported_platform() -> bool {
    cfg!(target_os = "windows")
}

#[cfg(target_os = "windows")]
mod win {
    use super::*;
    use std::ffi::c_void;
    use std::fs::File;
    use std::io::Write;
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const SM_CXSCREEN: i32 = 0;
    const SM_CYSCREEN: i32 = 1;
    const MOUSEEVENTF_LEFTDOWN: u32 = 0x0002;
    const MOUSEEVENTF_LEFTUP: u32 = 0x0004;
    const MOUSEEVENTF_RIGHTDOWN: u32 = 0x0008;
    const MOUSEEVENTF_RIGHTUP: u32 = 0x0010;
    const MOUSEEVENTF_MIDDLEDOWN: u32 = 0x0020;
    const MOUSEEVENTF_MIDDLEUP: u32 = 0x0040;
    const MOUSEEVENTF_WHEEL: u32 = 0x0800;
    const KEYEVENTF_KEYUP: u32 = 0x0002;
    const CF_UNICODETEXT: u32 = 13;
    const GMEM_MOVEABLE: u32 = 0x0002;

    const INTERNET_OPEN_TYPE_PRECONFIG: u32 = 0;
    const INTERNET_FLAG_RELOAD: u32 = 0x8000_0000;
    const INTERNET_FLAG_NO_CACHE_WRITE: u32 = 0x0400_0000;
    const INTERNET_FLAG_SECURE: u32 = 0x0080_0000;
    const HTTP_QUERY_CONTENT_LENGTH: u32 = 5;
    const HTTP_QUERY_FLAG_NUMBER: u32 = 0x2000_0000;

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetCursorPos(lp_point: *mut Point) -> i32;
        fn SetCursorPos(x: i32, y: i32) -> i32;
        fn GetSystemMetrics(n_index: i32) -> i32;
        fn mouse_event(dw_flags: u32, dx: u32, dy: u32, dw_data: i32, dw_extra_info: usize);
        fn keybd_event(b_vk: u8, b_scan: u8, dw_flags: u32, dw_extra_info: usize);
        fn OpenClipboard(h_wnd_new_owner: *mut c_void) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn GetClipboardData(u_format: u32) -> *mut c_void;
        fn SetClipboardData(u_format: u32, h_mem: *mut c_void) -> *mut c_void;
        fn LockWorkStation() -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(u_flags: u32, dw_bytes: usize) -> *mut c_void;
        fn GlobalLock(h_mem: *mut c_void) -> *mut c_void;
        fn GlobalUnlock(h_mem: *mut c_void) -> i32;
        fn GlobalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    #[link(name = "wininet")]
    extern "system" {
        fn InternetOpenW(
            lpsz_agent: *const u16,
            dw_access_type: u32,
            lpsz_proxy: *const u16,
            lpsz_proxy_bypass: *const u16,
            dw_flags: u32,
        ) -> *mut c_void;
        fn InternetOpenUrlW(
            h_internet: *mut c_void,
            lpsz_url: *const u16,
            lpsz_headers: *const u16,
            dw_headers_length: u32,
            dw_flags: u32,
            dw_context: usize,
        ) -> *mut c_void;
        fn HttpQueryInfoW(
            h_request: *mut c_void,
            dw_info_level: u32,
            lp_buffer: *mut c_void,
            lpdw_buffer_length: *mut u32,
            lpdw_index: *mut u32,
        ) -> i32;
        fn InternetReadFile(
            h_file: *mut c_void,
            lp_buffer: *mut u8,
            dw_number_of_bytes_to_read: u32,
            lpdw_number_of_bytes_read: *mut u32,
        ) -> i32;
        fn InternetCloseHandle(h_internet: *mut c_void) -> i32;
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn move_mouse_relative(dx: i32, dy: i32) {
        unsafe {
            let mut pt = Point { x: 0, y: 0 };
            if GetCursorPos(&mut pt) != 0 {
                SetCursorPos(pt.x.saturating_add(dx), pt.y.saturating_add(dy));
            }
        }
    }

    pub fn move_mouse_absolute(x_ratio: f64, y_ratio: f64) {
        unsafe {
            let w = GetSystemMetrics(SM_CXSCREEN).max(1);
            let h = GetSystemMetrics(SM_CYSCREEN).max(1);
            let x = (x_ratio.clamp(0.0, 1.0) * (w - 1) as f64).round() as i32;
            let y = (y_ratio.clamp(0.0, 1.0) * (h - 1) as f64).round() as i32;
            SetCursorPos(x, y);
        }
    }

    pub fn mouse_click(button: &str) {
        unsafe {
            match button {
                "right" => {
                    mouse_event(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, 0);
                    mouse_event(MOUSEEVENTF_RIGHTUP, 0, 0, 0, 0);
                }
                "middle" => {
                    mouse_event(MOUSEEVENTF_MIDDLEDOWN, 0, 0, 0, 0);
                    mouse_event(MOUSEEVENTF_MIDDLEUP, 0, 0, 0, 0);
                }
                "double" => {
                    mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0);
                    mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0);
                    std::thread::sleep(std::time::Duration::from_millis(35));
                    mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0);
                    mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0);
                }
                _ => {
                    mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0);
                    mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0);
                }
            }
        }
    }

    pub fn mouse_scroll(delta_y: i32) {
        unsafe {
            mouse_event(MOUSEEVENTF_WHEEL, 0, 0, delta_y, 0);
        }
    }

    fn tap_vk(vk: u8) {
        unsafe {
            keybd_event(vk, 0, 0, 0);
            keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
        }
    }

    pub fn send_media_key(action: &str) {
        match action {
            "play_pause" => tap_vk(0xB3),
            "next" => tap_vk(0xB0),
            "prev" => tap_vk(0xB1),
            "vol_up" => tap_vk(0xAF),
            "vol_down" => tap_vk(0xAE),
            "mute" => tap_vk(0xAD),
            _ => {}
        }
    }

    fn token_to_vk(token: &str) -> Option<u8> {
        let up = token.trim().to_ascii_uppercase();
        match up.as_str() {
            "CTRL" | "CONTROL" => Some(0x11),
            "SHIFT" => Some(0x10),
            "ALT" => Some(0x12),
            "WIN" | "META" | "SUPER" => Some(0x5B),
            "TAB" => Some(0x09),
            "ENTER" | "RETURN" => Some(0x0D),
            "ESC" | "ESCAPE" => Some(0x1B),
            "SPACE" => Some(0x20),
            "BACKSPACE" => Some(0x08),
            "DELETE" | "DEL" => Some(0x2E),
            "UP" => Some(0x26),
            "DOWN" => Some(0x28),
            "LEFT" => Some(0x25),
            "RIGHT" => Some(0x27),
            "PRTSC" | "PRINTSCREEN" => Some(0x2C),
            _ if up.len() == 1 => {
                let b = up.as_bytes()[0];
                if b.is_ascii_alphanumeric() {
                    Some(b)
                } else {
                    None
                }
            }
            _ if up.starts_with('F') => {
                let n: u8 = up[1..].parse().ok()?;
                if (1..=12).contains(&n) {
                    Some(0x6F + n)
                } else {
                    None
                }
            }
            _ => None,
        }
    }

    pub fn send_hotkey(shortcut: &str) {
        let normalized = shortcut.trim().to_ascii_lowercase();
        if normalized == "win + l" || normalized == "win+l" {
            unsafe {
                LockWorkStation();
            }
            return;
        }
        let vks: Vec<u8> = shortcut
            .split('+')
            .filter_map(token_to_vk)
            .collect();
        if vks.is_empty() {
            return;
        }
        unsafe {
            for &vk in &vks {
                keybd_event(vk, 0, 0, 0);
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
            for &vk in vks.iter().rev() {
                keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
            }
        }
    }

    pub fn lock_workstation() {
        unsafe {
            LockWorkStation();
        }
    }

    pub fn read_clipboard_text() -> Option<String> {
        unsafe {
            if OpenClipboard(std::ptr::null_mut()) == 0 {
                return None;
            }
            let handle = GetClipboardData(CF_UNICODETEXT);
            let result = if !handle.is_null() {
                let ptr = GlobalLock(handle) as *const u16;
                if !ptr.is_null() {
                    let mut len = 0usize;
                    while *ptr.add(len) != 0 && len < 65_536 {
                        len += 1;
                    }
                    let slice = std::slice::from_raw_parts(ptr, len);
                    let text = String::from_utf16_lossy(slice);
                    GlobalUnlock(handle);
                    Some(text)
                } else {
                    None
                }
            } else {
                None
            };
            CloseClipboard();
            result
        }
    }

    pub fn write_clipboard_text(text: &str) -> bool {
        let wide = to_wide_null(text);
        let byte_len = wide.len() * std::mem::size_of::<u16>();
        unsafe {
            if OpenClipboard(std::ptr::null_mut()) == 0 {
                return false;
            }
            EmptyClipboard();
            let h_mem = GlobalAlloc(GMEM_MOVEABLE, byte_len);
            if h_mem.is_null() {
                CloseClipboard();
                return false;
            }
            let ptr = GlobalLock(h_mem) as *mut u16;
            if ptr.is_null() {
                GlobalFree(h_mem);
                CloseClipboard();
                return false;
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
            GlobalUnlock(h_mem);
            let ok = !SetClipboardData(CF_UNICODETEXT, h_mem).is_null();
            if !ok {
                GlobalFree(h_mem);
            }
            CloseClipboard();
            ok
        }
    }

    fn run_powershell_silent(script: &str) -> Option<String> {
        let out = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    pub fn scan_installed_apps() -> Vec<Value> {
        let script = r#"
$ErrorActionPreference='SilentlyContinue'
$out = @()
$seen = @{}
$shell = New-Object -ComObject WScript.Shell
$dirs = @(
  "$env:ProgramData\Microsoft\Windows\Start Menu\Programs",
  "$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
)
foreach ($d in $dirs) {
  if (Test-Path $d) {
    Get-ChildItem -Path $d -Recurse -Filter *.lnk | ForEach-Object {
      $name = $_.BaseName
      if ($name -and $name -notmatch 'Uninstall|Help|Readme|Website|Manual' -and -not $seen.ContainsKey($name.ToLower())) {
        $lnk = $shell.CreateShortcut($_.FullName)
        $target = $lnk.TargetPath
        if ($target -and $target -match '\.exe$' -and (Test-Path $target)) {
          $seen[$name.ToLower()] = $true
          $exe = Split-Path -Leaf $target
          $cat = 'System'
          if ($name -match 'Code|Visual|Terminal|Git|Rust|Python|Node|Docker|Studio') { $cat = 'Dev' }
          elseif ($name -match 'Chrome|Edge|Firefox|Brave|Spotify|VLC|Media|Music') { $cat = 'Media' }
          elseif ($name -match 'Discord|Slack|Telegram|WhatsApp|Teams|Zoom') { $cat = 'Social' }
          elseif ($name -match 'Steam|Epic|Xbox|Game|Riot|Battle') { $cat = 'Games' }
          elseif ($name -match 'OBS|Blender|Photoshop|Premiere|Figma|After Effects|Audacity') { $cat = 'Creative' }
          $out += [PSCustomObject]@{
            id = 'win-' + [Math]::Abs($name.GetHashCode())
            name = $name
            category = $cat
            executable = $exe
            appId = $_.FullName
            publisher = 'Installed on PC'
            pinned = ($out.Count -lt 8)
          }
        }
      }
    }
  }
}
$out | Select-Object -First 85 | ConvertTo-Json -Compress
"#;
        let Some(raw) = run_powershell_silent(script) else {
            return Vec::new();
        };
        if raw.is_empty() {
            return Vec::new();
        }
        match serde_json::from_str::<Value>(&raw) {
            Ok(Value::Array(arr)) => arr,
            Ok(obj @ Value::Object(_)) => vec![obj],
            _ => Vec::new(),
        }
    }

    pub fn launch_app(executable: &str, app_id: Option<&str>) {
        let target = app_id
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(executable)
            .trim();
        if target.is_empty() {
            return;
        }
        // Safe shell launch via cmd /C start "" "<target>" with CREATE_NO_WINDOW
        let _ = Command::new("cmd")
            .args(["/C", "start", "", target])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }

    pub fn list_running_processes() -> Vec<Value> {
        let script = r#"
$ErrorActionPreference='SilentlyContinue'
$procs = Get-Process | Where-Object { $_.Id -gt 4 -and ($_.MainWindowTitle -or $_.WorkingSet64 -gt 45MB) } |
  Sort-Object WorkingSet64 -Descending | Select-Object -First 32 | ForEach-Object {
    $mem = [Math]::Round($_.WorkingSet64 / 1MB)
    $title = if ($_.MainWindowTitle) { $_.MainWindowTitle } else { $_.ProcessName }
    [PSCustomObject]@{
      pid = $_.Id
      name = ($_.ProcessName + '.exe')
      windowTitle = $title
      category = if ($_.MainWindowTitle) { 'Active' } else { 'Background' }
      cpuPercent = 0
      memoryMb = $mem
      status = if ($_.MainWindowTitle) { 'Running' } else { 'Background' }
    }
  }
$procs | ConvertTo-Json -Compress
"#;
        let Some(raw) = run_powershell_silent(script) else {
            return Vec::new();
        };
        if raw.is_empty() {
            return Vec::new();
        }
        match serde_json::from_str::<Value>(&raw) {
            Ok(Value::Array(arr)) => arr,
            Ok(obj @ Value::Object(_)) => vec![obj],
            _ => Vec::new(),
        }
    }

    pub fn kill_process(pid: u64) {
        if pid <= 4 {
            return;
        }
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }

    pub fn launch_scrcpy() -> bool {
        Command::new("scrcpy")
            .args(["--stay-awake"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .is_ok()
    }

    pub fn https_get_string(url: &str) -> Result<String, String> {
        let agent = to_wide_null("AD-Rusty-Updater/1.1");
        let wide_url = to_wide_null(url);
        let headers = to_wide_null("Accept: application/vnd.github+json\r\n");

        unsafe {
            let h_inet = InternetOpenW(
                agent.as_ptr(),
                INTERNET_OPEN_TYPE_PRECONFIG,
                std::ptr::null(),
                std::ptr::null(),
                0,
            );
            if h_inet.is_null() {
                return Err("Failed to initialize Windows networking".to_string());
            }

            let h_url = InternetOpenUrlW(
                h_inet,
                wide_url.as_ptr(),
                headers.as_ptr(),
                headers.len().saturating_sub(1) as u32,
                INTERNET_FLAG_RELOAD | INTERNET_FLAG_NO_CACHE_WRITE | INTERNET_FLAG_SECURE,
                0,
            );
            if h_url.is_null() {
                InternetCloseHandle(h_inet);
                return Err("Unable to reach update server".to_string());
            }

            let mut out = Vec::new();
            let mut buf = [0u8; 8192];
            loop {
                let mut bytes_read: u32 = 0;
                let ok = InternetReadFile(
                    h_url,
                    buf.as_mut_ptr(),
                    buf.len() as u32,
                    &mut bytes_read,
                );
                if ok == 0 || bytes_read == 0 {
                    break;
                }
                out.extend_from_slice(&buf[..bytes_read as usize]);
                if out.len() > 2 * 1024 * 1024 {
                    break;
                }
            }

            InternetCloseHandle(h_url);
            InternetCloseHandle(h_inet);
            String::from_utf8(out).map_err(|_| "Invalid UTF-8 response".to_string())
        }
    }

    pub fn download_and_install_update(
        url: String,
        status_arc: Arc<RwLock<UpdateInstallStatus>>,
    ) {
        let set_status = |st: &str, pct: u8, msg: &str, err: Option<String>| {
            if let Ok(mut guard) = status_arc.write() {
                guard.status = st.to_string();
                guard.percent = pct;
                guard.message = msg.to_string();
                guard.error = err;
            }
        };

        set_status("downloading", 2, "Connecting to release server...", None);

        let agent = to_wide_null("AD-Rusty-Updater/1.1");
        let wide_url = to_wide_null(&url);

        let dest_path: PathBuf = std::env::temp_dir().join("AD-Rusty-Update-Setup.exe");

        unsafe {
            let h_inet = InternetOpenW(
                agent.as_ptr(),
                INTERNET_OPEN_TYPE_PRECONFIG,
                std::ptr::null(),
                std::ptr::null(),
                0,
            );
            if h_inet.is_null() {
                set_status("error", 0, "Download failed", Some("Windows networking init failed".to_string()));
                return;
            }

            let h_url = InternetOpenUrlW(
                h_inet,
                wide_url.as_ptr(),
                std::ptr::null(),
                0,
                INTERNET_FLAG_RELOAD | INTERNET_FLAG_NO_CACHE_WRITE | INTERNET_FLAG_SECURE,
                0,
            );
            if h_url.is_null() {
                InternetCloseHandle(h_inet);
                set_status("error", 0, "Download failed", Some("Could not open release download URL".to_string()));
                return;
            }

            let mut total_size: u32 = 0;
            let mut size_len = std::mem::size_of::<u32>() as u32;
            let mut idx: u32 = 0;
            let _ = HttpQueryInfoW(
                h_url,
                HTTP_QUERY_CONTENT_LENGTH | HTTP_QUERY_FLAG_NUMBER,
                (&mut total_size as *mut u32) as *mut c_void,
                &mut size_len,
                &mut idx,
            );

            let Ok(mut file) = File::create(&dest_path) else {
                InternetCloseHandle(h_url);
                InternetCloseHandle(h_inet);
                set_status("error", 0, "Download failed", Some("Cannot write temporary installer".to_string()));
                return;
            };

            let mut downloaded: u64 = 0;
            let mut buf = [0u8; 32768];
            loop {
                let mut bytes_read: u32 = 0;
                let ok = InternetReadFile(
                    h_url,
                    buf.as_mut_ptr(),
                    buf.len() as u32,
                    &mut bytes_read,
                );
                if ok == 0 {
                    InternetCloseHandle(h_url);
                    InternetCloseHandle(h_inet);
                    set_status("error", 0, "Download interrupted", Some("Network stream interrupted".to_string()));
                    return;
                }
                if bytes_read == 0 {
                    break;
                }
                if file.write_all(&buf[..bytes_read as usize]).is_err() {
                    InternetCloseHandle(h_url);
                    InternetCloseHandle(h_inet);
                    set_status("error", 0, "Disk write error", Some("Failed writing update file".to_string()));
                    return;
                }
                downloaded += bytes_read as u64;
                let pct = if total_size > 0 {
                    ((downloaded * 98) / total_size as u64).min(98) as u8
                } else {
                    ((downloaded / 65536).min(95)) as u8
                };
                set_status("downloading", pct, "Downloading AD Rusty update...", None);
            }

            let _ = file.flush();
            drop(file);
            InternetCloseHandle(h_url);
            InternetCloseHandle(h_inet);

            if downloaded < 100_000 {
                set_status("error", 0, "Invalid installer", Some("Downloaded file is too small".to_string()));
                return;
            }

            set_status("installing", 100, "Installing update in place...", None);

            // Launch NSIS installer silently (/S) to upgrade in-place without uninstalling or wiping settings
            let spawn_res = Command::new(&dest_path).arg("/S").spawn();
            if spawn_res.is_err() {
                set_status("error", 100, "Install failed", Some("Could not launch installer".to_string()));
                return;
            }

            std::thread::sleep(std::time::Duration::from_millis(650));
            std::process::exit(0);
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod win {
    use super::*;

    pub fn move_mouse_relative(_dx: i32, _dy: i32) {}
    pub fn move_mouse_absolute(_x_ratio: f64, _y_ratio: f64) {}
    pub fn mouse_click(_button: &str) {}
    pub fn mouse_scroll(_delta_y: i32) {}
    pub fn send_media_key(_action: &str) {}
    pub fn send_hotkey(_shortcut: &str) {}
    pub fn lock_workstation() {}
    pub fn read_clipboard_text() -> Option<String> {
        None
    }
    pub fn write_clipboard_text(_text: &str) -> bool {
        false
    }
    pub fn scan_installed_apps() -> Vec<Value> {
        Vec::new()
    }
    pub fn launch_app(_executable: &str, _app_id: Option<&str>) {}
    pub fn list_running_processes() -> Vec<Value> {
        Vec::new()
    }
    pub fn kill_process(_pid: u64) {}
    pub fn launch_scrcpy() -> bool {
        false
    }
    pub fn https_get_string(_url: &str) -> Result<String, String> {
        Err("Native Windows updater is only available on Windows".to_string())
    }
    pub fn download_and_install_update(
        _url: String,
        status_arc: Arc<RwLock<UpdateInstallStatus>>,
    ) {
        if let Ok(mut guard) = status_arc.write() {
            guard.status = "error".to_string();
            guard.error = Some("In-place .exe update runs on Windows".to_string());
        }
    }
}

pub use win::{
    download_and_install_update, https_get_string, kill_process, launch_app, launch_scrcpy,
    list_running_processes, lock_workstation, mouse_click, mouse_scroll, move_mouse_absolute,
    move_mouse_relative, read_clipboard_text, scan_installed_apps, send_hotkey, send_media_key,
    write_clipboard_text,
};

pub fn handle_touchpad_payload(payload: &Value) {
    let kind = payload.get("kind").and_then(|v| v.as_str()).unwrap_or("");
    match kind {
        "move" => {
            let dx = payload.get("dx").and_then(|v| v.as_f64()).unwrap_or(0.0).round() as i32;
            let dy = payload.get("dy").and_then(|v| v.as_f64()).unwrap_or(0.0).round() as i32;
            if dx != 0 || dy != 0 {
                move_mouse_relative(dx, dy);
            }
        }
        "click" => {
            let button = payload.get("button").and_then(|v| v.as_str()).unwrap_or("left");
            mouse_click(button);
        }
        "scroll" => {
            let dy = payload.get("dy").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let wheel = (dy * 6.0).round() as i32;
            if wheel != 0 {
                mouse_scroll(wheel);
            }
        }
        "media" => {
            let action = payload.get("mediaAction").and_then(|v| v.as_str()).unwrap_or("");
            send_media_key(action);
        }
        "hotkey" => {
            let shortcut = payload.get("shortcut").and_then(|v| v.as_str()).unwrap_or("");
            if !shortcut.is_empty() {
                send_hotkey(shortcut);
            }
        }
        _ => {}
    }
}

pub fn handle_mirror_control_payload(payload: &Value) {
    let kind = payload.get("kind").and_then(|v| v.as_str()).unwrap_or("");
    match kind {
        "move" => {
            if let (Some(x), Some(y)) = (
                payload.get("xRatio").and_then(|v| v.as_f64()),
                payload.get("yRatio").and_then(|v| v.as_f64()),
            ) {
                move_mouse_absolute(x, y);
            }
        }
        "tap" | "click" => {
            if let (Some(x), Some(y)) = (
                payload.get("xRatio").and_then(|v| v.as_f64()),
                payload.get("yRatio").and_then(|v| v.as_f64()),
            ) {
                move_mouse_absolute(x, y);
                let button = payload.get("button").and_then(|v| v.as_str()).unwrap_or("left");
                mouse_click(button);
            }
        }
        "scroll" => {
            let sy = payload.get("scrollY").and_then(|v| v.as_f64()).unwrap_or(0.0).round() as i32;
            if sy != 0 {
                mouse_scroll(sy);
            }
        }
        _ => {}
    }
}

pub fn builtin_bridge_peer(now: u64) -> Value {
    json!({
        "id": "builtin-win-host",
        "role": "bridge",
        "name": "Windows Native Host",
        "deviceBrand": "Built-In Rust Host",
        "connectedAt": now,
        "lastSeenAt": now
    })
}
