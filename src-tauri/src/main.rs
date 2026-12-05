// Hide the console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod log;
mod save;
mod startup;

use std::sync::Arc;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

fn main() {
    let data_directory = match startup::prepare() {
        Ok(directory) => directory,
        Err(message) => {
            startup::show_fatal(&message);
            std::process::exit(1);
        }
    };

    tauri::Builder::default()
        // Must be the first plugin: a second launch focuses the running window
        // instead of starting a second editor on the same recovery data.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            save::save_file,
            log::append_log,
            log::open_log_folder
        ])
        .setup(move |app| {
            // Portable logs stay beside the portable data; installed logs go to the per-user log folder.
            let log_directory = match &data_directory {
                Some(directory) => directory.join("logs"),
                None => app.path().app_log_dir()?,
            };
            let log_file = Arc::new(log::LogFile::new(log_directory));
            let mode = if data_directory.is_some() {
                "portable"
            } else {
                "installed"
            };
            let webview = tauri::webview_version().unwrap_or_else(|_| "unknown".into());
            log_file.native(
                "INFO",
                &format!(
                    "KnotCanvas {} started ({mode}, WebView2 {webview}, {} {})",
                    app.package_info().version,
                    std::env::consts::OS,
                    std::env::consts::ARCH
                ),
            );
            let panic_log = Arc::clone(&log_file);
            let default_hook = std::panic::take_hook();
            std::panic::set_hook(Box::new(move |info| {
                panic_log.native("ERROR", &format!("panic: {info}"));
                default_hook(info);
            }));
            app.manage(log_file);

            let mut window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("KnotCanvas")
                    .inner_size(1280.0, 800.0)
                    .min_inner_size(900.0, 600.0);
            if let Some(directory) = data_directory {
                window = window.data_directory(directory);
            }
            window.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running KnotCanvas");
}
