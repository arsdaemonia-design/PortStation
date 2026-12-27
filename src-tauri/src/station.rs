//! Commands of the Game Station view: finds RetroArch, manages ROM folders and launches
//! games. The interface only sends ids; programs and arguments are resolved here.

use crate::core::emulators::{
    emulators, find_system, identify_emulator, match_system_folders, parse_rom_name, scan_roms, systems,
    EmulatedGame, SystemDefinition,
};
use crate::core::launcher::LaunchRunner;
use crate::core::library::DatabaseManager;
use crate::engine::{self, EngineDirs};
use crate::AppState;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::MutexGuard;
use tauri::State;

const RETROARCH_KEY: &str = "retroarch_path";
const FULLSCREEN_KEY: &str = "fullscreen";
const FLATPAK_ID: &str = "org.libretro.RetroArch";
const ANDROID: bool = cfg!(target_os = "android");
/// Public folder of RetroArch on Android: its cores are private, but not its downloads or BIOS.
const ANDROID_RETROARCH: &str = "/storage/emulated/0/RetroArch";
/// Too demanding for most phones and tablets.
const NOT_ON_ANDROID: [&str; 8] = ["saturn", "wii", "wiiu", "3ds", "ps2", "ps3", "xbox", "xbox360"];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreStatus {
    id: String,
    name: String,
    /// Name of its file, without what each system adds.
    library: String,
    installed: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmulatorSuggestion {
    name: String,
    url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedEmulator {
    name: String,
    path: String,
    systems: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStatus {
    id: String,
    maker: String,
    /// Whether the user wants to see this console.
    visible: bool,
    console: String,
    name: String,
    short_name: String,
    accent: String,
    extensions: Vec<String>,
    port_platforms: Vec<String>,
    bios_note: Option<String>,
    folder: Option<String>,
    folder_available: bool,
    cores: Vec<CoreStatus>,
    /// The core that will be used, or none when no compatible core is installed.
    active_core: Option<String>,
    /// Another emulator chosen by the user for this system.
    custom_emulator: Option<String>,
    custom_emulator_name: Option<String>,
    /// Known standalone emulators, installed or not.
    emulators: Vec<EmulatorSuggestion>,
    ready: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StationStatus {
    /// On Android the games open in the RetroArch app, which PortStation cannot inspect.
    android: bool,
    retroarch_path: Option<String>,
    /// Whether PortStation can install the engine by itself on this computer.
    can_install_engine: bool,
    fullscreen: bool,
    systems: Vec<SystemStatus>,
    games: Vec<EmulatedGame>,
}

fn lock_db<'a>(state: &'a State<AppState>) -> Result<MutexGuard<'a, DatabaseManager>, String> {
    state.db.lock().map_err(|e| e.to_string())
}

fn system_or_error(id: &str) -> Result<&'static SystemDefinition, String> {
    find_system(id).ok_or_else(|| "Sistema desconocido.".to_string())
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

pub(crate) fn is_retroarch_executable(path: &Path) -> bool {
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let valid_name = if cfg!(windows) {
        name.starts_with("retroarch") && name.ends_with(".exe")
    } else {
        name == FLATPAK_ID.to_lowercase()
            || (name.starts_with("retroarch") && !name.ends_with(".cfg") && !name.ends_with(".sh"))
    };
    valid_name && path.is_file()
}

/// The file picker returns the bundle on macOS; the program is inside it.
fn program_path(path: &str) -> PathBuf {
    let path = PathBuf::from(path);
    if !path.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("app")) {
        return path;
    }
    let programs = path.join("Contents/MacOS");
    let named = programs.join(path.file_stem().unwrap_or_default());
    if named.is_file() {
        return named;
    }
    let mut files = std::fs::read_dir(&programs).into_iter().flatten().flatten().map(|entry| entry.path());
    files.find(|file| file.is_file()).unwrap_or(path)
}

fn retroarch_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if cfg!(windows) {
        let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".to_string());
        for folder in ["RetroArch-Win64", "RetroArch"] {
            candidates.push(PathBuf::from(format!("{drive}\\{folder}\\retroarch.exe")));
        }
        for (variable, folder) in [
            ("APPDATA", "RetroArch"),
            ("LOCALAPPDATA", "RetroArch"),
            ("ProgramFiles", "RetroArch"),
            ("ProgramFiles", "RetroArch-Win64"),
            ("ProgramFiles(x86)", "RetroArch"),
            ("ProgramFiles(x86)", "Steam\\steamapps\\common\\RetroArch"),
        ] {
            if let Some(base) = std::env::var_os(variable) {
                candidates.push(PathBuf::from(base).join(folder).join("retroarch.exe"));
            }
        }
    } else if cfg!(target_os = "macos") {
        candidates.push("/Applications/RetroArch.app/Contents/MacOS/RetroArch".into());
        if let Some(home) = home_dir() {
            candidates.push(home.join("Applications/RetroArch.app/Contents/MacOS/RetroArch"));
        }
    } else {
        candidates.extend(["/usr/bin/retroarch", "/usr/local/bin/retroarch"].map(PathBuf::from));
        let exported = Path::new("flatpak/exports/bin").join(FLATPAK_ID);
        candidates.push(Path::new("/var/lib").join(&exported));
        if let Some(home) = home_dir() {
            candidates.push(home.join(".local/share").join(&exported));
            candidates.push(home.join(".steam/steam/steamapps/common/RetroArch/retroarch"));
        }
    }
    candidates
}

fn engine_dirs() -> Result<EngineDirs, String> {
    Ok(EngineDirs::new(&crate::get_portstation_data_dir()?))
}

/// The user's explicit choice wins, then the copy prepared by PortStation, then others.
fn find_retroarch(db: &DatabaseManager) -> Option<PathBuf> {
    let saved = db.station_setting(RETROARCH_KEY).ok().flatten().map(PathBuf::from);
    saved
        .into_iter()
        .chain(engine_dirs().map(|dirs| dirs.retroarch()))
        .chain(retroarch_candidates())
        .find(|path| is_retroarch_executable(path))
}

/// Value of a folder setting in retroarch.cfg. ":" stands for RetroArch's own folder.
fn parse_directory(config: &str, setting: &str, app_dir: &Path, home: Option<&Path>) -> Option<PathBuf> {
    let value = config.lines().find_map(|line| {
        let (key, value) = line.split_once('=')?;
        (key.trim() == setting).then(|| value.trim().trim_matches('"').to_string())
    })?;
    if value.is_empty() || value == "default" {
        return None;
    }
    if let Some(relative) = value.strip_prefix(':') {
        return Some(app_dir.join(relative.trim_start_matches(['/', '\\'])));
    }
    if let Some(relative) = value.strip_prefix("~/") {
        return Some(home?.join(relative));
    }
    Some(PathBuf::from(value))
}

/// Where a RetroArch may keep its settings, followed by the folders with cores.
fn retroarch_folders(retroarch: &Path) -> (Vec<PathBuf>, Vec<PathBuf>) {
    let app_dir = retroarch.parent().unwrap_or(Path::new(""));
    let home = home_dir();
    let mut configs = vec![app_dir.join("retroarch.cfg")];
    let mut directories = Vec::new();
    if let Some(home) = &home {
        if cfg!(target_os = "macos") {
            let support = home.join("Library/Application Support/RetroArch");
            configs.push(support.join("config/retroarch.cfg"));
            directories.push(support.join("cores"));
        } else if cfg!(not(windows)) {
            let is_flatpak = retroarch.file_name().is_some_and(|name| name == FLATPAK_ID);
            let config_dir = if is_flatpak {
                home.join(".var/app").join(FLATPAK_ID).join("config/retroarch")
            } else {
                home.join(".config/retroarch")
            };
            configs.push(config_dir.join("retroarch.cfg"));
            directories.push(config_dir.join("cores"));
            directories.extend(
                ["/usr/lib/libretro", "/usr/lib64/libretro", "/usr/lib/x86_64-linux-gnu/libretro"]
                    .map(PathBuf::from),
            );
        }
    }
    directories.push(app_dir.join("cores"));
    (configs, directories)
}

fn configured_directories(configs: &[PathBuf], setting: &str, retroarch: &Path) -> Vec<PathBuf> {
    let app_dir = retroarch.parent().unwrap_or(Path::new(""));
    let home = home_dir();
    configs
        .iter()
        .filter_map(|config| {
            let text = std::fs::read(config).ok()?;
            parse_directory(&String::from_utf8_lossy(&text), setting, app_dir, home.as_deref())
        })
        .collect()
}

/// Folder where this RetroArch looks for BIOS and support files.
fn system_directory(retroarch: &Path, dirs: &EngineDirs) -> PathBuf {
    if retroarch == dirs.retroarch() {
        return dirs.bios();
    }
    let (configs, _) = retroarch_folders(retroarch);
    if let Some(folder) = configured_directories(&configs, "system_directory", retroarch).into_iter().next() {
        return folder;
    }
    // Without a setting it is next to the configuration of this RetroArch.
    let config = configs.iter().rev().find(|config| config.is_file()).or(configs.last());
    let folder = config.and_then(|config| config.parent()).unwrap_or(Path::new(""));
    let folder = if folder.ends_with("RetroArch/config") { folder.parent().unwrap_or(folder) } else { folder };
    folder.join("system")
}

fn core_directories(retroarch: &Path) -> Vec<PathBuf> {
    let (configs, directories) = retroarch_folders(retroarch);
    let configured = configured_directories(&configs, "libretro_directory", retroarch);
    // Cores installed by PortStation work with any RetroArch and take precedence.
    let managed = engine_dirs().map(|dirs| dirs.cores());
    managed.into_iter().chain(configured).chain(directories).collect()
}

/// Name of the library published by libretro. A few cores have another one on Android.
fn core_library(core_id: &str, android: bool) -> &str {
    match core_id {
        "mupen64plus_next" if android => "mupen64plus_next_gles3",
        other => other,
    }
}

fn core_file_name(core_id: &str) -> String {
    let extension = if cfg!(windows) {
        "dll"
    } else if cfg!(target_os = "macos") {
        "dylib"
    } else {
        "so"
    };
    format!("{core_id}_libretro.{extension}")
}

fn find_core(directories: &[PathBuf], core_id: &str) -> Option<PathBuf> {
    let name = core_file_name(core_id);
    directories.iter().map(|dir| dir.join(&name)).find(|path| path.is_file())
}

/// The core chosen by the user if it is still installed, otherwise the best one available.
fn active_core<T>(
    system: &SystemDefinition,
    preferred: Option<&str>,
    find: impl Fn(&str) -> Option<T>,
) -> Option<(String, T)> {
    let preferred = system.cores.iter().filter(|core| Some(core.id.as_str()) == preferred);
    preferred.chain(&system.cores).find_map(|core| Some((core.id.clone(), find(&core.id)?)))
}

/// On Android only the user knows which cores RetroArch has.
fn confirmed_key(core_id: &str) -> String {
    format!("confirmed:{core_id}")
}

fn core_key(system_id: &str) -> String {
    format!("core:{system_id}")
}

fn visible_key(system_id: &str) -> String {
    format!("visible:{system_id}")
}

fn emulator_key(system_id: &str) -> String {
    format!("emulator:{system_id}")
}

fn retroarch_args(core: &Path, rom: &str, fullscreen: bool) -> Vec<String> {
    let mut args = Vec::new();
    if fullscreen {
        args.push("-f".to_string());
    }
    args.extend(["-L".to_string(), core.to_string_lossy().to_string(), rom.to_string()]);
    args
}

/// Batch files are rejected because Windows would interpret symbols in the ROM name.
fn is_emulator_executable(path: &Path) -> bool {
    let extension = path
        .extension()
        .map(|ext| ext.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    path.is_absolute() && path.is_file() && (!cfg!(windows) || extension == "exe")
}

/// Every emulator accepts the game as an argument; the known ones also get full screen.
fn emulator_args(emulator: &Path, rom: &str, fullscreen: bool) -> Vec<String> {
    let mut args = Vec::new();
    if let Some(known) = identify_emulator(emulator) {
        for arg in &known.args {
            if arg != "{fullscreen}" {
                args.push(arg.clone());
            } else if fullscreen {
                args.extend(known.fullscreen_args.iter().cloned());
            }
        }
    }
    args.push(rom.to_string());
    args
}

fn custom_emulator(db: &DatabaseManager, system_id: &str) -> Result<Option<PathBuf>, String> {
    let saved = db.station_setting(&emulator_key(system_id)).map_err(|e| e.to_string())?;
    Ok(saved.filter(|path| !path.is_empty()).map(PathBuf::from))
}

fn wants_fullscreen(db: &DatabaseManager) -> Result<bool, String> {
    let saved = db.station_setting(FULLSCREEN_KEY).map_err(|e| e.to_string())?;
    Ok(saved.as_deref() != Some("0"))
}

fn read_station(db: &DatabaseManager) -> Result<StationStatus, String> {
    let retroarch = if ANDROID { None } else { find_retroarch(db) };
    let directories = core_directories(retroarch.as_deref().unwrap_or(Path::new("")));
    let folders = db.rom_folders().map_err(|e| e.to_string())?;
    let mut confirmed = std::collections::HashSet::new();
    for core in systems().iter().flat_map(|system| &system.cores).filter(|_| ANDROID) {
        if db.station_setting(&confirmed_key(&core.id)).map_err(|e| e.to_string())?.as_deref() == Some("1") {
            confirmed.insert(core.id.as_str());
        }
    }
    let is_installed = |id: &str| if ANDROID { confirmed.contains(id) } else { find_core(&directories, id).is_some() };
    let mut statuses = Vec::new();
    for system in systems().iter().filter(|system| !ANDROID || !NOT_ON_ANDROID.contains(&system.id.as_str())) {
        let preferred = db.station_setting(&core_key(&system.id)).map_err(|e| e.to_string())?;
        let folder = folders.get(&system.id).cloned();
        let custom = custom_emulator(db, &system.id)?;
        let core = active_core(system, preferred.as_deref(), |id| is_installed(id).then_some(())).map(|(id, _)| id);
        let visible = match db.station_setting(&visible_key(&system.id)).map_err(|e| e.to_string())? {
            Some(value) => value == "1",
            None => system.default_visible || folder.is_some(),
        };
        let ready = match &custom {
            Some(path) => path.is_file(),
            None => (ANDROID || retroarch.is_some()) && core.is_some(),
        };
        statuses.push(SystemStatus {
            id: system.id.clone(),
            maker: system.maker.clone(),
            visible,
            console: system.console.clone(),
            name: system.name.clone(),
            short_name: system.short_name.clone(),
            accent: system.accent.clone(),
            extensions: system.extensions.clone(),
            port_platforms: system.port_platforms.clone(),
            bios_note: system.bios_note.clone(),
            folder_available: folder.as_deref().is_some_and(|path| Path::new(path).is_dir()),
            folder,
            cores: system
                .cores
                .iter()
                .map(|core| CoreStatus {
                    id: core.id.clone(),
                    name: core.name.clone(),
                    library: core_library(&core.id, ANDROID).to_string(),
                    installed: is_installed(&core.id),
                })
                .collect(),
            active_core: core,
            custom_emulator_name: custom
                .as_deref()
                .and_then(identify_emulator)
                .map(|emulator| emulator.name.clone()),
            emulators: emulators()
                .iter()
                .filter(|emulator| !ANDROID && emulator.systems.contains(&system.id))
                .map(|emulator| EmulatorSuggestion { name: emulator.name.clone(), url: emulator.url.clone() })
                .collect(),
            custom_emulator: custom.map(|path| path.to_string_lossy().to_string()),
            ready,
        });
    }
    Ok(StationStatus {
        android: ANDROID,
        retroarch_path: retroarch.map(|path| path.to_string_lossy().to_string()),
        can_install_engine: engine::CAN_INSTALL_ENGINE,
        fullscreen: wants_fullscreen(db)?,
        systems: statuses,
        games: db.emulated_games().map_err(|e| e.to_string())?,
    })
}

#[tauri::command(async)]
pub fn get_station(state: State<AppState>) -> Result<StationStatus, String> {
    read_station(&*lock_db(&state)?)
}

#[tauri::command(async)]
pub fn set_retroarch(state: State<AppState>, path: String) -> Result<StationStatus, String> {
    let path = program_path(&path);
    if !is_retroarch_executable(&path) {
        return Err("Ese archivo no es el ejecutable de RetroArch (retroarch.exe en Windows).".to_string());
    }
    let db = lock_db(&state)?;
    db.set_station_setting(RETROARCH_KEY, &path.to_string_lossy()).map_err(|e| e.to_string())?;
    read_station(&db)
}

/// Scans before taking the database lock, so a slow drive never blocks the interface.
fn scan_into(state: &State<AppState>, system: &SystemDefinition, folder: &Path) -> Result<(), String> {
    let mut games = scan_roms(system, folder)?;
    if system.id == "arcade" && !games.is_empty() {
        match engine::arcade_names(&engine_dirs()?) {
            Ok(names) => name_arcade_games(&mut games, &names),
            Err(e) => eprintln!("Aviso: sin títulos de arcade: {e}"),
        }
    }
    let db = lock_db(state)?;
    db.save_system_games(&system.id, &folder.to_string_lossy(), &games).map_err(|e| e.to_string())?;
    // Adding games to a hidden console means the user wants to see it.
    db.set_station_setting(&visible_key(&system.id), "1").map_err(|e| e.to_string())
}

fn name_arcade_games(games: &mut Vec<EmulatedGame>, names: &std::collections::HashMap<String, String>) {
    games.retain_mut(|game| {
        let stem = Path::new(&game.path).file_stem().unwrap_or_default().to_string_lossy().to_lowercase();
        match names.get(&stem) {
            Some(title) if title.is_empty() => return false, // BIOS, not a game.
            Some(title) => (game.title, game.region) = parse_rom_name(title),
            None => {}
        }
        true
    });
    games.sort_by_key(|game| game.title.to_lowercase());
}

#[tauri::command(async)]
pub fn set_system_visible(
    state: State<AppState>,
    system_id: String,
    visible: bool,
) -> Result<StationStatus, String> {
    system_or_error(&system_id)?;
    let db = lock_db(&state)?;
    db.set_station_setting(&visible_key(&system_id), if visible { "1" } else { "0" })
        .map_err(|e| e.to_string())?;
    read_station(&db)
}

/// Folders where programs usually live, with how deep to look inside each one.
fn program_folders() -> Vec<(PathBuf, usize)> {
    let mut folders = Vec::new();
    let home = home_dir();
    if cfg!(windows) {
        for (variable, depth) in [("ProgramFiles", 2), ("ProgramFiles(x86)", 2), ("LOCALAPPDATA", 2), ("APPDATA", 2)] {
            if let Some(folder) = std::env::var_os(variable) {
                let folder = PathBuf::from(folder);
                folders.push((folder.join("Programs"), 3));
                folders.push((folder, depth));
            }
        }
        for drive in 'C'..='Z' {
            for name in ["Emulators", "Emuladores", "Emulator", "Emulador", "Games", "Juegos"] {
                folders.push((PathBuf::from(format!("{drive}:\\{name}")), 3));
            }
        }
    } else if cfg!(target_os = "macos") {
        folders.push(("/Applications".into(), 2));
    } else {
        for folder in ["/usr/bin", "/usr/local/bin", "/var/lib/flatpak/exports/bin"] {
            folders.push((folder.into(), 1));
        }
    }
    if let Some(home) = home {
        for name in ["Desktop", "Downloads", "Documents", "Emulators", "Emuladores", "Applications", "Games"] {
            folders.push((home.join(name), 3));
        }
        if cfg!(target_os = "linux") {
            folders.push((home.join(".local/share/flatpak/exports/bin"), 1));
        }
    }
    folders
}

fn find_emulators_in(folders: &[(PathBuf, usize)]) -> Vec<DetectedEmulator> {
    let mut found: Vec<DetectedEmulator> = Vec::new();
    for (folder, depth) in folders.iter().filter(|(folder, _)| folder.is_dir()) {
        let mut entries = walkdir::WalkDir::new(folder).max_depth(*depth).into_iter();
        while let Some(entry) = entries.next() {
            let Ok(entry) = entry else { continue };
            let is_bundle = entry.path().extension().is_some_and(|extension| extension == "app");
            if entry.file_type().is_dir() {
                if !is_bundle {
                    continue;
                }
                entries.skip_current_dir();
            }
            let Some(known) = identify_emulator(entry.path()) else { continue };
            let program = program_path(&entry.path().to_string_lossy());
            let name = program.file_stem().unwrap_or_default().to_string_lossy().to_lowercase();
            let is_tool = ["setup", "install", "updater", "uninstall", "-cli", "headless", "tool"]
                .iter()
                .any(|word| name.contains(word));
            let known_already = found.iter().any(|emulator| emulator.name == known.name);
            if is_tool || known_already || !is_program(&program) {
                continue;
            }
            found.push(DetectedEmulator {
                name: known.name.clone(),
                path: program.to_string_lossy().to_string(),
                systems: known.systems.clone(),
            });
        }
    }
    found
}

/// Like `is_emulator_executable`, but found automatically, so it must really be a program.
fn is_program(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if !std::fs::metadata(path).is_ok_and(|meta| meta.permissions().mode() & 0o111 != 0) {
            return false;
        }
    }
    is_emulator_executable(path)
}

/// Looks for known emulators in the usual places. Nothing is run or changed.
#[tauri::command(async)]
pub fn detect_emulators() -> Vec<DetectedEmulator> {
    if cfg!(desktop) { find_emulators_in(&program_folders()) } else { Vec::new() }
}

/// Links every recognized subfolder (nes, snes, psx…) of a ROM collection.
#[tauri::command(async)]
pub fn add_rom_collection(state: State<AppState>, path: String) -> Result<StationStatus, String> {
    let found = match_system_folders(Path::new(&path))?;
    if found.is_empty() {
        return Err("No se reconoció ninguna subcarpeta. Usa nombres como nes, snes, megadrive, gba, n64 o psx, o asigna la carpeta desde cada consola.".to_string());
    }
    for (system, folder) in found {
        scan_into(&state, system, &folder)?;
    }
    read_station(&*lock_db(&state)?)
}

#[tauri::command(async)]
pub fn set_system_folder(
    state: State<AppState>,
    system_id: String,
    path: String,
) -> Result<StationStatus, String> {
    scan_into(&state, system_or_error(&system_id)?, Path::new(&path))?;
    read_station(&*lock_db(&state)?)
}

#[tauri::command(async)]
pub fn rescan_system(state: State<AppState>, system_id: String) -> Result<StationStatus, String> {
    let system = system_or_error(&system_id)?;
    let folder = lock_db(&state)?
        .rom_folders()
        .map_err(|e| e.to_string())?
        .remove(&system_id)
        .ok_or("Esta consola todavía no tiene carpeta.")?;
    scan_into(&state, system, Path::new(&folder))?;
    read_station(&*lock_db(&state)?)
}

#[tauri::command(async)]
pub fn remove_system_folder(state: State<AppState>, system_id: String) -> Result<StationStatus, String> {
    let db = lock_db(&state)?;
    db.remove_system_folder(&system_id).map_err(|e| e.to_string())?;
    read_station(&db)
}

#[tauri::command(async)]
pub fn set_system_core(
    state: State<AppState>,
    system_id: String,
    core_id: String,
) -> Result<StationStatus, String> {
    let system = system_or_error(&system_id)?;
    if !system.cores.iter().any(|core| core.id == core_id) {
        return Err("Ese core no corresponde a esta consola.".to_string());
    }
    let db = lock_db(&state)?;
    db.set_station_setting(&core_key(&system_id), &core_id).map_err(|e| e.to_string())?;
    read_station(&db)
}

/// Tells the interface how a download is going, a few times per second at most.
fn progress_reporter<'a>(app: &'a tauri::AppHandle, system_id: &'a str) -> impl Fn(&str, u64, u64) + 'a {
    use tauri::Emitter;
    let last_emit = std::cell::Cell::new(None::<std::time::Instant>);
    move |stage, done, total| {
        let recent = last_emit
            .get()
            .is_some_and(|at| at.elapsed() < std::time::Duration::from_millis(200));
        if !recent || done == total {
            last_emit.set(Some(std::time::Instant::now()));
            let _ = app.emit(
                "station-progress",
                serde_json::json!({ "systemId": system_id, "stage": stage, "done": done, "total": total }),
            );
        }
    }
}

/// Android: downloads a core, and its support files, into the public folder of RetroArch.
#[tauri::command(async)]
pub fn download_android_core(
    app: tauri::AppHandle,
    state: State<AppState>,
    system_id: String,
    core_id: String,
    abi: String,
) -> Result<StationStatus, String> {
    if !ANDROID {
        return Err("Esto solo hace falta en Android.".to_string());
    }
    let system = system_or_error(&system_id)?;
    let core = system.cores.iter().find(|core| core.id == core_id).ok_or("Ese core no corresponde a esta consola.")?;
    let progress = progress_reporter(&app, &system.id);
    let folder = Path::new(ANDROID_RETROARCH);
    if let Some(name) = &core.support_files {
        engine::install_support_files(name, &folder.join("system"), &progress)?;
    }
    let file_name = format!("{}_libretro_android.so", core_library(&core.id, true));
    engine::download_android_core(&abi, &file_name, &folder.join("downloads"), &progress)?;
    read_station(&*lock_db(&state)?)
}

/// Android: the user says whether RetroArch already has a core.
#[tauri::command(async)]
pub fn confirm_core(
    state: State<AppState>,
    system_id: String,
    core_id: String,
    installed: bool,
) -> Result<StationStatus, String> {
    let system = system_or_error(&system_id)?;
    if !system.cores.iter().any(|core| core.id == core_id) {
        return Err("Ese core no corresponde a esta consola.".to_string());
    }
    let db = lock_db(&state)?;
    db.set_station_setting(&confirmed_key(&core_id), if installed { "1" } else { "0" }).map_err(|e| e.to_string())?;
    db.set_station_setting(&core_key(&system_id), &core_id).map_err(|e| e.to_string())?;
    read_station(&db)
}

/// Installs whatever is missing to play a system: the engine, a core, or both.
#[tauri::command(async)]
pub fn prepare_system(
    app: tauri::AppHandle,
    state: State<AppState>,
    system_id: String,
    core_id: Option<String>,
) -> Result<StationStatus, String> {
    static INSTALLING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = match INSTALLING.try_lock() {
        Ok(guard) => guard,
        Err(std::sync::TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
        Err(std::sync::TryLockError::WouldBlock) => {
            return Err("Ya hay una instalación en curso.".to_string())
        }
    };
    let system = system_or_error(&system_id)?;
    let core = match &core_id {
        Some(id) => system.cores.iter().find(|core| core.id == *id),
        None => system.cores.first(),
    }
    .ok_or("Esta consola usa su propio emulador: elígelo en sus ajustes.")?;
    let dirs = engine_dirs()?;
    let retroarch = find_retroarch(&*lock_db(&state)?);
    let support_key = core.support_files.as_ref().map(|name| format!("support:{name}"));

    let progress = progress_reporter(&app, &system.id);
    if retroarch.is_none() {
        engine::install_engine(&dirs, &progress)?;
    }
    let retroarch = retroarch.unwrap_or_else(|| dirs.retroarch());
    // Before the core: a console counts as ready as soon as its core is there.
    if let (Some(name), Some(key)) = (&core.support_files, &support_key) {
        let folder = system_directory(&retroarch, &dirs);
        let saved = lock_db(&state)?.station_setting(key).map_err(|e| e.to_string())?;
        if saved.as_deref() != Some(&*folder.to_string_lossy()) {
            engine::install_support_files(name, &folder, &progress)?;
            lock_db(&state)?
                .set_station_setting(key, &folder.to_string_lossy())
                .map_err(|e| e.to_string())?;
        }
    }
    let directories = core_directories(&retroarch);
    if find_core(&directories, &core.id).is_none() {
        engine::install_core(&dirs, &core_file_name(&core.id), &progress)?;
    }
    let db = lock_db(&state)?;
    db.set_station_setting(&core_key(&system.id), &core.id).map_err(|e| e.to_string())?;
    db.set_station_setting(&emulator_key(&system.id), "").map_err(|e| e.to_string())?;
    read_station(&db)
}

/// Uses another emulator for a system, or goes back to the integrated engine with `None`.
#[tauri::command(async)]
pub fn set_system_emulator(
    state: State<AppState>,
    system_id: String,
    path: Option<String>,
) -> Result<StationStatus, String> {
    let system = system_or_error(&system_id)?;
    let path = path.unwrap_or_default();
    let path = if path.is_empty() { path } else { program_path(&path).to_string_lossy().to_string() };
    if !path.is_empty() && !is_emulator_executable(Path::new(&path)) {
        return Err("Selecciona el programa del emulador (un .exe en Windows).".to_string());
    }
    if let Some(known) = identify_emulator(Path::new(&path)) {
        if !known.systems.contains(&system.id) {
            return Err(format!("{} no sirve para {}.", known.name, system.name));
        }
    }
    let db = lock_db(&state)?;
    db.set_station_setting(&emulator_key(&system_id), &path).map_err(|e| e.to_string())?;
    read_station(&db)
}

#[tauri::command(async)]
pub fn set_station_fullscreen(state: State<AppState>, enabled: bool) -> Result<StationStatus, String> {
    let db = lock_db(&state)?;
    db.set_station_setting(FULLSCREEN_KEY, if enabled { "1" } else { "0" })
        .map_err(|e| e.to_string())?;
    read_station(&db)
}

/// Opens the emulator of a system without a game, to change its own settings.
#[tauri::command(async)]
pub fn open_emulator(app: tauri::AppHandle, state: State<AppState>, system_id: String) -> Result<u32, String> {
    system_or_error(&system_id)?;
    let emulator = {
        let db = lock_db(&state)?;
        custom_emulator(&db, &system_id)?.or_else(|| find_retroarch(&db))
    }
    .ok_or("Prepara primero esta consola.")?;
    let folder = emulator.parent().unwrap_or(Path::new("."));
    crate::launch_and_watch(&app, &emulator, folder, &[], &LaunchRunner::Native)
}

#[tauri::command(async)]
pub fn open_bios_folder(state: State<AppState>, system_id: Option<String>) -> Result<(), String> {
    // Other emulators keep theirs in their own folder.
    if let Some(id) = system_id {
        if let Some(emulator) = custom_emulator(&*lock_db(&state)?, &id)? {
            return crate::open_directory_in_os(emulator.parent().unwrap_or(Path::new("")));
        }
    }
    let dirs = engine_dirs()?;
    let retroarch = find_retroarch(&*lock_db(&state)?).unwrap_or_else(|| dirs.retroarch());
    let folder = system_directory(&retroarch, &dirs);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    crate::open_directory_in_os(&folder)
}

#[tauri::command(async)]
pub fn launch_emulated_game(
    app: tauri::AppHandle,
    state: State<AppState>,
    game_id: String,
) -> Result<u32, String> {
    if ANDROID {
        // The interface opened it in RetroArch; there is no process to follow.
        lock_db(&state)?.mark_emulated_game_played(&game_id, now_ms()).map_err(|e| e.to_string())?;
        return Ok(0);
    }
    let (game, emulator, args) = {
        let db = lock_db(&state)?;
        let game = db
            .emulated_game(&game_id)
            .map_err(|e| e.to_string())?
            .ok_or("Ese juego ya no está en la biblioteca.")?;
        let system = system_or_error(&game.system_id)?;
        let fullscreen = wants_fullscreen(&db)?;
        if let Some(emulator) = custom_emulator(&db, &system.id)? {
            let args = emulator_args(&emulator, &game.path, fullscreen);
            (game, emulator, args)
        } else {
            let not_ready = || format!("Pulsa «Preparar» en {} para instalar lo que falta.", system.short_name);
            let retroarch = find_retroarch(&db).ok_or_else(not_ready)?;
            let preferred = db.station_setting(&core_key(&system.id)).map_err(|e| e.to_string())?;
            let directories = core_directories(&retroarch);
            let (_, core) = active_core(system, preferred.as_deref(), |id| find_core(&directories, id))
                .ok_or_else(not_ready)?;
            let args = retroarch_args(&core, &game.path, fullscreen);
            (game, retroarch, args)
        }
    };
    if !Path::new(&game.path).is_file() {
        return Err(format!("No se encuentra el archivo del juego: {}", game.path));
    }

    crate::padplus::start_before_game(&app);
    let working_dir = emulator.parent().unwrap_or(Path::new("."));
    let pid = crate::launch_and_watch(
        &app,
        &emulator,
        working_dir,
        &args,
        &LaunchRunner::Native,
    )?;
    let _ = lock_db(&state)?.mark_emulated_game_played(&game.id, now_ms());
    Ok(pid)
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn android_offers_known_systems_and_names_its_cores() {
        assert!(NOT_ON_ANDROID.iter().all(|id| find_system(id).is_some()));
        assert_eq!(core_library("mupen64plus_next", true), "mupen64plus_next_gles3");
        assert_eq!(core_library("mupen64plus_next", false), "mupen64plus_next");
        let folder = tempfile::tempdir().unwrap();
        assert!(engine::download_android_core("../x", "a.so", folder.path(), &|_, _, _| {}).is_err());
    }

    #[test]
    fn only_retroarch_can_be_selected() {
        let dir = tempfile::tempdir().unwrap();
        let file = |name: &str| {
            let path = dir.path().join(name);
            std::fs::write(&path, "x").unwrap();
            path
        };
        let good = file(if cfg!(windows) { "RetroArch.exe" } else { "retroarch" });
        assert!(is_retroarch_executable(&good));
        assert!(!is_retroarch_executable(&file("cmd.exe")));
        assert!(!is_retroarch_executable(&file("retroarch.cfg")));
        assert!(!is_retroarch_executable(&dir.path().join("missing").join("retroarch.exe")));
    }

    #[test]
    fn core_directory_follows_the_retroarch_config() {
        let app = Path::new("/opt/ra");
        let home = Path::new("/home/me");
        let parse = |text: &str| parse_directory(text, "libretro_directory", app, Some(home));
        assert_eq!(parse("a = \"1\"\nlibretro_directory = \":\\cores\"\n"), Some(app.join("cores")));
        assert_eq!(parse("libretro_directory = \"~/ra/cores\""), Some(home.join("ra/cores")));
        assert_eq!(parse("libretro_directory = \"/data/cores\""), Some(PathBuf::from("/data/cores")));
        assert_eq!(parse("libretro_directory = \"default\""), None);
        assert_eq!(parse("libretro_directory_x = \"/data\""), None);
    }

    #[test]
    fn missing_preferred_core_falls_back_to_an_installed_one() {
        let dir = tempfile::tempdir().unwrap();
        let dirs = vec![dir.path().to_path_buf()];
        let system = find_system("snes").unwrap();
        assert!(active_core(system, None, |id| find_core(&dirs, id)).is_none());
        std::fs::write(dir.path().join(core_file_name("bsnes")), "x").unwrap();
        assert_eq!(active_core(system, Some("snes9x"), |id| find_core(&dirs, id)).unwrap().0, "bsnes");
        std::fs::write(dir.path().join(core_file_name("snes9x")), "x").unwrap();
        assert_eq!(active_core(system, None, |id| find_core(&dirs, id)).unwrap().0, "snes9x");
        assert_eq!(active_core(system, Some("bsnes"), |id| find_core(&dirs, id)).unwrap().0, "bsnes");
        // A core of another system is ignored even if it was stored.
        assert_eq!(active_core(system, Some("mgba"), |id| find_core(&dirs, id)).unwrap().0, "snes9x");
    }

    #[test]
    fn rom_path_is_always_a_single_argument() {
        let rom = "E:/Roms/A & B \"x\" (USA).sfc";
        assert_eq!(retroarch_args(Path::new("core.dll"), rom, true), ["-f", "-L", "core.dll", rom]);
        assert_eq!(retroarch_args(Path::new("core.dll"), rom, false), ["-L", "core.dll", rom]);
        let args = |name: &str, fullscreen| emulator_args(Path::new(name), rom, fullscreen);
        assert_eq!(args("duckstation-qt-x64-ReleaseLTCG.exe", true), ["-batch", "-fullscreen", "--", rom]);
        assert_eq!(args("mGBA.exe", true), ["-f", rom]);
        assert_eq!(args("mGBA.exe", false), [rom]);
        assert_eq!(args("otro.exe", true), [rom]);
        assert_eq!(args("Cemu.exe", true), ["-f", "-g", rom]);
        assert_eq!(args("Dolphin.exe", false), ["-b", "-e", rom]);
    }

    #[test]
    fn installed_emulators_are_found_once() {
        let dir = tempfile::tempdir().unwrap();
        let program = |name: &str| {
            let path = dir.path().join(if cfg!(windows) { format!("{name}.exe") } else { name.to_string() });
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, "x").unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
        };
        for name in ["PCSX2/pcsx2-qt", "old/pcsx2-qt", "Cemu/Cemu", "rpcs3-setup", "other/notes"] {
            program(name);
        }
        let mut names: Vec<_> =
            find_emulators_in(&[(dir.path().to_path_buf(), 2)]).into_iter().map(|found| found.name).collect();
        names.sort();
        assert_eq!(names, ["Cemu", "PCSX2"]);
    }

    #[test]
    fn bios_folder_follows_each_retroarch() {
        let dir = tempfile::tempdir().unwrap();
        let dirs = EngineDirs::new(&dir.path().join("data"));
        assert_eq!(system_directory(&dirs.retroarch(), &dirs), dirs.bios());
        let own = dir.path().join("ra/retroarch.exe");
        std::fs::create_dir_all(own.parent().unwrap()).unwrap();
        std::fs::write(own.with_file_name("retroarch.cfg"), "system_directory = \":\\bios\"\n").unwrap();
        assert_eq!(system_directory(&own, &dirs), dir.path().join("ra/bios"));
    }

    #[test]
    fn arcade_files_get_real_titles() {
        let game = |file: &str| EmulatedGame {
            id: file.into(),
            system_id: "arcade".into(),
            title: file.into(),
            region: None,
            path: format!("/roms/{file}.zip"),
            last_played: None,
        };
        let mut games = vec![game("zzz"), game("neogeo"), game("sf2")];
        let names = [("sf2", "Street Fighter II (World)"), ("neogeo", "")].map(|(a, b)| (a.to_string(), b.to_string()));
        name_arcade_games(&mut games, &names.into_iter().collect());
        let titles: Vec<_> = games.iter().map(|game| game.title.as_str()).collect();
        assert_eq!(titles, ["Street Fighter II", "zzz"]);
    }

    #[test]
    fn batch_files_cannot_be_emulators() {
        let dir = tempfile::tempdir().unwrap();
        let file = |name: &str| {
            let path = dir.path().join(name);
            std::fs::write(&path, "x").unwrap();
            path
        };
        assert!(is_emulator_executable(&file("emu.exe")));
        assert_eq!(is_emulator_executable(&file("emu.bat")), !cfg!(windows));
        assert!(!is_emulator_executable(Path::new("emu.exe")));
    }

    #[test]
    fn a_mac_bundle_leads_to_its_program() {
        let dir = tempfile::tempdir().unwrap();
        let programs = dir.path().join("RetroArch.app/Contents/MacOS");
        std::fs::create_dir_all(&programs).unwrap();
        std::fs::write(programs.join("RetroArch"), "x").unwrap();
        let bundle = dir.path().join("RetroArch.app");
        assert_eq!(program_path(&bundle.to_string_lossy()), programs.join("RetroArch"));
        assert_eq!(program_path("C:/a/snes9x.exe"), PathBuf::from("C:/a/snes9x.exe"));
    }
}
