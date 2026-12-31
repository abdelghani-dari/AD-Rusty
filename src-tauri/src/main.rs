#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod audio_bridge;
mod lan_server;
mod network;
mod protocol;
mod stream_engine;
mod windows_host;

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::window::Color;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

static NEEDS_FIRST_MAXIMIZE: AtomicBool = AtomicBool::new(false);

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_skip_taskbar(false);
        let _ = win.unminimize();
        let _ = win.show();
        if NEEDS_FIRST_MAXIMIZE.swap(false, Ordering::Relaxed) {
            let _ = win.maximize();
        }
        let _ = win.set_focus();
    }
}

fn hide_main_to_tray(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
        let _ = win.set_skip_taskbar(true);
    }
    windows_host::trim_process_working_set();
}

/// Removes stale Workbox Service Worker cache BEFORE WebView2 launches so embedded
/// Rust assets (and OTA updates) always load fresh and never get trapped on an old bundle.
fn purge_stale_webview_service_worker_sync() {
    let Ok(local_app) = std::env::var("LOCALAPPDATA") else {
        return;
    };
    let sw_dir = std::path::PathBuf::from(local_app)
        .join("com.adrusty.desktop")
        .join("EBWebView")
        .join("Default")
        .join("Service Worker");
    if sw_dir.exists() {
        let _ = std::fs::remove_dir_all(&sw_dir);
    }
}

fn prune_bloated_webview_cache_async() {
    std::thread::spawn(|| {
        let Ok(local_app) = std::env::var("LOCALAPPDATA") else {
            return;
        };
        let cache_dir = std::path::PathBuf::from(local_app)
            .join("com.adrusty.desktop")
            .join("EBWebView")
            .join("Default")
            .join("Cache");
        if !cache_dir.exists() {
            return;
        }
        let mut total_bytes: u64 = 0;
        let mut stack = vec![cache_dir.clone()];
        let mut files: Vec<std::path::PathBuf> = Vec::new();
        while let Some(dir) = stack.pop() {
            if let Ok(entries) = std::fs::read_dir(&dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if let Ok(meta) = entry.metadata() {
                        if meta.is_dir() {
                            stack.push(path);
                        } else if meta.is_file() {
                            total_bytes = total_bytes.saturating_add(meta.len());
                            files.push(path);
                        }
                    }
                }
            }
        }
        // Only prune if WebView2 HTTP/media cache grew past 35 MB
        if total_bytes > 35 * 1024 * 1024 {
            for f in files {
                let _ = std::fs::remove_file(f);
            }
        }
    });
}

fn open_and_navigate(app: &tauri::AppHandle, tab: &str) {
    show_main_window(app);
    if let Some(win) = app.get_webview_window("main") {
        let js = format!(
            "window.dispatchEvent(new CustomEvent('ad-rusty-tray-nav',{{detail:'{tab}'}}));"
        );
        let _ = win.eval(&js);
    }
}

fn main() {
    if !windows_host::try_acquire_single_instance() {
        // Wake existing tray-resident instance before exiting
        if let Ok(mut stream) = std::net::TcpStream::connect_timeout(
            &std::net::SocketAddr::from(([127, 0, 0, 1], 47321)),
            std::time::Duration::from_millis(600),
        ) {
            use std::io::Write;
            let _ = stream.write_all(
                b"POST /api/window/show HTTP/1.1\r\nHost: 127.0.0.1:47321\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            );
            let _ = stream.flush();
        }
        return;
    }

    windows_host::run_post_update_self_heal(lan_server::APP_VERSION);
    purge_stale_webview_service_worker_sync();
    prune_bloated_webview_cache_async();

    let (port_tx, port_rx) = std::sync::mpsc::channel::<u16>();
    let (win_tx, win_rx) = std::sync::mpsc::channel::<String>();

    std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("failed to start async runtime");

        rt.block_on(async move {
            if let Err(err) = lan_server::run_lan_server(port_tx, win_tx).await {
                eprintln!("AD Rusty LAN server stopped: {err}");
            }
        });
    });

    let port = port_rx
        .recv_timeout(std::time::Duration::from_secs(10))
        .unwrap_or(47321);

    let local_url = format!("http://127.0.0.1:{port}/?native_app=desktop");

    let force_visible = std::env::args().any(|a| a == "--updated");
    let start_in_tray =
        !force_visible && std::env::args().any(|a| a == "--tray" || a == "--background");
    if start_in_tray {
        NEEDS_FIRST_MAXIMIZE.store(true, Ordering::Relaxed);
    }

    tauri::Builder::default()
        .setup(move |app| {
            let parsed = url::Url::parse(&local_url)
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;

            // Normal launch starts maximized; --tray launch starts silently in system tray hidden from taskbar
            let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(parsed))
                .title("AD Rusty")
                .inner_size(1280.0, 820.0)
                .min_inner_size(960.0, 640.0)
                .decorations(false)
                .center()
                .background_color(Color(8, 8, 12, 255))
                .additional_browser_args("--enable-features=PlatformHEVCDecoderSupport --autoplay-policy=no-user-gesture-required --disk-cache-size=20971520 --media-cache-size=10485760 --disable-background-networking --disable-component-update");
            if start_in_tray {
                builder = builder.visible(false).skip_taskbar(true);
            } else {
                builder = builder.maximized(true);
            }
            builder.build()?;

            // Pre-warm the transparent OS-level Dynamic Island window hidden at startup for instant 0ms alerts
            let island_w = 480.0_f64;
            let island_h = 84.0_f64;
            let (ix, iy) = if let Some(Ok(Some(mon))) = app
                .get_webview_window("main")
                .map(|mw| mw.primary_monitor())
            {
                let sf = mon.scale_factor();
                let sw = (mon.size().width as f64) / sf;
                let mx = (mon.position().x as f64) / sf;
                let my = (mon.position().y as f64) / sf;
                (mx + (sw - island_w) * 0.5, my + 8.0)
            } else {
                (420.0, 8.0)
            };
            let warm_island_url = format!(
                "http://127.0.0.1:{port}/?native_app=desktop&popout=island"
            );
            if let Ok(parsed_island) = url::Url::parse(&warm_island_url) {
                let _ = WebviewWindowBuilder::new(
                    app,
                    "desktop-island",
                    WebviewUrl::External(parsed_island),
                )
                .title("AD Rusty Dynamic Island")
                .inner_size(island_w, island_h)
                .position(ix, iy)
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .resizable(false)
                .skip_taskbar(true)
                .always_on_top(true)
                .focused(false)
                .visible(false)
                .background_color(Color(0, 0, 0, 0))
                .build();
            }

            let handle_for_win = app.handle().clone();
            std::thread::spawn(move || {
                while let Ok(action) = win_rx.recv() {
                    if let Some(rest) = action.strip_prefix("mirror:") {
                        if let Some(query) = rest.strip_prefix("open:") {
                            if let Some(existing) = handle_for_win.get_webview_window("phone-mirror")
                            {
                                let _ = existing.unminimize();
                                let _ = existing.show();
                                let _ = existing.set_always_on_top(true);
                                let _ = existing.set_focus();
                            } else {
                                let pop_url = format!(
                                    "http://127.0.0.1:{port}/?native_app=desktop&popout=mirror&{query}"
                                );
                                if let Ok(parsed_pop) = url::Url::parse(&pop_url) {
                                    let _ = WebviewWindowBuilder::new(
                                        &handle_for_win,
                                        "phone-mirror",
                                        WebviewUrl::External(parsed_pop),
                                    )
                                    .title("AD Rusty — Phone Frame")
                                    .inner_size(384.0, 796.0)
                                    .min_inner_size(270.0, 520.0)
                                    .decorations(false)
                                    .resizable(true)
                                    .always_on_top(true)
                                    .center()
                                    .background_color(Color(10, 10, 14, 255))
                                    .build();
                                }
                            }
                            continue;
                        }

                        if let Some(mwin) = handle_for_win.get_webview_window("phone-mirror") {
                            if rest == "close" {
                                let _ = mwin.close();
                            } else if rest == "drag" {
                                let _ = mwin.start_dragging();
                            } else if rest == "minimize" {
                                let _ = mwin.minimize();
                            } else if rest == "maximize" {
                                if mwin.is_maximized().unwrap_or(false) {
                                    let _ = mwin.unmaximize();
                                } else {
                                    let _ = mwin.maximize();
                                }
                            } else if rest == "pin:true" {
                                let _ = mwin.set_always_on_top(true);
                            } else if rest == "pin:false" {
                                let _ = mwin.set_always_on_top(false);
                            } else if let Some(dims) = rest.strip_prefix("size:") {
                                let mut parts = dims.split(':');
                                if let (Some(ws), Some(hs)) = (parts.next(), parts.next()) {
                                    if let (Ok(w), Ok(h)) = (ws.parse::<f64>(), hs.parse::<f64>()) {
                                        let _ = mwin.unmaximize();
                                        let _ = mwin.set_size(tauri::Size::Logical(
                                            tauri::LogicalSize::new(
                                                w.clamp(270.0, 1600.0),
                                                h.clamp(480.0, 1400.0),
                                            ),
                                        ));
                                    }
                                }
                            }
                        }
                        continue;
                    }

                    if let Some(prompt_cmd) = action.strip_prefix("prompt:") {
                        if let Some(raw_open) = prompt_cmd.strip_prefix("open:") {
                            if let Some(mwin) = handle_for_win.get_webview_window("main") {
                                if mwin.is_visible().unwrap_or(false) && mwin.is_focused().unwrap_or(false) {
                                    continue;
                                }
                            }
                            let (is_island, encoded_data) = if let Some(rest) = raw_open.strip_prefix("island:") {
                                (true, rest)
                            } else if let Some(rest) = raw_open.strip_prefix("toast:") {
                                (false, rest)
                            } else {
                                (true, raw_open)
                            };
                            let (w, h) = if is_island { (440.0_f64, 132.0_f64) } else { (368.0_f64, 148.0_f64) };
                            let (px, py) = if let Some(Ok(Some(mon))) = handle_for_win
                                .get_webview_window("main")
                                .map(|mw| mw.primary_monitor())
                            {
                                let sf = mon.scale_factor();
                                let sw = (mon.size().width as f64) / sf;
                                let sh = (mon.size().height as f64) / sf;
                                let mx = (mon.position().x as f64) / sf;
                                let my = (mon.position().y as f64) / sf;
                                if is_island {
                                    (mx + (sw - w) * 0.5, my + 12.0)
                                } else {
                                    (mx + sw - w - 18.0, my + sh - h - 62.0)
                                }
                            } else {
                                (120.0, 120.0)
                            };
                            let prompt_url = format!(
                                "http://127.0.0.1:{port}/?native_app=desktop&popout=prompt&data={encoded_data}"
                            );
                            if let Ok(parsed_prompt) = url::Url::parse(&prompt_url) {
                                if let Some(existing) = handle_for_win.get_webview_window("desktop-prompt") {
                                    let _ = existing.set_size(tauri::Size::Logical(tauri::LogicalSize::new(w, h)));
                                    let _ = existing.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(px, py)));
                                    let _ = existing.set_always_on_top(true);
                                    let _ = existing.navigate(parsed_prompt);
                                    let _ = existing.show();
                                } else {
                                    let mut wb = WebviewWindowBuilder::new(
                                        &handle_for_win,
                                        "desktop-prompt",
                                        WebviewUrl::External(parsed_prompt),
                                    )
                                    .title("AD Rusty")
                                    .inner_size(w, h)
                                    .position(px, py)
                                    .decorations(false)
                                    .resizable(false)
                                    .skip_taskbar(true)
                                    .always_on_top(true);
                                    if is_island {
                                        wb = wb
                                            .transparent(true)
                                            .shadow(false)
                                            .focused(false)
                                            .background_color(Color(0, 0, 0, 0));
                                    } else {
                                        wb = wb.background_color(Color(13, 15, 22, 255));
                                    }
                                    let _ = wb.build();
                                }
                            }
                            continue;
                        }
                        if prompt_cmd == "close" {
                            if let Some(pwin) = handle_for_win.get_webview_window("desktop-prompt") {
                                let _ = pwin.close();
                            }
                            continue;
                        }
                        if let Some(decide_b64) = prompt_cmd.strip_prefix("decide:") {
                            if let Some(pwin) = handle_for_win.get_webview_window("desktop-prompt") {
                                let _ = pwin.close();
                            }
                            let show_main = decide_b64.contains(":show");
                            let clean_payload = decide_b64.trim_end_matches(":show");
                            if show_main {
                                show_main_window(&handle_for_win);
                            }
                            if let Some(mwin) = handle_for_win.get_webview_window("main") {
                                let js = format!(
                                    "window.dispatchEvent(new CustomEvent('ad-rusty-prompt-decision',{{detail:'{}'}}));",
                                    clean_payload
                                );
                                let _ = mwin.eval(&js);
                            }
                            continue;
                        }
                    }

                    if let Some(island_cmd) = action.strip_prefix("island:") {
                        if let Some(raw_open) = island_cmd.strip_prefix("open:") {
                            let encoded_data = raw_open.strip_prefix("bg:").unwrap_or(raw_open);
                            let w = 480.0_f64;
                            let h = 84.0_f64;
                            let (px, py) = if let Some(Ok(Some(mon))) = handle_for_win
                                .get_webview_window("main")
                                .map(|mw| mw.primary_monitor())
                            {
                                let sf = mon.scale_factor();
                                let sw = (mon.size().width as f64) / sf;
                                let mx = (mon.position().x as f64) / sf;
                                let my = (mon.position().y as f64) / sf;
                                (mx + (sw - w) * 0.5, my + 8.0)
                            } else {
                                (420.0, 8.0)
                            };
                            if let Some(existing) = handle_for_win.get_webview_window("desktop-island") {
                                let _ = existing.set_size(tauri::Size::Logical(
                                    tauri::LogicalSize::new(w, h),
                                ));
                                let _ = existing.set_position(tauri::Position::Logical(
                                    tauri::LogicalPosition::new(px, py),
                                ));
                                let _ = existing.set_always_on_top(true);
                                let _ = existing.set_ignore_cursor_events(false);
                                let _ = existing.show();
                                let js = format!(
                                    "window.dispatchEvent(new CustomEvent('ad-rusty-island-event',{{detail:'{}'}}));",
                                    encoded_data
                                );
                                let _ = existing.eval(&js);
                            } else {
                                let island_url = format!(
                                    "http://127.0.0.1:{port}/?native_app=desktop&popout=island&data={encoded_data}"
                                );
                                if let Ok(parsed_island) = url::Url::parse(&island_url) {
                                    let _ = WebviewWindowBuilder::new(
                                        &handle_for_win,
                                        "desktop-island",
                                        WebviewUrl::External(parsed_island),
                                    )
                                    .title("AD Rusty Dynamic Island")
                                    .inner_size(w, h)
                                    .position(px, py)
                                    .decorations(false)
                                    .transparent(true)
                                    .shadow(false)
                                    .resizable(false)
                                    .skip_taskbar(true)
                                    .always_on_top(true)
                                    .focused(false)
                                    .background_color(Color(0, 0, 0, 0))
                                    .build();
                                }
                            }
                            continue;
                        }
                        if island_cmd == "hide" {
                            if let Some(iwin) = handle_for_win.get_webview_window("desktop-island") {
                                let _ = iwin.hide();
                            }
                            continue;
                        }
                        if let Some(decide_b64) = island_cmd.strip_prefix("decide:") {
                            if let Some(iwin) = handle_for_win.get_webview_window("desktop-island") {
                                let _ = iwin.hide();
                            }
                            let show_main = decide_b64.contains(":show");
                            let clean_payload = decide_b64.trim_end_matches(":show");
                            if show_main {
                                show_main_window(&handle_for_win);
                            }
                            if let Some(mwin) = handle_for_win.get_webview_window("main") {
                                let js = format!(
                                    "window.dispatchEvent(new CustomEvent('ad-rusty-prompt-decision',{{detail:'{}'}}));",
                                    clean_payload
                                );
                                let _ = mwin.eval(&js);
                            }
                            continue;
                        }
                    }

                    if let Some(win) = handle_for_win.get_webview_window("main") {
                        match action.as_str() {
                            "minimize" => {
                                let _ = win.minimize();
                            }
                            "maximize" => {
                                if win.is_maximized().unwrap_or(false) {
                                    let _ = win.unmaximize();
                                } else {
                                    let _ = win.maximize();
                                }
                            }
                            "close" => {
                                hide_main_to_tray(&handle_for_win);
                            }
                            "show" => {
                                show_main_window(&handle_for_win);
                            }
                            "drag" => {
                                let _ = win.start_dragging();
                            }
                            _ => {}
                        }
                    }
                }
            });

            let open_item = MenuItem::with_id(app, "open", "Open AD Rusty", true, None::<&str>)?;
            let hide_item = MenuItem::with_id(app, "hide", "Hide to Tray", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let nav_drop = MenuItem::with_id(app, "nav_drop", "Messages", true, None::<&str>)?;
            let nav_keyboard =
                MenuItem::with_id(app, "nav_keyboard", "Keyboard Sync", true, None::<&str>)?;
            let nav_audio = MenuItem::with_id(app, "nav_audio", "Audio Mixer", true, None::<&str>)?;
            let nav_network =
                MenuItem::with_id(app, "nav_network", "Wi-Fi Monitor", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit AD Rusty", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[
                    &open_item,
                    &hide_item,
                    &sep1,
                    &nav_drop,
                    &nav_keyboard,
                    &nav_audio,
                    &nav_network,
                    &sep2,
                    &quit_item,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("AD Rusty — Companion Active")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "hide" => {
                        hide_main_to_tray(app);
                    }
                    "nav_drop" => open_and_navigate(app, "drop"),
                    "nav_keyboard" => open_and_navigate(app, "keyboard"),
                    "nav_audio" => open_and_navigate(app, "audio"),
                    "nav_network" => open_and_navigate(app, "network"),
                    "quit" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.hide();
                        }
                        if let Some(mwin) = app.get_webview_window("phone-mirror") {
                            let _ = mwin.close();
                        }
                        if let Some(pwin) = app.get_webview_window("desktop-prompt") {
                            let _ = pwin.close();
                        }
                        if let Some(iwin) = app.get_webview_window("desktop-island") {
                            let _ = iwin.close();
                        }
                        audio_bridge::stop_receiver();
                        windows_host::stop_wasapi_loopback_relay();
                        windows_host::restore_all_network_controls_sync();
                        std::process::exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    let _ = window.hide();
                    let _ = window.set_skip_taskbar(true);
                    api.prevent_close();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running AD Rusty");
}
