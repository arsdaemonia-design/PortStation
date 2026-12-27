//! Finds box art for emulated games in the public libretro-thumbnails repositories.
//! The list of names is downloaded once per system and matched here, so the names of the
//! user's files are never sent; only the matching picture is requested by the interface.

use crate::core::emulators::{find_system, parse_rom_name, EmulatedGame};
use crate::AppState;
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::io::Read;
use std::path::Path;
use tauri::State;

const INDEX_MAX_AGE: std::time::Duration = std::time::Duration::from_secs(30 * 24 * 3600);
const MAX_INDEX_SIZE: u64 = 20 * 1024 * 1024;

#[derive(Deserialize)]
struct Tree {
    tree: Vec<TreeEntry>,
}

#[derive(Deserialize)]
struct TreeEntry {
    path: String,
    mode: String,
}

/// Names without extension. Symbolic links are skipped: GitHub serves them as text.
fn parse_index(json: &str) -> Result<Vec<String>, String> {
    let tree: Tree = serde_json::from_str(json).map_err(|e| e.to_string())?;
    Ok(tree
        .tree
        .into_iter()
        .filter(|entry| entry.mode.starts_with("100"))
        .filter_map(|entry| entry.path.strip_suffix(".png").map(str::to_string))
        .collect())
}

fn download_index(repository: &str, token: Option<&str>) -> Result<Vec<String>, String> {
    let url = format!(
        "https://api.github.com/repos/libretro-thumbnails/{repository}/git/trees/master:Named_Boxarts"
    );
    let mut request = ureq::AgentBuilder::new()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .get(&url)
        .set("User-Agent", "PortStation")
        .set("Accept", "application/vnd.github+json");
    if let Some(token) = token.map(str::trim).filter(|token| !token.is_empty()) {
        request = request.set("Authorization", &format!("Bearer {token}"));
    }
    let response = request.call().map_err(|e| e.to_string())?;
    let mut json = String::new();
    response
        .into_reader()
        .take(MAX_INDEX_SIZE)
        .read_to_string(&mut json)
        .map_err(|e| e.to_string())?;
    parse_index(&json)
}

/// Uses the saved list while it is recent, and an old one when there is no connection.
fn load_index(folder: &Path, repository: &str, token: Option<&str>) -> Result<Vec<String>, String> {
    let file = folder.join(format!("{repository}.json"));
    let read = || -> Option<Vec<String>> { serde_json::from_slice(&std::fs::read(&file).ok()?).ok() };
    let is_recent = std::fs::metadata(&file)
        .and_then(|meta| meta.modified())
        .is_ok_and(|modified| modified.elapsed().is_ok_and(|age| age < INDEX_MAX_AGE));
    if let Some(names) = is_recent.then(read).flatten() {
        return Ok(names);
    }
    // GitHub sometimes rejects one request of a burst; a second try is enough.
    let downloaded = download_index(repository, token).or_else(|_| {
        std::thread::sleep(std::time::Duration::from_secs(2));
        download_index(repository, token)
    });
    match downloaded {
        Ok(names) => {
            let _ = std::fs::create_dir_all(folder);
            if let Ok(json) = serde_json::to_vec(&names) {
                let _ = std::fs::write(&file, json);
            }
            Ok(names)
        }
        Err(error) => read().ok_or(error),
    }
}

pub fn title_key(title: &str) -> String {
    let base = title.split(" (").next().unwrap_or(title);
    base.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

fn region_words(region: Option<&str>) -> Vec<String> {
    region
        .unwrap_or_default()
        .split(',')
        .map(|part| part.trim().to_lowercase())
        .filter(|part| !part.is_empty())
        .collect()
}

struct CoverIndex<'a> {
    by_title: HashMap<String, Vec<(&'a str, Vec<String>)>>,
}

impl<'a> CoverIndex<'a> {
    fn new(names: &'a [String]) -> Self {
        let mut by_title: HashMap<String, Vec<(&str, Vec<String>)>> = HashMap::new();
        for name in names {
            let (title, region) = parse_rom_name(name);
            by_title
                .entry(title_key(&title))
                .or_default()
                .push((name, region_words(region.as_deref())));
        }
        Self { by_title }
    }

    fn find(&self, title: &str, region: Option<&str>, stem: &str) -> Option<&'a str> {
        let key = title_key(title);
        if key.is_empty() {
            return None;
        }
        let candidates = self.by_title.get(&key)?;
        // libretro replaces the characters that Windows forbids in file names.
        let stem = stem.replace(['&', '`'], "_");
        if let Some((exact, _)) = candidates.iter().find(|(name, _)| *name == stem) {
            return Some(exact);
        }
        let wanted = region_words(region);
        candidates
            .iter()
            .min_by_key(|(name, regions)| {
                let shared = regions.iter().filter(|region| wanted.contains(region)).count();
                (std::cmp::Reverse(shared), name.len())
            })
            .map(|(name, _)| *name)
    }
}

fn percent_encode(text: &str) -> String {
    text.bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (byte as char).to_string()
            }
            _ => format!("%{byte:02X}"),
        })
        .collect()
}

fn cover_url(repository: &str, name: &str) -> String {
    format!(
        "https://raw.githubusercontent.com/libretro-thumbnails/{repository}/master/Named_Boxarts/{}.png",
        percent_encode(name)
    )
}

/// Words that describe a build rather than the game.
const PORT_WORDS: [&str; 18] = [
    "recomp", "recompiled", "recompilation", "decomp", "port", "native", "launcher", "portable",
    "windows", "linux", "macos", "win64", "win32", "x64", "x86", "arm64", "release", "pc",
];

/// "Diddy Kong Racing-Recomp-v1.2-win64" -> "Diddy Kong Racing"
pub fn clean_port_name(name: &str) -> String {
    let name = name.split(['(', '[']).next().unwrap_or(name);
    name.split([' ', '-', '_'])
        .filter(|word| {
            let lower = word.to_lowercase();
            let is_version = lower.contains('.')
                && lower.trim_start_matches('v').starts_with(|c: char| c.is_ascii_digit());
            !word.is_empty() && !is_version && !PORT_WORDS.contains(&lower.as_str())
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Order matters: "PlayStation 2" also contains "PlayStation".
const PORT_THUMBNAILS: [(&str, &str); 26] = [
    ("playstation 2", "Sony_-_PlayStation_2"),
    ("playstation 3", "Sony_-_PlayStation_3"),
    ("playstation portable", "Sony_-_PlayStation_Portable"),
    ("psp", "Sony_-_PlayStation_Portable"),
    ("playstation 4", ""),
    ("playstation 5", ""),
    ("playstation vita", ""),
    ("playstation", "Sony_-_PlayStation"),
    ("nintendo 64", "Nintendo_-_Nintendo_64"),
    ("gamecube", "Nintendo_-_GameCube"),
    ("wii u", "Nintendo_-_Wii_U"),
    ("wii", "Nintendo_-_Wii"),
    ("nintendo 3ds", "Nintendo_-_Nintendo_3DS"),
    ("nintendo ds", "Nintendo_-_Nintendo_DS"),
    ("game boy advance", "Nintendo_-_Game_Boy_Advance"),
    ("game boy color", "Nintendo_-_Game_Boy_Color"),
    ("game boy", "Nintendo_-_Game_Boy"),
    ("super nintendo", "Nintendo_-_Super_Nintendo_Entertainment_System"),
    ("nintendo entertainment system", "Nintendo_-_Nintendo_Entertainment_System"),
    ("genesis", "Sega_-_Mega_Drive_-_Genesis"),
    ("saturn", "Sega_-_Saturn"),
    ("dreamcast", "Sega_-_Dreamcast"),
    ("xbox 360", "Microsoft_-_Xbox_360"),
    ("xbox one", ""),
    ("xbox", "Microsoft_-_Xbox"),
    ("dos", "DOS"),
];

/// Where to look when the original console is unknown.
const COMMON_THUMBNAILS: [&str; 6] = [
    "Sony_-_PlayStation_2",
    "Nintendo_-_GameCube",
    "Microsoft_-_Xbox",
    "Nintendo_-_Nintendo_64",
    "Sony_-_PlayStation",
    "Sega_-_Dreamcast",
];

fn thumbnail_repositories(platform: &str) -> Vec<&'static str> {
    let mut found = Vec::new();
    for part in platform.to_lowercase().split('/') {
        let repository = PORT_THUMBNAILS
            .iter()
            .find(|(name, _)| part.contains(name))
            .map(|(_, repository)| *repository);
        if let Some(repository) = repository.filter(|name| !name.is_empty() && !found.contains(name)) {
            found.push(repository);
        }
    }
    found
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortCoverQuery {
    id: String,
    title: String,
    original_platform: String,
    is_unknown: bool,
}

/// Covers for ports without one, or whose address stopped working.
#[tauri::command(async)]
pub fn find_port_covers(
    ports: Vec<PortCoverQuery>,
    auth_token: Option<String>,
) -> Result<HashMap<String, String>, String> {
    let folder = crate::get_portstation_data_dir()?.join("emulation").join("covers");
    // `None` marks a list that could not be read, so it is not requested again.
    let mut lists: BTreeMap<&str, Option<Vec<String>>> = BTreeMap::new();
    let mut covers = HashMap::new();
    for port in ports {
        let title = if port.is_unknown { clean_port_name(&port.title) } else { port.title };
        // A short name of an unknown folder would match unrelated games.
        if port.is_unknown && title_key(&title).len() < 5 {
            continue;
        }
        let repositories = if port.is_unknown {
            COMMON_THUMBNAILS.to_vec()
        } else {
            thumbnail_repositories(&port.original_platform)
        };
        for repository in repositories {
            let names = lists.entry(repository).or_insert_with(|| {
                load_index(&folder, repository, auth_token.as_deref())
                    .map_err(|e| eprintln!("Aviso: sin carátulas de {repository}: {e}"))
                    .ok()
            });
            let found = names
                .as_deref()
                .and_then(|names| CoverIndex::new(names).find(&title, Some("USA"), &title));
            if let Some(name) = found {
                covers.insert(port.id.clone(), cover_url(repository, name));
                break;
            }
        }
    }
    Ok(covers)
}

/// Maps game ids to cover addresses. A system without connection is simply left out.
#[tauri::command(async)]
pub fn get_station_covers(
    state: State<AppState>,
    auth_token: Option<String>,
) -> Result<HashMap<String, String>, String> {
    let games = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.emulated_games().map_err(|e| e.to_string())?
    };
    let mut by_system: HashMap<&str, Vec<&EmulatedGame>> = HashMap::new();
    for game in &games {
        by_system.entry(&game.system_id).or_default().push(game);
    }
    let folder = crate::get_portstation_data_dir()?.join("emulation").join("covers");
    let mut covers = HashMap::new();
    for (system_id, games) in by_system {
        let Some(system) = find_system(system_id) else {
            continue;
        };
        let mut missing = games;
        for repository in &system.thumbnails {
            if missing.is_empty() {
                break;
            }
            let names = match load_index(&folder, repository, auth_token.as_deref()) {
                Ok(names) => names,
                Err(e) => {
                    eprintln!("Aviso: sin carátulas para {}: {}", system.short_name, e);
                    continue;
                }
            };
            let index = CoverIndex::new(&names);
            missing.retain(|game| {
                let stem = Path::new(&game.path).file_stem().unwrap_or_default().to_string_lossy();
                let found = index.find(&game.title, game.region.as_deref(), &stem);
                if let Some(name) = found {
                    covers.insert(game.id.clone(), cover_url(repository, name));
                }
                found.is_none()
            });
        }
    }
    Ok(covers)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn find<'a>(index: &CoverIndex<'a>, file: &str) -> Option<&'a str> {
        let (title, region) = parse_rom_name(file);
        index.find(&title, region.as_deref(), file)
    }

    #[test]
    fn port_names_and_platforms_lead_to_the_right_list() {
        assert_eq!(clean_port_name("Diddy Kong Racing-Recomp-v1.2-win64"), "Diddy Kong Racing");
        assert_eq!(clean_port_name("Jet_Set_Radio (PC Port)"), "Jet Set Radio");
        assert_eq!(clean_port_name("SymphonyRecomp-v0.5.1b-windows-x64"), "SymphonyRecomp");
        assert_eq!(clean_port_name("Tony Hawk 3"), "Tony Hawk 3");
        assert_eq!(thumbnail_repositories("PlayStation 2 / Xbox"), ["Sony_-_PlayStation_2", "Microsoft_-_Xbox"]);
        assert_eq!(thumbnail_repositories("PlayStation 4"), Vec::<&str>::new());
        assert_eq!(thumbnail_repositories("Wii U"), ["Nintendo_-_Wii_U"]);
    }

    #[test]
    fn covers_match_by_name_then_title_and_region() {
        let names: Vec<String> = [
            "Super Metroid (Europe) (En,Fr,De)",
            "Super Metroid (Japan, USA) (En,Ja)",
            "Super Metroid (Japan, USA) (En,Ja) (Virtual Console)",
            "Legend of Zelda, The - A Link to the Past (USA)",
            "Banjo _ Friends (USA)",
            "Final Fantasy VII (USA) (Disc 1)",
        ]
        .map(String::from)
        .to_vec();
        let index = CoverIndex::new(&names);
        assert_eq!(find(&index, "Super Metroid (Japan, USA) (En,Ja)"), Some(&*names[1]));
        assert_eq!(find(&index, "Super Metroid (Europe)"), Some(&*names[0]));
        assert_eq!(find(&index, "super metroid"), Some(&*names[0]));
        assert_eq!(find(&index, "The Legend of Zelda - A Link to the Past"), Some(&*names[3]));
        assert_eq!(find(&index, "Banjo & Friends (USA)"), Some(&*names[4]));
        assert_eq!(find(&index, "Final Fantasy VII (USA) (Disc 2)"), Some(&*names[5]));
        assert_eq!(find(&index, "Super Metroid 2"), None);
        assert_eq!(find(&index, "!!!"), None);
    }

    #[test]
    fn index_ignores_links_and_other_files() {
        let json = r#"{"tree":[{"path":"A (USA).png","mode":"100644"},{"path":"B.png","mode":"120000"},{"path":"readme.md","mode":"100644"}]}"#;
        assert_eq!(parse_index(json).unwrap(), ["A (USA)"]);
        assert!(parse_index("{}").is_err());
        assert_eq!(percent_encode("Pokémon (USA, Europe)"), "Pok%C3%A9mon%20%28USA%2C%20Europe%29");
    }
}
