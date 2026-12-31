//! Decides which file starts a port and which folders hold a game of their own.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

/// Folders people use to sort their ports; they are never a game themselves.
const CATEGORY_FOLDERS: [&str; 14] = [
    "windows", "linux", "mac", "macos", "android", "multiplataforma", "multiplatform", "ports",
    "recomps", "decomps", "games", "juegos", "descargas", "downloads",
];

/// Prefers applications of macOS (only found there), then the game over scripts, and
/// scripts over installers and helpers.
pub fn launch_rank(path: &str) -> u8 {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path).to_lowercase();
    let helper = ["setup", "install", "extract", "updat", "unins", "config", "redist"]
        .iter()
        .any(|word| name.contains(word));
    match name.rsplit_once('.').map(|(_, extension)| extension) {
        _ if helper => 0,
        Some("app") => 3,
        Some("bat" | "cmd" | "sh" | "command") => 1,
        _ => 2,
    }
}

/// Files that this system can start. `with_wine` also accepts the programs of Windows.
pub fn runs_here(filename: &str, with_wine: bool) -> bool {
    runs_on(std::env::consts::OS, filename, with_wine)
}

fn runs_on(system: &str, filename: &str, with_wine: bool) -> bool {
    let extension = filename.rsplit_once('.').map(|(_, extension)| extension.to_lowercase());
    match extension.as_deref() {
        Some("exe" | "bat" | "cmd") => system == "windows" || with_wine,
        Some("elf" | "appimage" | "sh") => !matches!(system, "windows" | "macos"),
        Some("app" | "command") => system == "macos",
        // Without a known extension the scanner has already read the format of the file.
        _ => true,
    }
}

fn is_container(folder: &Path, recognized: &[PathBuf]) -> bool {
    let is_category = folder.file_name().is_some_and(|name| {
        CATEGORY_FOLDERS.contains(&name.to_string_lossy().to_lowercase().as_str())
    });
    if is_category {
        return true;
    }
    let mut children = BTreeSet::new();
    for path in recognized {
        let Ok(relative) = path.strip_prefix(folder) else {
            continue;
        };
        let mut parts = relative.components();
        let (Some(first), true) = (parts.next(), parts.next().is_some()) else {
            // A recognized program directly inside means the folder is that game.
            return false;
        };
        children.insert(first.as_os_str().to_owned());
    }
    children.len() >= 2
}

/// Folder that represents the unrecognized game a program belongs to, or `None` when it is
/// part of a recognized one. A loose program inside a category stands for itself.
pub fn unrecognized_game(program: &Path, root: &Path, recognized: &[PathBuf]) -> Option<PathBuf> {
    let mut current = root.to_path_buf();
    for part in program.strip_prefix(root).ok()?.components() {
        current.push(part);
        if current == program {
            break;
        }
        if !is_container(&current, recognized) {
            let owned = recognized.iter().any(|path| path.starts_with(&current));
            return (!owned).then_some(current);
        }
    }
    (!recognized.iter().any(|path| path == program)).then_some(current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn games_win_over_scripts_and_installers() {
        assert!(launch_rank("C:\\a\\splatterhouse.exe") > launch_rank("C:\\a\\install.bat"));
        assert!(launch_rank("RingOut.exe") > launch_rank("RingOut.cmd"));
        assert!(launch_rank("run.sh") > launch_rank("Longshot-setup.exe"));
        assert!(launch_rank("/a/ReCarbon.app") > launch_rank("/a/ReCarbon.exe"));
        // The folder name does not matter.
        assert_eq!(launch_rank("/ports/install/game"), 2);
    }

    #[test]
    fn each_system_only_shows_its_own_programs() {
        let files = ["game.exe", "play.bat", "game.AppImage", "run.sh", "Game.app", "Play-Mac.command"];
        let shown = |system: &str, with_wine: bool| -> Vec<&str> {
            files.into_iter().filter(|file| runs_on(system, file, with_wine)).collect()
        };
        assert_eq!(shown("windows", false), ["game.exe", "play.bat"]);
        assert_eq!(shown("linux", false), ["game.AppImage", "run.sh"]);
        assert_eq!(shown("macos", false), ["Game.app", "Play-Mac.command"]);
        assert_eq!(shown("macos", true), ["game.exe", "play.bat", "Game.app", "Play-Mac.command"]);
    }

    #[test]
    fn unrecognized_games_are_found_inside_sorted_folders() {
        let root = Path::new("/ports");
        let recognized: Vec<PathBuf> = [
            "/ports/Windows/Spyro/spyro.exe",
            "/ports/Collection/A/a.exe",
            "/ports/Collection/B/b.exe",
            "/ports/Pokemon 3d/win64/gen1.exe",
        ]
        .map(PathBuf::from)
        .to_vec();
        let find = |path: &str| {
            unrecognized_game(Path::new(path), root, &recognized)
                .map(|found| found.to_string_lossy().replace('\\', "/"))
        };
        assert_eq!(find("/ports/Windows/New/bin/new.exe").as_deref(), Some("/ports/Windows/New"));
        assert_eq!(find("/ports/Windows/loose.exe").as_deref(), Some("/ports/Windows/loose.exe"));
        assert_eq!(find("/ports/Collection/C/c.exe").as_deref(), Some("/ports/Collection/C"));
        assert_eq!(find("/ports/Other/x/y.exe").as_deref(), Some("/ports/Other"));
        assert_eq!(find("/ports/Windows/Spyro/tool.exe"), None);
        assert_eq!(find("/ports/Pokemon 3d/source/play.bat"), None);
        assert_eq!(find("/ports/Windows/Spyro/spyro.exe"), None);
    }
}
