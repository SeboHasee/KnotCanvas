//! Checks that must pass before a window is created.
//!
//! Portable mode: when a file named `KnotCanvas.portable` sits beside the
//! executable, all webview data (settings, recovery) is kept in a
//! `KnotCanvasData` folder beside the executable. If that folder cannot be
//! written the app stops with an explanation; it never falls back to the
//! user profile.

use std::fs;
use std::path::{Path, PathBuf};

pub const PORTABLE_MARKER: &str = "KnotCanvas.portable";
pub const PORTABLE_DATA_DIR: &str = "KnotCanvasData";

/// Returns the webview data directory to use, or `None` for the per-user default.
pub fn prepare() -> Result<Option<PathBuf>, String> {
    check_webview()?;
    let exe = std::env::current_exe()
        .map_err(|error| format!("KnotCanvas could not find its own location: {error}"))?;
    let directory = exe
        .parent()
        .ok_or("KnotCanvas could not find its own folder.")?;
    portable_data_directory(directory)
}

/// Resolve and verify the portable data folder for an executable in `exe_directory`.
pub fn portable_data_directory(exe_directory: &Path) -> Result<Option<PathBuf>, String> {
    if !exe_directory.join(PORTABLE_MARKER).is_file() {
        return Ok(None);
    }
    let data = exe_directory.join(PORTABLE_DATA_DIR);
    let explain = |error: std::io::Error| {
        format!(
            "KnotCanvas is running in portable mode but cannot write to its data folder:\n\n{}\n\n{error}\n\n\
             Move the KnotCanvas folder to a location you can write to, such as Documents or a USB drive, \
             and start it again. Nothing has been stored elsewhere on this PC.",
            data.display()
        )
    };
    fs::create_dir_all(&data).map_err(explain)?;
    let probe = data.join(format!(".write-test-{}", std::process::id()));
    fs::write(&probe, b"KnotCanvas").map_err(explain)?;
    fs::remove_file(&probe).map_err(explain)?;
    Ok(Some(data))
}

#[cfg(windows)]
fn check_webview() -> Result<(), String> {
    tauri::webview_version().map(|_| ()).map_err(|_| {
        "KnotCanvas needs the Microsoft Edge WebView2 Runtime, which is not installed on this PC.\n\n\
         Install the \"Evergreen\" runtime from\n\
         https://developer.microsoft.com/microsoft-edge/webview2/\n\
         and start KnotCanvas again. The KnotCanvas installer (Setup .exe) installs it automatically."
            .to_string()
    })
}

#[cfg(not(windows))]
fn check_webview() -> Result<(), String> {
    Ok(())
}

/// Tell the user why the app cannot start. No webview exists yet, so this is a plain native dialog.
#[cfg(windows)]
pub fn show_fatal(message: &str) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};
    let wide = |text: &str| {
        text.encode_utf16()
            .chain(std::iter::once(0))
            .collect::<Vec<u16>>()
    };
    let (text, caption) = (wide(message), wide("KnotCanvas"));
    // SAFETY: both pointers refer to NUL-terminated UTF-16 buffers that outlive the call.
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            caption.as_ptr(),
            MB_OK | MB_ICONERROR,
        );
    }
}

#[cfg(not(windows))]
pub fn show_fatal(message: &str) {
    eprintln!("KnotCanvas: {message}");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let directory =
            std::env::temp_dir().join(format!("knotcanvas-startup-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&directory);
        fs::create_dir_all(&directory).unwrap();
        directory
    }

    #[test]
    fn installed_mode_uses_the_default_location() {
        let directory = scratch("installed");
        assert_eq!(portable_data_directory(&directory), Ok(None));
        assert!(!directory.join(PORTABLE_DATA_DIR).exists());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn portable_mode_creates_the_data_folder_beside_the_executable() {
        let directory = scratch("portable");
        fs::write(directory.join(PORTABLE_MARKER), b"").unwrap();
        let data = directory.join(PORTABLE_DATA_DIR);
        assert_eq!(portable_data_directory(&directory), Ok(Some(data.clone())));
        assert!(data.is_dir());
        assert_eq!(
            fs::read_dir(&data).unwrap().count(),
            0,
            "the write probe must be removed"
        );
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn portable_mode_refuses_an_unwritable_data_folder() {
        let directory = scratch("blocked");
        fs::write(directory.join(PORTABLE_MARKER), b"").unwrap();
        // A file where the folder should be makes creation fail on every platform.
        fs::write(directory.join(PORTABLE_DATA_DIR), b"not a folder").unwrap();
        let error = portable_data_directory(&directory).unwrap_err();
        assert!(error.contains("portable mode"), "{error}");
        assert!(
            error.contains("Nothing has been stored elsewhere"),
            "{error}"
        );
        fs::remove_dir_all(directory).unwrap();
    }
}
