fn main() {
    // Declaring the app's commands makes them deny-by-default: a window can call
    // one only when a capability grants the matching `allow-*` permission.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["save_file", "append_log", "open_log_folder"]),
    ))
    .expect("failed to run tauri-build");
}
