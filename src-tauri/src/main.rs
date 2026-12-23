#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod lan_server;
mod windows_host;

use tauri::window::Color;
use tauri::{WebviewUrl, WebviewWindowBuilder};

fn main() {
    let (port_tx, port_rx) = std::sync::mpsc::channel::<u16>();

    std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("failed to start async runtime");

        rt.block_on(async move {
            if let Err(err) = lan_server::run_lan_server(port_tx).await {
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
                .center()
                .background_color(Color(8, 8, 12, 255))
                .build()?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running AD Rusty");
}
