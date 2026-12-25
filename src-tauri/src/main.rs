#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod lan_server;
mod windows_host;

use tauri::menu::{Menu, MenuItem};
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
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("AD Rusty — Running in background")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "quit" => {
                        windows_host::stop_wasapi_loopback_relay();
                        windows_host::restore_all_network_controls_sync();
                        app.exit(0);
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
