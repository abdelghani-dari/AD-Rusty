#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod lan_server;
mod windows_host;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::window::Color;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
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
        return;
    }

    let (port_tx, port_rx) = std::sync::mpsc::channel::<u16>();
    let (win_tx, win_rx) = std::sync::mpsc::channel::<&'static str>();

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

    tauri::Builder::default()
        .setup(move |app| {
            let parsed = url::Url::parse(&local_url)
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;

            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(parsed))
                .title("AD Rusty")
                .inner_size(1280.0, 820.0)
                .min_inner_size(960.0, 640.0)
                .decorations(false)
                .center()
                .background_color(Color(8, 8, 12, 255))
                .build()?;

            let handle_for_win = app.handle().clone();
            std::thread::spawn(move || {
                while let Ok(action) = win_rx.recv() {
                    if let Some(win) = handle_for_win.get_webview_window("main") {
                        match action {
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
                                let _ = win.hide();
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
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.hide();
                        }
                    }
                    "nav_drop" => open_and_navigate(app, "drop"),
                    "nav_keyboard" => open_and_navigate(app, "keyboard"),
                    "nav_audio" => open_and_navigate(app, "audio"),
                    "nav_network" => open_and_navigate(app, "network"),
                    "quit" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.hide();
                        }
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
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running AD Rusty");
}
