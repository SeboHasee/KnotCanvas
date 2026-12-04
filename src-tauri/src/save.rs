//! The only file-system command exposed to the webview.
//!
//! The webview sends bytes and a suggested name; the user picks the destination
//! in a native dialog and the file is written atomically. The webview never
//! supplies or learns a path.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_NAME_CHARS: usize = 200;

#[tauri::command]
pub async fn save_file(
    app: AppHandle,
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<bool, String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("save_file expects raw bytes".into());
    };
    if data.len() > MAX_BYTES {
        return Err("The file is too large to save.".into());
    }
    let name = sanitize_name(&header(&request, "x-suggested-name")?);
    let filter_name = header(&request, "x-filter-name")?;
    let extensions = parse_extensions(&header(&request, "x-extensions")?)?;
    let data = data.clone();

    let mut dialog = app.dialog().file().set_parent(&window).set_file_name(name);
    if !extensions.is_empty() {
        let extensions: Vec<&str> = extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter(filter_name, &extensions);
    }
    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let chosen = chosen.into_path().map_err(|error| error.to_string())?;
    let path = with_default_extension(chosen, extensions.first().map(String::as_str))?;
    write_atomic(&path, &data).map_err(|error| format!("{}: {error}", path.display()))?;
    Ok(true)
}

fn header(request: &Request<'_>, name: &str) -> Result<String, String> {
    let value = request
        .headers()
        .get(name)
        .ok_or_else(|| format!("missing {name} header"))?;
    let value = value
        .to_str()
        .map_err(|_| format!("invalid {name} header"))?;
    percent_decode_str(value)
        .decode_utf8()
        .map(|text| text.into_owned())
        .map_err(|_| format!("invalid {name} header"))
}

/// Reduce a suggested name to a single safe file-name component.
fn sanitize_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_control() || r#"\/:*?"<>|"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .take(MAX_NAME_CHARS)
        .collect();
    let cleaned = cleaned.trim_matches(|c: char| c == '.' || c.is_whitespace());
    if cleaned.is_empty() {
        "pattern".into()
    } else {
        cleaned.into()
    }
}

fn parse_extensions(list: &str) -> Result<Vec<String>, String> {
    list.split(',')
        .filter(|extension| !extension.is_empty())
        .map(|extension| {
            if extension.len() <= 16 && extension.chars().all(|c| c.is_ascii_alphanumeric()) {
                Ok(extension.to_string())
            } else {
                Err("invalid file extension".to_string())
            }
        })
        .collect()
}

/// Add the default extension when the user typed a bare name. Refuses to do so
/// when that would overwrite a file the save dialog never asked about.
fn with_default_extension(path: PathBuf, extension: Option<&str>) -> Result<PathBuf, String> {
    let Some(extension) = extension else {
        return Ok(path);
    };
    if path.extension().is_some() {
        return Ok(path);
    }
    let extended = path.with_extension(extension);
    if extended.exists() {
        return Err(format!(
            "{} already exists. Save again and pick that file to replace it.",
            extended.display()
        ));
    }
    Ok(extended)
}

/// Write through a temporary file in the same folder, then rename over the
/// target, so a crash or full disk never leaves a half-written file behind.
pub fn write_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
    let file_name = path
        .file_name()
        .ok_or_else(|| std::io::Error::other("path has no file name"))?;
    let mut temporary_name = std::ffi::OsString::from(".");
    temporary_name.push(file_name);
    temporary_name.push(format!(".{}.tmp", std::process::id()));
    let temporary = path.with_file_name(temporary_name);
    let result = (|| {
        let mut file = File::create(&temporary)?;
        file.write_all(data)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let directory =
            std::env::temp_dir().join(format!("knotcanvas-save-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&directory);
        fs::create_dir_all(&directory).unwrap();
        directory
    }

    #[test]
    fn sanitize_name_keeps_one_safe_component() {
        assert_eq!(
            sanitize_name("My pattern.knotcanvas"),
            "My pattern.knotcanvas"
        );
        assert_eq!(sanitize_name("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(sanitize_name("a\\b:c\n"), "a_b_c_");
        assert_eq!(sanitize_name(" .. "), "pattern");
        assert_eq!(
            sanitize_name(&"x".repeat(500)).chars().count(),
            MAX_NAME_CHARS
        );
        assert_eq!(sanitize_name("Blüte ✳.svg"), "Blüte ✳.svg");
    }

    #[test]
    fn parse_extensions_accepts_only_short_alphanumerics() {
        assert_eq!(
            parse_extensions("knotcanvas"),
            Ok(vec!["knotcanvas".to_string()])
        );
        assert_eq!(parse_extensions(""), Ok(vec![]));
        assert_eq!(parse_extensions("png,svg").unwrap().len(), 2);
        assert!(parse_extensions("p/ng").is_err());
        assert!(parse_extensions("*").is_err());
        assert!(parse_extensions(&"a".repeat(17)).is_err());
    }

    #[test]
    fn default_extension_is_added_only_when_missing_and_safe() {
        let directory = scratch("extension");
        let bare = directory.join("design");
        assert_eq!(
            with_default_extension(bare.clone(), Some("svg")),
            Ok(directory.join("design.svg"))
        );
        assert_eq!(
            with_default_extension(directory.join("design.png"), Some("svg")),
            Ok(directory.join("design.png"))
        );
        assert_eq!(with_default_extension(bare.clone(), None), Ok(bare.clone()));
        fs::write(directory.join("design.svg"), b"existing").unwrap();
        assert!(with_default_extension(bare, Some("svg")).is_err());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn write_atomic_creates_and_replaces_without_leftovers() {
        let directory = scratch("atomic");
        let target = directory.join("project.knotcanvas");
        write_atomic(&target, b"first").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"first");
        write_atomic(&target, b"second").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"second");
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 1);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn write_atomic_failure_leaves_the_original_untouched() {
        let directory = scratch("atomic-fail");
        let target = directory.join("missing-folder").join("project.knotcanvas");
        assert!(write_atomic(&target, b"data").is_err());
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 0);
        fs::remove_dir_all(directory).unwrap();
    }
}
