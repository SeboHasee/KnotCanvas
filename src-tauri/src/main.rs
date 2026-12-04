// Hide the console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod save;
mod startup;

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
        .invoke_handler(tauri::generate_handler![save::save_file])
        .setup(move |app| {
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
