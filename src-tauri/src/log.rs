//! Diagnostic log file.
//!
//! The webview sends finished log lines; they are cleaned and appended to
//! `knotcanvas.log` in the log folder. When the file grows past
//! `MAX_LOG_BYTES` it is renamed to `knotcanvas.old.log`, so at most two files
//! exist. The webview never supplies or learns a path.
//!
//! Installed: `%LOCALAPPDATA%\io.github.sebohasee.knotcanvas\logs`.
//! Portable: `KnotCanvasData\logs` beside the executable.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::State;

pub const LOG_FILE: &str = "knotcanvas.log";
pub const OLD_LOG_FILE: &str = "knotcanvas.old.log";
const MAX_LOG_BYTES: u64 = 1024 * 1024;
const MAX_LINES: usize = 500;
const MAX_LINE_CHARS: usize = 4000;

pub struct LogFile {
    directory: PathBuf,
    lock: Mutex<()>,
}

impl LogFile {
    pub fn new(directory: PathBuf) -> Self {
        Self {
            directory,
            lock: Mutex::new(()),
        }
    }

    pub fn directory(&self) -> &Path {
        &self.directory
    }

    /// Append cleaned lines, rotating first when the file is full.
    pub fn append<S: AsRef<str>>(&self, lines: &[S]) -> std::io::Result<()> {
        let _guard = self
            .lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        append_lines(&self.directory, lines)
    }

    /// Append one line written by the native side, with a timestamp.
    pub fn native(&self, level: &str, message: &str) {
        let line = format!("{} {level:<5} native: {message}", timestamp());
        let _ = self.append(&[line]);
    }
}

fn append_lines<S: AsRef<str>>(directory: &Path, lines: &[S]) -> std::io::Result<()> {
    fs::create_dir_all(directory)?;
    let path = directory.join(LOG_FILE);
    if fs::metadata(&path).is_ok_and(|metadata| metadata.len() > MAX_LOG_BYTES) {
        let old = directory.join(OLD_LOG_FILE);
        let _ = fs::remove_file(&old);
        fs::rename(&path, &old)?;
    }
    let mut text = String::new();
    for line in lines.iter().take(MAX_LINES) {
        text.push_str(&clean_line(line.as_ref()));
        text.push_str("\r\n");
    }
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(text.as_bytes())
}

/// One line of printable text: control characters become spaces and long lines are cut.
fn clean_line(line: &str) -> String {
    line.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(MAX_LINE_CHARS)
        .collect()
}

/// UTC time as `YYYY-MM-DDTHH:MM:SSZ`, matching the webview's ISO timestamps.
pub fn timestamp() -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0);
    format_utc(seconds)
}

fn format_utc(seconds: u64) -> String {
    let days = (seconds / 86_400) as i64;
    let rest = seconds % 86_400;
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_index + 2) / 5 + 1;
    let month = if month_index < 10 {
        month_index + 3
    } else {
        month_index - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        rest / 3600,
        rest % 3600 / 60,
        rest % 60
    )
}

#[tauri::command]
pub fn append_log(log: State<'_, Arc<LogFile>>, lines: Vec<String>) -> Result<(), String> {
    log.append(&lines).map_err(|error| error.to_string())
}

/// Show the log folder in the system file manager.
#[tauri::command]
pub fn open_log_folder(log: State<'_, Arc<LogFile>>) -> Result<(), String> {
    let directory = log.directory();
    fs::create_dir_all(directory).map_err(|error| error.to_string())?;
    #[cfg(windows)]
    let program = "explorer";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(all(not(windows), not(target_os = "macos")))]
    let program = "xdg-open";
    std::process::Command::new(program)
        .arg(directory)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let directory =
            std::env::temp_dir().join(format!("knotcanvas-log-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&directory);
        directory
    }

    #[test]
    fn lines_are_appended_one_per_entry() {
        let directory = scratch("append");
        let log = LogFile::new(directory.clone());
        log.append(&["first", "second\nwith a break"]).unwrap();
        log.append(&["third"]).unwrap();
        let text = fs::read_to_string(directory.join(LOG_FILE)).unwrap();
        assert_eq!(text, "first\r\nsecond with a break\r\nthird\r\n");
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn long_lines_and_batches_are_capped() {
        let directory = scratch("cap");
        let log = LogFile::new(directory.clone());
        let lines = vec!["x".repeat(MAX_LINE_CHARS + 50); MAX_LINES + 5];
        log.append(&lines).unwrap();
        let text = fs::read_to_string(directory.join(LOG_FILE)).unwrap();
        assert_eq!(text.lines().count(), MAX_LINES);
        assert!(text.lines().all(|line| line.len() == MAX_LINE_CHARS));
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn a_full_log_is_rotated_to_one_old_file() {
        let directory = scratch("rotate");
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join(LOG_FILE),
            vec![b'a'; MAX_LOG_BYTES as usize + 1],
        )
        .unwrap();
        fs::write(directory.join(OLD_LOG_FILE), b"oldest").unwrap();
        LogFile::new(directory.clone()).append(&["new"]).unwrap();
        assert_eq!(
            fs::read_to_string(directory.join(LOG_FILE)).unwrap(),
            "new\r\n"
        );
        assert_eq!(
            fs::metadata(directory.join(OLD_LOG_FILE)).unwrap().len(),
            MAX_LOG_BYTES + 1
        );
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn timestamps_are_utc_iso_dates() {
        assert_eq!(format_utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_utc(951_782_400), "2000-02-29T00:00:00Z");
        assert_eq!(format_utc(1_798_761_599), "2026-12-31T23:59:59Z");
    }
}
