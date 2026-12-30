use serde::Serialize;
use serde_json::{json, Value};
use std::sync::{Arc, RwLock};

#[allow(dead_code)]
pub struct HttpFetchHop {
    pub status: u16,
    pub content_type: String,
    pub location: Option<String>,
    pub body: Vec<u8>,
}

pub struct StreamAbortHandle {
    on_abort: Option<Box<dyn FnOnce() + Send>>,
}

impl StreamAbortHandle {
    pub fn new<F: FnOnce() + Send + 'static>(f: F) -> Self {
        Self {
            on_abort: Some(Box::new(f)),
        }
    }

    pub fn abort(&mut self) {
        if let Some(f) = self.on_abort.take() {
            f();
        }
    }
}

impl Drop for StreamAbortHandle {
    fn drop(&mut self) {
        self.abort();
    }
}

pub struct HttpStreamHead {
    pub status: u16,
    pub content_type: String,
    pub location: Option<String>,
    pub rx: Option<tokio::sync::mpsc::Receiver<Vec<u8>>>,
    pub abort: Option<StreamAbortHandle>,
}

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

#[derive(Clone, Serialize)]
pub struct EngineInstallStatus {
    pub status: String, // "idle" | "installing" | "ready" | "error"
    pub message: String,
    #[serde(rename = "npcapAvailable")]
    pub npcap_available: bool,
}

impl Default for EngineInstallStatus {
    fn default() -> Self {
        Self {
            status: "idle".to_string(),
            message: String::new(),
            npcap_available: false,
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
    use std::io::{BufRead, BufReader, Write};
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
    use std::sync::{Mutex, OnceLock};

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
    const INTERNET_FLAG_NO_AUTO_REDIRECT: u32 = 0x0020_0000;
    const INTERNET_FLAG_PRAGMA_NOCACHE: u32 = 0x0000_0100;
    const HTTP_QUERY_CONTENT_TYPE: u32 = 1;
    const HTTP_QUERY_CONTENT_LENGTH: u32 = 5;
    const HTTP_QUERY_STATUS_CODE: u32 = 19;
    const HTTP_QUERY_LOCATION: u32 = 33;
    const HTTP_QUERY_FLAG_NUMBER: u32 = 0x2000_0000;

    const INPUT_KEYBOARD: u32 = 1;
    const KEYEVENTF_EXTENDEDKEY: u32 = 0x0001;
    const KEYEVENTF_UNICODE: u32 = 0x0004;
    const MOUSEEVENTF_MOVE: u32 = 0x0001;
    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x01;
    const CRYPTPROTECT_LOCAL_MACHINE: u32 = 0x04;

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct KeybdInput {
        w_vk: u16,
        w_scan: u16,
        dw_flags: u32,
        time: u32,
        dw_extra_info: usize,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct MouseInputPad {
        dx: i32,
        dy: i32,
        mouse_data: u32,
        dw_flags: u32,
        time: u32,
        dw_extra_info: usize,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    union InputUnion {
        ki: KeybdInput,
        mi: MouseInputPad,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct InputEvent {
        r#type: u32,
        u: InputUnion,
    }

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetCursorPos(lp_point: *mut Point) -> i32;
        fn SetCursorPos(x: i32, y: i32) -> i32;
        fn GetSystemMetrics(n_index: i32) -> i32;
        fn mouse_event(dw_flags: u32, dx: u32, dy: u32, dw_data: i32, dw_extra_info: usize);
        fn keybd_event(b_vk: u8, b_scan: u8, dw_flags: u32, dw_extra_info: usize);
        fn SendInput(c_inputs: u32, p_inputs: *const InputEvent, cb_size: i32) -> u32;
        fn VkKeyScanW(ch: u16) -> i16;
        fn MapVirtualKeyW(u_code: u32, u_map_type: u32) -> u32;
        fn OpenClipboard(h_wnd_new_owner: *mut c_void) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn GetClipboardData(u_format: u32) -> *mut c_void;
        fn SetClipboardData(u_format: u32, h_mem: *mut c_void) -> *mut c_void;
        fn LockWorkStation() -> i32;
    }

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    const LOAD_WITH_ALTERED_SEARCH_PATH: u32 = 0x0000_0008;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct FileTime {
        dw_low: u32,
        dw_high: u32,
    }

    #[repr(C)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }

    #[repr(C)]
    struct SystemPowerStatus {
        ac_line_status: u8,
        battery_flag: u8,
        battery_life_percent: u8,
        system_status_flag: u8,
        battery_life_time: u32,
        battery_full_life_time: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(u_flags: u32, dw_bytes: usize) -> *mut c_void;
        fn GlobalLock(h_mem: *mut c_void) -> *mut c_void;
        fn GlobalUnlock(h_mem: *mut c_void) -> i32;
        fn GlobalFree(h_mem: *mut c_void) -> *mut c_void;
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
        fn SetDllDirectoryW(lp_path_name: *const u16) -> i32;
        fn LoadLibraryExW(
            lp_lib_file_name: *const u16,
            h_file: *mut c_void,
            dw_flags: u32,
        ) -> *mut c_void;
        fn GetProcAddress(h_module: *mut c_void, lp_proc_name: *const u8) -> *mut c_void;
        fn GetSystemTimes(
            lp_idle_time: *mut FileTime,
            lp_kernel_time: *mut FileTime,
            lp_user_time: *mut FileTime,
        ) -> i32;
        fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
        fn GetSystemPowerStatus(lp_system_power_status: *mut SystemPowerStatus) -> i32;
        fn GetDiskFreeSpaceExW(
            lp_directory_name: *const u16,
            lp_free_bytes_available_to_caller: *mut u64,
            lp_total_number_of_bytes: *mut u64,
            lp_total_number_of_free_bytes: *mut u64,
        ) -> i32;
        fn Beep(dw_freq: u32, dw_duration: u32) -> i32;
        fn GetCurrentProcess() -> *mut c_void;
        fn SetProcessWorkingSetSize(
            h_process: *mut c_void,
            dw_minimum_working_set_size: usize,
            dw_maximum_working_set_size: usize,
        ) -> i32;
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

    const SW_SHOWNORMAL: i32 = 1;

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            lp_operation: *const u16,
            lp_file: *const u16,
            lp_parameters: *const u16,
            lp_directory: *const u16,
            n_show_cmd: i32,
        ) -> isize;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateMutexW(
            lp_mutex_attributes: *mut c_void,
            b_initial_owner: i32,
            lp_name: *const u16,
        ) -> *mut c_void;
        fn GetLastError() -> u32;
    }

    const ERROR_ALREADY_EXISTS: u32 = 183;

    pub fn try_acquire_single_instance() -> bool {
        let name = to_wide_null("Local\\AD_Rusty_Single_Instance_v1");
        unsafe {
            let handle = CreateMutexW(std::ptr::null_mut(), 1, name.as_ptr());
            if handle.is_null() {
                return true;
            }
            if GetLastError() == ERROR_ALREADY_EXISTS {
                if let Ok(mut stream) = std::net::TcpStream::connect_timeout(
                    &std::net::SocketAddr::from(([127, 0, 0, 1], 47321)),
                    std::time::Duration::from_millis(400),
                ) {
                    use std::io::Write;
                    let _ = stream.write_all(
                        b"POST /api/window/show HTTP/1.1\r\nHost: 127.0.0.1:47321\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                    );
                }
                return false;
            }
            true
        }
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
            "mic_mute" => set_mic_mute(None),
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

    static CLIPBOARD_SUPPRESS_UNTIL_MS: std::sync::atomic::AtomicU64 =
        std::sync::atomic::AtomicU64::new(0);
    static TYPING_PASTE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

    fn now_epoch_ms() -> u64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    pub fn is_clipboard_watch_suppressed() -> bool {
        now_epoch_ms() < CLIPBOARD_SUPPRESS_UNTIL_MS.load(std::sync::atomic::Ordering::Relaxed)
    }

    fn suppress_clipboard_watcher(duration_ms: u64) {
        let target = now_epoch_ms().saturating_add(duration_ms);
        CLIPBOARD_SUPPRESS_UNTIL_MS.store(target, std::sync::atomic::Ordering::Relaxed);
    }

    fn make_vk_event(vk: u16, flags: u32) -> InputEvent {
        let mut ev: InputEvent = unsafe { std::mem::zeroed() };
        let scan = unsafe { MapVirtualKeyW(vk as u32, 0) as u16 };
        ev.r#type = INPUT_KEYBOARD;
        ev.u.ki = KeybdInput {
            w_vk: vk,
            w_scan: scan,
            dw_flags: flags,
            time: 0,
            dw_extra_info: 0,
        };
        ev
    }

    fn make_unicode_event(code_unit: u16, up: bool) -> InputEvent {
        let mut ev: InputEvent = unsafe { std::mem::zeroed() };
        ev.r#type = INPUT_KEYBOARD;
        ev.u.ki = KeybdInput {
            w_vk: 0,
            w_scan: code_unit,
            dw_flags: if up {
                KEYEVENTF_UNICODE | KEYEVENTF_KEYUP
            } else {
                KEYEVENTF_UNICODE
            },
            time: 0,
            dw_extra_info: 0,
        };
        ev
    }

    fn dispatch_inputs(events: &[InputEvent]) -> u32 {
        if events.is_empty() {
            return 0;
        }
        let mut sent_total: u32 = 0;
        for chunk in events.chunks(64) {
            let sent = unsafe {
                SendInput(
                    chunk.len() as u32,
                    chunk.as_ptr(),
                    std::mem::size_of::<InputEvent>() as i32,
                )
            };
            sent_total = sent_total.saturating_add(sent);
        }
        sent_total
    }

    fn paste_text_atomically(text: &str) -> bool {
        let lock = TYPING_PASTE_LOCK.get_or_init(|| Mutex::new(()));
        let _guard = match lock.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };

        suppress_clipboard_watcher(600);
        let prev_clip = read_clipboard_text();

        let mut wrote = false;
        for _ in 0..5 {
            if write_clipboard_text(text) {
                wrote = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(6));
        }
        if !wrote {
            return false;
        }

        std::thread::sleep(std::time::Duration::from_millis(8));
        // Release any stuck Shift/Alt/Win keys before sending Ctrl+V so target app always pastes cleanly
        let paste_seq = [
            make_vk_event(0x10, KEYEVENTF_KEYUP),
            make_vk_event(0x12, KEYEVENTF_KEYUP),
            make_vk_event(0x5B, KEYEVENTF_KEYUP),
            make_vk_event(0x11, 0),
            make_vk_event(0x56, 0),
            make_vk_event(0x56, KEYEVENTF_KEYUP),
            make_vk_event(0x11, KEYEVENTF_KEYUP),
        ];
        let sent = dispatch_inputs(&paste_seq);
        if sent == 0 {
            unsafe {
                keybd_event(0x11, 0, 0, 0);
                keybd_event(0x56, 0, 0, 0);
                keybd_event(0x56, 0, KEYEVENTF_KEYUP, 0);
                keybd_event(0x11, 0, KEYEVENTF_KEYUP, 0);
            }
        }

        // Wait for the focused app to consume CF_UNICODETEXT before restoring original clipboard
        std::thread::sleep(std::time::Duration::from_millis(95));
        suppress_clipboard_watcher(450);
        if let Some(prev) = prev_clip {
            for _ in 0..3 {
                if write_clipboard_text(&prev) {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
        }
        true
    }

    pub fn begin_unicode_paste_burst() -> Option<String> {
        suppress_clipboard_watcher(900);
        read_clipboard_text()
    }

    pub fn paste_unicode_in_burst(text: &str) -> bool {
        let lock = TYPING_PASTE_LOCK.get_or_init(|| Mutex::new(()));
        let _guard = match lock.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };

        suppress_clipboard_watcher(900);
        let mut wrote = false;
        for _ in 0..5 {
            if write_clipboard_text(text) {
                wrote = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        if !wrote {
            return false;
        }

        std::thread::sleep(std::time::Duration::from_millis(4));
        let paste_seq = [
            make_vk_event(0x10, KEYEVENTF_KEYUP),
            make_vk_event(0x12, KEYEVENTF_KEYUP),
            make_vk_event(0x5B, KEYEVENTF_KEYUP),
            make_vk_event(0x11, 0),
            make_vk_event(0x56, 0),
            make_vk_event(0x56, KEYEVENTF_KEYUP),
            make_vk_event(0x11, KEYEVENTF_KEYUP),
        ];
        let sent = dispatch_inputs(&paste_seq);
        if sent == 0 {
            unsafe {
                keybd_event(0x11, 0, 0, 0);
                keybd_event(0x56, 0, 0, 0);
                keybd_event(0x56, 0, KEYEVENTF_KEYUP, 0);
                keybd_event(0x11, 0, KEYEVENTF_KEYUP, 0);
            }
        }
        // Let the target Windows app consume CF_UNICODETEXT cleanly before next event
        std::thread::sleep(std::time::Duration::from_millis(22));
        true
    }

    pub fn end_unicode_paste_burst(prev_clip: Option<String>) {
        let lock = TYPING_PASTE_LOCK.get_or_init(|| Mutex::new(()));
        let _guard = match lock.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        suppress_clipboard_watcher(550);
        if let Some(prev) = prev_clip {
            for _ in 0..3 {
                if write_clipboard_text(&prev) {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
        }
    }

    pub fn send_unicode_text(text: &str) {
        if text.is_empty() {
            return;
        }
        let cleaned: String = text.chars().filter(|&c| c != '\r').take(512).collect();
        if cleaned.is_empty() {
            return;
        }

        let has_arabic = cleaned.chars().any(|c| {
            ('\u{0600}'..='\u{06FF}').contains(&c)
                || ('\u{0750}'..='\u{077F}').contains(&c)
                || ('\u{08A0}'..='\u{08FF}').contains(&c)
                || ('\u{FB50}'..='\u{FDFF}').contains(&c)
                || ('\u{FE70}'..='\u{FEFF}').contains(&c)
        });
        if has_arabic {
            let _ = paste_text_atomically(&cleaned);
            return;
        }

        // Direct Win32 SendInput KEYEVENTF_UNICODE for non-Arabic scripts (French, Emoji, Latin).
        let has_non_ascii = cleaned.chars().any(|c| !c.is_ascii());
        if has_non_ascii {
            let chars: Vec<char> = cleaned.chars().collect();
            for (idx, &ch) in chars.iter().enumerate() {
                let ok = match ch {
                    '\n' => {
                        let evs = [make_vk_event(0x0D, 0), make_vk_event(0x0D, KEYEVENTF_KEYUP)];
                        dispatch_inputs(&evs) == 2
                    }
                    '\t' => {
                        let evs = [make_vk_event(0x09, 0), make_vk_event(0x09, KEYEVENTF_KEYUP)];
                        dispatch_inputs(&evs) == 2
                    }
                    ' ' => {
                        let evs = [make_vk_event(0x20, 0), make_vk_event(0x20, KEYEVENTF_KEYUP)];
                        dispatch_inputs(&evs) == 2
                    }
                    _ => {
                        let mut buf = [0u16; 2];
                        let units = ch.encode_utf16(&mut buf);
                        if units.len() == 2 {
                            let evs = [
                                make_unicode_event(units[0], false),
                                make_unicode_event(units[1], false),
                                make_unicode_event(units[0], true),
                                make_unicode_event(units[1], true),
                            ];
                            dispatch_inputs(&evs) == 4
                        } else {
                            let evs = [
                                make_unicode_event(units[0], false),
                                make_unicode_event(units[0], true),
                            ];
                            dispatch_inputs(&evs) == 2
                        }
                    }
                };
                if !ok {
                    // Fallback to atomic clipboard paste for remaining characters if SendInput was blocked (e.g. UIPI)
                    let rem: String = chars[idx..].iter().collect();
                    let _ = paste_text_atomically(&rem);
                    return;
                }
                if chars.len() > 1 && idx + 1 < chars.len() {
                    std::thread::sleep(std::time::Duration::from_millis(2));
                }
            }
            return;
        }

        // Fast-path for pure ASCII: direct batched KEYEVENTF_UNICODE / VK injection (0ms latency)
        let mut batch: Vec<InputEvent> = Vec::with_capacity(cleaned.len() * 2);
        let flush_batch = |events: &mut Vec<InputEvent>| -> bool {
            if events.is_empty() {
                return true;
            }
            let expected = events.len() as u32;
            let sent = dispatch_inputs(events);
            let ok = sent >= expected;
            events.clear();
            ok
        };

        for ch in cleaned.chars() {
            match ch {
                '\n' => {
                    batch.push(make_vk_event(0x0D, 0));
                    batch.push(make_vk_event(0x0D, KEYEVENTF_KEYUP));
                }
                '\t' => {
                    batch.push(make_vk_event(0x09, 0));
                    batch.push(make_vk_event(0x09, KEYEVENTF_KEYUP));
                }
                ' ' => {
                    batch.push(make_vk_event(0x20, 0));
                    batch.push(make_vk_event(0x20, KEYEVENTF_KEYUP));
                }
                _ => {
                    if batch.len() + 2 > 64 {
                        if !flush_batch(&mut batch) {
                            let _ = paste_text_atomically(&cleaned);
                            return;
                        }
                    }
                    batch.push(make_unicode_event(ch as u16, false));
                    batch.push(make_unicode_event(ch as u16, true));
                }
            }
        }

        if !flush_batch(&mut batch) {
            let _ = paste_text_atomically(&cleaned);
        }
    }

    pub fn send_keyboard_key(
        key_name: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
        meta: bool,
        repeat: usize,
    ) {
        let count = repeat.clamp(1, 64);
        let mapped: Option<(u16, bool)> = match key_name {
            "Enter" | "Return" => Some((0x0D, false)),
            "Backspace" => Some((0x08, false)),
            "Tab" => Some((0x09, false)),
            "Escape" | "Esc" => Some((0x1B, false)),
            "Space" | " " => Some((0x20, false)),
            "Delete" => Some((0x2E, true)),
            "Insert" => Some((0x2D, true)),
            "Home" => Some((0x24, true)),
            "End" => Some((0x23, true)),
            "PageUp" => Some((0x21, true)),
            "PageDown" => Some((0x22, true)),
            "ArrowUp" | "Up" => Some((0x26, true)),
            "ArrowDown" | "Down" => Some((0x28, true)),
            "ArrowLeft" | "Left" => Some((0x25, true)),
            "ArrowRight" | "Right" => Some((0x27, true)),
            other => token_to_vk(other).map(|v| (v as u16, false)),
        };

        let Some((vk, extended)) = mapped else {
            return;
        };

        let mut mods: Vec<u16> = Vec::new();
        if ctrl {
            mods.push(0x11);
        }
        if alt {
            mods.push(0x12);
        }
        if shift {
            mods.push(0x10);
        }
        if meta {
            mods.push(0x5B);
        }

        let mut events: Vec<InputEvent> = Vec::with_capacity(mods.len() * 2 + count * 2);
        for &m in &mods {
            events.push(make_vk_event(m, 0));
        }
        let ext_flag = if extended { KEYEVENTF_EXTENDEDKEY } else { 0 };
        for _ in 0..count {
            events.push(make_vk_event(vk, ext_flag));
            events.push(make_vk_event(vk, ext_flag | KEYEVENTF_KEYUP));
        }
        for &m in mods.iter().rev() {
            events.push(make_vk_event(m, KEYEVENTF_KEYUP));
        }
        let sent = dispatch_inputs(&events);
        if sent == 0 {
            unsafe {
                for &m in &mods {
                    keybd_event(m as u8, 0, 0, 0);
                }
                for _ in 0..count {
                    keybd_event(vk as u8, 0, ext_flag, 0);
                    keybd_event(vk as u8, 0, ext_flag | KEYEVENTF_KEYUP, 0);
                }
                for &m in mods.iter().rev() {
                    keybd_event(m as u8, 0, KEYEVENTF_KEYUP, 0);
                }
            }
        }
    }

    fn dpapi_protect_machine(plain: &[u8]) -> Option<Vec<u8>> {
        if plain.is_empty() {
            return None;
        }
        let mut input = plain.to_vec();
        let in_blob = DataBlob {
            cb_data: input.len() as u32,
            pb_data: input.as_mut_ptr(),
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: std::ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &in_blob,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                CRYPTPROTECT_LOCAL_MACHINE | CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pb_data.is_null() || out_blob.cb_data == 0 {
            return None;
        }
        let bytes = unsafe {
            let slice = std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize);
            let out = slice.to_vec();
            LocalFree(out_blob.pb_data as *mut c_void);
            out
        };
        Some(bytes)
    }

    fn dpapi_unprotect_machine(cipher: &[u8]) -> Option<String> {
        if cipher.is_empty() {
            return None;
        }
        let mut input = cipher.to_vec();
        let in_blob = DataBlob {
            cb_data: input.len() as u32,
            pb_data: input.as_mut_ptr(),
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: std::ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &in_blob,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pb_data.is_null() || out_blob.cb_data == 0 {
            return None;
        }
        let text = unsafe {
            let slice = std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize);
            let s = String::from_utf8_lossy(slice).to_string();
            LocalFree(out_blob.pb_data as *mut c_void);
            s
        };
        Some(text)
    }

    fn unlock_shared_dir() -> PathBuf {
        if let Ok(pd) = std::env::var("ProgramData") {
            let dir = PathBuf::from(pd).join("AD Rusty");
            if std::fs::create_dir_all(&dir).is_ok() {
                return dir;
            }
        }
        app_local_data_dir()
    }

    fn unlock_vault_path() -> PathBuf {
        let shared = unlock_shared_dir().join("unlock_vault.bin");
        if shared.is_file() {
            return shared;
        }
        let legacy = app_local_data_dir().join("unlock_vault.bin");
        if legacy.is_file() {
            if let Ok(bytes) = std::fs::read(&legacy) {
                if std::fs::write(&shared, bytes).is_ok() {
                    let _ = std::fs::remove_file(&legacy);
                    return shared;
                }
            }
            return legacy;
        }
        shared
    }

    fn unlock_once_path() -> PathBuf {
        unlock_shared_dir().join("unlock_once.bin")
    }

    fn unlock_helper_script_path() -> PathBuf {
        unlock_shared_dir().join("unlock_helper.ps1")
    }

    fn unlock_helper_log_path() -> PathBuf {
        unlock_shared_dir().join("unlock_helper.log")
    }

    fn is_unlock_helper_installed() -> bool {
        Command::new("schtasks")
            .args(["/Query", "/TN", "AD-Rusty-Unlock-Helper"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    pub fn get_pc_unlock_status() -> Value {
        let last_msg = std::fs::read_to_string(unlock_helper_log_path())
            .ok()
            .and_then(|s| s.lines().rev().find(|l| !l.trim().is_empty()).map(|l| l.trim().to_string()));
        json!({
            "supported": true,
            "helperInstalled": is_unlock_helper_installed(),
            "passwordConfigured": unlock_vault_path().is_file(),
            "lastMessage": last_msg
        })
    }

    pub fn save_pc_unlock_password(password: &str) -> bool {
        let trimmed = password;
        if trimmed.is_empty() || trimmed.len() > 256 {
            return false;
        }
        let Some(cipher) = dpapi_protect_machine(trimmed.as_bytes()) else {
            return false;
        };
        let path = unlock_shared_dir().join("unlock_vault.bin");
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let ok = std::fs::write(&path, cipher).is_ok();
        // Clean legacy location if different
        let legacy = app_local_data_dir().join("unlock_vault.bin");
        if ok && legacy != path && legacy.exists() {
            let _ = std::fs::remove_file(&legacy);
        }
        ok
    }

    pub fn clear_pc_unlock_password() -> bool {
        let _ = std::fs::remove_file(unlock_once_path());
        let legacy = app_local_data_dir().join("unlock_vault.bin");
        if legacy.exists() {
            let _ = std::fs::remove_file(&legacy);
        }
        let p = unlock_shared_dir().join("unlock_vault.bin");
        if p.exists() {
            std::fs::remove_file(&p).is_ok()
        } else {
            true
        }
    }

    fn write_unlock_helper_script() -> Result<PathBuf, String> {
        let vault_str = unlock_shared_dir()
            .join("unlock_vault.bin")
            .to_string_lossy()
            .replace('\'', "''");
        let legacy_vault_str = app_local_data_dir()
            .join("unlock_vault.bin")
            .to_string_lossy()
            .replace('\'', "''");
        let once_str = unlock_once_path().to_string_lossy().replace('\'', "''");
        let helper_str = unlock_helper_script_path().to_string_lossy().replace('\'', "''");
        let log_str = unlock_helper_log_path().to_string_lossy().replace('\'', "''");
        let script = format!(
            r#"
param([switch]$InConsoleSession)
$ErrorActionPreference = 'SilentlyContinue'
$LogFile = '{log}'
function Write-Log([string]$msg) {{
    try {{
        $line = "[$(Get-Date -Format 'HH:mm:ss')] $msg"
        Add-Content -Path $LogFile -Value $line -ErrorAction SilentlyContinue
    }} catch {{}}
}}
Add-Type -AssemblyName System.Security

$cs = @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

public static class WinlogonUnlocker {{
    [DllImport("kernel32.dll")]
    static extern uint WTSGetActiveConsoleSessionId();

    [DllImport("kernel32.dll")]
    static extern uint GetCurrentProcessId();

    [DllImport("kernel32.dll")]
    static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool ProcessIdToSessionId(uint dwProcessId, out uint pSessionId);

    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool DuplicateTokenEx(IntPtr hExistingToken, uint dwDesiredAccess, IntPtr lpTokenAttributes, int ImpersonationLevel, int TokenType, out IntPtr phNewToken);

    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool SetTokenInformation(IntPtr TokenHandle, int TokenInformationClass, ref uint TokenInformation, uint TokenInformationLength);

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessAsUserW(
        IntPtr hToken,
        string lpApplicationName,
        string lpCommandLine,
        IntPtr lpProcessAttributes,
        IntPtr lpThreadAttributes,
        bool bInheritHandles,
        uint dwCreationFlags,
        IntPtr lpEnvironment,
        string lpCurrentDirectory,
        ref STARTUPINFO lpStartupInfo,
        out PROCESS_INFORMATION lpProcessInformation
    );

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr hObject);

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern IntPtr OpenDesktop(string lpszDesktop, uint dwFlags, bool fInherit, uint dwDesiredAccess);

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SetThreadDesktop(IntPtr hDesktop);

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool CloseDesktop(IntPtr hDesktop);

    [DllImport("kernel32.dll")]
    static extern uint SetThreadExecutionState(uint esFlags);

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    static extern short VkKeyScanW(char ch);

    [DllImport("user32.dll")]
    static extern uint MapVirtualKeyW(uint uCode, uint uMapType);

    [DllImport("user32.dll")]
    static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO {{
        public int cb;
        public string lpReserved;
        public string lpDesktop;
        public string lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2;
        public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }}

    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION {{
        public IntPtr hProcess;
        public IntPtr hThread;
        public uint dwProcessId;
        public uint dwThreadId;
    }}

    [StructLayout(LayoutKind.Sequential)]
    struct INPUT {{
        public uint type;
        public INPUTUNION U;
    }}

    [StructLayout(LayoutKind.Explicit)]
    struct INPUTUNION {{
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }}

    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT {{
        public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }}

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT {{
        public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }}

    const uint INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_KEYUP = 0x0002;
    const uint KEYEVENTF_UNICODE = 0x0004;

    static bool TryLaunchWithToken(IntPtr hDup, string scriptPath) {{
        string psExe = Environment.GetFolderPath(Environment.SpecialFolder.System) + "\\WindowsPowerShell\\v1.0\\powershell.exe";
        STARTUPINFO si = new STARTUPINFO();
        si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
        si.lpDesktop = "winsta0\\Winlogon";
        si.dwFlags = 1;
        si.wShowWindow = 0;

        PROCESS_INFORMATION pi;
        string cmd = "\"" + psExe + "\" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File \"" + scriptPath + "\" -InConsoleSession";
        bool ok = CreateProcessAsUserW(hDup, psExe, cmd, IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, null, ref si, out pi);
        if (ok) {{
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
            return true;
        }}
        return false;
    }}

    public static string RelaunchInActiveConsoleIfNeeded(string scriptPath) {{
        uint activeSession = WTSGetActiveConsoleSessionId();
        if (activeSession == 0xFFFFFFFF) return "no_console_session";
        uint mySession = 0;
        if (!ProcessIdToSessionId(GetCurrentProcessId(), out mySession)) return "no_my_session";
        if (mySession == activeSession) return "already_console";

        // Strategy 1 (Most reliable on Win10/11): Clone winlogon.exe's primary token in active console session
        try {{
            foreach (Process p in Process.GetProcessesByName("winlogon")) {{
                uint pSess = 0;
                if (ProcessIdToSessionId((uint)p.Id, out pSess) && pSess == activeSession) {{
                    IntPtr hProc = OpenProcess(0x0400, false, (uint)p.Id); // PROCESS_QUERY_INFORMATION
                    if (hProc != IntPtr.Zero) {{
                        IntPtr hTok = IntPtr.Zero;
                        IntPtr hDup = IntPtr.Zero;
                        try {{
                            if (OpenProcessToken(hProc, 0x02000000, out hTok) &&
                                DuplicateTokenEx(hTok, 0x02000000, IntPtr.Zero, 2, 1, out hDup)) {{
                                if (TryLaunchWithToken(hDup, scriptPath)) {{
                                    return "launched_winlogon";
                                }}
                            }}
                        }} finally {{
                            if (hDup != IntPtr.Zero) CloseHandle(hDup);
                            if (hTok != IntPtr.Zero) CloseHandle(hTok);
                            CloseHandle(hProc);
                        }}
                    }}
                }}
            }}
        }} catch {{}}

        // Strategy 2: Duplicate SYSTEM token and reassign TokenSessionId to activeSession
        IntPtr hToken = IntPtr.Zero;
        IntPtr hSysDup = IntPtr.Zero;
        try {{
            if (OpenProcessToken(GetCurrentProcess(), 0x02000000, out hToken) &&
                DuplicateTokenEx(hToken, 0x02000000, IntPtr.Zero, 2, 1, out hSysDup) &&
                SetTokenInformation(hSysDup, 12, ref activeSession, 4)) {{
                if (TryLaunchWithToken(hSysDup, scriptPath)) {{
                    return "launched_system";
                }}
            }}
        }} finally {{
            if (hSysDup != IntPtr.Zero) CloseHandle(hSysDup);
            if (hToken != IntPtr.Zero) CloseHandle(hToken);
        }}
        return "relaunch_failed_" + Marshal.GetLastWin32Error();
    }}

    static void SendVk(ushort vk) {{
        ushort scan = (ushort)MapVirtualKeyW(vk, 0);
        var arr = new INPUT[2];
        arr[0].type = INPUT_KEYBOARD;
        arr[0].U.ki.wVk = vk;
        arr[0].U.ki.wScan = scan;
        arr[1].type = INPUT_KEYBOARD;
        arr[1].U.ki.wVk = vk;
        arr[1].U.ki.wScan = scan;
        arr[1].U.ki.dwFlags = KEYEVENTF_KEYUP;
        SendInput(2, arr, Marshal.SizeOf(typeof(INPUT)));
    }}

    static void SendCombo(ushort modVk, ushort keyVk) {{
        ushort modScan = (ushort)MapVirtualKeyW(modVk, 0);
        ushort keyScan = (ushort)MapVirtualKeyW(keyVk, 0);
        var arr = new INPUT[4];
        arr[0].type = INPUT_KEYBOARD; arr[0].U.ki.wVk = modVk; arr[0].U.ki.wScan = modScan;
        arr[1].type = INPUT_KEYBOARD; arr[1].U.ki.wVk = keyVk; arr[1].U.ki.wScan = keyScan;
        arr[2].type = INPUT_KEYBOARD; arr[2].U.ki.wVk = keyVk; arr[2].U.ki.wScan = keyScan; arr[2].U.ki.dwFlags = KEYEVENTF_KEYUP;
        arr[3].type = INPUT_KEYBOARD; arr[3].U.ki.wVk = modVk; arr[3].U.ki.wScan = modScan; arr[3].U.ki.dwFlags = KEYEVENTF_KEYUP;
        SendInput(4, arr, Marshal.SizeOf(typeof(INPUT)));
    }}

    static void SendCharReliably(char c) {{
        if (c >= 0x20 && c <= 0x7E) {{
            short vkScan = VkKeyScanW(c);
            if (vkScan != -1) {{
                ushort vk = (ushort)(vkScan & 0xFF);
                int shiftState = (vkScan >> 8) & 0xFF;
                bool needShift = (shiftState & 1) != 0;
                bool needCtrl = (shiftState & 2) != 0;
                bool needAlt = (shiftState & 4) != 0;
                var seq = new System.Collections.Generic.List<INPUT>();
                if (needCtrl) {{ var k = new INPUT {{ type = INPUT_KEYBOARD }}; k.U.ki.wVk = 0x11; k.U.ki.wScan = (ushort)MapVirtualKeyW(0x11, 0); seq.Add(k); }}
                if (needAlt) {{ var k = new INPUT {{ type = INPUT_KEYBOARD }}; k.U.ki.wVk = 0x12; k.U.ki.wScan = (ushort)MapVirtualKeyW(0x12, 0); seq.Add(k); }}
                if (needShift) {{ var k = new INPUT {{ type = INPUT_KEYBOARD }}; k.U.ki.wVk = 0x10; k.U.ki.wScan = (ushort)MapVirtualKeyW(0x10, 0); seq.Add(k); }}
                ushort scan = (ushort)MapVirtualKeyW(vk, 0);
                var down = new INPUT {{ type = INPUT_KEYBOARD }}; down.U.ki.wVk = vk; down.U.ki.wScan = scan; seq.Add(down);
                var up = new INPUT {{ type = INPUT_KEYBOARD }}; up.U.ki.wVk = vk; up.U.ki.wScan = scan; up.U.ki.dwFlags = KEYEVENTF_KEYUP; seq.Add(up);
                if (needShift) {{ var k = new INPUT {{ type = INPUT_KEYBOARD }}; k.U.ki.wVk = 0x10; k.U.ki.wScan = (ushort)MapVirtualKeyW(0x10, 0); k.U.ki.dwFlags = KEYEVENTF_KEYUP; seq.Add(k); }}
                if (needAlt) {{ var k = new INPUT {{ type = INPUT_KEYBOARD }}; k.U.ki.wVk = 0x12; k.U.ki.wScan = (ushort)MapVirtualKeyW(0x12, 0); k.U.ki.dwFlags = KEYEVENTF_KEYUP; seq.Add(k); }}
                if (needCtrl) {{ var k = new INPUT {{ type = INPUT_KEYBOARD }}; k.U.ki.wVk = 0x11; k.U.ki.wScan = (ushort)MapVirtualKeyW(0x11, 0); k.U.ki.dwFlags = KEYEVENTF_KEYUP; seq.Add(k); }}
                SendInput((uint)seq.Count, seq.ToArray(), Marshal.SizeOf(typeof(INPUT)));
                return;
            }}
        }}
        var uni = new INPUT[2];
        uni[0].type = INPUT_KEYBOARD; uni[0].U.ki.wScan = c; uni[0].U.ki.dwFlags = KEYEVENTF_UNICODE;
        uni[1].type = INPUT_KEYBOARD; uni[1].U.ki.wScan = c; uni[1].U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
        SendInput(2, uni, Marshal.SizeOf(typeof(INPUT)));
    }}

    static void SlideLockCurtainUp() {{
        const uint MOUSEEVENTF_MOVE = 0x0001;
        const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
        const uint MOUSEEVENTF_LEFTUP = 0x0004;
        const uint MOUSEEVENTF_ABSOLUTE = 0x8000;
        mouse_event(MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_MOVE, 32768, 56000, 0, UIntPtr.Zero);
        Thread.Sleep(50);
        mouse_event(MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_LEFTDOWN, 32768, 56000, 0, UIntPtr.Zero);
        for (int step = 1; step <= 10; step++) {{
            int y = 56000 - (step * 4600);
            mouse_event(MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_MOVE, 32768, (uint)y, 0, UIntPtr.Zero);
            Thread.Sleep(14);
        }}
        mouse_event(MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_LEFTUP, 32768, 10000, 0, UIntPtr.Zero);
    }}

    public static string Unlock(string password) {{
        // Wake monitor & keep display active
        SetThreadExecutionState(0x80000003);
        mouse_event(0x0001, 6, 0, 0, UIntPtr.Zero);
        Thread.Sleep(240);
        IntPtr hDesk = OpenDesktop("Winlogon", 0, false, 0x01FF);
        bool attachedWinlogon = false;
        if (hDesk != IntPtr.Zero) {{
            attachedWinlogon = SetThreadDesktop(hDesk);
        }}
        try {{
            // Dismiss lock screen curtain cleanly & focus Windows Hello PIN / Password input box
            SlideLockCurtainUp();
            Thread.Sleep(240);
            SendVk(0x20); // Space lifts lock curtain if still up
            Thread.Sleep(720);
            // Guarantee empty PIN/Password field (clear any stray key from waking the curtain)
            SendCombo(0x11, 0x41); // Ctrl+A
            Thread.Sleep(45);
            SendVk(0x08); // Backspace
            Thread.Sleep(35);
            SendVk(0x2E); // Delete
            Thread.Sleep(90);
            foreach (char c in password) {{
                SendCharReliably(c);
                Thread.Sleep(32);
            }}
            Thread.Sleep(220);
            SendVk(0x0D); // Enter
            return attachedWinlogon ? "typed_winlogon" : "typed_default_desktop";
        }} finally {{
            if (hDesk != IntPtr.Zero) {{
                CloseDesktop(hDesk);
            }}
        }}
    }}
}}
"@
Add-Type -TypeDefinition $cs -ErrorAction SilentlyContinue

if (-not $InConsoleSession) {{
    $relaunch = [WinlogonUnlocker]::RelaunchInActiveConsoleIfNeeded('{helper}')
    Write-Log "Session0 handoff: $relaunch"
    if ($relaunch -eq 'launched_winlogon' -or $relaunch -eq 'launched_system') {{
        exit 0
    }}
}}

$onceFile = '{once}'
$vaultFile = '{vault}'
$legacyVaultFile = '{legacy_vault}'
$cipherBytes = $null
if (Test-Path $onceFile) {{
    $cipherBytes = [System.IO.File]::ReadAllBytes($onceFile)
    Remove-Item -Force $onceFile -ErrorAction SilentlyContinue
}} elseif (Test-Path $vaultFile) {{
    $cipherBytes = [System.IO.File]::ReadAllBytes($vaultFile)
}} elseif (Test-Path $legacyVaultFile) {{
    $cipherBytes = [System.IO.File]::ReadAllBytes($legacyVaultFile)
}}
if ($null -eq $cipherBytes -or $cipherBytes.Length -eq 0) {{
    Write-Log "No vault password found"
    exit 0
}}
try {{
    $plainBytes = [System.Security.Cryptography.ProtectedData]::Unprotect($cipherBytes, $null, [System.Security.Cryptography.DataProtectionScope]::LocalMachine)
    $pw = [System.Text.Encoding]::UTF8.GetString($plainBytes)
    [Array]::Clear($plainBytes, 0, $plainBytes.Length)
    if ([string]::IsNullOrEmpty($pw)) {{
        Write-Log "Empty decrypted password"
        exit 0
    }}
    $res = [WinlogonUnlocker]::Unlock($pw)
    Write-Log "Unlock completed: $res"
    $pw = $null
}} catch {{
    Write-Log "Decrypt/Unlock error: $($_.Exception.Message)"
}}
"#,
            once = once_str,
            vault = vault_str,
            legacy_vault = legacy_vault_str,
            helper = helper_str,
            log = log_str
        );
        let path = unlock_helper_script_path();
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        std::fs::write(&path, script).map_err(|e| e.to_string())?;
        Ok(path)
    }

    pub fn setup_pc_unlock_helper() -> Value {
        let Ok(script_path) = write_unlock_helper_script() else {
            return json!({ "ok": false, "helperInstalled": false, "message": "Could not write unlock helper script" });
        };
        let sp = script_path.to_string_lossy().replace('\'', "''");
        let dir_sp = unlock_shared_dir().to_string_lossy().replace('\'', "''");
        let setup_ps = format!(
            "$ErrorActionPreference='SilentlyContinue'\n\
             $helperDir = '{dir}'\n\
             $helperPath = '{path}'\n\
             if (-not (Test-Path $helperDir)) {{ New-Item -ItemType Directory -Path $helperDir -Force | Out-Null }}\n\
             & icacls $helperDir /grant '*S-1-5-32-545:(OI)(CI)M' /T /Q | Out-Null\n\
             $psExe = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'\n\
             $action = New-ScheduledTaskAction -Execute $psExe -Argument (\"-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `\"$helperPath`\"\")\n\
             $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest\n\
             $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 1)\n\
             Register-ScheduledTask -TaskName 'AD-Rusty-Unlock-Helper' -Action $action -Principal $principal -Settings $settings -Force | Out-Null\n\
             try {{\n\
               $svc = New-Object -ComObject Schedule.Service\n\
               $svc.Connect()\n\
               $task = $svc.GetFolder('\\').GetTask('AD-Rusty-Unlock-Helper')\n\
               $sddl = $task.GetSecurityDescriptor(0xF)\n\
               if ($sddl -and ($sddl -notmatch 'FRFX;;;AU') -and ($sddl -notmatch 'FA;;;AU')) {{\n\
                 $task.SetSecurityDescriptor($sddl + '(A;;FRFX;;;AU)', 0)\n\
               }}\n\
             }} catch {{}}\n",
            dir = dir_sp,
            path = sp
        );
        let reg_script = std::env::temp_dir().join("ad-rusty-register-unlock-helper.ps1");
        if std::fs::write(&reg_script, setup_ps).is_ok() {
            let verb_runas = to_wide_null("runas");
            let exe_ps = to_wide_null("powershell.exe");
            let args = format!(
                "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"{}\"",
                reg_script.to_string_lossy()
            );
            let args_w = to_wide_null(&args);
            let rc = unsafe {
                ShellExecuteW(
                    std::ptr::null_mut(),
                    verb_runas.as_ptr(),
                    exe_ps.as_ptr(),
                    args_w.as_ptr(),
                    std::ptr::null(),
                    0,
                )
            };
            if rc > 32 {
                // Wait briefly for the elevated registration to complete
                for _ in 0..25 {
                    if is_unlock_helper_installed() {
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(300));
                }
            }
            let _ = std::fs::remove_file(&reg_script);
        }
        let installed = is_unlock_helper_installed();
        json!({
            "ok": installed,
            "helperInstalled": installed,
            "passwordConfigured": unlock_vault_path().is_file(),
            "message": if installed { "Windows Lock Screen unlock helper active" } else { "Approve the admin prompt on PC to enable Lock Screen unlock" }
        })
    }

    pub fn trigger_pc_unlock(one_time_password: Option<&str>) -> Value {
        // Wake monitor gently
        unsafe {
            mouse_event(MOUSEEVENTF_MOVE, 1, 0, 0, 0);
            mouse_event(MOUSEEVENTF_MOVE, 0xFFFF_FFFF, 0, 0, 0);
        }

        if let Some(pw) = one_time_password {
            if !pw.is_empty() && pw.len() <= 256 {
                if let Some(cipher) = dpapi_protect_machine(pw.as_bytes()) {
                    let once = unlock_once_path();
                    if let Some(parent) = once.parent() {
                        let _ = std::fs::create_dir_all(parent);
                    }
                    let _ = std::fs::write(once, cipher);
                }
            }
        }

        if is_unlock_helper_installed() {
            let _ = write_unlock_helper_script();
            let mut ok = Command::new("schtasks")
                .args(["/Run", "/TN", "AD-Rusty-Unlock-Helper"])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            if !ok {
                ok = Command::new("powershell.exe")
                    .args([
                        "-NoProfile",
                        "-NonInteractive",
                        "-WindowStyle",
                        "Hidden",
                        "-Command",
                        "Start-ScheduledTask -TaskName 'AD-Rusty-Unlock-Helper'",
                    ])
                    .creation_flags(CREATE_NO_WINDOW)
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false);
            }
            return json!({
                "ok": ok,
                "helperInstalled": true,
                "message": if ok { "Windows Lock Screen unlock triggered" } else { "Re-enable Unlock Helper once in Settings to refresh permissions" }
            });
        }

        // Fallback if helper not yet registered: if user is on default desktop / overlay, still wake + type cleanly
        let fallback_pw = one_time_password
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .or_else(|| {
                std::fs::read(unlock_vault_path())
                    .ok()
                    .and_then(|bytes| dpapi_unprotect_machine(&bytes))
            });
        if let Some(pw) = fallback_pw {
            send_keyboard_key("Space", false, false, false, false, 1);
            std::thread::sleep(std::time::Duration::from_millis(320));
            send_unicode_text(&pw);
            std::thread::sleep(std::time::Duration::from_millis(90));
            send_keyboard_key("Enter", false, false, false, false, 1);
            let _ = std::fs::remove_file(unlock_once_path());
            return json!({
                "ok": true,
                "helperInstalled": false,
                "message": "Unlock sent (enable Windows Helper once for full Win+L lock screen)"
            });
        }

        json!({
            "ok": false,
            "helperInstalled": false,
            "message": "Enter your PC password or enable the Windows Unlock Helper first"
        })
    }

    pub fn get_startup_tray_enabled() -> bool {
        let out = Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "ADRusty",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        match out {
            Ok(o) if o.status.success() => {
                let text = String::from_utf8_lossy(&o.stdout);
                text.contains("ADRusty")
            }
            _ => false,
        }
    }

    pub fn set_startup_tray_enabled(enabled: bool) -> bool {
        if enabled {
            let Ok(exe) = std::env::current_exe() else {
                return false;
            };
            let cmd = format!("\"{}\" --tray", exe.to_string_lossy());
            Command::new("reg")
                .args([
                    "add",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "ADRusty",
                    "/t",
                    "REG_SZ",
                    "/d",
                    &cmd,
                    "/f",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        } else {
            let _ = Command::new("reg")
                .args([
                    "delete",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "ADRusty",
                    "/f",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .status();
            !get_startup_tray_enabled()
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
Add-Type -AssemblyName System.Drawing
$cacheDir = Join-Path $env:LOCALAPPDATA 'AD-Rusty\icon-cache'
if (-not (Test-Path $cacheDir)) { New-Item -ItemType Directory -Path $cacheDir -Force | Out-Null }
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
      if ($name -and $name -notmatch 'Uninstall|Help|Readme|Website|Manual|Documentation|Release Notes' -and -not $seen.ContainsKey($name.ToLower())) {
        $lnk = $shell.CreateShortcut($_.FullName)
        $target = $lnk.TargetPath
        if ($target -and $target -match '\.exe$' -and (Test-Path $target)) {
          $seen[$name.ToLower()] = $true
          $exe = Split-Path -Leaf $target
          $cat = 'System'
          if ($name -match 'Code|Visual|Terminal|Git|Rust|Python|Node|Docker|Studio|Cursor|IDE|Postman') { $cat = 'Dev' }
          elseif ($name -match 'Chrome|Edge|Firefox|Brave|Spotify|VLC|Media|Music|Opera') { $cat = 'Media' }
          elseif ($name -match 'Discord|Slack|Telegram|WhatsApp|Teams|Zoom') { $cat = 'Social' }
          elseif ($name -match 'Steam|Epic|Xbox|Game|Riot|Battle') { $cat = 'Games' }
          elseif ($name -match 'OBS|Blender|Photoshop|Premiere|Figma|After Effects|Audacity|Adobe|CapCut') { $cat = 'Creative' }
          $safeKey = ([Math]::Abs(($target.ToLower()).GetHashCode())).ToString()
          $cacheFile = Join-Path $cacheDir ($safeKey + '.png')
          $iconData = ''
          try {
            if (Test-Path $cacheFile) {
              $bytes = [System.IO.File]::ReadAllBytes($cacheFile)
              if ($bytes.Length -gt 32) {
                $iconData = 'data:image/png;base64,' + [Convert]::ToBase64String($bytes)
              }
            } else {
              $ico = [System.Drawing.Icon]::ExtractAssociatedIcon($target)
              if ($ico) {
                $bmp = $ico.ToBitmap()
                $ms = New-Object System.IO.MemoryStream
                $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                $bytes = $ms.ToArray()
                $ms.Dispose()
                $bmp.Dispose()
                $ico.Dispose()
                if ($bytes.Length -gt 32 -and $bytes.Length -lt 65536) {
                  [System.IO.File]::WriteAllBytes($cacheFile, $bytes)
                  $iconData = 'data:image/png;base64,' + [Convert]::ToBase64String($bytes)
                }
              }
            }
          } catch {}
          $out += [PSCustomObject]@{
            id = 'win-' + [Math]::Abs($name.GetHashCode())
            name = $name
            category = $cat
            executable = $exe
            appId = $_.FullName
            publisher = 'Installed on PC'
            pinned = $true
            iconDataUrl = $iconData
          }
        }
      }
    }
  }
}
$out = $out | Sort-Object name
$out | Select-Object -First 120 | ConvertTo-Json -Compress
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

    #[derive(Clone, Default)]
    struct AuxMetricsCache {
        gpu_percent: f64,
        net_kbps: f64,
        ssh_connections: u64,
    }

    static PREV_CPU_TIMES: OnceLock<Mutex<(u64, u64, u64)>> = OnceLock::new();
    static AUX_METRICS_CACHE: OnceLock<Mutex<AuxMetricsCache>> = OnceLock::new();
    static AUX_SAMPLER_STARTED: OnceLock<()> = OnceLock::new();

    fn ft_to_u64(ft: FileTime) -> u64 {
        ((ft.dw_high as u64) << 32) | (ft.dw_low as u64)
    }

    fn sample_cpu_percent_native() -> f64 {
        let mut idle = FileTime::default();
        let mut kernel = FileTime::default();
        let mut user = FileTime::default();
        let ok = unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) };
        if ok == 0 {
            return 0.0;
        }
        let i = ft_to_u64(idle);
        let k = ft_to_u64(kernel);
        let u = ft_to_u64(user);
        let lock = PREV_CPU_TIMES.get_or_init(|| Mutex::new((i, k, u)));
        if let Ok(mut prev) = lock.lock() {
            let (pi, pk, pu) = *prev;
            *prev = (i, k, u);
            let di = i.saturating_sub(pi);
            let dk = k.saturating_sub(pk);
            let du = u.saturating_sub(pu);
            let total = dk.saturating_add(du);
            if total > 0 {
                let busy = total.saturating_sub(di);
                return ((busy as f64 / total as f64) * 100.0).clamp(0.0, 100.0);
            }
        }
        0.0
    }

    fn sample_memory_native() -> (f64, f64, f64) {
        let mut mem = MemoryStatusEx {
            dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
            dw_memory_load: 0,
            ull_total_phys: 0,
            ull_avail_phys: 0,
            ull_total_page_file: 0,
            ull_avail_page_file: 0,
            ull_total_virtual: 0,
            ull_avail_virtual: 0,
            ull_avail_extended_virtual: 0,
        };
        let ok = unsafe { GlobalMemoryStatusEx(&mut mem) };
        if ok == 0 || mem.ull_total_phys == 0 {
            return (0.0, 0.0, 0.0);
        }
        let used = mem.ull_total_phys.saturating_sub(mem.ull_avail_phys);
        let pct = ((used as f64 / mem.ull_total_phys as f64) * 100.0).clamp(0.0, 100.0);
        let gb = 1024.0 * 1024.0 * 1024.0;
        let used_gb = ((used as f64 / gb) * 10.0).round() / 10.0;
        let total_gb = ((mem.ull_total_phys as f64 / gb) * 10.0).round() / 10.0;
        (((pct * 10.0).round() / 10.0), used_gb, total_gb)
    }

    static LAST_AUX_METRICS_REQUEST_MS: std::sync::atomic::AtomicU64 =
        std::sync::atomic::AtomicU64::new(0);

    pub fn trim_process_working_set() {
        unsafe {
            let h = GetCurrentProcess();
            if !h.is_null() {
                let _ = SetProcessWorkingSetSize(h, usize::MAX, usize::MAX);
            }
        }
    }

    fn ensure_aux_metrics_sampler() {
        AUX_SAMPLER_STARTED.get_or_init(|| {
            std::thread::spawn(|| {
                let script = r#"
$ErrorActionPreference='SilentlyContinue'
$gpu = 0
try {
  $g = (Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Where-Object { $_.Name -like '*engtype_3D*' -or $_.Name -like '*engtype_VideoDecode*' } | Measure-Object -Property UtilizationPercentage -Sum).Sum
  if ($null -ne $g) { $gpu = [Math]::Min(100, [Math]::Max(0, [Math]::Round([double]$g, 1))) }
} catch {}
$net = 0
try {
  $n = (Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface | Measure-Object -Property BytesTotalPersec -Sum).Sum
  if ($null -ne $n) { $net = [Math]::Round([double]$n / 1024, 1) }
} catch {}
$ssh = 0
try {
  $ssh = @(Get-NetTCPConnection -State Established | Where-Object { $_.RemotePort -eq 22 -or $_.LocalPort -eq 22 }).Count
} catch {}
Write-Output "$gpu|$net|$ssh"
"#;
                loop {
                    let last_req = LAST_AUX_METRICS_REQUEST_MS.load(std::sync::atomic::Ordering::Relaxed);
                    let active = now_epoch_ms().saturating_sub(last_req) <= 12_000;
                    if active {
                        if let Some(raw) = run_powershell_silent(script) {
                            let parts: Vec<&str> = raw.trim().split('|').collect();
                            if parts.len() >= 3 {
                                let gpu = parts[0].trim().parse::<f64>().unwrap_or(0.0).clamp(0.0, 100.0);
                                let net = parts[1].trim().parse::<f64>().unwrap_or(0.0).max(0.0);
                                let ssh = parts[2].trim().parse::<u64>().unwrap_or(0);
                                let cache = AUX_METRICS_CACHE.get_or_init(|| Mutex::new(AuxMetricsCache::default()));
                                if let Ok(mut g) = cache.lock() {
                                    g.gpu_percent = gpu;
                                    g.net_kbps = net;
                                    g.ssh_connections = ssh;
                                }
                            }
                        }
                        std::thread::sleep(std::time::Duration::from_millis(4500));
                    } else {
                        // Zero PowerShell spawns while user is not viewing System Metrics / Boost!
                        std::thread::sleep(std::time::Duration::from_millis(2000));
                    }
                }
            });
        });
    }

    /// Ultra-lightweight pure Win32 CPU & RAM metrics (zero PowerShell spawn, <0.1ms)
    pub fn get_system_metrics_light() -> Value {
        let cpu = (sample_cpu_percent_native() * 10.0).round() / 10.0;
        let (ram, ram_used_gb, ram_total_gb) = sample_memory_native();
        let aux = AUX_METRICS_CACHE
            .get_or_init(|| Mutex::new(AuxMetricsCache::default()))
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        json!({
            "cpuPercent": cpu,
            "gpuPercent": aux.gpu_percent,
            "ramPercent": ram,
            "ramUsedGb": ram_used_gb,
            "ramTotalGb": ram_total_gb,
            "netKbps": aux.net_kbps,
            "sshConnections": aux.ssh_connections,
            "ts": now_epoch_ms()
        })
    }

    pub fn get_system_metrics() -> Value {
        LAST_AUX_METRICS_REQUEST_MS.store(now_epoch_ms(), std::sync::atomic::Ordering::Relaxed);
        ensure_aux_metrics_sampler();
        get_system_metrics_light()
    }

    static PC_RING_ACTIVE: std::sync::atomic::AtomicBool =
        std::sync::atomic::AtomicBool::new(false);

    pub fn play_pc_ring_chime() {
        if PC_RING_ACTIVE.swap(true, std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        std::thread::spawn(|| {
            let notes: [(u32, u32); 4] = [(880, 140), (1174, 140), (1397, 180), (1760, 260)];
            for _cycle in 0..8 {
                if !PC_RING_ACTIVE.load(std::sync::atomic::Ordering::SeqCst) {
                    break;
                }
                for &(freq, dur) in &notes {
                    if !PC_RING_ACTIVE.load(std::sync::atomic::Ordering::SeqCst) {
                        break;
                    }
                    unsafe {
                        let _ = Beep(freq, dur);
                    }
                    std::thread::sleep(std::time::Duration::from_millis(60));
                }
                std::thread::sleep(std::time::Duration::from_millis(450));
            }
            PC_RING_ACTIVE.store(false, std::sync::atomic::Ordering::SeqCst);
        });
    }

    pub fn stop_pc_ring_chime() {
        PC_RING_ACTIVE.store(false, std::sync::atomic::Ordering::SeqCst);
    }

    pub fn get_pc_device_telemetry() -> Value {
        let host_name = std::env::var("COMPUTERNAME")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Windows PC".to_string());

        let mut battery_pct: Option<u8> = None;
        let mut charging = false;
        unsafe {
            let mut sps: SystemPowerStatus = std::mem::zeroed();
            if GetSystemPowerStatus(&mut sps) != 0 {
                // 128 = no system battery, 255 = unknown
                if sps.battery_flag & 128 == 0 && sps.battery_life_percent <= 100 {
                    battery_pct = Some(sps.battery_life_percent);
                    charging = sps.ac_line_status == 1 || (sps.battery_flag & 8) != 0;
                }
            }
        }

        let mut storage_used_gb: Option<f64> = None;
        let mut storage_total_gb: Option<f64> = None;
        let drive_root = to_wide_null("C:\\");
        unsafe {
            let mut avail: u64 = 0;
            let mut total: u64 = 0;
            let mut free: u64 = 0;
            if GetDiskFreeSpaceExW(drive_root.as_ptr(), &mut avail, &mut total, &mut free) != 0
                && total > 0
            {
                let gb = 1024.0 * 1024.0 * 1024.0;
                let tot = ((total as f64 / gb) * 10.0).round() / 10.0;
                let used = (((total.saturating_sub(avail)) as f64 / gb) * 10.0).round() / 10.0;
                storage_total_gb = Some(tot);
                storage_used_gb = Some(used);
            }
        }

        let snap = get_audio_and_brightness_snapshot();
        let master_vol = snap
            .as_ref()
            .and_then(|s| s.get("masterVolume"))
            .and_then(|v| v.as_u64())
            .unwrap_or(65)
            .min(100);
        let master_muted = snap
            .as_ref()
            .and_then(|s| s.get("masterMuted"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let brightness = snap
            .as_ref()
            .and_then(|s| s.get("brightness"))
            .and_then(|v| v.as_u64())
            .map(|b| b.min(100));

        let (wifi_on, bt_on) = get_cached_radio_states_and_refresh();

        json!({
            "role": "pc",
            "deviceName": host_name,
            "manufacturer": "Windows PC",
            "platform": "windows",
            "batteryPercent": battery_pct,
            "charging": charging,
            "storageUsedGb": storage_used_gb,
            "storageTotalGb": storage_total_gb,
            "networkType": "Wi-Fi",
            "networkLabel": if wifi_on { "Wi-Fi" } else { "Offline" },
            "signalQuality": if wifi_on { "Excellent" } else { "Weak" },
            "wifiEnabled": wifi_on,
            "bluetoothEnabled": bt_on,
            "torchOn": false,
            "torchAvailable": false,
            "dndOn": false,
            "ringerMode": if master_muted { "silent" } else { "normal" },
            "ringing": PC_RING_ACTIVE.load(std::sync::atomic::Ordering::SeqCst),
            "brightness": brightness,
            "volumes": {
                "media": master_vol,
                "ring": master_vol,
                "notification": master_vol,
                "alarm": master_vol,
                "master": master_vol,
                "muted": master_muted
            },
            "updatedAt": now_epoch_ms()
        })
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

    pub fn uninstall_installed_app(name: &str, executable: &str, remove_leftovers: bool) -> Value {
        let trimmed_name = name.trim();
        let trimmed_exe = executable.trim();
        let exe_stem = trimmed_exe
            .rsplit(|c| c == '\\' || c == '/')
            .next()
            .unwrap_or(trimmed_exe)
            .trim_end_matches(".exe")
            .trim_end_matches(".EXE")
            .trim()
            .to_string();

        if trimmed_name.is_empty() && exe_stem.is_empty() {
            return json!({ "ok": false, "detail": "Invalid app identifier" });
        }

        // Escape single quotes for PowerShell safely
        let ps_name = trimmed_name.replace('\'', "''");
        let ps_exe = exe_stem.replace('\'', "''");
        let ps_remove = if remove_leftovers { "$true" } else { "$false" };

        let script = format!(
            r#"$ErrorActionPreference = 'SilentlyContinue'
$targetName = '{ps_name}'
$targetExe = '{ps_exe}'
$removeLeft = {ps_remove}
$regPaths = @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$match = $null
foreach ($rp in $regPaths) {{
  $items = Get-ItemProperty $rp
  foreach ($it in $items) {{
    $dn = [string]$it.DisplayName
    if ([string]::IsNullOrWhiteSpace($dn)) {{ continue }}
    if ($dn -like '*AD Rusty*') {{ continue }}
    if (($targetName -and $dn -eq $targetName) -or ($targetName -and $dn -like "*$targetName*") -or ($targetExe -and $it.DisplayIcon -like "*$targetExe*")) {{
      $match = $it
      break
    }}
  }}
  if ($match) {{ break }}
}}
if (-not $match) {{
  Write-Output 'NOT_FOUND'
  exit 0
}}
$uninst = [string]$match.QuietUninstallString
if ([string]::IsNullOrWhiteSpace($uninst)) {{ $uninst = [string]$match.UninstallString }}
if ([string]::IsNullOrWhiteSpace($uninst)) {{
  Write-Output 'NO_UNINSTALLER'
  exit 0
}}
if ($uninst -match 'msiexec' -and $uninst -match '(\{{[0-9A-Fa-f-]+\}})') {{
  $code = $Matches[1]
  Start-Process -FilePath 'msiexec.exe' -ArgumentList "/x $code /qn /norestart" -Wait
}} else {{
  Start-Process -FilePath 'cmd.exe' -ArgumentList "/c $uninst" -WindowStyle Hidden
}}
$removedCount = 0
if ($removeLeft -and $targetName.Length -ge 4) {{
  $safe = $targetName -replace '[^a-zA-Z0-9\s\-_]', ''
  $publisher = ([string]$match.Publisher) -replace '[^a-zA-Z0-9\s\-_]', ''
  $roots = @($env:APPDATA, $env:LOCALAPPDATA, $env:PROGRAMDATA) | Where-Object {{ $_ -and (Test-Path $_) }}
  foreach ($root in $roots) {{
    foreach ($candidate in @($safe, $publisher)) {{
      if ($candidate.Length -lt 4) {{ continue }}
      if ($candidate -match '^(Microsoft|Windows|System|Google|Common|Programs|AD.?Rusty)$') {{ continue }}
      $dir = Join-Path $root $candidate
      if (Test-Path $dir) {{
        Remove-Item -LiteralPath $dir -Recurse -Force
        $removedCount++
      }}
    }}
  }}
}}
Write-Output "OK:$removedCount"
"#
        );

        let output = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &script])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        match output {
            Ok(out) => {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if text.starts_with("OK:") {
                    let count = text.trim_start_matches("OK:").parse::<u32>().unwrap_or(0);
                    json!({
                        "ok": true,
                        "leftoversRemoved": count,
                        "detail": if count > 0 {
                            format!("Uninstaller started · cleaned {count} leftover folder(s)")
                        } else {
                            "Uninstaller started directly".to_string()
                        }
                    })
                } else if text == "NOT_FOUND" {
                    json!({ "ok": false, "detail": "No registered uninstaller found for this app" })
                } else if text == "NO_UNINSTALLER" {
                    json!({ "ok": false, "detail": "App entry does not provide an uninstaller" })
                } else {
                    json!({ "ok": false, "detail": "Could not run app uninstaller" })
                }
            }
            Err(_) => json!({ "ok": false, "detail": "Failed to launch uninstaller process" }),
        }
    }

    pub fn launch_scrcpy() -> bool {
        if Command::new("scrcpy")
            .args(["--stay-awake"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .is_ok()
        {
            return true;
        }
        let mut candidates: Vec<PathBuf> = vec![
            PathBuf::from(r"C:\scrcpy\scrcpy.exe"),
            PathBuf::from(r"C:\Program Files\scrcpy\scrcpy.exe"),
        ];
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            candidates.push(PathBuf::from(&local).join(r"Microsoft\WinGet\Links\scrcpy.exe"));
            candidates.push(PathBuf::from(&local).join(r"scrcpy\scrcpy.exe"));
        }
        for path in candidates {
            if path.exists()
                && Command::new(&path)
                    .args(["--stay-awake"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .is_ok()
            {
                return true;
            }
        }
        false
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
                INTERNET_FLAG_RELOAD
                    | INTERNET_FLAG_NO_CACHE_WRITE
                    | INTERNET_FLAG_PRAGMA_NOCACHE
                    | INTERNET_FLAG_SECURE,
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

    #[allow(dead_code)]
    pub fn http_fetch_single_hop(url: &str, max_bytes: usize) -> Result<super::HttpFetchHop, String> {
        let agent = to_wide_null(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
        );
        let wide_url = to_wide_null(url);
        let headers = to_wide_null("Accept: */*\r\n");
        let is_https = url.trim_start().to_ascii_lowercase().starts_with("https://");
        let mut flags = INTERNET_FLAG_RELOAD
            | INTERNET_FLAG_NO_CACHE_WRITE
            | INTERNET_FLAG_PRAGMA_NOCACHE
            | INTERNET_FLAG_NO_AUTO_REDIRECT;
        if is_https {
            flags |= INTERNET_FLAG_SECURE;
        }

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
                flags,
                0,
            );
            if h_url.is_null() {
                InternetCloseHandle(h_inet);
                return Err("Unable to reach upstream stream server".to_string());
            }

            let mut status_code: u32 = 200;
            let mut status_len = std::mem::size_of::<u32>() as u32;
            let mut idx: u32 = 0;
            let _ = HttpQueryInfoW(
                h_url,
                HTTP_QUERY_STATUS_CODE | HTTP_QUERY_FLAG_NUMBER,
                (&mut status_code as *mut u32) as *mut c_void,
                &mut status_len,
                &mut idx,
            );

            let query_wide_header = |flag: u32| -> Option<String> {
                let mut wbuf = vec![0u16; 1024];
                let mut byte_len = (wbuf.len() * 2) as u32;
                let mut h_idx: u32 = 0;
                let ok = HttpQueryInfoW(
                    h_url,
                    flag,
                    wbuf.as_mut_ptr() as *mut c_void,
                    &mut byte_len,
                    &mut h_idx,
                );
                if ok == 0 || byte_len == 0 {
                    return None;
                }
                let count = (byte_len as usize) / 2;
                let s = String::from_utf16_lossy(&wbuf[..count.min(wbuf.len())])
                    .trim_end_matches('\0')
                    .trim()
                    .to_string();
                if s.is_empty() { None } else { Some(s) }
            };

            let content_type = query_wide_header(HTTP_QUERY_CONTENT_TYPE).unwrap_or_default();
            let location = if (300..400).contains(&status_code) {
                query_wide_header(HTTP_QUERY_LOCATION)
            } else {
                None
            };

            let mut out = Vec::new();
            if !(300..400).contains(&status_code) {
                let mut buf = [0u8; 16384];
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
                    if out.len().saturating_add(bytes_read as usize) > max_bytes {
                        InternetCloseHandle(h_url);
                        InternetCloseHandle(h_inet);
                        return Err("Stream payload exceeded size limit".to_string());
                    }
                    out.extend_from_slice(&buf[..bytes_read as usize]);
                }
            }

            InternetCloseHandle(h_url);
            InternetCloseHandle(h_inet);
            Ok(super::HttpFetchHop {
                status: status_code as u16,
                content_type,
                location,
                body: out,
            })
        }
    }

    fn default_stream_ua_for_url(url: &str) -> &'static str {
        let lower = url.to_ascii_lowercase();
        if lower.contains("extension=ts")
            || lower.contains("output=ts")
            || lower.contains("play/live.php")
            || lower.ends_with(".ts")
        {
            "VLC/3.0.20 LibVLC/3.0.20"
        } else {
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
        }
    }

    pub fn http_open_stream_hop(
        url: &str,
        custom_ua: Option<&str>,
        custom_referer: Option<&str>,
    ) -> Result<super::HttpStreamHead, String> {
        let default_ua = default_stream_ua_for_url(url);
        let ua_clean = custom_ua
            .map(|s| s.replace(['\r', '\n'], "").trim().to_string())
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(240).collect::<String>())
            .unwrap_or_else(|| default_ua.to_string());
        let agent = to_wide_null(&ua_clean);
        let wide_url = to_wide_null(url);

        let mut header_str = String::from("Accept: */*\r\n");
        if let Some(raw_ref) = custom_referer {
            let ref_clean = raw_ref.replace(['\r', '\n'], "").trim().to_string();
            let ref_lower = ref_clean.to_ascii_lowercase();
            if !ref_clean.is_empty()
                && (ref_lower.starts_with("http://") || ref_lower.starts_with("https://"))
            {
                let truncated: String = ref_clean.chars().take(512).collect();
                header_str.push_str(&format!("Referer: {}\r\n", truncated));
            }
        }
        let headers = to_wide_null(&header_str);

        let is_https = url.trim_start().to_ascii_lowercase().starts_with("https://");
        let mut flags = INTERNET_FLAG_RELOAD
            | INTERNET_FLAG_NO_CACHE_WRITE
            | INTERNET_FLAG_PRAGMA_NOCACHE
            | INTERNET_FLAG_NO_AUTO_REDIRECT;
        if is_https {
            flags |= INTERNET_FLAG_SECURE;
        }

        let (h_inet, h_url, status_code, content_type, location) = unsafe {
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
                flags,
                0,
            );
            if h_url.is_null() {
                InternetCloseHandle(h_inet);
                return Err("Unable to reach upstream stream server".to_string());
            }

            let mut status_code: u32 = 200;
            let mut status_len = std::mem::size_of::<u32>() as u32;
            let mut idx: u32 = 0;
            let _ = HttpQueryInfoW(
                h_url,
                HTTP_QUERY_STATUS_CODE | HTTP_QUERY_FLAG_NUMBER,
                (&mut status_code as *mut u32) as *mut c_void,
                &mut status_len,
                &mut idx,
            );

            let query_wide_header = |flag: u32| -> Option<String> {
                let mut wbuf = vec![0u16; 1024];
                let mut byte_len = (wbuf.len() * 2) as u32;
                let mut h_idx: u32 = 0;
                let ok = HttpQueryInfoW(
                    h_url,
                    flag,
                    wbuf.as_mut_ptr() as *mut c_void,
                    &mut byte_len,
                    &mut h_idx,
                );
                if ok == 0 || byte_len == 0 {
                    return None;
                }
                let count = (byte_len as usize) / 2;
                let s = String::from_utf16_lossy(&wbuf[..count.min(wbuf.len())])
                    .trim_end_matches('\0')
                    .trim()
                    .to_string();
                if s.is_empty() { None } else { Some(s) }
            };

            let content_type = query_wide_header(HTTP_QUERY_CONTENT_TYPE).unwrap_or_default();
            let location = if (300..400).contains(&status_code) {
                query_wide_header(HTTP_QUERY_LOCATION)
            } else {
                None
            };

            if !(200..300).contains(&status_code) {
                InternetCloseHandle(h_url);
                InternetCloseHandle(h_inet);
                return Ok(super::HttpStreamHead {
                    status: status_code as u16,
                    content_type,
                    location,
                    rx: None,
                    abort: None,
                });
            }

            (h_inet, h_url, status_code, content_type, location)
        };

        let (tx, rx) = tokio::sync::mpsc::channel::<Vec<u8>>(48);
        let shared_url = Arc::new(Mutex::new(Some(h_url as usize)));
        let shared_url_abort = shared_url.clone();
        let h_inet_raw = h_inet as usize;

        let abort_handle = super::StreamAbortHandle::new(move || {
            if let Ok(mut guard) = shared_url_abort.lock() {
                if let Some(raw_ptr) = guard.take() {
                    unsafe {
                        InternetCloseHandle(raw_ptr as *mut c_void);
                    }
                }
            }
        });

        let h_url_raw = h_url as usize;
        std::thread::spawn(move || {
            let h_url_ptr = h_url_raw as *mut c_void;
            let h_inet_ptr = h_inet_raw as *mut c_void;
            let mut buf = [0u8; 65536];
            loop {
                if shared_url.lock().map(|g| g.is_none()).unwrap_or(true) {
                    break;
                }
                let mut bytes_read: u32 = 0;
                let ok = unsafe {
                    InternetReadFile(
                        h_url_ptr,
                        buf.as_mut_ptr(),
                        buf.len() as u32,
                        &mut bytes_read,
                    )
                };
                if ok == 0 || bytes_read == 0 {
                    break;
                }
                if tx.blocking_send(buf[..bytes_read as usize].to_vec()).is_err() {
                    break;
                }
            }
            if let Ok(mut guard) = shared_url.lock() {
                if let Some(raw_ptr) = guard.take() {
                    unsafe {
                        InternetCloseHandle(raw_ptr as *mut c_void);
                    }
                }
            }
            unsafe {
                InternetCloseHandle(h_inet_ptr);
            }
        });

        Ok(super::HttpStreamHead {
            status: status_code as u16,
            content_type,
            location,
            rx: Some(rx),
            abort: Some(abort_handle),
        })
    }

    fn find_local_transcoder() -> Option<(&'static str, PathBuf)> {
        let mut ffmpeg_candidates: Vec<PathBuf> = vec![
            app_local_data_dir().join("ffmpeg").join("ffmpeg.exe"),
            PathBuf::from(r"C:\ffmpeg\bin\ffmpeg.exe"),
        ];
        if let Ok(path_env) = std::env::var("PATH") {
            for dir in std::env::split_paths(&path_env) {
                ffmpeg_candidates.push(dir.join("ffmpeg.exe"));
            }
        }
        for cand in ffmpeg_candidates {
            if cand.is_file() {
                return Some(("ffmpeg", cand));
            }
        }

        let mut vlc_candidates: Vec<PathBuf> = vec![
            PathBuf::from(r"C:\Program Files\VideoLAN\VLC\vlc.exe"),
            PathBuf::from(r"C:\Program Files (x86)\VideoLAN\VLC\vlc.exe"),
        ];
        if let Ok(path_env) = std::env::var("PATH") {
            for dir in std::env::split_paths(&path_env) {
                vlc_candidates.push(dir.join("vlc.exe"));
            }
        }
        for cand in vlc_candidates {
            if cand.is_file() {
                return Some(("vlc", cand));
            }
        }
        None
    }

    pub fn has_local_transcoder() -> bool {
        find_local_transcoder().is_some()
    }

    fn detect_best_h264_encoder(ffmpeg_bin: &PathBuf) -> &'static str {
        static CACHED_ENC: std::sync::OnceLock<&'static str> = std::sync::OnceLock::new();
        *CACHED_ENC.get_or_init(|| {
            let output = Command::new(ffmpeg_bin)
                .creation_flags(CREATE_NO_WINDOW)
                .args(["-hide_banner", "-encoders"])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .output();
            if let Ok(out) = output {
                let text = String::from_utf8_lossy(&out.stdout);
                for (enc, marker) in [
                    ("h264_nvenc", "h264_nvenc"),
                    ("h264_qsv", "h264_qsv"),
                    ("h264_amf", "h264_amf"),
                ] {
                    if text.contains(marker) {
                        return enc;
                    }
                }
            }
            "libx264"
        })
    }

    pub fn spawn_h264_transcode_stream(
        url: &str,
        custom_ua: Option<&str>,
        custom_referer: Option<&str>,
    ) -> Result<(tokio::sync::mpsc::Receiver<Vec<u8>>, super::StreamAbortHandle), String> {
        use std::io::Read;

        let Some((engine, bin_path)) = find_local_transcoder() else {
            return Err("No local FFmpeg or VLC transcoder found on PC".to_string());
        };
        let default_ua = default_stream_ua_for_url(url);
        let ua_clean = custom_ua
            .map(|s| s.replace(['\r', '\n'], "").trim().to_string())
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(240).collect::<String>())
            .unwrap_or_else(|| default_ua.to_string());

        let clean_referer = custom_referer
            .map(|s| s.replace(['\r', '\n'], "").trim().to_string())
            .filter(|s| {
                let ref_lower = s.to_ascii_lowercase();
                !s.is_empty()
                    && (ref_lower.starts_with("http://") || ref_lower.starts_with("https://"))
            });

        let mut cmd = Command::new(&bin_path);
        cmd.creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        if engine == "ffmpeg" {
            let encoder = detect_best_h264_encoder(&bin_path);
            // IMPORTANT: Do NOT pass FFmpeg -reconnect on live IPTV .ts streams —
            // silently reconnecting inside the same demuxer causes IPTV panels to
            // splice their ~30s startup ring buffer straight back into the live video.
            // AD Rusty's Smart Background Refresh performs a clean fresh-socket reopen instead.
            cmd.args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-rw_timeout",
                "18000000",
                "-user_agent",
                &ua_clean,
                "-fflags",
                "+nobuffer+discardcorrupt+genpts",
                "-flags",
                "low_delay",
            ]);
            if let Some(ref ref_clean) = clean_referer {
                cmd.args(["-headers", &format!("Referer: {}\r\n", ref_clean)]);
            }
            cmd.args(["-i", url]);
            match encoder {
                "h264_nvenc" => {
                    cmd.args([
                        "-c:v",
                        "h264_nvenc",
                        "-preset",
                        "p2",
                        "-tune",
                        "ll",
                        "-zerolatency",
                        "1",
                        "-b:v",
                        "4500k",
                        "-maxrate",
                        "6000k",
                        "-bufsize",
                        "9000k",
                    ]);
                }
                "h264_qsv" => {
                    cmd.args([
                        "-c:v",
                        "h264_qsv",
                        "-preset",
                        "veryfast",
                        "-b:v",
                        "4500k",
                        "-maxrate",
                        "6000k",
                    ]);
                }
                "h264_amf" => {
                    cmd.args([
                        "-c:v",
                        "h264_amf",
                        "-usage",
                        "ultralowlatency",
                        "-b:v",
                        "4500k",
                    ]);
                }
                _ => {
                    cmd.args([
                        "-c:v",
                        "libx264",
                        "-preset",
                        "ultrafast",
                        "-tune",
                        "zerolatency",
                        "-profile:v",
                        "main",
                    ]);
                }
            }
            cmd.args([
                "-pix_fmt",
                "yuv420p",
                "-vf",
                "scale='min(1920,iw)':-2",
                "-g",
                "50",
                "-keyint_min",
                "25",
                "-sc_threshold",
                "0",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-ac",
                "2",
                "-ar",
                "48000",
                "-f",
                "mpegts",
                "pipe:1",
            ]);
        } else {
            let mut vlc_args = vec![
                "-I".to_string(),
                "dummy".to_string(),
                "--dummy-quiet".to_string(),
                "--no-video-title-show".to_string(),
                "--no-playlist-autostart".to_string(),
                "--network-caching=1500".to_string(),
                "--live-caching=1500".to_string(),
                "--drop-late-frames".to_string(),
                "--skip-frames".to_string(),
                format!("--http-user-agent={ua_clean}"),
            ];
            if let Some(ref ref_clean) = clean_referer {
                vlc_args.push(format!("--http-referrer={ref_clean}"));
            }
            vlc_args.extend([
                url.to_string(),
                "--sout=#transcode{vcodec=h264,vb=4500,venc=x264{preset=ultrafast,tune=zerolatency,keyint=50},acodec=mp4a,ab=128,channels=2,samplerate=48000}:standard{access=file,mux=ts,dst=-}".to_string(),
                "vlc://quit".to_string(),
            ]);
            cmd.args(vlc_args);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start local {engine} relay: {e}"))?;
        let Some(mut stdout) = child.stdout.take() else {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Failed to capture transcoder stdout".to_string());
        };

        let shared_child = Arc::new(Mutex::new(Some(child)));
        let shared_child_abort = shared_child.clone();

        let abort_handle = super::StreamAbortHandle::new(move || {
            if let Ok(mut guard) = shared_child_abort.lock() {
                if let Some(mut c) = guard.take() {
                    let _ = c.kill();
                    let _ = c.wait();
                }
            }
        });

        let (tx, rx) = tokio::sync::mpsc::channel::<Vec<u8>>(48);
        std::thread::spawn(move || {
            let mut buf = [0u8; 32768];
            loop {
                match stdout.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if tx.blocking_send(buf[..n].to_vec()).is_err() {
                            break;
                        }
                    }
                }
            }
            if let Ok(mut guard) = shared_child.lock() {
                if let Some(mut c) = guard.take() {
                    let _ = c.kill();
                    let _ = c.wait();
                }
            }
        });

        Ok((rx, abort_handle))
    }

    pub fn app_local_data_dir() -> PathBuf {
        let base = std::env::var("LOCALAPPDATA")
            .or_else(|_| std::env::var("APPDATA"))
            .map(PathBuf::from)
            .unwrap_or_else(|_| std::env::temp_dir());
        let dir = base.join("AD-Rusty");
        let _ = std::fs::create_dir_all(&dir);
        dir
    }

    pub fn web_ota_dir() -> PathBuf {
        app_local_data_dir().join("web_ota")
    }

    fn download_file_with_progress(
        url: &str,
        dest_path: &PathBuf,
        min_bytes: u64,
        label: &str,
        status_arc: &Arc<RwLock<UpdateInstallStatus>>,
    ) -> Result<u64, String> {
        let set_status = |st: &str, pct: u8, msg: &str, err: Option<String>| {
            if let Ok(mut guard) = status_arc.write() {
                guard.status = st.to_string();
                guard.percent = pct;
                guard.message = msg.to_string();
                guard.error = err;
            }
        };

        let agent = to_wide_null("AD-Rusty-Updater/2.0");
        let wide_url = to_wide_null(url);

        unsafe {
            let h_inet = InternetOpenW(
                agent.as_ptr(),
                INTERNET_OPEN_TYPE_PRECONFIG,
                std::ptr::null(),
                std::ptr::null(),
                0,
            );
            if h_inet.is_null() {
                return Err("Windows networking init failed".to_string());
            }

            let h_url = InternetOpenUrlW(
                h_inet,
                wide_url.as_ptr(),
                std::ptr::null(),
                0,
                INTERNET_FLAG_RELOAD
                    | INTERNET_FLAG_NO_CACHE_WRITE
                    | INTERNET_FLAG_PRAGMA_NOCACHE
                    | INTERNET_FLAG_SECURE,
                0,
            );
            if h_url.is_null() {
                InternetCloseHandle(h_inet);
                return Err("Could not open release download URL".to_string());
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

            let Ok(mut file) = File::create(dest_path) else {
                InternetCloseHandle(h_url);
                InternetCloseHandle(h_inet);
                return Err("Cannot write temporary update file".to_string());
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
                    return Err("Network stream interrupted".to_string());
                }
                if bytes_read == 0 {
                    break;
                }
                if file.write_all(&buf[..bytes_read as usize]).is_err() {
                    InternetCloseHandle(h_url);
                    InternetCloseHandle(h_inet);
                    return Err("Failed writing update file".to_string());
                }
                downloaded += bytes_read as u64;
                let pct = if total_size > 0 {
                    ((downloaded * 90) / total_size as u64).min(90) as u8
                } else {
                    ((downloaded / 32768).min(88)) as u8
                };
                set_status("downloading", pct, label, None);
            }

            let _ = file.flush();
            drop(file);
            InternetCloseHandle(h_url);
            InternetCloseHandle(h_inet);

            if downloaded < min_bytes {
                return Err("Downloaded update package is incomplete".to_string());
            }
            if total_size > 0 && downloaded + 1024 < total_size as u64 {
                return Err("Update download was truncated".to_string());
            }
            Ok(downloaded)
        }
    }

    /// Zero-close live in-app OTA web bundle update on Windows (identical seamless UX to Android!):
    /// Downloads latest AD-Rusty-web.zip, extracts cleanly to staging, swaps atomically into %LOCALAPPDATA%\AD-Rusty\web_ota,
    /// writes version.txt, and marks status="applied" so the UI reloads in-place without closing the app or dropping connections.
    pub fn download_and_apply_web_ota(
        url: String,
        target_version: String,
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

        set_status("downloading", 3, "Downloading live update...", None);
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let zip_path = std::env::temp_dir().join(format!("AD-Rusty-web-{}.zip", stamp));

        if let Err(err) = download_file_with_progress(
            &url,
            &zip_path,
            10_000,
            "Downloading live update...",
            &status_arc,
        ) {
            let _ = std::fs::remove_file(&zip_path);
            set_status("error", 0, "Live update failed", Some(err));
            return;
        }

        set_status("installing", 94, "Applying live update in-place...", None);

        let data_dir = app_local_data_dir();
        let staging_dir = data_dir.join(format!("web_ota_stage_{}", stamp));
        let final_dir = web_ota_dir();
        let _ = std::fs::remove_dir_all(&staging_dir);

        let zip_esc = zip_path.to_string_lossy().replace('\'', "''");
        let stage_esc = staging_dir.to_string_lossy().replace('\'', "''");
        let expand_script = format!(
            "$ErrorActionPreference='Stop'; \
             if (Test-Path '{stage}') {{ Remove-Item -Recurse -Force '{stage}' }}; \
             Add-Type -AssemblyName System.IO.Compression.FileSystem; \
             [System.IO.Compression.ZipFile]::ExtractToDirectory('{zip}', '{stage}'); \
             Write-Output 'EXTRACTED'",
            zip = zip_esc,
            stage = stage_esc
        );

        let extracted = run_powershell_silent(&expand_script)
            .map(|s| s.contains("EXTRACTED"))
            .unwrap_or(false);
        let _ = std::fs::remove_file(&zip_path);

        if !extracted || !staging_dir.join("index.html").exists() {
            let _ = std::fs::remove_dir_all(&staging_dir);
            set_status(
                "error",
                0,
                "Update extraction failed",
                Some("Invalid web update bundle".to_string()),
            );
            return;
        }

        let clean_ver = target_version.trim().trim_start_matches('v').to_string();
        if !clean_ver.is_empty() {
            let _ = std::fs::write(staging_dir.join("version.txt"), &clean_ver);
        }

        let backup_dir = data_dir.join(format!("web_ota_prev_{}", stamp));
        let _ = std::fs::remove_dir_all(&backup_dir);
        if final_dir.exists() {
            let _ = std::fs::rename(&final_dir, &backup_dir);
        }

        if std::fs::rename(&staging_dir, &final_dir).is_err() {
            if backup_dir.exists() {
                let _ = std::fs::rename(&backup_dir, &final_dir);
            }
            let _ = std::fs::remove_dir_all(&staging_dir);
            set_status(
                "error",
                0,
                "Could not activate update",
                Some("Failed to swap live web folder".to_string()),
            );
            return;
        }
        let _ = std::fs::remove_dir_all(&backup_dir);

        set_status(
            "applied",
            100,
            &format!("Updated to v{} — refreshing...", clean_ver),
            None,
        );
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

        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let dest_path: PathBuf = std::env::temp_dir().join(format!("AD-Rusty-Setup-{}.exe", stamp));

        if let Err(err) = download_file_with_progress(
            &url,
            &dest_path,
            150_000,
            "Downloading AD Rusty installer...",
            &status_arc,
        ) {
            let _ = std::fs::remove_file(&dest_path);
            set_status("error", 0, "Download failed", Some(err));
            return;
        }

        // Verify the downloaded file is a real Windows PE executable ("MZ" header) before closing the app
        let is_valid_pe = std::fs::File::open(&dest_path)
            .and_then(|mut f| {
                use std::io::Read;
                let mut hdr = [0u8; 2];
                f.read_exact(&mut hdr)?;
                Ok(hdr == [0x4D, 0x5A])
            })
            .unwrap_or(false);
        if !is_valid_pe {
            let _ = std::fs::remove_file(&dest_path);
            set_status(
                "error",
                0,
                "Corrupt installer",
                Some("Downloaded setup file failed verification. Please retry.".to_string()),
            );
            return;
        }

        set_status("installing", 100, "Installing latest AD Rusty...", None);

        // Fast, exact-directory NSIS upgrade:
        // 1. Cleanly release audio/network locks and close any background/tray instance
        // 2. Wipe stale web_ota overlay so the fresh .exe boots its exact new bundle
        // 3. Run silent NSIS /S /D=<exact install dir> with a 60s timeout; if silent mode hangs/fails,
        //    launch the installer visibly so the user is never stranded with a closed app.
        let current_exe = std::env::current_exe().ok();
        let current_install_dir = current_exe
            .as_ref()
            .and_then(|p| p.parent())
            .map(|p| p.to_path_buf());
        let current_pid = std::process::id();
        let exe_stem = current_exe
            .as_ref()
            .and_then(|p| p.file_stem())
            .map(|s| s.to_string_lossy().replace('\'', "''"))
            .unwrap_or_else(|| "ad-rusty".to_string());
        let script_path = std::env::temp_dir().join(format!("ad-rusty-apply-update-{}.ps1", stamp));
        let installer_escaped = dest_path.to_string_lossy().replace('\'', "''");
        let exe_escaped = current_exe
            .as_ref()
            .map(|p| p.to_string_lossy().replace('\'', "''"))
            .unwrap_or_default();
        let install_dir_escaped = current_install_dir
            .as_ref()
            .map(|p| p.to_string_lossy().replace('\'', "''"))
            .unwrap_or_default();
        let ota_escaped = web_ota_dir().to_string_lossy().replace('\'', "''");

        let script_body = format!(
            "$ErrorActionPreference = 'SilentlyContinue'\n\
             $pidToWait = {pid}\n\
             for ($i = 0; $i -lt 35; $i++) {{\n\
               if (-not (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue)) {{ break }}\n\
               Start-Sleep -Milliseconds 120\n\
             }}\n\
             foreach ($procName in @('ad-rusty', 'AD Rusty', '{exe_stem}')) {{\n\
               if ($procName) {{ Get-Process -Name $procName -ErrorAction SilentlyContinue | Stop-Process -Force }}\n\
             }}\n\
             Start-Sleep -Milliseconds 700\n\
             if (Test-Path '{ota_dir}') {{ Remove-Item -Recurse -Force '{ota_dir}' -ErrorAction SilentlyContinue }}\n\
             $installer = '{installer}'\n\
             $appExe = '{app_exe}'\n\
             $installDir = '{install_dir}'\n\
             $beforeUtc = (Get-Date).ToUniversalTime()\n\
             $oldVer = ''\n\
             if ($appExe -and (Test-Path $appExe)) {{\n\
               try {{ $oldVer = (Get-Item $appExe).VersionInfo.ProductVersion }} catch {{}}\n\
             }}\n\
             # Run NSIS silently; /D= must be unquoted and last on the command line for paths with spaces\n\
             $cmdLine = if ($installDir -and (Test-Path $installDir)) {{ '\"' + $installer + '\" /S /D=' + $installDir }} else {{ '\"' + $installer + '\" /S' }}\n\
             $psi = New-Object System.Diagnostics.ProcessStartInfo\n\
             $psi.FileName = 'cmd.exe'\n\
             $psi.Arguments = '/c \"' + $cmdLine + '\"'\n\
             $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden\n\
             $psi.CreateNoWindow = $true\n\
             $psi.UseShellExecute = $false\n\
             $proc = [System.Diagnostics.Process]::Start($psi)\n\
             $finished = $false\n\
             if ($proc) {{ $finished = $proc.WaitForExit(75000) }}\n\
             # Wait for any NSIS child uninstaller / Au_.exe processes to finish writing files\n\
             for ($w = 0; $w -lt 20; $w++) {{\n\
               $child = Get-Process -Name 'Au_','uninstall','AD-Rusty-Setup*' -ErrorAction SilentlyContinue\n\
               if (-not $child) {{ break }}\n\
               Start-Sleep -Milliseconds 300\n\
             }}\n\
             Start-Sleep -Milliseconds 600\n\
             $launchCandidates = @(\n\
               $appExe,\n\
               (Join-Path $env:LOCALAPPDATA 'AD Rusty\\ad-rusty.exe'),\n\
               (Join-Path $env:LOCALAPPDATA 'Programs\\AD Rusty\\ad-rusty.exe'),\n\
               (Join-Path $env:ProgramFiles 'AD Rusty\\ad-rusty.exe'),\n\
               (Join-Path ${{env:ProgramFiles(x86)}} 'AD Rusty\\ad-rusty.exe')\n\
             ) | Where-Object {{ $_ -and (Test-Path $_) }} | Select-Object -Unique\n\
             # Pick the freshly updated executable (written after installer started or newer ProductVersion)\n\
             $updatedExe = $null\n\
             $newestTime = [DateTime]::MinValue\n\
             foreach ($cand in $launchCandidates) {{\n\
               $fi = Get-Item $cand -ErrorAction SilentlyContinue\n\
               if (-not $fi) {{ continue }}\n\
               $candVer = ''\n\
               try {{ $candVer = $fi.VersionInfo.ProductVersion }} catch {{}}\n\
               $wasUpdated = ($fi.LastWriteTimeUtc -gt $beforeUtc.AddSeconds(-2)) -or ($oldVer -and $candVer -and ($candVer -ne $oldVer))\n\
               if ($wasUpdated -and $fi.LastWriteTimeUtc -gt $newestTime) {{\n\
                 $newestTime = $fi.LastWriteTimeUtc\n\
                 $updatedExe = $cand\n\
               }}\n\
             }}\n\
             if (-not $finished -or -not $updatedExe) {{\n\
               # Silent NSIS did not overwrite the binary (e.g. UAC / locked dir) — run interactive installer so update actually applies!\n\
               if ($proc -and -not $proc.HasExited) {{ $proc.Kill() }}\n\
               Start-Process -FilePath $installer\n\
               Remove-Item -Force $MyInvocation.MyCommand.Path -ErrorAction SilentlyContinue\n\
               exit 1\n\
             }}\n\
             Start-Process -FilePath $updatedExe -ArgumentList '--updated'\n\
             Remove-Item -Force $installer -ErrorAction SilentlyContinue\n\
             Remove-Item -Force $MyInvocation.MyCommand.Path -ErrorAction SilentlyContinue\n",
            pid = current_pid,
            exe_stem = exe_stem,
            ota_dir = ota_escaped,
            installer = installer_escaped,
            app_exe = exe_escaped,
            install_dir = install_dir_escaped
        );

        let launched = if std::fs::write(&script_path, script_body).is_ok() {
            Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-File",
                    &script_path.to_string_lossy(),
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .is_ok()
        } else {
            Command::new(&dest_path).arg("/S").spawn().is_ok()
        };

        if !launched {
            set_status("error", 100, "Install failed", Some("Could not launch silent updater".to_string()));
            return;
        }

        restore_all_network_controls_sync();
        stop_wasapi_loopback_relay();
        std::thread::sleep(std::time::Duration::from_millis(220));
        std::process::exit(0);
    }

    /// Automatic post-update self-healing on startup:
    /// Whenever a new version launches, refreshes helper scripts, Startup registry path,
    /// migrates legacy vault, and clears obsolete OTA / temp artifacts so users NEVER need manual reinstall.
    pub fn run_post_update_self_heal(current_version: &str) {
        let marker = app_local_data_dir().join("last_healed_version.txt");
        let prev = std::fs::read_to_string(&marker).unwrap_or_default();
        if prev.trim() == current_version.trim() {
            return;
        }
        let _ = std::fs::create_dir_all(app_local_data_dir());
        let _ = std::fs::write(&marker, current_version.trim());

        // 1. Auto-migrate legacy unlock vault & refresh helper script if installed
        let _ = unlock_vault_path();
        if is_unlock_helper_installed() {
            let _ = write_unlock_helper_script();
        }

        // 2. Refresh Startup tray registry path if user has Launch in Tray enabled
        if get_startup_tray_enabled() {
            let _ = set_startup_tray_enabled(true);
        }

        // 3. Remove stale temp installers from previous updates
        if let Ok(entries) = std::fs::read_dir(std::env::temp_dir()) {
            for entry in entries.flatten() {
                if let Some(name) = entry.file_name().to_str() {
                    if name.starts_with("AD-Rusty-Setup-")
                        || name.starts_with("ad-rusty-apply-update-")
                    {
                        let _ = std::fs::remove_file(entry.path());
                    }
                }
            }
        }
    }

    /// Clean in-app Windows uninstaller triggered from Desktop Settings.
    /// Terminates running tray/app process, runs the installed NSIS/MSI uninstaller silently,
    /// cleans startup entries & unlock helper task, and optionally deletes app data.
    pub fn uninstall_desktop_app(remove_data: bool) -> Value {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let current_exe = std::env::current_exe().ok();
        let current_pid = std::process::id();
        let exe_dir = current_exe
            .as_ref()
            .and_then(|p| p.parent())
            .map(|p| p.to_string_lossy().replace('\'', "''"))
            .unwrap_or_default();
        let exe_stem = current_exe
            .as_ref()
            .and_then(|p| p.file_stem())
            .map(|s| s.to_string_lossy().replace('\'', "''"))
            .unwrap_or_else(|| "ad-rusty".to_string());
        let local_data = app_local_data_dir().to_string_lossy().replace('\'', "''");
        let prog_data = unlock_shared_dir().to_string_lossy().replace('\'', "''");
        let script_path = std::env::temp_dir().join(format!("ad-rusty-uninstall-{}.ps1", stamp));

        let script_body = format!(
            "$ErrorActionPreference = 'SilentlyContinue'\n\
             $pidToWait = {pid}\n\
             for ($i = 0; $i -lt 20; $i++) {{\n\
               if (-not (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue)) {{ break }}\n\
               Start-Sleep -Milliseconds 120\n\
             }}\n\
             foreach ($procName in @('ad-rusty', 'AD Rusty', '{exe_stem}')) {{\n\
               if ($procName) {{ Get-Process -Name $procName -ErrorAction SilentlyContinue | Stop-Process -Force }}\n\
             }}\n\
             Start-Sleep -Milliseconds 350\n\
             Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'ADRusty' -ErrorAction SilentlyContinue\n\
             & schtasks /Delete /TN 'AD-Rusty-Unlock-Helper' /F 2>$null | Out-Null\n\
             $uninstalled = $false\n\
             $exeDir = '{exe_dir}'\n\
             $directCandidates = @(\n\
               (Join-Path $exeDir 'uninstall.exe'),\n\
               (Join-Path $env:LOCALAPPDATA 'AD Rusty\\uninstall.exe'),\n\
               (Join-Path $env:LOCALAPPDATA 'Programs\\AD Rusty\\uninstall.exe')\n\
             )\n\
             foreach ($u in ($directCandidates | Select-Object -Unique)) {{\n\
               if ($u -and (Test-Path $u)) {{\n\
                 Start-Process -FilePath $u -ArgumentList '/S' -Wait\n\
                 $uninstalled = $true\n\
                 break\n\
               }}\n\
             }}\n\
             if (-not $uninstalled) {{\n\
               $regPaths = @(\n\
                 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',\n\
                 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',\n\
                 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'\n\
               )\n\
               $entry = Get-ItemProperty $regPaths -ErrorAction SilentlyContinue | Where-Object {{ $_.DisplayName -like '*AD Rusty*' }} | Select-Object -First 1\n\
               if ($entry) {{\n\
                 $cmd = if ($entry.QuietUninstallString) {{ $entry.QuietUninstallString }} else {{ $entry.UninstallString }}\n\
                 if ($cmd) {{\n\
                   if ($cmd -match 'msiexec') {{\n\
                     $args = ($cmd -replace '^.*?msiexec(\\.exe)?\\s*', '') -replace '/I', '/X'\n\
                     if ($args -notmatch '/qn') {{ $args = \"$args /qn\" }}\n\
                     Start-Process -FilePath 'msiexec.exe' -ArgumentList $args -Wait\n\
                   }} else {{\n\
                     $cleanExe = $cmd.Trim('\"')\n\
                     if (Test-Path $cleanExe) {{\n\
                       Start-Process -FilePath $cleanExe -ArgumentList '/S' -Wait\n\
                     }} else {{\n\
                       cmd.exe /c \"$cmd /S\"\n\
                     }}\n\
                   }}\n\
                   $uninstalled = $true\n\
                 }}\n\
               }}\n\
             }}\n\
             if ({remove_data}) {{\n\
               Start-Sleep -Milliseconds 350\n\
               if (Test-Path '{local_data}') {{ Remove-Item -Recurse -Force '{local_data}' -ErrorAction SilentlyContinue }}\n\
               if (Test-Path '{prog_data}') {{ Remove-Item -Recurse -Force '{prog_data}' -ErrorAction SilentlyContinue }}\n\
             }}\n\
             Remove-Item -Force $MyInvocation.MyCommand.Path -ErrorAction SilentlyContinue\n",
            pid = current_pid,
            exe_stem = exe_stem,
            exe_dir = exe_dir,
            local_data = local_data,
            prog_data = prog_data,
            remove_data = if remove_data { "$true" } else { "$false" }
        );

        if std::fs::write(&script_path, script_body).is_err() {
            return json!({ "ok": false, "error": "Could not prepare uninstaller" });
        }

        let spawned = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                &script_path.to_string_lossy(),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .is_ok();

        if !spawned {
            let _ = std::fs::remove_file(&script_path);
            return json!({ "ok": false, "error": "Could not launch uninstaller" });
        }

        std::thread::spawn(|| {
            restore_all_network_controls_sync();
            stop_wasapi_loopback_relay();
            std::thread::sleep(std::time::Duration::from_millis(320));
            std::process::exit(0);
        });

        json!({ "ok": true, "message": "Uninstalling AD Rusty..." })
    }

    const CORE_AUDIO_CS: &str = r#"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public class AdRustyAudio {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IMMDeviceCollection ppDevices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice ppDevice);
  }
  [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection {
    int GetCount(out uint pcDevices);
    int Item(uint nDevice, out IMMDevice ppDevice);
  }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    int OpenPropertyStore(int stgmAccess, out IPropertyStore ppProperties);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
  }
  [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    int GetCount(out uint cProps);
    int GetAt(uint iProp, out PROPERTYKEY pkey);
    int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
  }
  [StructLayout(LayoutKind.Sequential)] struct PROPERTYKEY { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit)] struct PROPVARIANT {
    [FieldOffset(0)] public ushort vt;
    [FieldOffset(8)] public IntPtr ptr;
  }
  [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr pNotify);
    int UnregisterControlChangeNotify(IntPtr pNotify);
    int GetChannelCount(out uint pnChannelCount);
    int SetMasterVolumeLevel(float fLevelDB, Guid pguidEventContext);
    int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
    int GetMasterVolumeLevel(out float pfLevelDB);
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int SetChannelVolumeLevel(uint nChannel, float fLevelDB, Guid pguidEventContext);
    int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, Guid pguidEventContext);
    int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
    int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
  }
  [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    int GetAudioSessionControl(IntPtr g, int f, out IntPtr c);
    int GetSimpleAudioVolume(IntPtr g, int f, out IntPtr v);
    int GetSessionEnumerator(out IAudioSessionEnumerator SessionEnum);
  }
  [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator {
    int GetCount(out int SessionCount);
    int GetSession(int SessionIndex, out IAudioSessionControl Session);
  }
  [Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl {
    int GetState(out int pRetVal);
    int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
  }
  [Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    int GetState(out int pRetVal);
    int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string Value, Guid EventContext);
    int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string Value, Guid EventContext);
    int GetGroupingParam(out Guid pRetVal);
    int SetGroupingParam(Guid Override, Guid EventContext);
    int RegisterAudioSessionNotification(IntPtr NewNotifications);
    int UnregisterAudioSessionNotification(IntPtr NewNotifications);
    int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int GetProcessId(out uint pRetVal);
    int IsSystemSoundsSession();
  }
  [Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    int SetMasterVolume(float fLevel, Guid EventContext);
    int GetMasterVolume(out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid EventContext);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
  }
  [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] class PolicyConfigClient {}
  [Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPolicyConfig {
    int f1(); int f2(); int f3(); int f4(); int f5(); int f6(); int f7(); int f8(); int f9(); int f10();
    int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string wszDeviceId, int role);
  }

  static string GetFriendlyName(IMMDevice dev) {
    try {
      IPropertyStore ps;
      dev.OpenPropertyStore(0, out ps);
      PROPERTYKEY pk = new PROPERTYKEY { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
      PROPVARIANT pv;
      ps.GetValue(ref pk, out pv);
      if (pv.vt == 31 && pv.ptr != IntPtr.Zero) return Marshal.PtrToStringUni(pv.ptr);
    } catch {}
    return "Audio Device";
  }

  public static void SetMaster(int vol, int muteFlag) {
    var en = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
    IMMDevice dev;
    en.GetDefaultAudioEndpoint(0, 1, out dev);
    Guid iid = typeof(IAudioEndpointVolume).GUID;
    object obj;
    dev.Activate(ref iid, 23, IntPtr.Zero, out obj);
    var ep = (IAudioEndpointVolume)obj;
    if (vol >= 0) ep.SetMasterVolumeLevelScalar(Math.Max(0f, Math.Min(1f, vol / 100f)), Guid.Empty);
    if (muteFlag >= 0) ep.SetMute(muteFlag == 1, Guid.Empty);
  }

  public static bool SetMicMute(int muteFlag) {
    var en = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
    IMMDevice dev;
    en.GetDefaultAudioEndpoint(1, 1, out dev);
    Guid iid = typeof(IAudioEndpointVolume).GUID;
    object obj;
    dev.Activate(ref iid, 23, IntPtr.Zero, out obj);
    var ep = (IAudioEndpointVolume)obj;
    bool cur;
    ep.GetMute(out cur);
    bool next = muteFlag < 0 ? !cur : (muteFlag == 1);
    ep.SetMute(next, Guid.Empty);
    return next;
  }

  public static void SetDefaultDevice(string devId) {
    try {
      var pc = (IPolicyConfig)(new PolicyConfigClient());
      pc.SetDefaultEndpoint(devId, 0);
      pc.SetDefaultEndpoint(devId, 1);
      pc.SetDefaultEndpoint(devId, 2);
    } catch {}
  }

  public static void SetAppVolume(int targetPid, int vol, int muteFlag) {
    var en = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
    IMMDevice dev;
    en.GetDefaultAudioEndpoint(0, 1, out dev);
    Guid iid = typeof(IAudioSessionManager2).GUID;
    object obj;
    dev.Activate(ref iid, 23, IntPtr.Zero, out obj);
    var mgr = (IAudioSessionManager2)obj;
    IAudioSessionEnumerator se;
    mgr.GetSessionEnumerator(out se);
    int count;
    se.GetCount(out count);
    for (int i = 0; i < count; i++) {
      IAudioSessionControl ctrl;
      se.GetSession(i, out ctrl);
      var c2 = ctrl as IAudioSessionControl2;
      if (c2 == null) continue;
      uint pid;
      c2.GetProcessId(out pid);
      if ((int)pid == targetPid) {
        var sav = ctrl as ISimpleAudioVolume;
        if (sav != null) {
          if (vol >= 0) sav.SetMasterVolume(Math.Max(0f, Math.Min(1f, vol / 100f)), Guid.Empty);
          if (muteFlag >= 0) sav.SetMute(muteFlag == 1, Guid.Empty);
        }
      }
    }
  }

  public static Dictionary<string, object> GetSnapshot() {
    var res = new Dictionary<string, object>();
    var en = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
    int masterVol = 75; bool masterMute = false; bool micMute = false;
    string defOutId = ""; string defInId = "";
    try {
      IMMDevice dOut; en.GetDefaultAudioEndpoint(0, 1, out dOut);
      dOut.GetId(out defOutId);
      Guid iid = typeof(IAudioEndpointVolume).GUID;
      object o; dOut.Activate(ref iid, 23, IntPtr.Zero, out o);
      var ep = (IAudioEndpointVolume)o;
      float v; ep.GetMasterVolumeLevelScalar(out v);
      masterVol = (int)Math.Round(v * 100f);
      ep.GetMute(out masterMute);
    } catch {}
    try {
      IMMDevice dIn; en.GetDefaultAudioEndpoint(1, 1, out dIn);
      dIn.GetId(out defInId);
      Guid iid = typeof(IAudioEndpointVolume).GUID;
      object o; dIn.Activate(ref iid, 23, IntPtr.Zero, out o);
      var ep = (IAudioEndpointVolume)o;
      ep.GetMute(out micMute);
    } catch {}
    var devs = new List<Dictionary<string, object>>();
    for (int flow = 0; flow <= 1; flow++) {
      try {
        IMMDeviceCollection col;
        en.EnumAudioEndpoints(flow, 1, out col);
        uint cnt; col.GetCount(out cnt);
        for (uint i = 0; i < cnt && i < 16; i++) {
          IMMDevice d; col.Item(i, out d);
          string id; d.GetId(out id);
          string name = GetFriendlyName(d);
          string tr = "Internal";
          string low = name.ToLowerInvariant();
          if (low.Contains("bluetooth") || low.Contains("hands-free") || low.Contains("airpods") || low.Contains("buds")) tr = "Bluetooth";
          else if (low.Contains("usb")) tr = "USB";
          else if (low.Contains("hdmi") || low.Contains("display") || low.Contains("nvidia")) tr = "HDMI";
          else if (low.Contains("virtual") || low.Contains("vb-audio") || low.Contains("voicemeeter")) tr = "Virtual";
          devs.Add(new Dictionary<string, object>{
            {"id", id}, {"name", name}, {"kind", flow == 0 ? "output" : "input"}, {"host", "pc"}, {"transport", tr}
          });
        }
      } catch {}
    }
    var chs = new List<Dictionary<string, object>>();
    var seenPids = new HashSet<uint>();
    try {
      IMMDevice dOut; en.GetDefaultAudioEndpoint(0, 1, out dOut);
      Guid iid = typeof(IAudioSessionManager2).GUID;
      object o; dOut.Activate(ref iid, 23, IntPtr.Zero, out o);
      var mgr = (IAudioSessionManager2)o;
      IAudioSessionEnumerator se; mgr.GetSessionEnumerator(out se);
      int count; se.GetCount(out count);
      for (int i = 0; i < count && chs.Count < 16; i++) {
        IAudioSessionControl ctrl; se.GetSession(i, out ctrl);
        var c2 = ctrl as IAudioSessionControl2;
        if (c2 == null) continue;
        uint pid; c2.GetProcessId(out pid);
        if (pid == 0 || seenPids.Contains(pid)) continue;
        seenPids.Add(pid);
        string pname = "App";
        try { pname = Process.GetProcessById((int)pid).ProcessName; } catch { continue; }
        var sav = ctrl as ISimpleAudioVolume;
        float sv = 1f; bool sm = false;
        if (sav != null) { sav.GetMasterVolume(out sv); sav.GetMute(out sm); }
        string low = pname.ToLowerInvariant();
        string cat = "system";
        if (low.Contains("chrome") || low.Contains("edge") || low.Contains("firefox") || low.Contains("brave") || low.Contains("opera")) cat = "browser";
        else if (low.Contains("spotify") || low.Contains("vlc") || low.Contains("music")) cat = "music";
        else if (low.Contains("discord") || low.Contains("teams") || low.Contains("zoom")) cat = "comms";
        else if (low.Contains("steam") || low.Contains("game")) cat = "game";
        chs.Add(new Dictionary<string, object>{
          {"id", "pid-" + pid}, {"name", pname}, {"processName", pname + ".exe"}, {"category", cat},
          {"volume", (int)Math.Round(sv * 100f)}, {"muted", sm}, {"solo", false}
        });
      }
    } catch {}
    res["masterVolume"] = masterVol;
    res["masterMuted"] = masterMute;
    res["micMuted"] = micMute;
    res["activePcOutputId"] = defOutId;
    res["activePcInputId"] = defInId;
    res["devices"] = devs;
    res["channels"] = chs;
    return res;
  }
}
"#;

    struct AudioWorker {
        _child: Child,
        stdin: ChildStdin,
        stdout: BufReader<ChildStdout>,
    }

    static AUDIO_WORKER: OnceLock<Mutex<Option<AudioWorker>>> = OnceLock::new();

    fn spawn_audio_worker() -> Option<AudioWorker> {
        let init_script = format!(
            "$ErrorActionPreference='SilentlyContinue'; \
             Add-Type -TypeDefinition @'\n{}\n'@ -ErrorAction SilentlyContinue; \
             $script:briMethods = $null; \
             try {{ $script:briMethods = Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods | Select-Object -First 1 }} catch {{}}; \
             while ($null -ne ($line = [Console]::In.ReadLine())) {{ \
               $parts = $line.Split(' '); \
               $cmd = $parts[0]; \
               if ($cmd -eq 'VOL' -and $parts.Length -ge 3) {{ \
                 [AdRustyAudio]::SetMaster([int]$parts[1], [int]$parts[2]); \
               }} elseif ($cmd -eq 'MIC' -and $parts.Length -ge 2) {{ \
                 [AdRustyAudio]::SetMicMute([int]$parts[1]) | Out-Null; \
               }} elseif ($cmd -eq 'APP' -and $parts.Length -ge 4) {{ \
                 [AdRustyAudio]::SetAppVolume([int]$parts[1], [int]$parts[2], [int]$parts[3]); \
               }} elseif ($cmd -eq 'DEV' -and $parts.Length -ge 2) {{ \
                 $devId = $line.Substring(4); \
                 [AdRustyAudio]::SetDefaultDevice($devId); \
               }} elseif ($cmd -eq 'BRI' -and $parts.Length -ge 2) {{ \
                 if (-not $script:briMethods) {{ try {{ $script:briMethods = Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods | Select-Object -First 1 }} catch {{}} }}; \
                 if ($script:briMethods) {{ $script:briMethods.WmiSetBrightness(0, [int]$parts[1]) | Out-Null }}; \
               }} elseif ($cmd -eq 'SNAP') {{ \
                 $snap = [AdRustyAudio]::GetSnapshot(); \
                 $br = 75; \
                 try {{ $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness | Select-Object -First 1; if ($m -and $null -ne $m.CurrentBrightness) {{ $br = [int]$m.CurrentBrightness }} }} catch {{}}; \
                 $snap['brightness'] = $br; \
                 [Console]::Out.WriteLine(($snap | ConvertTo-Json -Depth 5 -Compress)); \
                 [Console]::Out.Flush(); \
               }} \
             }}",
            CORE_AUDIO_CS
        );

        let mut child = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &init_script,
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .ok()?;

        let stdin = child.stdin.take()?;
        let stdout = BufReader::new(child.stdout.take()?);
        Some(AudioWorker {
            _child: child,
            stdin,
            stdout,
        })
    }

    fn send_worker_line(line: &str, expect_reply: bool) -> Option<String> {
        let cell = AUDIO_WORKER.get_or_init(|| Mutex::new(None));
        let mut guard = cell.lock().ok()?;
        if guard.is_none() {
            *guard = spawn_audio_worker();
        }
        let worker = guard.as_mut()?;
        if writeln!(worker.stdin, "{}", line).is_err() || worker.stdin.flush().is_err() {
            *guard = spawn_audio_worker();
            let w2 = guard.as_mut()?;
            writeln!(w2.stdin, "{}", line).ok()?;
            w2.stdin.flush().ok()?;
            if expect_reply {
                let mut buf = String::new();
                w2.stdout.read_line(&mut buf).ok()?;
                return Some(buf.trim().to_string());
            }
            return None;
        }
        if expect_reply {
            let mut buf = String::new();
            if worker.stdout.read_line(&mut buf).is_err() || buf.trim().is_empty() {
                *guard = None;
                return None;
            }
            return Some(buf.trim().to_string());
        }
        None
    }

    pub fn get_audio_and_brightness_snapshot() -> Option<Value> {
        let raw = send_worker_line("SNAP", true)?;
        serde_json::from_str::<Value>(&raw).ok()
    }

    pub fn set_master_volume(volume: Option<u64>, muted: Option<bool>) {
        let vol_arg = volume.map(|v| v.min(100) as i32).unwrap_or(-1);
        let mute_arg = muted.map(|m| if m { 1 } else { 0 }).unwrap_or(-1);
        let _ = send_worker_line(&format!("VOL {} {}", vol_arg, mute_arg), false);
    }

    pub fn set_mic_mute(muted: Option<bool>) {
        let mute_arg = muted.map(|m| if m { 1 } else { 0 }).unwrap_or(-1);
        let _ = send_worker_line(&format!("MIC {}", mute_arg), false);
    }

    pub fn set_app_channel_volume(channel_id: &str, volume: Option<u64>, muted: Option<bool>) {
        let pid_str = channel_id.strip_prefix("pid-").unwrap_or(channel_id);
        let Ok(pid) = pid_str.parse::<i32>() else {
            return;
        };
        let vol_arg = volume.map(|v| v.min(100) as i32).unwrap_or(-1);
        let mute_arg = muted.map(|m| if m { 1 } else { 0 }).unwrap_or(-1);
        let _ = send_worker_line(&format!("APP {} {} {}", pid, vol_arg, mute_arg), false);
    }

    pub fn set_default_audio_device(device_id: &str) {
        let clean = device_id.replace(['\r', '\n'], "");
        if clean.is_empty() {
            return;
        }
        let _ = send_worker_line(&format!("DEV {}", clean), false);
    }

    pub fn set_brightness(pct: u64) {
        let clamped = pct.min(100);
        let _ = send_worker_line(&format!("BRI {}", clamped), false);
    }

    pub fn focus_app_window(target: &str) {
        let clean = target
            .trim()
            .trim_end_matches(".exe")
            .trim_end_matches(".EXE")
            .replace('\'', "''");
        if clean.is_empty() {
            return;
        }
        let script = format!(
            "$ErrorActionPreference='SilentlyContinue'; \
             Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class AdRustyWin {{ [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h); }}' -ErrorAction SilentlyContinue; \
             $p = Get-Process | Where-Object {{ $_.MainWindowHandle -ne 0 -and ($_.ProcessName -like '*{0}*' -or $_.MainWindowTitle -like '*{0}*') }} | Select-Object -First 1; \
             if ($p) {{ [AdRustyWin]::ShowWindow($p.MainWindowHandle, 9) | Out-Null; [AdRustyWin]::SetForegroundWindow($p.MainWindowHandle) | Out-Null }}",
            clean
        );
        let _ = run_powershell_silent(&script);
    }

    #[derive(Clone, Default)]
    struct NetContext {
        interface_guid: String,
        local_ip: String,
        local_mac: String,
        gateway_ip: String,
        gateway_mac: String,
        _npcap_available: bool,
    }

    #[derive(Clone)]
    struct DeviceNetRule {
        ip: String,
        mac: String,
        blocked: bool,
        speed_limit_percent: u8,
        restored_bursts_left: u8,
    }

    static NET_CTX: OnceLock<Mutex<NetContext>> = OnceLock::new();
    static NET_RULES: OnceLock<Mutex<std::collections::HashMap<String, DeviceNetRule>>> =
        OnceLock::new();
    static ARP_WORKER_STARTED: OnceLock<()> = OnceLock::new();

    #[repr(C)]
    struct PcapIf {
        next: *mut PcapIf,
        name: *const std::os::raw::c_char,
        description: *const std::os::raw::c_char,
        addresses: *mut c_void,
        flags: u32,
    }

    type PcapOpenLiveFn = unsafe extern "C" fn(
        *const std::os::raw::c_char,
        std::os::raw::c_int,
        std::os::raw::c_int,
        std::os::raw::c_int,
        *mut std::os::raw::c_char,
    ) -> *mut c_void;
    type PcapSendPacketFn =
        unsafe extern "C" fn(*mut c_void, *const u8, std::os::raw::c_int) -> std::os::raw::c_int;
    type PcapCloseFn = unsafe extern "C" fn(*mut c_void);
    type PcapFindAllDevsFn =
        unsafe extern "C" fn(*mut *mut PcapIf, *mut std::os::raw::c_char) -> std::os::raw::c_int;
    type PcapFreeAllDevsFn = unsafe extern "C" fn(*mut PcapIf);

    struct NpcapFns {
        open_live: PcapOpenLiveFn,
        send_packet: PcapSendPacketFn,
        close: PcapCloseFn,
        find_all_devs: Option<PcapFindAllDevsFn>,
        free_all_devs: Option<PcapFreeAllDevsFn>,
    }

    fn load_npcap_fns() -> Option<NpcapFns> {
        let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
        let npcap_dir = format!("{}\\System32\\Npcap", sys_root);
        let candidates = [
            format!("{}\\wpcap.dll", npcap_dir),
            format!("{}\\System32\\wpcap.dll", sys_root),
            "wpcap.dll".to_string(),
        ];
        unsafe {
            // Ensure Windows resolves Packet.dll from System32\Npcap alongside wpcap.dll!
            if std::path::Path::new(&npcap_dir).is_dir() {
                let wide_dir = to_wide_null(&npcap_dir);
                let _ = SetDllDirectoryW(wide_dir.as_ptr());
            }
            let mut hmod: *mut c_void = std::ptr::null_mut();
            for path in &candidates {
                let wide = to_wide_null(path);
                let flags = if path.contains('\\') {
                    LOAD_WITH_ALTERED_SEARCH_PATH
                } else {
                    0
                };
                let h = LoadLibraryExW(wide.as_ptr(), std::ptr::null_mut(), flags);
                if !h.is_null() {
                    hmod = h;
                    break;
                }
            }
            if hmod.is_null() {
                return None;
            }
            let p_open = GetProcAddress(hmod, b"pcap_open_live\0".as_ptr());
            let p_send = GetProcAddress(hmod, b"pcap_sendpacket\0".as_ptr());
            let p_close = GetProcAddress(hmod, b"pcap_close\0".as_ptr());
            if p_open.is_null() || p_send.is_null() || p_close.is_null() {
                return None;
            }
            let p_find = GetProcAddress(hmod, b"pcap_findalldevs\0".as_ptr());
            let p_free = GetProcAddress(hmod, b"pcap_freealldevs\0".as_ptr());
            Some(NpcapFns {
                open_live: std::mem::transmute::<*mut c_void, PcapOpenLiveFn>(p_open),
                send_packet: std::mem::transmute::<*mut c_void, PcapSendPacketFn>(p_send),
                close: std::mem::transmute::<*mut c_void, PcapCloseFn>(p_close),
                find_all_devs: if p_find.is_null() {
                    None
                } else {
                    Some(std::mem::transmute::<*mut c_void, PcapFindAllDevsFn>(p_find))
                },
                free_all_devs: if p_free.is_null() {
                    None
                } else {
                    Some(std::mem::transmute::<*mut c_void, PcapFreeAllDevsFn>(p_free))
                },
            })
        }
    }

    fn resolve_npcap_device_name(npcap: &NpcapFns, interface_guid: &str) -> Option<String> {
        let norm_guid = interface_guid.trim().to_ascii_uppercase();
        let bare_guid = norm_guid.trim_matches(['{', '}']);
        if let (Some(find_fn), Some(free_fn)) = (npcap.find_all_devs, npcap.free_all_devs) {
            let mut alldevs: *mut PcapIf = std::ptr::null_mut();
            let mut errbuf = [0 as std::os::raw::c_char; 256];
            let rc = unsafe { find_fn(&mut alldevs, errbuf.as_mut_ptr()) };
            if rc == 0 && !alldevs.is_null() {
                let mut matched: Option<String> = None;
                let mut cur = alldevs;
                while !cur.is_null() {
                    unsafe {
                        if !(*cur).name.is_null() {
                            if let Ok(name_str) = std::ffi::CStr::from_ptr((*cur).name).to_str() {
                                let upper = name_str.to_ascii_uppercase();
                                if !bare_guid.is_empty() && upper.contains(bare_guid) {
                                    matched = Some(name_str.to_string());
                                    break;
                                }
                            }
                        }
                        cur = (*cur).next;
                    }
                }
                unsafe { free_fn(alldevs) };
                if matched.is_some() {
                    return matched;
                }
            }
        }
        if !interface_guid.trim().is_empty() {
            let trimmed = interface_guid.trim();
            if trimmed.starts_with('{') {
                return Some(format!("\\Device\\NPF_{}", trimmed));
            }
            return Some(format!("\\Device\\NPF_{{{}}}", trimmed));
        }
        None
    }

    pub fn is_npcap_present() -> bool {
        load_npcap_fns().is_some()
    }

    fn is_valid_windows_exe(path: &std::path::Path) -> bool {
        let Ok(meta) = std::fs::metadata(path) else {
            return false;
        };
        if meta.len() < 150_000 {
            return false;
        }
        let Ok(mut f) = std::fs::File::open(path) else {
            return false;
        };
        let mut magic = [0u8; 2];
        use std::io::Read;
        f.read_exact(&mut magic).is_ok() && magic == *b"MZ"
    }

    fn shell_execute_elevated(path: &std::path::Path) -> bool {
        let verb_runas = to_wide_null("runas");
        let verb_open = to_wide_null("open");
        let file_w = to_wide_null(&path.to_string_lossy());
        let rc = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb_runas.as_ptr(),
                file_w.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if rc > 32 {
            return true;
        }
        let rc_open = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb_open.as_ptr(),
                file_w.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        rc_open > 32
    }

    pub fn install_npcap_engine(status_arc: Arc<RwLock<EngineInstallStatus>>) {
        let set_st = |st: &str, msg: &str, ok: bool| {
            if let Ok(mut g) = status_arc.write() {
                g.status = st.to_string();
                g.message = msg.to_string();
                g.npcap_available = ok;
            }
        };

        if load_npcap_fns().is_some() {
            set_st("ready", "Wi-Fi Cut Engine is active", true);
            ensure_arp_worker_running();
            return;
        }

        set_st("installing", "Finding latest official Npcap installer...", false);

        // Build candidate URLs (latest scraped from npcap.com first, then known releases)
        let mut candidates: Vec<String> = Vec::new();
        if let Ok(html) = https_get_string("https://npcap.com/#download") {
            let mut search_from = 0usize;
            while let Some(rel) = html[search_from..].find("dist/npcap-") {
                let start = search_from + rel;
                let tail = &html[start..];
                if let Some(end) = tail.find(".exe") {
                    let candidate = &tail[..end + 4];
                    if candidate.len() < 48
                        && candidate
                            .chars()
                            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '.' | '_'))
                    {
                        let url = format!("https://npcap.com/{}", candidate);
                        if !candidates.contains(&url) {
                            candidates.push(url);
                        }
                    }
                    search_from = start + end + 4;
                } else {
                    break;
                }
            }
        }
        for fallback in [
            "https://npcap.com/dist/npcap-1.81.exe",
            "https://npcap.com/dist/npcap-1.80.exe",
            "https://npcap.com/dist/npcap-1.79.exe",
        ] {
            let u = fallback.to_string();
            if !candidates.contains(&u) {
                candidates.push(u);
            }
        }

        let setup_path = std::env::temp_dir().join("ad-rusty-npcap-setup.exe");
        let _ = std::fs::remove_file(&setup_path);
        let dummy_status = Arc::new(RwLock::new(UpdateInstallStatus::default()));
        let mut downloaded = false;

        set_st("installing", "Downloading official Npcap setup...", false);
        for url in &candidates {
            let _ = std::fs::remove_file(&setup_path);
            let wininet_ok = download_file_with_progress(
                url,
                &setup_path,
                150_000,
                "Downloading Npcap...",
                &dummy_status,
            )
            .is_ok();
            if wininet_ok && is_valid_windows_exe(&setup_path) {
                downloaded = true;
                break;
            }
            // Fallback to built-in Windows curl.exe (modern Schannel TLS 1.3 + redirect handling)
            let _ = std::fs::remove_file(&setup_path);
            let curl_ok = Command::new("curl.exe")
                .args([
                    "-fsSL",
                    "--max-time",
                    "45",
                    "-o",
                    &setup_path.to_string_lossy(),
                    url,
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            if curl_ok && is_valid_windows_exe(&setup_path) {
                downloaded = true;
                break;
            }
        }

        if !downloaded {
            let _ = std::fs::remove_file(&setup_path);
            let _ = open_external_url("https://npcap.com/#download");
            set_st(
                "error",
                "Opened npcap.com on PC — install Npcap, then tap Refresh.",
                false,
            );
            return;
        }

        set_st(
            "installing",
            "Approve & complete the Npcap setup window on your PC...",
            false,
        );

        let launched = shell_execute_elevated(&setup_path);
        if !launched {
            let _ = open_external_url("https://npcap.com/#download");
            set_st(
                "error",
                "Could not launch Npcap setup. Opened npcap.com on PC.",
                false,
            );
            return;
        }

        // Wait up to 120 seconds for the user to finish clicking Next/Install in the Npcap wizard
        for _ in 0..120 {
            if load_npcap_fns().is_some() {
                let _ = scan_wifi_network();
                ensure_arp_worker_running();
                let _ = std::fs::remove_file(&setup_path);
                set_st("ready", "Wi-Fi Cut Engine installed & active", true);
                return;
            }
            std::thread::sleep(std::time::Duration::from_secs(1));
        }

        let _ = std::fs::remove_file(&setup_path);
        if load_npcap_fns().is_some() {
            let _ = scan_wifi_network();
            ensure_arp_worker_running();
            set_st("ready", "Wi-Fi Cut Engine installed & active", true);
        } else {
            set_st(
                "error",
                "Finish the Npcap setup window on PC, then tap Refresh.",
                false,
            );
        }
    }

    fn parse_mac_bytes(mac: &str) -> Option<[u8; 6]> {
        let parts: Vec<&str> = mac
            .trim()
            .split([':', '-'])
            .filter(|s| !s.is_empty())
            .collect();
        if parts.len() != 6 {
            return None;
        }
        let mut out = [0u8; 6];
        for (i, part) in parts.iter().enumerate() {
            out[i] = u8::from_str_radix(part, 16).ok()?;
        }
        Some(out)
    }

    fn parse_ipv4_bytes(ip: &str) -> Option<[u8; 4]> {
        let parsed: std::net::Ipv4Addr = ip.trim().parse().ok()?;
        Some(parsed.octets())
    }

    fn build_arp_packet(
        opcode: u16,
        dst_mac: [u8; 6],
        src_mac: [u8; 6],
        sender_mac: [u8; 6],
        sender_ip: [u8; 4],
        target_mac: [u8; 6],
        target_ip: [u8; 4],
    ) -> [u8; 42] {
        let mut pkt = [0u8; 42];
        pkt[0..6].copy_from_slice(&dst_mac);
        pkt[6..12].copy_from_slice(&src_mac);
        pkt[12] = 0x08;
        pkt[13] = 0x06; // EtherType ARP
        pkt[14] = 0x00;
        pkt[15] = 0x01; // Ethernet
        pkt[16] = 0x08;
        pkt[17] = 0x00; // IPv4
        pkt[18] = 6;
        pkt[19] = 4;
        pkt[20] = (opcode >> 8) as u8;
        pkt[21] = (opcode & 0xFF) as u8;
        pkt[22..28].copy_from_slice(&sender_mac);
        pkt[28..32].copy_from_slice(&sender_ip);
        pkt[32..38].copy_from_slice(&target_mac);
        pkt[38..42].copy_from_slice(&target_ip);
        pkt
    }

    fn build_arp_reply(
        dst_mac: [u8; 6],
        src_mac: [u8; 6],
        sender_mac: [u8; 6],
        sender_ip: [u8; 4],
        target_mac: [u8; 6],
        target_ip: [u8; 4],
    ) -> [u8; 42] {
        build_arp_packet(2, dst_mac, src_mac, sender_mac, sender_ip, target_mac, target_ip)
    }

    fn send_cut_packets(
        npcap: &NpcapFns,
        handle: *mut c_void,
        local_mac: [u8; 6],
        sink_mac: [u8; 6],
        gw_ip: [u8; 4],
        gw_mac: [u8; 6],
        target_ip: [u8; 4],
        target_mac: [u8; 6],
    ) {
        // 1. Target phone -> redirect gateway IP to our PC MAC (strict eth_src == arp_src; Windows drops forwarded traffic)
        let to_target_local = build_arp_reply(
            target_mac, local_mac, local_mac, gw_ip, target_mac, target_ip,
        );
        // 2. Target phone -> redirect gateway IP to non-routing sink MAC (strict eth_src == arp_src)
        let to_target_sink = build_arp_reply(
            target_mac, sink_mac, sink_mac, gw_ip, target_mac, target_ip,
        );
        // 3. Router -> redirect target IP to sink MAC via ARP Reply
        let to_gw_reply = build_arp_reply(
            gw_mac, sink_mac, sink_mac, target_ip, gw_mac, gw_ip,
        );
        // 4. Router -> Gratuitous ARP Request (updates strict routers that ignore unsolicited replies)
        let to_gw_req = build_arp_packet(
            1, gw_mac, sink_mac, sink_mac, target_ip, [0; 6], gw_ip,
        );
        unsafe {
            (npcap.send_packet)(handle, to_target_local.as_ptr(), 42);
            (npcap.send_packet)(handle, to_target_sink.as_ptr(), 42);
            (npcap.send_packet)(handle, to_gw_reply.as_ptr(), 42);
            (npcap.send_packet)(handle, to_gw_req.as_ptr(), 42);
        }
    }

    fn send_restore_packets(
        npcap: &NpcapFns,
        handle: *mut c_void,
        gw_ip: [u8; 4],
        gw_mac: [u8; 6],
        target_ip: [u8; 4],
        target_mac: [u8; 6],
    ) {
        let bcast_mac = [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF];
        let to_target = build_arp_reply(
            target_mac, gw_mac, gw_mac, gw_ip, target_mac, target_ip,
        );
        let to_gw = build_arp_reply(
            gw_mac, target_mac, target_mac, target_ip, gw_mac, gw_ip,
        );
        // Broadcast Gratuitous ARP Requests so strict phones/routers update ARP cache immediately
        let bcast_gw = build_arp_packet(
            1, bcast_mac, gw_mac, gw_mac, gw_ip, [0; 6], gw_ip,
        );
        let bcast_target = build_arp_packet(
            1, bcast_mac, target_mac, target_mac, target_ip, [0; 6], target_ip,
        );
        unsafe {
            (npcap.send_packet)(handle, to_target.as_ptr(), 42);
            (npcap.send_packet)(handle, to_gw.as_ptr(), 42);
            (npcap.send_packet)(handle, bcast_gw.as_ptr(), 42);
            (npcap.send_packet)(handle, bcast_target.as_ptr(), 42);
        }
    }

    fn network_controls_file() -> PathBuf {
        app_local_data_dir().join("network_controls.json")
    }

    fn persist_network_rules() {
        let rules_cell = NET_RULES.get_or_init(|| Mutex::new(std::collections::HashMap::new()));
        let mut map = serde_json::Map::new();
        if let Ok(guard) = rules_cell.lock() {
            for (k, r) in guard.iter() {
                if r.blocked || r.speed_limit_percent < 100 {
                    map.insert(
                        k.clone(),
                        json!({
                            "ip": r.ip,
                            "mac": r.mac,
                            "blocked": r.blocked,
                            "speedLimitPercent": r.speed_limit_percent,
                            "updatedAt": std::time::SystemTime::now()
                                .duration_since(std::time::UNIX_EPOCH)
                                .map(|d| d.as_millis() as u64)
                                .unwrap_or(0)
                        }),
                    );
                }
            }
        }
        if let Ok(text) = serde_json::to_string_pretty(&Value::Object(map)) {
            let _ = std::fs::write(network_controls_file(), text);
        }
    }

    pub fn load_saved_network_controls() -> Value {
        let Ok(raw) = std::fs::read_to_string(network_controls_file()) else {
            return json!({});
        };
        let Ok(parsed) = serde_json::from_str::<Value>(&raw) else {
            return json!({});
        };
        if let Some(obj) = parsed.as_object() {
            let rules_cell = NET_RULES.get_or_init(|| Mutex::new(std::collections::HashMap::new()));
            let mut has_active = false;
            if let Ok(mut guard) = rules_cell.lock() {
                for (k, v) in obj {
                    let ip = v.get("ip").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    let mac = v
                        .get("mac")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_ascii_uppercase();
                    let blocked = v.get("blocked").and_then(|x| x.as_bool()).unwrap_or(false);
                    let pct = v
                        .get("speedLimitPercent")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(100)
                        .min(100) as u8;
                    if !ip.is_empty() && (blocked || pct < 100) {
                        guard.insert(
                            k.clone(),
                            DeviceNetRule {
                                ip,
                                mac,
                                blocked: blocked || pct == 0,
                                speed_limit_percent: if blocked { 0 } else { pct },
                                restored_bursts_left: 0,
                            },
                        );
                        has_active = true;
                    }
                }
            }
            if has_active {
                std::thread::spawn(|| {
                    let _ = scan_wifi_network();
                    ensure_arp_worker_running();
                });
            }
            return parsed;
        }
        json!({})
    }

    fn ensure_arp_worker_running() {
        ARP_WORKER_STARTED.get_or_init(|| {
            std::thread::spawn(|| {
                let mut tick: u64 = 0;
                let mut open_handle: *mut c_void = std::ptr::null_mut();
                let mut open_guid = String::new();
                let mut cached_npcap: Option<NpcapFns> = None;

                loop {
                    std::thread::sleep(std::time::Duration::from_millis(150));
                    tick = tick.wrapping_add(1);

                    let rules_snapshot: Vec<(String, DeviceNetRule)> = {
                        let cell =
                            NET_RULES.get_or_init(|| Mutex::new(std::collections::HashMap::new()));
                        let Ok(mut guard) = cell.lock() else {
                            continue;
                        };
                        let mut out = Vec::new();
                        let mut to_remove = Vec::new();
                        for (k, r) in guard.iter_mut() {
                            if r.blocked || r.speed_limit_percent < 100 {
                                out.push((k.clone(), r.clone()));
                            } else if r.restored_bursts_left > 0 {
                                out.push((k.clone(), r.clone()));
                                r.restored_bursts_left = r.restored_bursts_left.saturating_sub(1);
                                if r.restored_bursts_left == 0 {
                                    to_remove.push(k.clone());
                                }
                            } else {
                                to_remove.push(k.clone());
                            }
                        }
                        for k in to_remove {
                            guard.remove(&k);
                        }
                        out
                    };

                    if rules_snapshot.is_empty() {
                        if !open_handle.is_null() {
                            if let Some(ref npcap) = cached_npcap {
                                unsafe { (npcap.close)(open_handle) };
                            }
                            open_handle = std::ptr::null_mut();
                            open_guid.clear();
                        }
                        continue;
                    }

                    let ctx = {
                        let cell = NET_CTX.get_or_init(|| Mutex::new(NetContext::default()));
                        cell.lock().map(|g| g.clone()).unwrap_or_default()
                    };

                    if ctx.interface_guid.is_empty()
                        || ctx.local_mac.is_empty()
                        || ctx.gateway_ip.is_empty()
                        || ctx.gateway_mac.is_empty()
                    {
                        continue;
                    }

                    if cached_npcap.is_none() {
                        cached_npcap = load_npcap_fns();
                    }
                    let Some(ref npcap) = cached_npcap else {
                        continue;
                    };
                    let (Some(local_mac), Some(gw_ip), Some(gw_mac)) = (
                        parse_mac_bytes(&ctx.local_mac),
                        parse_ipv4_bytes(&ctx.gateway_ip),
                        parse_mac_bytes(&ctx.gateway_mac),
                    ) else {
                        continue;
                    };

                    if open_handle.is_null() || open_guid != ctx.interface_guid {
                        if !open_handle.is_null() {
                            unsafe { (npcap.close)(open_handle) };
                            open_handle = std::ptr::null_mut();
                        }
                        let Some(dev_name) = resolve_npcap_device_name(npcap, &ctx.interface_guid)
                        else {
                            continue;
                        };
                        let Ok(c_dev) = std::ffi::CString::new(dev_name) else {
                            continue;
                        };
                        let mut errbuf = [0 as std::os::raw::c_char; 256];
                        open_handle = unsafe {
                            (npcap.open_live)(c_dev.as_ptr(), 128, 1, 10, errbuf.as_mut_ptr())
                        };
                        if open_handle.is_null() {
                            continue;
                        }
                        open_guid = ctx.interface_guid.clone();
                    }

                    // Tight 1.2-second (8 ticks x 150ms) pacing window for speed throttling
                    let phase_in_cycle = tick % 8;
                    let sink_mac: [u8; 6] = [
                        0x02,
                        local_mac[1] ^ 0x5A,
                        local_mac[2],
                        local_mac[3],
                        local_mac[4],
                        local_mac[5] ^ 0xA5,
                    ];

                    for (_k, rule) in &rules_snapshot {
                        if rule.ip == ctx.local_ip || rule.ip == ctx.gateway_ip {
                            continue;
                        }
                        let (Some(target_ip), Some(target_mac)) =
                            (parse_ipv4_bytes(&rule.ip), parse_mac_bytes(&rule.mac))
                        else {
                            continue;
                        };

                        let should_restore = !rule.blocked && rule.speed_limit_percent >= 100;
                        if should_restore {
                            send_restore_packets(
                                npcap,
                                open_handle,
                                gw_ip,
                                gw_mac,
                                target_ip,
                                target_mac,
                            );
                        } else if rule.blocked || rule.speed_limit_percent == 0 {
                            // Forceful 150ms continuous bidirectional ARP cut keeps Android/iOS & strict routers fully disconnected
                            send_cut_packets(
                                npcap,
                                open_handle,
                                local_mac,
                                sink_mac,
                                gw_ip,
                                gw_mac,
                                target_ip,
                                target_mac,
                            );
                        } else if rule.speed_limit_percent < 100 {
                            let allow_slots =
                                (((rule.speed_limit_percent as u64) * 8) / 100).clamp(1, 7);
                            if phase_in_cycle == 0 {
                                send_restore_packets(
                                    npcap,
                                    open_handle,
                                    gw_ip,
                                    gw_mac,
                                    target_ip,
                                    target_mac,
                                );
                            } else if phase_in_cycle >= allow_slots
                                && (phase_in_cycle == allow_slots || tick % 2 == 0)
                            {
                                send_cut_packets(
                                    npcap,
                                    open_handle,
                                    local_mac,
                                    sink_mac,
                                    gw_ip,
                                    gw_mac,
                                    target_ip,
                                    target_mac,
                                );
                            }
                        }
                    }
                }
            });
        });
    }

    pub fn scan_wifi_network() -> Value {
        let npcap_ok = is_npcap_present();
        let script = r#"
$ErrorActionPreference='SilentlyContinue'
$ssid = ''
try {
  $wlan = netsh wlan show interfaces | Out-String
  if ($wlan -match 'SSID\s*:\s*(.+)') { $ssid = $matches[1].Trim() }
} catch {}
$cfg = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
$localIp = if ($cfg -and $cfg.IPv4Address) { $cfg.IPv4Address[0].IPAddress } else { '' }
$gwIp = if ($cfg -and $cfg.IPv4DefaultGateway) { $cfg.IPv4DefaultGateway[0].NextHop } else { '' }
$ifaceAlias = if ($cfg) { $cfg.InterfaceAlias } else { '' }
$ifaceIdx = if ($cfg) { $cfg.InterfaceIndex } else { $null }
$ifaceGuid = ''
$selfMac = ''
try {
  $ad = Get-NetAdapter -InterfaceIndex $ifaceIdx | Select-Object -First 1
  if ($ad) {
    $ifaceGuid = $ad.InterfaceGuid
    $selfMac = ($ad.MacAddress -replace '-', ':').ToUpper()
  }
} catch {}
if ($localIp -match '^(\d+\.\d+\.\d+)\.') {
  $prefix = $matches[1]
  try {
    $tasks = New-Object System.Collections.Generic.List[System.Threading.Tasks.Task]
    $udp = New-Object System.Net.Sockets.UdpClient
    $probeBytes = [byte[]]@(0x00)
    1..254 | ForEach-Object {
      $target = "$prefix.$_"
      $p = New-Object System.Net.NetworkInformation.Ping
      $tasks.Add($p.SendPingAsync($target, 110))
      try { $tasks.Add($udp.SendAsync($probeBytes, 1, $target, 5353)) } catch {}
    }
    [System.Threading.Tasks.Task]::WaitAll($tasks.ToArray(), 480) | Out-Null
    $udp.Close()
  } catch {}
}
$seen = @{}
$arpList = New-Object System.Collections.Generic.List[object]
$gwMac = ''
try {
  $arpRows = Get-NetNeighbor -AddressFamily IPv4 | Where-Object {
    (!$ifaceIdx -or $_.InterfaceIndex -eq $ifaceIdx) -and
    $_.State -in @('Reachable','Stale','Permanent','Delay','Probe') -and
    $_.IPAddress -notlike '224.*' -and $_.IPAddress -notlike '239.*' -and
    $_.IPAddress -ne '255.255.255.255' -and
    $_.LinkLayerAddress -and $_.LinkLayerAddress -ne '00-00-00-00-00-00' -and $_.LinkLayerAddress -ne 'FF-FF-FF-FF-FF-FF'
  }
  foreach ($r in $arpRows) {
    $ip = $r.IPAddress
    $mac = ($r.LinkLayerAddress -replace '-', ':').ToUpper()
    if ($seen.ContainsKey($ip)) { continue }
    $seen[$ip] = $true
    if ($ip -eq $gwIp) { $gwMac = $mac }
    $arpList.Add(@{ ip = $ip; mac = $mac; state = [string]$r.State })
  }
} catch {}
$dnsTasks = @{}
foreach ($item in $arpList) {
  try { $dnsTasks[$item.ip] = [System.Net.Dns]::GetHostEntryAsync($item.ip) } catch {}
}
if ($dnsTasks.Count -gt 0) {
  try { [System.Threading.Tasks.Task]::WaitAll(@($dnsTasks.Values), 320) | Out-Null } catch {}
}
$neigh = New-Object System.Collections.Generic.List[object]
foreach ($item in $arpList) {
  $ip = $item.ip
  $hn = ''
  if ($dnsTasks.ContainsKey($ip)) {
    $t = $dnsTasks[$ip]
    if ($t -and $t.IsCompleted -and -not $t.IsFaulted -and $t.Result) {
      $hn = $t.Result.HostName
    }
  }
  $neigh.Add([pscustomobject]@{
    ip = $ip
    mac = $item.mac
    hostname = $hn
    isGateway = ($ip -eq $gwIp)
    isSelf = ($ip -eq $localIp)
    online = ($item.state -eq 'Reachable' -or $item.state -eq 'Delay' -or $ip -eq $gwIp -or $ip -eq $localIp)
  })
}
if ($localIp -and -not $seen.ContainsKey($localIp)) {
  $neigh.Add([pscustomobject]@{
    ip = $localIp
    mac = $selfMac
    hostname = $env:COMPUTERNAME
    isGateway = $false
    isSelf = $true
    online = $true
  })
}
[pscustomobject]@{
  ssid = $ssid
  interfaceName = $ifaceAlias
  interfaceGuid = $ifaceGuid
  localIp = $localIp
  localMac = $selfMac
  gatewayIp = $gwIp
  gatewayMac = $gwMac
  devices = $neigh
} | ConvertTo-Json -Depth 4 -Compress
"#;
        if let Some(raw) = run_powershell_silent(script) {
            if let Ok(mut v) = serde_json::from_str::<Value>(&raw) {
                if let Some(obj) = v.as_object_mut() {
                    let ctx = NetContext {
                        interface_guid: obj
                            .get("interfaceGuid")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string(),
                        local_ip: obj
                            .get("localIp")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string(),
                        local_mac: obj
                            .get("localMac")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string(),
                        gateway_ip: obj
                            .get("gatewayIp")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string(),
                        gateway_mac: obj
                            .get("gatewayMac")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string(),
                        _npcap_available: npcap_ok,
                    };
                    let cell = NET_CTX.get_or_init(|| Mutex::new(NetContext::default()));
                    if let Ok(mut guard) = cell.lock() {
                        *guard = ctx;
                    }
                    obj.insert("npcapAvailable".to_string(), Value::Bool(npcap_ok));
                    if let Some(devs) = obj.get_mut("devices").and_then(|d| d.as_array_mut()) {
                        enrich_wifi_device_hostnames(devs);
                    }
                }
                return v;
            }
        }
        json!({
            "ssid": "",
            "interfaceName": "",
            "localIp": "",
            "gatewayIp": "",
            "npcapAvailable": npcap_ok,
            "devices": []
        })
    }

    fn query_netbios_name(ip: &str) -> Option<String> {
        use std::net::UdpSocket;
        let sock = UdpSocket::bind("0.0.0.0:0").ok()?;
        let _ = sock.set_read_timeout(Some(std::time::Duration::from_millis(210)));
        let _ = sock.set_write_timeout(Some(std::time::Duration::from_millis(120)));

        // Standard RFC 1002 NBSTAT wildcard query (*) to port 137
        let mut req = [0u8; 50];
        req[0] = 0xAD;
        req[1] = 0x52;
        req[5] = 0x01; // QDCOUNT = 1
        req[12] = 0x20; // 32 encoded bytes
        req[13] = b'C';
        req[14] = b'K';
        for b in &mut req[15..45] {
            *b = b'A';
        }
        req[45] = 0x00;
        req[46] = 0x00;
        req[47] = 0x21; // NBSTAT
        req[48] = 0x00;
        req[49] = 0x01; // IN

        sock.send_to(&req, format!("{}:137", ip)).ok()?;
        let mut resp = [0u8; 512];
        let n = sock.recv(&mut resp).ok()?;
        if n < 57 {
            return None;
        }
        let num_names = resp[56] as usize;
        let mut best_name: Option<String> = None;
        for i in 0..num_names.min(20) {
            let off = 57 + i * 18;
            if off + 18 > n {
                break;
            }
            let raw_name = &resp[off..off + 15];
            let suffix = resp[off + 15];
            let flags = u16::from_be_bytes([resp[off + 16], resp[off + 17]]);
            let is_group = (flags & 0x8000) != 0;
            if !is_group && (suffix == 0x00 || suffix == 0x20) {
                let candidate: String = raw_name
                    .iter()
                    .take_while(|&&b| b != 0)
                    .map(|&b| b as char)
                    .collect::<String>()
                    .trim()
                    .to_string();
                if !candidate.is_empty()
                    && !candidate.starts_with("__")
                    && candidate.chars().all(|c| c.is_ascii_graphic() || c == ' ')
                {
                    if suffix == 0x20 {
                        return Some(candidate);
                    }
                    if best_name.is_none() {
                        best_name = Some(candidate);
                    }
                }
            }
        }
        best_name
    }

    fn parse_dns_name(buf: &[u8], mut offset: usize) -> Option<String> {
        let mut labels: Vec<String> = Vec::new();
        let mut jumps = 0;
        while offset < buf.len() && jumps < 10 {
            let len = buf[offset] as usize;
            if len == 0 {
                break;
            }
            if (len & 0xC0) == 0xC0 {
                if offset + 1 >= buf.len() {
                    break;
                }
                let ptr = ((len & 0x3F) << 8) | (buf[offset + 1] as usize);
                if ptr >= buf.len() {
                    break;
                }
                offset = ptr;
                jumps += 1;
                continue;
            }
            offset += 1;
            if offset + len > buf.len() {
                break;
            }
            let seg = String::from_utf8_lossy(&buf[offset..offset + len]).to_string();
            labels.push(seg);
            offset += len;
        }
        if labels.is_empty() {
            None
        } else {
            Some(labels.join("."))
        }
    }

    fn query_mdns_ptr_name(ip: &str) -> Option<String> {
        use std::net::UdpSocket;
        let parts: Vec<&str> = ip.split('.').collect();
        if parts.len() != 4 {
            return None;
        }
        let sock = UdpSocket::bind("0.0.0.0:0").ok()?;
        let _ = sock.set_read_timeout(Some(std::time::Duration::from_millis(210)));
        let _ = sock.set_write_timeout(Some(std::time::Duration::from_millis(120)));

        let mut pkt: Vec<u8> = vec![
            0x00, 0x00, // ID
            0x00, 0x00, // Flags
            0x00, 0x01, // QDCOUNT = 1
            0x00, 0x00, // ANCOUNT
            0x00, 0x00, // NSCOUNT
            0x00, 0x00, // ARCOUNT
        ];
        for label in [parts[3], parts[2], parts[1], parts[0], "in-addr", "arpa"] {
            let bytes = label.as_bytes();
            pkt.push(bytes.len() as u8);
            pkt.extend_from_slice(bytes);
        }
        pkt.push(0x00);
        pkt.extend_from_slice(&[0x00, 0x0C]); // QTYPE = PTR
        pkt.extend_from_slice(&[0x80, 0x01]); // QCLASS = IN + QU (unicast response bit)

        sock.send_to(&pkt, format!("{}:5353", ip)).ok()?;
        let mut resp = [0u8; 512];
        let n = sock.recv(&mut resp).ok()?;
        if n < 16 {
            return None;
        }
        let qdcount = u16::from_be_bytes([resp[4], resp[5]]) as usize;
        let ancount = u16::from_be_bytes([resp[6], resp[7]]) as usize;
        if ancount == 0 {
            return None;
        }
        let mut off = 12usize;
        for _ in 0..qdcount {
            while off < n {
                let l = resp[off] as usize;
                if l == 0 {
                    off += 1;
                    break;
                }
                if (l & 0xC0) == 0xC0 {
                    off += 2;
                    break;
                }
                off += 1 + l;
            }
            off += 4;
        }
        for _ in 0..ancount.min(6) {
            if off >= n {
                break;
            }
            while off < n {
                let l = resp[off] as usize;
                if l == 0 {
                    off += 1;
                    break;
                }
                if (l & 0xC0) == 0xC0 {
                    off += 2;
                    break;
                }
                off += 1 + l;
            }
            if off + 10 > n {
                break;
            }
            let rtype = u16::from_be_bytes([resp[off], resp[off + 1]]);
            let rdlen = u16::from_be_bytes([resp[off + 8], resp[off + 9]]) as usize;
            off += 10;
            if off + rdlen > n {
                break;
            }
            if rtype == 12 {
                if let Some(name) = parse_dns_name(&resp[..n], off) {
                    let clean = name
                        .trim_end_matches('.')
                        .trim_end_matches(".local")
                        .trim_end_matches(".lan")
                        .trim_end_matches(".home")
                        .trim()
                        .to_string();
                    if !clean.is_empty() && clean != ip {
                        return Some(clean);
                    }
                }
            }
            off += rdlen;
        }
        None
    }

    fn enrich_wifi_device_hostnames(devices: &mut [Value]) {
        let mut targets: Vec<(usize, String)> = Vec::new();
        for (idx, dev) in devices.iter().enumerate() {
            if targets.len() >= 32 {
                break;
            }
            let ip = dev.get("ip").and_then(|x| x.as_str()).unwrap_or("").trim();
            if ip.is_empty() {
                continue;
            }
            let hn = dev.get("hostname").and_then(|x| x.as_str()).unwrap_or("").trim();
            if hn.is_empty() || hn == ip {
                targets.push((idx, ip.to_string()));
            }
        }
        if targets.is_empty() {
            return;
        }

        let results: Arc<Mutex<Vec<(usize, String)>>> = Arc::new(Mutex::new(Vec::new()));
        let mut handles = Vec::with_capacity(targets.len());
        for (idx, ip) in targets {
            let res_arc = Arc::clone(&results);
            handles.push(std::thread::spawn(move || {
                let resolved = query_netbios_name(&ip).or_else(|| query_mdns_ptr_name(&ip));
                if let Some(name) = resolved {
                    if let Ok(mut g) = res_arc.lock() {
                        g.push((idx, name));
                    }
                }
            }));
        }
        for h in handles {
            let _ = h.join();
        }
        let found: Vec<(usize, String)> = match results.lock() {
            Ok(g) => g.clone(),
            Err(_) => Vec::new(),
        };
        for (idx, name) in found {
            if let Some(obj) = devices.get_mut(idx).and_then(|v| v.as_object_mut()) {
                obj.insert("hostname".to_string(), Value::String(name));
            }
        }
    }

    pub fn open_external_url(url: &str) -> bool {
        let trimmed = url.trim();
        if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
            return false;
        }
        if trimmed.contains('"') || trimmed.contains('\n') || trimmed.contains('\r') {
            return false;
        }
        Command::new("cmd")
            .args(["/C", "start", "", trimmed])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .is_ok()
    }

    pub fn get_bluetooth_enabled() -> Option<bool> {
        let script = r#"
$ErrorActionPreference='SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(2500) | Out-Null
  return $netTask.Result
}
[Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
$radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
$bt = $radios | Where-Object { $_.Kind -eq 'Bluetooth' } | Select-Object -First 1
if ($bt) { Write-Output ($bt.State -eq 'On') }
"#;
        let out = run_powershell_silent(script)?;
        match out.trim().to_ascii_lowercase().as_str() {
            "true" => Some(true),
            "false" => Some(false),
            _ => None,
        }
    }

    static CACHED_WIFI_RADIO: std::sync::atomic::AtomicI8 = std::sync::atomic::AtomicI8::new(-1);
    static CACHED_BT_RADIO: std::sync::atomic::AtomicI8 = std::sync::atomic::AtomicI8::new(-1);
    static LAST_RADIO_PROBE_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    static RADIO_PROBE_IN_FLIGHT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

    fn probe_windows_radios_sync() {
        let script = r#"
$ErrorActionPreference='SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(2200) | Out-Null
  return $netTask.Result
}
[Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
$radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
$wifi = $radios | Where-Object { $_.Kind -eq 'WiFi' } | Select-Object -First 1
$bt = $radios | Where-Object { $_.Kind -eq 'Bluetooth' } | Select-Object -First 1
$wVal = if ($wifi) { if ($wifi.State -eq 'On') { '1' } else { '0' } } else { '1' }
$bVal = if ($bt) { if ($bt.State -eq 'On') { '1' } else { '0' } } else { '0' }
Write-Output "$wVal,$bVal"
"#;
        if let Some(out) = run_powershell_silent(script) {
            let trimmed = out.trim();
            let parts: Vec<&str> = trimmed.split(',').collect();
            if parts.len() == 2 {
                if parts[0].trim() == "1" {
                    CACHED_WIFI_RADIO.store(1, std::sync::atomic::Ordering::SeqCst);
                } else if parts[0].trim() == "0" {
                    CACHED_WIFI_RADIO.store(0, std::sync::atomic::Ordering::SeqCst);
                }
                if parts[1].trim() == "1" {
                    CACHED_BT_RADIO.store(1, std::sync::atomic::Ordering::SeqCst);
                } else if parts[1].trim() == "0" {
                    CACHED_BT_RADIO.store(0, std::sync::atomic::Ordering::SeqCst);
                }
            }
        }
    }

    pub fn get_cached_radio_states_and_refresh() -> (bool, bool) {
        let now = now_epoch_ms();
        let last = LAST_RADIO_PROBE_MS.load(std::sync::atomic::Ordering::SeqCst);
        if now.saturating_sub(last) > 4000
            && RADIO_PROBE_IN_FLIGHT
                .compare_exchange(
                    false,
                    true,
                    std::sync::atomic::Ordering::SeqCst,
                    std::sync::atomic::Ordering::SeqCst,
                )
                .is_ok()
        {
            LAST_RADIO_PROBE_MS.store(now, std::sync::atomic::Ordering::SeqCst);
            std::thread::spawn(|| {
                probe_windows_radios_sync();
                RADIO_PROBE_IN_FLIGHT.store(false, std::sync::atomic::Ordering::SeqCst);
            });
        }
        let w = CACHED_WIFI_RADIO.load(std::sync::atomic::Ordering::SeqCst);
        let b = CACHED_BT_RADIO.load(std::sync::atomic::Ordering::SeqCst);
        (w != 0, b == 1)
    }

    pub fn set_wifi_enabled(enabled: bool) -> bool {
        let state_str = if enabled { "On" } else { "Off" };
        let script = format!(
            r#"
$ErrorActionPreference='SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0]
function Await($WinRtTask, $ResultType) {{
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(3000) | Out-Null
  return $netTask.Result
}}
[Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioAccessStatus,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioState,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
$null = Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
$radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
$wifi = $radios | Where-Object {{ $_.Kind -eq 'WiFi' }} | Select-Object -First 1
if ($wifi) {{
  $null = Await ($wifi.SetStateAsync('{state}')) ([Windows.Devices.Radios.RadioAccessStatus])
  Write-Output 'OK'
}}
"#,
            state = state_str
        );
        let ok = run_powershell_silent(&script)
            .map(|s| s.contains("OK"))
            .unwrap_or(false);
        if ok {
            CACHED_WIFI_RADIO.store(if enabled { 1 } else { 0 }, std::sync::atomic::Ordering::SeqCst);
            LAST_RADIO_PROBE_MS.store(now_epoch_ms(), std::sync::atomic::Ordering::SeqCst);
        }
        ok
    }

    pub fn set_bluetooth_enabled(enabled: bool) -> bool {
        let state_str = if enabled { "On" } else { "Off" };
        let script = format!(
            r#"
$ErrorActionPreference='SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0]
function Await($WinRtTask, $ResultType) {{
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(3000) | Out-Null
  return $netTask.Result
}}
[Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioAccessStatus,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioState,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
$null = Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
$radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
$bt = $radios | Where-Object {{ $_.Kind -eq 'Bluetooth' }} | Select-Object -First 1
if ($bt) {{
  $null = Await ($bt.SetStateAsync('{state}')) ([Windows.Devices.Radios.RadioAccessStatus])
  Write-Output 'OK'
}}
"#,
            state = state_str
        );
        let ok = run_powershell_silent(&script)
            .map(|s| s.contains("OK"))
            .unwrap_or(false);
        if ok {
            CACHED_BT_RADIO.store(if enabled { 1 } else { 0 }, std::sync::atomic::Ordering::SeqCst);
            LAST_RADIO_PROBE_MS.store(now_epoch_ms(), std::sync::atomic::Ordering::SeqCst);
        }
        ok
    }

    pub fn restore_all_network_controls_sync() {
        let mut to_restore: Vec<(String, String)> = Vec::new();
        {
            let rules_cell = NET_RULES.get_or_init(|| Mutex::new(std::collections::HashMap::new()));
            if let Ok(mut guard) = rules_cell.lock() {
                for r in guard.values_mut() {
                    if !r.ip.is_empty() && !r.mac.is_empty() {
                        to_restore.push((r.ip.clone(), r.mac.clone()));
                    }
                    r.blocked = false;
                    r.speed_limit_percent = 100;
                    r.restored_bursts_left = 0;
                }
                guard.clear();
            }
        }
        let ctrl_path = network_controls_file();
        let had_saved_file = ctrl_path.exists();
        if had_saved_file {
            let _ = std::fs::remove_file(&ctrl_path);
        }

        // Fast-path: 0ms exit when no network cut/throttle rules were active
        if to_restore.is_empty() && !had_saved_file {
            return;
        }

        // Spawn firewall/QoS cleanup detached so quitting NEVER stalls waiting for PowerShell
        let _ = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                "Get-NetFirewallRule -DisplayName 'AD-Rusty-Cut-*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule; Get-NetQosPolicy -Name 'AD-Rusty-Limit-*' -ErrorAction SilentlyContinue | Remove-NetQosPolicy -Confirm:$false",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();

        if to_restore.is_empty() {
            return;
        }
        let ctx = {
            let cell = NET_CTX.get_or_init(|| Mutex::new(NetContext::default()));
            cell.lock().map(|g| g.clone()).unwrap_or_default()
        };
        if let (Some(npcap), Some(gw_ip), Some(gw_mac)) = (
            load_npcap_fns(),
            parse_ipv4_bytes(&ctx.gateway_ip),
            parse_mac_bytes(&ctx.gateway_mac),
        ) {
            if let Some(dev_name) = resolve_npcap_device_name(&npcap, &ctx.interface_guid) {
                if let Ok(c_dev) = std::ffi::CString::new(dev_name) {
                    let mut errbuf = [0 as std::os::raw::c_char; 256];
                    let handle = unsafe {
                        (npcap.open_live)(c_dev.as_ptr(), 128, 1, 10, errbuf.as_mut_ptr())
                    };
                    if !handle.is_null() {
                        for _ in 0..3 {
                            for (ip_str, mac_str) in &to_restore {
                                if let (Some(t_ip), Some(t_mac)) =
                                    (parse_ipv4_bytes(ip_str), parse_mac_bytes(mac_str))
                                {
                                    send_restore_packets(&npcap, handle, gw_ip, gw_mac, t_ip, t_mac);
                                }
                            }
                            std::thread::sleep(std::time::Duration::from_millis(25));
                        }
                        unsafe { (npcap.close)(handle) };
                    }
                }
            }
        }
    }

    pub fn apply_device_network_control(
        ip: &str,
        mac: &str,
        blocked: bool,
        speed_limit_percent: u8,
    ) -> Value {
        let safe_ip: String = ip
            .chars()
            .filter(|c| c.is_ascii_digit() || *c == '.')
            .collect();
        if safe_ip.is_empty() {
            return json!({ "ok": false, "enforced": "none", "npcapAvailable": is_npcap_present() });
        }
        let mut clean_mac = mac.trim().to_ascii_uppercase().replace('-', ":");
        if clean_mac.is_empty() {
            // Resolve missing MAC from Windows ARP table so Mobile requests with IP-only still cut forcefully
            if let Ok(out) = Command::new("arp")
                .args(["-a", &safe_ip])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
            {
                let stdout = String::from_utf8_lossy(&out.stdout);
                for token in stdout.split_whitespace() {
                    let norm = token.trim().to_ascii_uppercase().replace('-', ":");
                    if parse_mac_bytes(&norm).is_some() {
                        clean_mac = norm;
                        break;
                    }
                }
            }
        }
        let pct = if blocked { 0 } else { speed_limit_percent.min(100) };
        let is_cut = blocked || pct == 0;
        let key = if !clean_mac.is_empty() {
            clean_mac.clone()
        } else {
            safe_ip.clone()
        };

        // Ensure network adapter context (GUID + gateway MAC) is populated for ARP engine
        let needs_ctx = NET_CTX
            .get_or_init(|| Mutex::new(NetContext::default()))
            .lock()
            .map(|g| g.interface_guid.is_empty() || g.gateway_mac.is_empty())
            .unwrap_or(true);
        if needs_ctx {
            let _ = scan_wifi_network();
        }

        // Update active ARP rule table + persist to disk so rules survive restarts
        {
            let rules_cell = NET_RULES.get_or_init(|| Mutex::new(std::collections::HashMap::new()));
            if let Ok(mut guard) = rules_cell.lock() {
                if is_cut || pct < 100 {
                    guard.insert(
                        key.clone(),
                        DeviceNetRule {
                            ip: safe_ip.clone(),
                            mac: clean_mac.clone(),
                            blocked: is_cut,
                            speed_limit_percent: pct,
                            restored_bursts_left: 0,
                        },
                    );
                } else if let Some(existing) = guard.get_mut(&key) {
                    existing.blocked = false;
                    existing.speed_limit_percent = 100;
                    existing.restored_bursts_left = 18;
                }
            }
        }
        persist_network_rules();

        if !is_cut && pct >= 100 {
            let _ = Command::new("arp")
                .args(["-d", &safe_ip])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }

        let npcap_ok = is_npcap_present();
        if npcap_ok {
            ensure_arp_worker_running();
            // Fire an immediate synchronous 4-packet cut/restore burst so target drops or recovers in < 0.5s
            if let (Some(t_ip), Some(t_mac)) =
                (parse_ipv4_bytes(&safe_ip), parse_mac_bytes(&clean_mac))
            {
                let ctx = NET_CTX
                    .get_or_init(|| Mutex::new(NetContext::default()))
                    .lock()
                    .map(|g| g.clone())
                    .unwrap_or_default();
                if let (Some(npcap), Some(local_mac), Some(gw_ip), Some(gw_mac)) = (
                    load_npcap_fns(),
                    parse_mac_bytes(&ctx.local_mac),
                    parse_ipv4_bytes(&ctx.gateway_ip),
                    parse_mac_bytes(&ctx.gateway_mac),
                ) {
                    if let Some(dev_name) = resolve_npcap_device_name(&npcap, &ctx.interface_guid) {
                        if let Ok(c_dev) = std::ffi::CString::new(dev_name) {
                            let mut errbuf = [0 as std::os::raw::c_char; 256];
                            let handle = unsafe {
                                (npcap.open_live)(c_dev.as_ptr(), 128, 1, 10, errbuf.as_mut_ptr())
                            };
                            if !handle.is_null() {
                                let sink_mac: [u8; 6] = [
                                    0x02,
                                    local_mac[1] ^ 0x5A,
                                    local_mac[2],
                                    local_mac[3],
                                    local_mac[4],
                                    local_mac[5] ^ 0xA5,
                                ];
                                for _ in 0..4 {
                                    if is_cut {
                                        send_cut_packets(
                                            &npcap, handle, local_mac, sink_mac, gw_ip, gw_mac,
                                            t_ip, t_mac,
                                        );
                                    } else if pct >= 100 {
                                        send_restore_packets(
                                            &npcap, handle, gw_ip, gw_mac, t_ip, t_mac,
                                        );
                                    }
                                    std::thread::sleep(std::time::Duration::from_millis(20));
                                }
                                unsafe { (npcap.close)(handle) };
                            }
                        }
                    }
                }
            }
        }

        // Defense-in-depth: also apply Windows Firewall block + NetQosPolicy for PC <-> target traffic
        let rule_in = format!("AD-Rusty-Cut-In-{}", safe_ip);
        let rule_out = format!("AD-Rusty-Cut-Out-{}", safe_ip);
        let qos_name = format!("AD-Rusty-Limit-{}", safe_ip);
        let throttle_bps: u64 = if pct > 0 && pct < 100 {
            ((pct as u64) * 1_200_000).max(500_000)
        } else {
            0
        };

        let script = format!(
            r#"
$ErrorActionPreference='SilentlyContinue'
netsh advfirewall firewall delete rule name="{rule_in}" | Out-Null
netsh advfirewall firewall delete rule name="{rule_out}" | Out-Null
Remove-NetQosPolicy -Name "{qos_name}" -Confirm:$false | Out-Null
$enforced = 'synced'
if ({is_cut}) {{
  netsh advfirewall firewall add rule name="{rule_in}" dir=in action=block remoteip="{ip}" enable=yes | Out-Null
  netsh advfirewall firewall add rule name="{rule_out}" dir=out action=block remoteip="{ip}" enable=yes | Out-Null
  if ($LASTEXITCODE -eq 0) {{ $enforced = 'firewall_block' }}
}} elseif ({bps} -gt 0) {{
  try {{
    New-NetQosPolicy -Name "{qos_name}" -IPDstPrefixMatchCondition "{ip}/32" -ThrottleRateActionBitsPerSecond {bps} -ErrorAction Stop | Out-Null
    $enforced = 'qos_limit'
  }} catch {{}}
}}
Write-Output $enforced
"#,
            rule_in = rule_in,
            rule_out = rule_out,
            qos_name = qos_name,
            is_cut = if is_cut { "$true" } else { "$false" },
            ip = safe_ip,
            bps = throttle_bps
        );

        let fw_mode = run_powershell_silent(&script)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "synced".to_string());

        let enforced = if npcap_ok {
            if is_cut {
                "arp_cut"
            } else if pct < 100 {
                "arp_throttle"
            } else {
                "restored"
            }
        } else {
            fw_mode.as_str()
        };

        json!({ "ok": true, "enforced": enforced, "npcapAvailable": npcap_ok })
    }

    static WASAPI_RELAY_CHILD: OnceLock<Mutex<Option<Child>>> = OnceLock::new();

    pub fn stop_wasapi_loopback_relay() {
        let lock = WASAPI_RELAY_CHILD.get_or_init(|| Mutex::new(None));
        if let Ok(mut guard) = lock.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }

    pub fn start_wasapi_loopback_relay<F>(on_chunk: F) -> bool
    where
        F: Fn(u32, u16, String) + Send + 'static,
    {
        stop_wasapi_loopback_relay();

        let cs_script = r#"
$code = @'
using System;
using System.Runtime.InteropServices;
using System.Threading;

public class AdRustyWasapiLoopback {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice ppDevice);
  }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    int OpenPropertyStore(int stgmAccess, out IntPtr ppProperties);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
  }
  [Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioClient {
    int Initialize(int ShareMode, int StreamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr AudioSessionGuid);
    int GetBufferSize(out uint pNumBufferFrames);
    int GetStreamLatency(out long phnsLatency);
    int GetCurrentPadding(out uint pNumPaddingFrames);
    int IsFormatSupported(int ShareMode, IntPtr pFormat, out IntPtr ppClosestMatch);
    int GetMixFormat(out IntPtr ppDeviceFormat);
    int GetDevicePeriod(out long phnsDefaultDevicePeriod, out long phnsMinimumDevicePeriod);
    int Start();
    int Stop();
    int Reset();
    int SetEventHandle(IntPtr eventHandle);
    int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
  }
  [Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioCaptureClient {
    int GetBuffer(out IntPtr ppData, out uint pNumFramesToRead, out uint pdwFlags, out ulong pu64DevicePosition, out ulong pu64QPCPosition);
    int ReleaseBuffer(uint NumFramesRead);
    int GetNextPacketSize(out uint pNumFramesInNextPacket);
  }

  public static void Run() {
    var en = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
    IMMDevice dev;
    int hr = en.GetDefaultAudioEndpoint(0, 0, out dev);
    if (hr != 0 || dev == null) { Console.WriteLine("ERR:NO_DEVICE"); return; }

    Guid iidClient = typeof(IAudioClient).GUID;
    object objClient;
    hr = dev.Activate(ref iidClient, 23, IntPtr.Zero, out objClient);
    if (hr != 0 || objClient == null) { Console.WriteLine("ERR:ACTIVATE"); return; }
    var client = (IAudioClient)objClient;

    IntPtr pMix;
    hr = client.GetMixFormat(out pMix);
    if (hr != 0 || pMix == IntPtr.Zero) { Console.WriteLine("ERR:MIXFMT"); return; }

    ushort fmtTag = (ushort)Marshal.ReadInt16(pMix, 0);
    ushort nCh = (ushort)Marshal.ReadInt16(pMix, 2);
    int sampleRate = Marshal.ReadInt32(pMix, 4);
    ushort blockAlign = (ushort)Marshal.ReadInt16(pMix, 12);
    ushort bits = (ushort)Marshal.ReadInt16(pMix, 14);
    bool isFloat = (fmtTag == 3) || (fmtTag == 0xFFFE && Marshal.ReadInt32(pMix, 24) == 3);

    // 0 = SHARED, 0x00020000 = LOOPBACK, 100ms buffer = 1_000_000 hns
    hr = client.Initialize(0, 0x00020000, 1000000, 0, pMix, IntPtr.Zero);
    Marshal.FreeCoTaskMem(pMix);
    if (hr != 0) { Console.WriteLine("ERR:INIT:" + hr); return; }

    Guid iidCap = typeof(IAudioCaptureClient).GUID;
    object objCap;
    hr = client.GetService(ref iidCap, out objCap);
    if (hr != 0 || objCap == null) { Console.WriteLine("ERR:CAPSVC"); return; }
    var cap = (IAudioCaptureClient)objCap;

    hr = client.Start();
    if (hr != 0) { Console.WriteLine("ERR:START"); return; }
    Console.WriteLine("READY:" + sampleRate + ":2");
    Console.Out.Flush();

    int chunkFrames = Math.Max(240, sampleRate / 50); // 20ms frame
    byte[] outBuf = new byte[chunkFrames * 4]; // Stereo 16-bit LE
    int outPos = 0;
    byte[] rawTmp = new byte[65536];

    while (true) {
      uint pktFrames = 0;
      hr = cap.GetNextPacketSize(out pktFrames);
      if (hr != 0) break;
      if (pktFrames == 0) {
        Thread.Sleep(6);
        continue;
      }
      while (pktFrames > 0) {
        IntPtr pData;
        uint framesRead;
        uint flags;
        ulong devPos, qpcPos;
        hr = cap.GetBuffer(out pData, out framesRead, out flags, out devPos, out qpcPos);
        if (hr != 0) break;

        int bytesNeeded = (int)framesRead * blockAlign;
        bool silent = (flags & 0x2) != 0;
        if (!silent && bytesNeeded > 0) {
          if (rawTmp.Length < bytesNeeded) rawTmp = new byte[bytesNeeded];
          Marshal.Copy(pData, rawTmp, 0, bytesNeeded);
          for (int f = 0; f < (int)framesRead; f++) {
            short l16 = 0, r16 = 0;
            int off = f * blockAlign;
            if (isFloat && bits == 32) {
              float lf = BitConverter.ToSingle(rawTmp, off);
              float rf = (nCh >= 2) ? BitConverter.ToSingle(rawTmp, off + 4) : lf;
              if (lf > 1f) lf = 1f; else if (lf < -1f) lf = -1f;
              if (rf > 1f) rf = 1f; else if (rf < -1f) rf = -1f;
              l16 = (short)(lf * 32767f);
              r16 = (short)(rf * 32767f);
            } else if (bits == 16) {
              l16 = BitConverter.ToInt16(rawTmp, off);
              r16 = (nCh >= 2) ? BitConverter.ToInt16(rawTmp, off + 2) : l16;
            }
            outBuf[outPos++] = (byte)(l16 & 0xFF);
            outBuf[outPos++] = (byte)((l16 >> 8) & 0xFF);
            outBuf[outPos++] = (byte)(r16 & 0xFF);
            outBuf[outPos++] = (byte)((r16 >> 8) & 0xFF);
            if (outPos >= outBuf.Length) {
              Console.WriteLine("PCM:" + sampleRate + ":2:" + Convert.ToBase64String(outBuf, 0, outPos));
              outPos = 0;
            }
          }
        }
        cap.ReleaseBuffer(framesRead);
        hr = cap.GetNextPacketSize(out pktFrames);
        if (hr != 0) break;
      }
      Console.Out.Flush();
    }
  }
}
'@
Add-Type -TypeDefinition $code -Language CSharp
[AdRustyWasapiLoopback]::Run()
"#;

        let mut cmd = Command::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            "-",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW);

        let Ok(mut child) = cmd.spawn() else {
            return false;
        };

        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(cs_script.as_bytes());
            let _ = stdin.flush();
        }

        let Some(stdout) = child.stdout.take() else {
            let _ = child.kill();
            return false;
        };

        let lock = WASAPI_RELAY_CHILD.get_or_init(|| Mutex::new(None));
        if let Ok(mut guard) = lock.lock() {
            *guard = Some(child);
        }

        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().flatten() {
                if let Some(rest) = line.strip_prefix("PCM:") {
                    let mut parts = rest.splitn(3, ':');
                    let sr = parts.next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(48000);
                    let ch = parts.next().and_then(|s| s.parse::<u16>().ok()).unwrap_or(2);
                    if let Some(b64) = parts.next() {
                        if !b64.is_empty() {
                            on_chunk(sr, ch, b64.to_string());
                        }
                    }
                }
            }
        });

        true
    }

    pub fn save_download_file(file_name: &str, base64_data: &str) -> Result<String, String> {
        use base64::Engine as _;
        let raw = base64_data.trim();
        let clean_b64 = match raw.find(',') {
            Some(idx) if raw[..idx].contains("base64") => &raw[idx + 1..],
            _ => raw,
        };
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(clean_b64)
            .map_err(|e| format!("Invalid base64 payload: {e}"))?;

        let sanitized: String = file_name
            .chars()
            .map(|c| match c {
                '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
                _ => c,
            })
            .collect();
        let final_name = if sanitized.trim().is_empty() {
            "download.bin".to_string()
        } else {
            sanitized
        };

        let downloads_dir = std::env::var_os("USERPROFILE")
            .map(PathBuf::from)
            .map(|p| p.join("Downloads"))
            .unwrap_or_else(app_local_data_dir);
        let target_dir = downloads_dir.join("AD-Rusty");
        std::fs::create_dir_all(&target_dir)
            .map_err(|e| format!("Could not create AD-Rusty folder: {e}"))?;

        let mut candidate = target_dir.join(&final_name);
        if candidate.exists() {
            let path_obj = std::path::Path::new(&final_name);
            let stem = path_obj
                .file_stem()
                .and_then(|s| s.to_str())
                .filter(|s| !s.is_empty())
                .unwrap_or("file");
            let ext = path_obj
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| format!(".{e}"))
                .unwrap_or_default();
            for n in 1..=999 {
                let try_path = target_dir.join(format!("{stem} ({n}){ext}"));
                if !try_path.exists() {
                    candidate = try_path;
                    break;
                }
            }
        }

        let mut f = File::create(&candidate).map_err(|e| format!("Failed to write file: {e}"))?;
        f.write_all(&bytes)
            .map_err(|e| format!("Failed to flush file: {e}"))?;
        Ok(candidate.to_string_lossy().to_string())
    }
}

#[cfg(not(target_os = "windows"))]
mod win {
    use super::*;
    use std::path::PathBuf;

    pub fn move_mouse_relative(_dx: i32, _dy: i32) {}
    pub fn move_mouse_absolute(_x_ratio: f64, _y_ratio: f64) {}
    pub fn mouse_click(_button: &str) {}
    pub fn mouse_scroll(_delta_y: i32) {}
    pub fn send_media_key(_action: &str) {}
    pub fn send_hotkey(_shortcut: &str) {}
    pub fn lock_workstation() {}
    pub fn send_unicode_text(_text: &str) {}
    pub fn begin_unicode_paste_burst() -> Option<String> {
        None
    }
    pub fn paste_unicode_in_burst(_text: &str) -> bool {
        false
    }
    pub fn end_unicode_paste_burst(_prev_clip: Option<String>) {}
    pub fn send_keyboard_key(
        _key_name: &str,
        _ctrl: bool,
        _alt: bool,
        _shift: bool,
        _meta: bool,
        _repeat: usize,
    ) {
    }
    pub fn get_pc_unlock_status() -> Value {
        json!({ "supported": false, "helperInstalled": false, "passwordConfigured": false })
    }
    pub fn save_pc_unlock_password(_password: &str) -> bool {
        false
    }
    pub fn clear_pc_unlock_password() -> bool {
        false
    }
    pub fn setup_pc_unlock_helper() -> Value {
        json!({ "ok": false, "helperInstalled": false, "message": "Windows PC Unlock runs on Windows" })
    }
    pub fn trigger_pc_unlock(_one_time_password: Option<&str>) -> Value {
        json!({ "ok": false, "helperInstalled": false, "message": "Windows PC Unlock runs on Windows" })
    }
    pub fn read_clipboard_text() -> Option<String> {
        None
    }
    pub fn write_clipboard_text(_text: &str) -> bool {
        false
    }
    pub fn is_clipboard_watch_suppressed() -> bool {
        false
    }
    pub fn scan_installed_apps() -> Vec<Value> {
        Vec::new()
    }
    pub fn launch_app(_executable: &str, _app_id: Option<&str>) {}
    pub fn list_running_processes() -> Vec<Value> {
        Vec::new()
    }
    pub fn get_system_metrics() -> Value {
        json!({ "cpuPercent": 0, "gpuPercent": 0, "ramPercent": 0, "netKbps": 0, "sshConnections": 0 })
    }
    pub fn kill_process(_pid: u64) {}
    pub fn uninstall_installed_app(_name: &str, _executable: &str, _remove_leftovers: bool) -> Value {
        json!({ "ok": false, "detail": "App uninstall is only available on Windows desktop" })
    }
    pub fn launch_scrcpy() -> bool {
        false
    }
    pub fn web_ota_dir() -> PathBuf {
        std::env::temp_dir().join("ad-rusty-web-ota")
    }
    pub fn load_saved_network_controls() -> Value {
        json!({})
    }
    pub fn scan_wifi_network() -> Value {
        json!({ "ssid": "", "interfaceName": "", "localIp": "", "gatewayIp": "", "npcapAvailable": false, "devices": [] })
    }
    pub fn open_external_url(_url: &str) -> bool {
        false
    }
    pub fn get_bluetooth_enabled() -> Option<bool> {
        None
    }
    pub fn set_bluetooth_enabled(_enabled: bool) -> bool {
        false
    }
    pub fn set_wifi_enabled(_enabled: bool) -> bool {
        false
    }
    pub fn apply_device_network_control(
        _ip: &str,
        _mac: &str,
        _blocked: bool,
        _speed_limit_percent: u8,
    ) -> Value {
        json!({ "ok": true, "enforced": "synced", "npcapAvailable": false })
    }
    pub fn restore_all_network_controls_sync() {}
    pub fn try_acquire_single_instance() -> bool {
        true
    }
    pub fn get_audio_and_brightness_snapshot() -> Option<Value> {
        None
    }
    pub fn set_master_volume(_volume: Option<u64>, _muted: Option<bool>) {}
    pub fn set_mic_mute(_muted: Option<bool>) {}
    pub fn set_app_channel_volume(_channel_id: &str, _volume: Option<u64>, _muted: Option<bool>) {}
    pub fn set_default_audio_device(_device_id: &str) {}
    pub fn set_brightness(_pct: u64) {}
    pub fn focus_app_window(_target: &str) {}
    pub fn https_get_string(_url: &str) -> Result<String, String> {
        Err("Native Windows updater is only available on Windows".to_string())
    }
    #[allow(dead_code)]
    pub fn http_fetch_single_hop(_url: &str, _max_bytes: usize) -> Result<super::HttpFetchHop, String> {
        Err("Native Windows stream proxy is only available on Windows".to_string())
    }
    pub fn http_open_stream_hop(
        _url: &str,
        _custom_ua: Option<&str>,
        _custom_referer: Option<&str>,
    ) -> Result<super::HttpStreamHead, String> {
        Err("Native Windows stream proxy is only available on Windows".to_string())
    }
    pub fn has_local_transcoder() -> bool {
        false
    }
    pub fn spawn_h264_transcode_stream(
        _url: &str,
        _custom_ua: Option<&str>,
        _custom_referer: Option<&str>,
    ) -> Result<(tokio::sync::mpsc::Receiver<Vec<u8>>, super::StreamAbortHandle), String> {
        Err("Local H.264 stream relay is only available on Windows".to_string())
    }
    pub fn download_and_apply_web_ota(
        _url: String,
        _target_version: String,
        status_arc: Arc<RwLock<UpdateInstallStatus>>,
    ) {
        if let Ok(mut guard) = status_arc.write() {
            guard.status = "error".to_string();
            guard.error = Some("Live desktop OTA runs on Windows".to_string());
        }
    }
    pub fn is_npcap_present() -> bool {
        false
    }
    pub fn install_npcap_engine(status_arc: Arc<RwLock<EngineInstallStatus>>) {
        if let Ok(mut g) = status_arc.write() {
            g.status = "error".to_string();
            g.message = "Wi-Fi Cut Engine setup runs on Windows PC".to_string();
            g.npcap_available = false;
        }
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
    pub fn get_startup_tray_enabled() -> bool {
        false
    }
    pub fn set_startup_tray_enabled(_enabled: bool) -> bool {
        false
    }
    pub fn start_wasapi_loopback_relay<F>(_on_chunk: F) -> bool
    where
        F: Fn(u32, u16, String) + Send + 'static,
    {
        false
    }
    pub fn stop_wasapi_loopback_relay() {}
    pub fn run_post_update_self_heal(_current_version: &str) {}
    pub fn save_download_file(_file_name: &str, _base64_data: &str) -> Result<String, String> {
        Err("Local PC download folder is only available on Windows".to_string())
    }
    pub fn uninstall_desktop_app(_remove_data: bool) -> Value {
        json!({ "ok": false, "error": "Desktop uninstall is only available on Windows" })
    }
    pub fn play_pc_ring_chime() {}
    pub fn stop_pc_ring_chime() {}
    pub fn trim_process_working_set() {}
    pub fn get_system_metrics_light() -> Value {
        get_system_metrics()
    }
    pub fn get_pc_device_telemetry() -> Value {
        json!({
            "role": "pc",
            "deviceName": "Desktop",
            "platform": "other",
            "batteryPercent": Value::Null,
            "charging": false,
            "storageUsedGb": Value::Null,
            "storageTotalGb": Value::Null,
            "networkType": "Wi-Fi",
            "networkLabel": "Local Network",
            "signalQuality": "Excellent",
            "torchOn": false,
            "torchAvailable": false,
            "dndOn": false,
            "ringerMode": "normal",
            "ringing": false,
            "volumes": { "media": 65, "ring": 65, "notification": 65, "alarm": 65, "master": 65, "muted": false },
            "updatedAt": 0
        })
    }
}

pub use win::{
    apply_device_network_control, clear_pc_unlock_password, download_and_apply_web_ota,
    download_and_install_update, focus_app_window, get_audio_and_brightness_snapshot,
    get_bluetooth_enabled, get_pc_device_telemetry, get_pc_unlock_status, get_startup_tray_enabled,
    get_system_metrics, get_system_metrics_light, has_local_transcoder, http_open_stream_hop, https_get_string,
    install_npcap_engine, is_clipboard_watch_suppressed, is_npcap_present, kill_process,
    launch_app, launch_scrcpy, list_running_processes, load_saved_network_controls,
    lock_workstation, mouse_click, mouse_scroll, move_mouse_absolute, move_mouse_relative,
    open_external_url, play_pc_ring_chime, read_clipboard_text, restore_all_network_controls_sync,
    run_post_update_self_heal, save_download_file, save_pc_unlock_password, scan_installed_apps,
    scan_wifi_network, send_hotkey, send_keyboard_key, send_media_key, send_unicode_text,
    set_app_channel_volume, set_bluetooth_enabled, set_brightness, set_default_audio_device,
    set_master_volume, set_mic_mute, set_startup_tray_enabled, set_wifi_enabled,
    setup_pc_unlock_helper,
    spawn_h264_transcode_stream, start_wasapi_loopback_relay, stop_pc_ring_chime,
    stop_wasapi_loopback_relay, trigger_pc_unlock, trim_process_working_set,
    try_acquire_single_instance,
    uninstall_desktop_app, uninstall_installed_app, web_ota_dir, write_clipboard_text,
};

fn execute_keyboard_payload_sync(
    payload: &Value,
    saved_clip_slot: &mut Option<Option<String>>,
) {
    let dir = payload.get("direction").and_then(|v| v.as_str()).unwrap_or("to-pc");
    if dir != "to-pc" {
        return;
    }
    let action = payload.get("action").and_then(|v| v.as_str()).unwrap_or("text");
    let text = payload.get("text").and_then(|v| v.as_str()).unwrap_or("");
    let key = payload.get("key").and_then(|v| v.as_str()).unwrap_or("");
    let direct_unicode = payload
        .get("directUnicode")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let delete_count = payload
        .get("deleteCount")
        .and_then(|v| v.as_u64())
        .unwrap_or(0)
        .min(64) as usize;

    let mods = payload.get("modifiers");
    let ctrl = mods.and_then(|m| m.get("ctrl")).and_then(|v| v.as_bool()).unwrap_or(false);
    let alt = mods.and_then(|m| m.get("alt")).and_then(|v| v.as_bool()).unwrap_or(false);
    let shift = mods.and_then(|m| m.get("shift")).and_then(|v| v.as_bool()).unwrap_or(false);
    let meta = mods.and_then(|m| m.get("meta")).and_then(|v| v.as_bool()).unwrap_or(false);

    match action {
        "backspace" => {
            send_keyboard_key("Backspace", ctrl, alt, shift, meta, delete_count.max(1));
        }
        "text" => {
            if delete_count > 0 {
                send_keyboard_key("Backspace", false, false, false, false, delete_count);
                std::thread::sleep(std::time::Duration::from_millis(14));
            }
            if !text.is_empty() {
                if (ctrl || alt || meta) && text.chars().count() == 1 {
                    send_keyboard_key(text, ctrl, alt, shift, meta, 1);
                } else if direct_unicode && text.chars().any(|c| !c.is_ascii()) {
                    // Arabic, French accents, emojis & RTL scripts: atomic CF_UNICODETEXT burst paste
                    // works reliably across Chrome, WhatsApp, Edge, Word, Search & Notepad regardless of Windows layout.
                    if saved_clip_slot.is_none() {
                        *saved_clip_slot = Some(win::begin_unicode_paste_burst());
                    }
                    if !win::paste_unicode_in_burst(text) {
                        send_unicode_text(text);
                    }
                } else {
                    send_unicode_text(text);
                }
            }
        }
        "combo" => match key.to_ascii_lowercase().as_str() {
            "select_all" => send_keyboard_key("A", true, false, false, false, 1),
            "copy" => send_keyboard_key("C", true, false, false, false, 1),
            "paste" => send_keyboard_key("V", true, false, false, false, 1),
            "cut" => send_keyboard_key("X", true, false, false, false, 1),
            "undo" => send_keyboard_key("Z", true, false, false, false, 1),
            "redo" => send_keyboard_key("Y", true, false, false, false, 1),
            _ if !key.is_empty() => send_keyboard_key(key, ctrl, alt, shift, meta, 1),
            _ => {}
        },
        "key" => {
            if !key.is_empty() {
                send_keyboard_key(key, ctrl, alt, shift, meta, 1);
            }
        }
        _ => {}
    }
}

fn is_plain_text_append(payload: &Value) -> bool {
    let dir = payload.get("direction").and_then(|v| v.as_str()).unwrap_or("to-pc");
    if dir != "to-pc" {
        return false;
    }
    let action = payload.get("action").and_then(|v| v.as_str()).unwrap_or("text");
    if action != "text" {
        return false;
    }
    let del = payload.get("deleteCount").and_then(|v| v.as_u64()).unwrap_or(0);
    if del > 0 {
        return false;
    }
    let mods = payload.get("modifiers");
    let has_mod = mods.and_then(|m| m.get("ctrl")).and_then(|v| v.as_bool()).unwrap_or(false)
        || mods.and_then(|m| m.get("alt")).and_then(|v| v.as_bool()).unwrap_or(false)
        || mods.and_then(|m| m.get("meta")).and_then(|v| v.as_bool()).unwrap_or(false);
    !has_mod
}

static KEYBOARD_FIFO_TX: std::sync::OnceLock<std::sync::mpsc::Sender<Value>> =
    std::sync::OnceLock::new();

pub fn handle_keyboard_payload(payload: &Value) {
    let dir = payload.get("direction").and_then(|v| v.as_str()).unwrap_or("to-pc");
    if dir != "to-pc" {
        return;
    }
    let tx = KEYBOARD_FIFO_TX.get_or_init(|| {
        let (tx, rx) = std::sync::mpsc::channel::<Value>();
        std::thread::spawn(move || {
            let mut saved_clip_slot: Option<Option<String>> = None;
            let mut pending: Option<Value> = None;
            loop {
                let first = match pending.take() {
                    Some(v) => v,
                    None => {
                        if saved_clip_slot.is_some() {
                            match rx.recv_timeout(std::time::Duration::from_millis(160)) {
                                Ok(v) => v,
                                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                                    if let Some(prev_clip) = saved_clip_slot.take() {
                                        win::end_unicode_paste_burst(prev_clip);
                                    }
                                    continue;
                                }
                                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
                            }
                        } else {
                            match rx.recv() {
                                Ok(v) => v,
                                Err(_) => break,
                            }
                        }
                    }
                };

                // Coalesce consecutive plain text appends queued while pasting so fast Arabic typing never lags
                if is_plain_text_append(&first) {
                    let mut combined = first
                        .get("text")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    while combined.chars().count() < 128 {
                        match rx.try_recv() {
                            Ok(next) => {
                                if is_plain_text_append(&next) {
                                    if let Some(t) = next.get("text").and_then(|v| v.as_str()) {
                                        combined.push_str(t);
                                    }
                                } else {
                                    pending = Some(next);
                                    break;
                                }
                            }
                            Err(_) => break,
                        }
                    }
                    let direct_unicode = first
                        .get("directUnicode")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(true);
                    let merged = json!({
                        "direction": "to-pc",
                        "action": "text",
                        "text": combined,
                        "directUnicode": direct_unicode
                    });
                    execute_keyboard_payload_sync(&merged, &mut saved_clip_slot);
                } else {
                    execute_keyboard_payload_sync(&first, &mut saved_clip_slot);
                }
            }
        });
        tx
    });

    let _ = tx.send(payload.clone());
}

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
            let sy = payload
                .get("scrollY")
                .or_else(|| payload.get("dy"))
                .and_then(|v| v.as_f64())
                .unwrap_or(0.0);
            let wheel = (sy * 4.5).round() as i32;
            if wheel != 0 {
                mouse_scroll(wheel);
            }
        }
        "media" => {
            let action = payload.get("mediaAction").and_then(|v| v.as_str()).unwrap_or("");
            send_media_key(action);
        }
        "hotkey" | "macro" => {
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
