//! Optional link with PAD+ (https://github.com/arsdaemonia-design/PADPlus), a separate
//! Windows app that exposes Switch and DirectInput controllers as Xbox 360 pads.
//! PortStation only finds it and starts it; PAD+ keeps its own settings and drivers.

use crate::AppState;
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{Manager, State};

const EXECUTABLE: &str = "PAD+.exe";
const PATH_KEY: &str = "padplus_path";
const AUTO_START_KEY: &str = "padplus_auto_start";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PadPlusStatus {
    supported: bool,
    path: Option<String>,
    running: bool,
    auto_start: bool,
}

fn is_padplus_executable(path: &Path) -> bool {
    path.file_name()
        .is_some_and(|name| name.to_string_lossy().eq_ignore_ascii_case(EXECUTABLE))
        && path.is_file()
}

/// `reg query` prints `    PADPlus    REG_SZ    "C:\...\PAD+.exe" --minimized`.
fn parse_run_entry(output: &str) -> Option<PathBuf> {
    let value = output.lines().find_map(|line| line.split_once("REG_SZ"))?.1.trim();
    let path = match value.strip_prefix('"') {
        Some(quoted) => quoted.split('"').next()?,
        None => value.split(" --").next()?.trim(),
    };
    Some(PathBuf::from(path))
}

/// PAD+ registers itself here when "start with Windows" is enabled.
fn path_from_windows_startup() -> Option<PathBuf> {
    let output = crate::hidden_command("reg.exe")
        .args(["query", r"HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Run", "/v", "PADPlus"])
        .output()
        .ok()?;
    parse_run_entry(&String::from_utf8_lossy(&output.stdout))
}

fn is_running() -> bool {
    crate::hidden_command("tasklist.exe")
        .args(["/FI", &format!("IMAGENAME eq {EXECUTABLE}"), "/FO", "CSV", "/NH"])
        .output()
        .is_ok_and(|output| {
            String::from_utf8_lossy(&output.stdout)
                .to_lowercase()
                .contains(&EXECUTABLE.to_lowercase())
        })
}

fn read_settings(state: &State<AppState>) -> Result<(Option<String>, bool), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let path = db.station_setting(PATH_KEY).map_err(|e| e.to_string())?;
    let auto_start = db.station_setting(AUTO_START_KEY).map_err(|e| e.to_string())?;
    Ok((path, auto_start.as_deref() == Some("1")))
}

fn save_setting(state: &State<AppState>, key: &str, value: &str) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.set_station_setting(key, value).map_err(|e| e.to_string())
}

fn find_padplus(saved: Option<String>) -> Option<PathBuf> {
    saved
        .map(PathBuf::from)
        .filter(|path| is_padplus_executable(path))
        .or_else(|| path_from_windows_startup().filter(|path| is_padplus_executable(path)))
}

fn read_status(state: &State<AppState>) -> Result<PadPlusStatus, String> {
    if !cfg!(windows) {
        return Ok(PadPlusStatus { supported: false, path: None, running: false, auto_start: false });
    }
    let (saved, auto_start) = read_settings(state)?;
    Ok(PadPlusStatus {
        supported: true,
        path: find_padplus(saved).map(|path| path.to_string_lossy().to_string()),
        running: is_running(),
        auto_start,
    })
}

fn start(path: &Path, minimized: bool) -> Result<(), String> {
    let mut command = std::process::Command::new(path);
    if minimized {
        command.arg("--minimized");
    }
    if let Some(folder) = path.parent() {
        command.current_dir(folder);
    }
    command.spawn().map(|_| ()).map_err(|e| format!("No se pudo abrir PAD+: {}", e))
}

/// Starts PAD+ if the user asked for it. A failure here never prevents playing.
pub(crate) fn start_before_game(app: &tauri::AppHandle) {
    if !cfg!(windows) {
        return;
    }
    let state = app.state::<AppState>();
    let Ok((saved, true)) = read_settings(&state) else {
        return;
    };
    let Some(path) = find_padplus(saved) else {
        return;
    };
    if is_running() {
        return;
    }
    match start(&path, true) {
        // Many games only look for controllers once, so the virtual pad has to exist first.
        Ok(()) => std::thread::sleep(std::time::Duration::from_millis(2500)),
        Err(e) => eprintln!("Aviso: {}", e),
    }
}

#[tauri::command(async)]
pub fn get_padplus_status(state: State<AppState>) -> Result<PadPlusStatus, String> {
    read_status(&state)
}

#[tauri::command(async)]
pub fn set_padplus_path(state: State<AppState>, path: String) -> Result<PadPlusStatus, String> {
    if !is_padplus_executable(Path::new(&path)) {
        return Err("Selecciona el archivo PAD+.exe.".to_string());
    }
    save_setting(&state, PATH_KEY, &path)?;
    read_status(&state)
}

#[tauri::command(async)]
pub fn set_padplus_auto_start(state: State<AppState>, enabled: bool) -> Result<PadPlusStatus, String> {
    save_setting(&state, AUTO_START_KEY, if enabled { "1" } else { "0" })?;
    read_status(&state)
}

#[tauri::command(async)]
pub fn open_padplus(state: State<AppState>) -> Result<PadPlusStatus, String> {
    let (saved, _) = read_settings(&state)?;
    let path = find_padplus(saved).ok_or("No se encontró PAD+. Selecciona PAD+.exe.")?;
    if !is_running() {
        start(&path, false)?;
    }
    read_status(&state)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_entry_yields_the_program_path() {
        let output = "\r\nHKEY_CURRENT_USER\\SOFTWARE\\...\\Run\r\n    PADPlus    REG_SZ    \"C:\\Mis apps\\PAD+.exe\" --minimized\r\n\r\n";
        assert_eq!(parse_run_entry(output), Some(PathBuf::from("C:\\Mis apps\\PAD+.exe")));
        assert_eq!(parse_run_entry("ERROR"), None);
    }

    #[test]
    fn only_padplus_can_be_selected() {
        let dir = tempfile::tempdir().unwrap();
        let other = dir.path().join("otro.exe");
        let padplus = dir.path().join("PAD+.exe");
        std::fs::write(&other, "x").unwrap();
        std::fs::write(&padplus, "x").unwrap();
        assert!(!is_padplus_executable(&other));
        assert!(is_padplus_executable(&padplus));
    }
}
