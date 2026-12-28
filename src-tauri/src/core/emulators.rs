//! Systems, ROM discovery and storage behind the Game Station view.
//!
//! The list of systems is embedded in the binary. It says which cores and file types a
//! system uses, but never which program to run: that path only comes from an
//! installation detected on this computer or chosen by the user.

use crate::core::library::DatabaseManager;
use rusqlite::{params, OptionalExtension, Result as SqlResult};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

const EMULATORS_DB: &str = include_str!("../../emulators_db.json");
const MAX_ROM_DEPTH: usize = 6;
const MAX_ROMS_PER_SYSTEM: usize = 30_000;

#[derive(Debug, Clone, Deserialize)]
pub struct CoreDefinition {
    pub id: String,
    pub name: String,
    /// Package of files, published by libretro, that the core needs in the system folder.
    pub support_files: Option<String>,
}

/// A standalone emulator that PortStation recognizes when it is already installed.
#[derive(Debug, Clone, Deserialize)]
pub struct EmulatorDefinition {
    pub name: String,
    /// Beginning of the program's file name, in lowercase.
    pub programs: Vec<String>,
    pub systems: Vec<String>,
    pub url: String,
    /// Written before the game. `{fullscreen}` stands for `fullscreen_args`, if wanted.
    pub args: Vec<String>,
    pub fullscreen_args: Vec<String>,
    /// Its sandbox on macOS only reads the games that the system hands over, so it is
    /// opened like a document and gets no arguments.
    #[serde(default)]
    pub mac_open: bool,
    /// Its BIOS folder on macOS, inside "Application Support".
    #[serde(default)]
    pub mac_bios: Option<String>,
    /// How its Android app opens a game, if there is one.
    #[serde(default)]
    pub android: Option<AndroidLaunch>,
    /// Systems it was never published for, as in `std::env::consts::OS`.
    #[serde(default)]
    pub not_on: Vec<String>,
}

/// How MainActivity.kt hands a game over to another Android app.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AndroidLaunch {
    pub url: String,
    /// "package/activity", in order of preference: some have several editions.
    pub activities: Vec<String>,
    pub action: Option<String>,
    /// Extra that receives the game; without it, the game is the data of the intent.
    pub game: Option<String>,
    #[serde(default)]
    pub flags: HashMap<String, bool>,
    /// Closes the game that was open instead of going back to it.
    #[serde(default)]
    pub restart: bool,
}

impl EmulatorDefinition {
    /// Where to get the edition for this system.
    pub fn download_url(&self) -> &str {
        match &self.android {
            Some(android) if cfg!(target_os = "android") => &android.url,
            _ => &self.url,
        }
    }

    pub fn runs_here(&self) -> bool {
        if cfg!(target_os = "android") {
            return self.android.is_some();
        }
        !self.not_on.iter().any(|os| os == std::env::consts::OS)
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct SystemDefinition {
    pub id: String,
    pub maker: String,
    /// Shown until the user chooses otherwise.
    pub default_visible: bool,
    /// Name of the console in the sidebar filters.
    pub console: String,
    /// Repositories of the libretro-thumbnails organization, in order of preference.
    pub thumbnails: Vec<String>,
    pub name: String,
    pub short_name: String,
    pub accent: String,
    pub folder_aliases: Vec<String>,
    pub extensions: Vec<String>,
    pub port_platforms: Vec<String>,
    /// In order of preference. Empty when only standalone emulators can play it.
    pub cores: Vec<CoreDefinition>,
    pub bios_note: Option<String>,
}

#[derive(Deserialize)]
struct EmulatorsDb {
    systems: Vec<SystemDefinition>,
    emulators: Vec<EmulatorDefinition>,
}

/// On Apple Silicon the default renderer of Mupen64Plus-Next only showed a black screen.
const MAC_N64_CORE: &str = "parallel_n64";

/// Moves a core to the front, so it is the one used unless the user chooses another.
fn prefer_core(systems: &mut [SystemDefinition], system_id: &str, core_id: &str) {
    if let Some(system) = systems.iter_mut().find(|system| system.id == system_id) {
        system.cores.sort_by_key(|core| core.id != core_id);
    }
}

fn database() -> &'static EmulatorsDb {
    static DATABASE: std::sync::OnceLock<EmulatorsDb> = std::sync::OnceLock::new();
    DATABASE.get_or_init(|| {
        let mut database: EmulatorsDb =
            serde_json::from_str(EMULATORS_DB).expect("embedded emulators_db.json is valid");
        if cfg!(target_os = "macos") {
            prefer_core(&mut database.systems, "n64", MAC_N64_CORE);
        }
        database
    })
}

pub fn systems() -> &'static [SystemDefinition] {
    &database().systems
}

pub fn emulators() -> &'static [EmulatorDefinition] {
    &database().emulators
}

/// Recognizes a standalone emulator by the name of its program.
pub fn identify_emulator(program: &Path) -> Option<&'static EmulatorDefinition> {
    let name = program.file_name()?.to_string_lossy().to_lowercase();
    let in_mac_bundle = program
        .ancestors()
        .any(|folder| folder.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("app")));
    // On Linux "dolphin" is also the file manager of KDE (never inside a macOS .app bundle).
    if cfg!(target_os = "linux") && name == "dolphin" && !in_mac_bundle {
        return None;
    }
    emulators()
        .iter()
        .find(|emulator| emulator.programs.iter().any(|program| name.starts_with(program.as_str())))
}

pub fn find_system(id: &str) -> Option<&'static SystemDefinition> {
    systems().iter().find(|system| system.id == id)
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmulatedGame {
    pub id: String,
    pub system_id: String,
    pub title: String,
    pub region: Option<String>,
    pub path: String,
    pub last_played: Option<i64>,
}

fn normalize_folder_name(name: &str) -> String {
    name.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// Matches the direct subfolders of a ROM collection with the systems they belong to.
pub fn match_system_folders(root: &Path) -> Result<Vec<(&'static SystemDefinition, PathBuf)>, String> {
    let entries = std::fs::read_dir(root)
        .map_err(|e| format!("No se pudo leer la carpeta de juegos: {}", e))?;
    let mut folders: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
        .collect();
    folders.sort();
    // The user may have picked the folder of a single system.
    folders.push(root.to_path_buf());

    let mut found: Vec<(&'static SystemDefinition, PathBuf)> = Vec::new();
    for folder in folders {
        let Some(name) = folder.file_name().map(|n| normalize_folder_name(&n.to_string_lossy())) else {
            continue;
        };
        let system = systems()
            .iter()
            .find(|system| system.folder_aliases.iter().any(|alias| *alias == name));
        if let Some(system) = system {
            if !found.iter().any(|(existing, _)| existing.id == system.id) {
                found.push((system, folder));
            }
        }
    }
    Ok(found)
}

/// Turns "Legend of Zelda, The - A Link (USA) [!]" into a title and a region.
pub fn parse_rom_name(stem: &str) -> (String, Option<String>) {
    const REGIONS: &[&str] = &[
        "usa", "europe", "japan", "world", "spain", "france", "germany", "italy", "brazil",
        "korea", "australia", "asia", "china",
    ];
    let mut title = String::new();
    let mut region = None;
    let mut disc = None;
    let mut rest = stem;
    while let Some(start) = rest.find(['(', '[']) {
        let close = if rest[start..].starts_with('(') { ')' } else { ']' };
        let Some(length) = rest[start..].find(close) else {
            break;
        };
        title.push_str(&rest[..start]);
        let tag = rest[start + 1..start + length].trim();
        let lower = tag.to_lowercase();
        if lower.starts_with("disc ") || lower.starts_with("disk ") || lower.starts_with("cd") {
            disc = Some(tag.to_string());
        } else if region.is_none()
            && lower.split(',').any(|part| REGIONS.contains(&part.trim()))
        {
            region = Some(tag.to_string());
        }
        rest = &rest[start + length + 1..];
    }
    title.push_str(rest);

    let mut title = title.replace('_', " ").split_whitespace().collect::<Vec<_>>().join(" ");
    for article in ["The", "A", "An", "El", "La", "Los", "Las"] {
        let suffix = format!(", {article}");
        if let Some(base) = title.strip_suffix(&suffix) {
            title = format!("{article} {base}");
            break;
        }
        let middle = format!("{suffix} - ");
        if let Some((base, subtitle)) = title.split_once(&middle) {
            title = format!("{article} {base} - {subtitle}");
            break;
        }
    }
    if title.is_empty() {
        title = stem.to_string();
    }
    if let Some(disc) = disc {
        title = format!("{title} ({disc})");
    }
    (title, region)
}

fn lower_extension(path: &Path) -> String {
    path.extension()
        .map(|ext| ext.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

/// Some extensions in the list are whole file names, such as "eboot.bin".
fn is_rom(system: &SystemDefinition, path: &Path) -> bool {
    let name = path.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    let extension = lower_extension(path);
    system.extensions.iter().any(|accepted| *accepted == extension || *accepted == name)
}

/// Extracted games share the same file name, so they are named after their folder.
fn rom_label(path: &Path) -> String {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy().to_string();
    let levels = match (stem.to_lowercase().as_str(), lower_extension(path).as_str()) {
        ("eboot", "bin") => 3, // Game/PS3_GAME/USRDIR/EBOOT.BIN
        (_, "rpx") => 2,       // Game/code/game.rpx
        ("default", "xex") => 1,
        _ => return stem,
    };
    path.ancestors()
        .nth(levels)
        .and_then(Path::file_name)
        .map_or(stem, |name| name.to_string_lossy().to_string())
}

/// File names mentioned by a .cue or .m3u, which must not be listed as separate games.
fn referenced_files(index: &Path) -> Vec<PathBuf> {
    const MAX_INDEX_SIZE: u64 = 1024 * 1024;
    if std::fs::metadata(index).map_or(true, |meta| meta.len() > MAX_INDEX_SIZE) {
        return Vec::new();
    }
    let Ok(bytes) = std::fs::read(index) else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&bytes);
    let parent = index.parent().unwrap_or(Path::new(""));
    let is_cue = lower_extension(index) == "cue";
    text.lines()
        .filter_map(|line| {
            let line = line.trim().trim_start_matches('\u{feff}');
            let name = if is_cue {
                if !line.to_ascii_uppercase().starts_with("FILE ") {
                    return None;
                }
                let value = line[5..].trim();
                match value.strip_prefix('"') {
                    Some(quoted) => quoted.split('"').next()?,
                    None => value.rsplit_once(' ').map_or(value, |(name, _)| name),
                }
            } else {
                if line.is_empty() || line.starts_with('#') {
                    return None;
                }
                line
            };
            Some(parent.join(name))
        })
        .collect()
}

fn path_key(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    if cfg!(windows) {
        text.to_lowercase()
    } else {
        text
    }
}

pub fn game_id(system_id: &str, path: &Path) -> String {
    let digest = Sha256::digest(path_key(path).as_bytes());
    format!("{}-{}", system_id, &hex::encode(digest)[..16])
}

pub fn scan_roms(system: &SystemDefinition, folder: &Path) -> Result<Vec<EmulatedGame>, String> {
    if !folder.is_dir() {
        return Err(format!(
            "No se encuentra la carpeta de {}: {}",
            system.short_name,
            folder.display()
        ));
    }
    let files: Vec<PathBuf> = walkdir::WalkDir::new(folder)
        .max_depth(MAX_ROM_DEPTH)
        .into_iter()
        .filter_entry(|entry| {
            entry.depth() == 0 || !entry.file_name().to_string_lossy().starts_with('.')
        })
        .flatten()
        .filter(|entry| entry.file_type().is_file())
        .map(|entry| entry.into_path())
        .filter(|path| is_rom(system, path))
        .take(MAX_ROMS_PER_SYSTEM)
        .collect();

    let hidden: HashSet<String> = files
        .iter()
        .filter(|path| matches!(lower_extension(path).as_str(), "cue" | "m3u"))
        .flat_map(|path| referenced_files(path))
        .map(|path| path_key(&path))
        .collect();

    let mut games: Vec<EmulatedGame> = files
        .into_iter()
        .filter(|path| !hidden.contains(&path_key(path)))
        .map(|path| {
            let (title, region) = parse_rom_name(&rom_label(&path));
            EmulatedGame {
                id: game_id(&system.id, &path),
                system_id: system.id.clone(),
                title,
                region,
                path: path.to_string_lossy().to_string(),
                last_played: None,
            }
        })
        .collect();
    games.sort_by_key(|game| game.title.to_lowercase());
    Ok(games)
}

pub const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS station_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rom_folders (
        system_id TEXT PRIMARY KEY,
        path TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS emulated_games (
        id TEXT PRIMARY KEY,
        system_id TEXT NOT NULL,
        title TEXT NOT NULL,
        region TEXT,
        path TEXT NOT NULL,
        last_played INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_emulated_games_system ON emulated_games(system_id);
";

fn row_to_game(row: &rusqlite::Row) -> SqlResult<EmulatedGame> {
    Ok(EmulatedGame {
        id: row.get(0)?,
        system_id: row.get(1)?,
        title: row.get(2)?,
        region: row.get(3)?,
        path: row.get(4)?,
        last_played: row.get(5)?,
    })
}

impl DatabaseManager {
    pub fn station_setting(&self, key: &str) -> SqlResult<Option<String>> {
        self.conn()
            .query_row("SELECT value FROM station_settings WHERE key = ?1", [key], |row| row.get(0))
            .optional()
    }

    pub fn set_station_setting(&self, key: &str, value: &str) -> SqlResult<()> {
        self.conn().execute(
            "INSERT OR REPLACE INTO station_settings (key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn rom_folders(&self) -> SqlResult<HashMap<String, String>> {
        let mut stmt = self.conn().prepare("SELECT system_id, path FROM rom_folders")?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        rows.collect()
    }

    /// Replaces the folder and games of a system, keeping when each game was last played.
    pub fn save_system_games(
        &self,
        system_id: &str,
        folder: &str,
        games: &[EmulatedGame],
    ) -> SqlResult<()> {
        let tx = self.conn().unchecked_transaction()?;
        let played: HashMap<String, i64> = {
            let mut stmt = tx.prepare(
                "SELECT id, last_played FROM emulated_games WHERE system_id = ?1 AND last_played IS NOT NULL",
            )?;
            let rows = stmt.query_map([system_id], |row| Ok((row.get(0)?, row.get(1)?)))?;
            rows.collect::<SqlResult<_>>()?
        };
        tx.execute(
            "INSERT OR REPLACE INTO rom_folders (system_id, path) VALUES (?1, ?2)",
            params![system_id, folder],
        )?;
        tx.execute("DELETE FROM emulated_games WHERE system_id = ?1", [system_id])?;
        {
            let mut stmt = tx.prepare(
                "INSERT OR REPLACE INTO emulated_games (id, system_id, title, region, path, last_played)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            )?;
            for game in games {
                stmt.execute(params![
                    game.id,
                    system_id,
                    game.title,
                    game.region,
                    game.path,
                    played.get(&game.id)
                ])?;
            }
        }
        tx.commit()
    }

    /// Forgets the folder and its games. Nothing is deleted from the disk.
    pub fn remove_system_folder(&self, system_id: &str) -> SqlResult<()> {
        let tx = self.conn().unchecked_transaction()?;
        tx.execute("DELETE FROM rom_folders WHERE system_id = ?1", [system_id])?;
        tx.execute("DELETE FROM emulated_games WHERE system_id = ?1", [system_id])?;
        tx.commit()
    }

    pub fn emulated_games(&self) -> SqlResult<Vec<EmulatedGame>> {
        let mut stmt = self.conn().prepare(
            "SELECT id, system_id, title, region, path, last_played FROM emulated_games
             ORDER BY title COLLATE NOCASE",
        )?;
        let rows = stmt.query_map([], row_to_game)?;
        rows.collect()
    }

    pub fn emulated_game(&self, id: &str) -> SqlResult<Option<EmulatedGame>> {
        self.conn()
            .query_row(
                "SELECT id, system_id, title, region, path, last_played FROM emulated_games WHERE id = ?1",
                [id],
                row_to_game,
            )
            .optional()
    }

    pub fn mark_emulated_game_played(&self, id: &str, when_ms: i64) -> SqlResult<()> {
        self.conn().execute(
            "UPDATE emulated_games SET last_played = ?1 WHERE id = ?2",
            params![when_ms, id],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_systems_are_consistent() {
        let mut ids = HashSet::new();
        let mut aliases = HashSet::new();
        for system in systems() {
            assert!(ids.insert(&system.id), "duplicated system {}", system.id);
            let standalone = emulators().iter().any(|emulator| emulator.systems.contains(&system.id));
            assert!(!system.cores.is_empty() || standalone, "nothing can play {}", system.id);
            assert!(!system.thumbnails.is_empty());
            for core in &system.cores {
                // Core ids become file names.
                assert!(core.id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_'));
            }
            for alias in &system.folder_aliases {
                assert_eq!(*alias, normalize_folder_name(alias));
                assert!(aliases.insert(alias), "alias {alias} is ambiguous");
            }
            assert!(system.extensions.iter().all(|ext| *ext == ext.to_lowercase()));
        }
        for emulator in emulators() {
            assert!(emulator.not_on.iter().all(|os| ["windows", "macos", "linux"].contains(&os.as_str())));
            assert!(emulator.mac_bios.iter().all(|folder| !folder.starts_with('/') && !folder.contains("..")));
            assert!(emulator.url.starts_with("https://"));
            assert!(emulator.systems.iter().all(|id| ids.contains(id)), "{}", emulator.name);
        }
    }

    #[test]
    fn a_preferred_core_goes_first() {
        let mut systems = systems().to_vec();
        let ids = |systems: &[SystemDefinition]| -> Vec<String> {
            let system = systems.iter().find(|system| system.id == "n64").unwrap();
            system.cores.iter().map(|core| core.id.clone()).collect()
        };
        prefer_core(&mut systems, "n64", "mupen64plus_next");
        assert_eq!(ids(&systems), ["mupen64plus_next", "parallel_n64"]);
        prefer_core(&mut systems, "n64", MAC_N64_CORE);
        assert_eq!(ids(&systems), ["parallel_n64", "mupen64plus_next"]);
    }

    #[test]
    fn standalone_emulators_are_recognized_by_program_name() {
        let name = |program: &str| identify_emulator(Path::new(program)).map(|e| e.name.as_str());
        assert_eq!(name("C:/x/duckstation-qt-x64-ReleaseLTCG.exe"), Some("DuckStation"));
        assert_eq!(name("pcsx2-qt.exe"), Some("PCSX2"));
        assert_eq!(name("Dolphin.exe"), Some("Dolphin"));
        assert_eq!(name("xenia_canary.exe"), Some("Xenia"));
        assert_eq!(name("Gopher64.app"), Some("gopher64"));
        assert_eq!(name("gopher64-windows-x86_64.exe"), Some("gopher64"));
        assert_eq!(name("/Applications/Dolphin.app/Contents/MacOS/Dolphin"), Some("Dolphin"));
        if cfg!(target_os = "linux") {
            assert_eq!(name("/usr/bin/dolphin"), None);
        }
        assert_eq!(name("notepad.exe"), None);
    }

    #[test]
    fn extracted_games_are_named_after_their_folder() {
        let dir = tempfile::tempdir().unwrap();
        let game = dir.path().join("Demon Game (USA)/PS3_GAME/USRDIR");
        std::fs::create_dir_all(&game).unwrap();
        std::fs::write(game.join("EBOOT.BIN"), "x").unwrap();
        std::fs::write(game.join("data.bin"), "x").unwrap();
        let games = scan_roms(find_system("ps3").unwrap(), dir.path()).unwrap();
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].title, "Demon Game");
    }

    #[test]
    fn rom_names_become_readable_titles() {
        let parse = |name| {
            let (title, region) = parse_rom_name(name);
            (title, region.unwrap_or_default())
        };
        assert_eq!(parse("Super Metroid (Japan, USA) (En,Ja)"), ("Super Metroid".into(), "Japan, USA".into()));
        assert_eq!(
            parse("Legend of Zelda, The - A Link to the Past (USA) [!]"),
            ("The Legend of Zelda - A Link to the Past".into(), "USA".into())
        );
        assert_eq!(parse("Final Fantasy VII (Europe) (Disc 2)"), ("Final Fantasy VII (Disc 2)".into(), "Europe".into()));
        assert_eq!(parse("mi_juego"), ("mi juego".into(), "".into()));
        assert_eq!(parse("Pokémon (España"), ("Pokémon (España".into(), "".into()));
        assert_eq!(parse("[BIOS]").0, "[BIOS]");
    }

    #[test]
    fn disc_tracks_are_hidden_behind_their_index() {
        let dir = tempfile::tempdir().unwrap();
        let write = |name: &str, body: &str| std::fs::write(dir.path().join(name), body).unwrap();
        write("Game (Disc 1).cue", "FILE \"Game (Disc 1).bin\" BINARY\n  TRACK 01 MODE2/2352\n");
        write("Game (Disc 1).bin", "x");
        write("Game (Disc 2).cue", "file \"game (disc 2).bin\" BINARY\n");
        write("Game (Disc 2).bin", "x");
        write("Game.m3u", "#EXTM3U\nGame (Disc 1).cue\nGame (Disc 2).cue\n");
        write("Homebrew.bin", "x");
        write("notes.txt", "x");
        write(".hidden.cue", "x");

        let games = scan_roms(find_system("psx").unwrap(), dir.path()).unwrap();
        let titles: Vec<_> = games.iter().map(|game| game.title.as_str()).collect();
        if cfg!(windows) {
            assert_eq!(titles, ["Game", "Homebrew"]);
        } else {
            // The second .cue names its track with the wrong case.
            assert_eq!(titles, ["Game", "Game (Disc 2)", "Homebrew"]);
        }
    }

    #[test]
    fn collection_subfolders_are_matched_by_name() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["SNES", "Mega-Drive", "Nintendo 64", "Fotos"] {
            std::fs::create_dir(dir.path().join(name)).unwrap();
        }
        let mut ids: Vec<_> = match_system_folders(dir.path()).unwrap().iter().map(|(s, _)| s.id.as_str()).collect();
        ids.sort();
        assert_eq!(ids, ["megadrive", "n64", "snes"]);

        let single = match_system_folders(&dir.path().join("SNES")).unwrap();
        assert_eq!(single.len(), 1);
        assert_eq!(single[0].0.id, "snes");
    }

    #[test]
    fn rescanning_keeps_last_played_and_drops_missing_games() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("A.sfc"), "x").unwrap();
        std::fs::write(dir.path().join("B.sfc"), "x").unwrap();
        let system = find_system("snes").unwrap();
        let db = DatabaseManager::open_in_memory().unwrap();
        let folder = dir.path().to_string_lossy().to_string();

        db.save_system_games("snes", &folder, &scan_roms(system, dir.path()).unwrap()).unwrap();
        let first = db.emulated_games().unwrap();
        assert_eq!(first.len(), 2);
        db.mark_emulated_game_played(&first[0].id, 123).unwrap();

        std::fs::remove_file(dir.path().join("B.sfc")).unwrap();
        db.save_system_games("snes", &folder, &scan_roms(system, dir.path()).unwrap()).unwrap();
        let second = db.emulated_games().unwrap();
        assert_eq!(second.len(), 1);
        assert_eq!(second[0].last_played, Some(123));

        // An unplugged drive must not look like an empty collection.
        assert!(scan_roms(system, &dir.path().join("missing")).is_err());

        db.remove_system_folder("snes").unwrap();
        assert!(db.emulated_games().unwrap().is_empty());
        assert!(dir.path().join("A.sfc").exists());
    }
}
