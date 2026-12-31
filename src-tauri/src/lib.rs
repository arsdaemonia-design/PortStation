pub mod core;
pub mod covers;
pub mod engine;
pub mod padplus;
pub mod port_scan;
pub mod station;
pub mod virustotal;

use crate::core::launcher::{LaunchRunner, SafeProcessLauncher};
use crate::core::library::DatabaseManager;
use crate::core::matcher::{HeuristicMatcher, Matcher};
use crate::core::models::{CandidateFile, Installation, MatchStatus, PortMethod};
use crate::core::registry::{EmbeddedSeedRegistry, Registry};
use crate::core::scanner::{LocalFileScanner, Scanner};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::State;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectedGameDTO {
    pub id: String,
    pub title: String,
    #[serde(rename = "originalPlatform")]
    pub original_platform: String,
    #[serde(rename = "releaseYear")]
    pub release_year: Option<u32>,
    pub developer: Option<String>,
    pub synopsis: Option<String>,
    #[serde(rename = "boxArtUrl")]
    pub box_art_url: Option<String>,
    #[serde(rename = "discArtUrl")]
    pub disc_art_url: Option<String>,
    #[serde(rename = "subGames")]
    pub sub_games: Option<Vec<crate::core::models::SubGame>>,

    #[serde(rename = "projectTitle")]
    pub project_title: String,
    pub method: PortMethod,
    pub status: MatchStatus,
    pub author: Option<String>,
    #[serde(rename = "authorAvatarUrl")]
    pub author_avatar_url: Option<String>,
    #[serde(rename = "portArtUrl")]
    pub port_art_url: Option<String>,
    #[serde(rename = "repositoryUrl")]
    pub repository_url: Option<String>,
    pub features: Vec<String>,
    #[serde(rename = "technicalNotes")]
    pub technical_notes: Option<String>,

    #[serde(rename = "executablePath")]
    pub executable_path: String,
    #[serde(rename = "installPath")]
    pub install_path: String,
    pub sha256: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogPortDTO {
    pub id: String,
    pub game_id: String,
    pub merge_group_id: Option<String>,
    pub title: String,
    pub original_platform: String,
    pub release_year: Option<u32>,
    pub developer: Option<String>,
    pub synopsis: Option<String>,
    pub box_art_url: Option<String>,
    pub project_art_url: Option<String>,
    pub project_title: String,
    pub method: PortMethod,
    pub author: Option<String>,
    pub repository_url: Option<String>,
    pub features: Vec<String>,
    pub supported_games: Vec<crate::core::models::SupportedGame>,
    pub technical_notes: Option<String>,
    pub supported_platforms: Vec<String>,
    pub supported_platforms_complete: bool,
    pub installed: bool,
}

pub struct AppState {
    pub db: Mutex<DatabaseManager>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubReleaseAsset {
    pub name: String,
    pub size: u64,
    #[serde(alias = "browser_download_url")]
    pub download_url: String,
    pub digest: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubReleaseInfo {
    #[serde(rename = "tag_name")]
    pub tag_name: String,
    pub name: Option<String>,
    #[serde(rename = "html_url")]
    pub url: String,
    #[serde(rename = "published_at")]
    pub published_at: Option<String>,
    pub prerelease: bool,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub assets: Vec<GitHubReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String,
    pub arch: String,
    pub is_steam_deck: bool,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateAsset {
    pub name: String,
    pub download_url: String,
    pub size_bytes: u64,
    pub sha256: Option<String>,
    pub platform: String,
    pub is_recommended: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateCheckResult {
    pub status: String,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_name: Option<String>,
    pub release_notes: Option<String>,
    pub published_at: Option<String>,
    pub html_url: Option<String>,
    pub platform: PlatformInfo,
    pub recommended_asset: Option<AppUpdateAsset>,
    pub windows_assets: Vec<AppUpdateAsset>,
    pub linux_assets: Vec<AppUpdateAsset>,
    pub android_assets: Vec<AppUpdateAsset>,
    pub macos_assets: Vec<AppUpdateAsset>,
    pub other_assets: Vec<AppUpdateAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubUpdateCheck {
    pub status: String,
    pub current_version: Option<String>,
    pub latest_version: Option<String>,
    pub releases: Vec<GitHubReleaseInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedGitHubAsset {
    pub path: String,
    pub bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSyncResult {
    pub status: String,
    pub local_version: String,
    pub remote_version: String,
    pub new_games_count: usize,
    pub updated_games_count: usize,
    pub total_projects_count: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogInfoDTO {
    pub catalog_version: String,
    pub total_projects: usize,
    pub official_repo_url: String,
}

static APP_DATA_DIR_OVERRIDE: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

/// Unit tests must never read or write the developer's real library.
#[cfg(test)]
pub fn get_portstation_data_dir() -> Result<PathBuf, String> {
    let p = std::env::temp_dir().join(format!("portstation-tests-{}", std::process::id()));
    std::fs::create_dir_all(&p).map_err(|e| e.to_string())?;
    Ok(p)
}

#[cfg(not(test))]
pub fn get_portstation_data_dir() -> Result<PathBuf, String> {
    if let Ok(custom) = std::env::var("PORTSTATION_DATA_DIR") {
        let p = PathBuf::from(custom);
        let _ = std::fs::create_dir_all(&p);
        return Ok(p);
    }

    if let Some(override_dir) = APP_DATA_DIR_OVERRIDE.get() {
        let _ = std::fs::create_dir_all(override_dir);
        return Ok(override_dir.clone());
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let p = PathBuf::from(appdata).join("PortStation");
            let _ = std::fs::create_dir_all(&p);
            return Ok(p);
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = std::env::var("HOME") {
            let p = PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("PortStation");
            let _ = std::fs::create_dir_all(&p);
            return Ok(p);
        }
    }

    if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
        let p = PathBuf::from(xdg).join("PortStation");
        let _ = std::fs::create_dir_all(&p);
        return Ok(p);
    }
    if let Ok(home) = std::env::var("HOME") {
        let p = PathBuf::from(home)
            .join(".local")
            .join("share")
            .join("PortStation");
        let _ = std::fs::create_dir_all(&p);
        return Ok(p);
    }

    let p = std::env::temp_dir().join("PortStation");
    let _ = std::fs::create_dir_all(&p);
    Ok(p)
}

/// Serializes every read-modify-write of the local catalog.
static CATALOG_WRITE_LOCK: Mutex<()> = Mutex::new(());

fn lock_catalog() -> std::sync::MutexGuard<'static, ()> {
    CATALOG_WRITE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Backs up the current catalog and replaces it atomically, so a crash or a full disk
/// can never leave a truncated `ports_db.json`.
fn write_catalog_file(dir: &Path, json: &str) -> Result<(), String> {
    let file_path = dir.join("ports_db.json");
    if file_path.exists() {
        let _ = std::fs::copy(&file_path, dir.join("ports_db.bak"));
    }
    let temp_path = dir.join("ports_db.json.tmp");
    let result = (|| -> std::io::Result<()> {
        let mut file = std::fs::File::create(&temp_path)?;
        file.write_all(json.as_bytes())?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&temp_path, &file_path)
    })();
    result.map_err(|e| {
        let _ = std::fs::remove_file(&temp_path);
        format!("No se pudo guardar el catálogo local: {}", e)
    })
}

/// Helper process that does not flash a console window on Windows.
pub(crate) fn hidden_command(program: &str) -> std::process::Command {
    #[allow(unused_mut)]
    let mut command = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

/// Large transfers are bounded by inactivity, not by total duration.
fn download_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(20))
        .timeout_read(std::time::Duration::from_secs(60))
        .build()
}

pub fn compute_sha256_of_file(file_path: &Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let mut file = std::fs::File::open(file_path)
        .map_err(|e| format!("Error al abrir archivo para calcular hash: {}", e))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 65536];
    loop {
        let count = file.read(&mut buffer)
            .map_err(|e| format!("Error al leer archivo para hash: {}", e))?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn safe_path_component(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.') {
                character
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|character| matches!(character, '.' | ' ' | '_'));
    if trimmed.is_empty() {
        "port".to_string()
    } else {
        trimmed.to_string()
    }
}

fn github_repo_api_url(repository_url: &str) -> Result<String, String> {
    let path = repository_url
        .trim()
        .strip_prefix("https://github.com/")
        .ok_or_else(|| "El repositorio debe ser una URL de github.com".to_string())?;

    let mut parts = path.split('/');
    let owner = parts.next().unwrap_or_default();
    let repo = parts.next().unwrap_or_default().trim_end_matches(".git");
    if owner.is_empty()
        || repo.is_empty()
        || owner.chars().any(|c| matches!(c, '?' | '#' | '@' | ':'))
        || repo.chars().any(|c| matches!(c, '?' | '#' | '@' | ':'))
    {
        return Err("La URL no contiene un propietario y repositorio válidos".to_string());
    }

    Ok(format!(
        "https://api.github.com/repos/{}/{}/releases?per_page=20",
        owner, repo
    ))
}

fn catalog_repo_details(repository_url: &str) -> Result<(String, String), String> {
    let url = repository_url.trim().trim_end_matches('/');
    let (host, path) = if let Some(path) = url.strip_prefix("https://github.com/") {
        ("github.com", path)
    } else if let Some(path) = url.strip_prefix("https://gitlab.com/") {
        ("gitlab.com", path)
    } else if let Some(path) = url.strip_prefix("https://git.magicbean.dev/") {
        ("git.magicbean.dev", path)
    } else if let Some(path) = url.strip_prefix("https://git.eden-emu.dev/") {
        ("git.eden-emu.dev", path)
    } else {
        return Err("El repositorio debe estar en GitHub, GitLab, git.magicbean.dev o git.eden-emu.dev".to_string());
    };
    let mut parts = path.split('/');
    let owner = parts.next().unwrap_or_default();
    let repo = parts.next().unwrap_or_default().trim_end_matches(".git");
    if owner.is_empty()
        || repo.is_empty()
        || parts.next().is_some()
        || owner.chars().any(|c| matches!(c, '?' | '#' | '@' | ':'))
        || repo.chars().any(|c| matches!(c, '?' | '#' | '@' | ':'))
    {
        return Err("La URL no contiene un propietario y repositorio válidos".to_string());
    }
    Ok((host.to_string(), format!("{}/{}", owner, repo)))
}

fn catalog_repo_api_url(repository_url: &str) -> Result<String, String> {
    let (host, path) = catalog_repo_details(repository_url)?;
    if host == "github.com" {
        Ok(format!(
            "https://api.github.com/repos/{}/releases?per_page=20",
            path
        ))
    } else if host == "gitlab.com" {
        let (owner, repo) = path.split_once('/').unwrap_or((&path, ""));
        Ok(format!(
            "https://gitlab.com/api/v4/projects/{}%2F{}/releases?per_page=20",
            owner, repo
        ))
    } else {
        Ok(format!(
            "https://{}/api/v1/repos/{}/releases?limit=20",
            host, path
        ))
    }
}

fn catalog_release_download_prefix(repository_url: &str) -> Result<String, String> {
    let (host, path) = catalog_repo_details(repository_url)?;
    if host == "gitlab.com" {
        Ok(format!("https://gitlab.com/{}/-/", path))
    } else {
        Ok(format!("https://{}/{}/releases/download/", host, path))
    }
}

/// Stable releases first, so the first one is still the latest version, followed by the
/// previews: some projects only publish the build for a system in one of them.
fn releases_for_version_display(releases: Vec<GitHubReleaseInfo>) -> Vec<GitHubReleaseInfo> {
    let (previews, mut ordered): (Vec<_>, Vec<_>) =
        releases.into_iter().partition(|release| release.prerelease);
    ordered.extend(previews);
    ordered
}

fn is_explorable_port(method: &PortMethod, repository_url: Option<&str>) -> bool {
    !matches!(method, PortMethod::UNKNOWN)
        && repository_url.is_some_and(|url| catalog_repo_api_url(url).is_ok())
}

fn is_explorable_catalog_entry(entry: &serde_json::Value) -> bool {
    let Some(project) = entry.get("project") else {
        return false;
    };
    let Some(method) = project
        .get("method")
        .cloned()
        .and_then(|value| serde_json::from_value::<PortMethod>(value).ok())
    else {
        return false;
    };
    let repository_url = project
        .get("repository_url")
        .and_then(serde_json::Value::as_str)
        .or_else(|| {
            project
                .pointer("/repository/url")
                .and_then(serde_json::Value::as_str)
        });
    is_explorable_port(&method, repository_url)
}

fn is_legacy_local_only_entry(entry: &serde_json::Value) -> bool {
    entry
        .get("id")
        .and_then(serde_json::Value::as_str)
        .is_some_and(|id| id.starts_with("unidentified-"))
        && !is_explorable_catalog_entry(entry)
}

#[tauri::command(async)]
fn check_github_updates(
    repository_url: String,
    current_version: Option<String>,
    auth_token: Option<String>,
) -> Result<GitHubUpdateCheck, String> {
    let api_url = catalog_repo_api_url(&repository_url)?;
    let mut req = ureq::get(&api_url)
        .set("User-Agent", "PortStation")
        .timeout(std::time::Duration::from_secs(12));
    if api_url.contains("api.github.com") {
        req = req.set("Accept", "application/vnd.github+json");
        if let Some(token) = auth_token.filter(|t| !t.trim().is_empty()) {
            req = req.set("Authorization", &format!("Bearer {}", token.trim()));
        }
    }

    let response = match req.call() {
        Ok(resp) => resp
            .into_string()
            .map_err(|e| format!("No se pudo leer la respuesta del repositorio: {}", e))?,
        Err(ureq::Error::Status(code, _)) if code == 404 || code == 410 => {
            return Ok(GitHubUpdateCheck {
                status: "repo_not_found".to_string(),
                current_version,
                latest_version: None,
                releases: Vec::new(),
            });
        }
        Err(ureq::Error::Status(451, _)) => {
            return Ok(GitHubUpdateCheck {
                status: "repo_unavailable_dmca".to_string(),
                current_version,
                latest_version: None,
                releases: Vec::new(),
            });
        }
        Err(ureq::Error::Status(code, _)) if code == 403 || code == 429 => {
            return Err(format!(
                "RATE_LIMITED: Límite de API alcanzado (HTTP {}). Configura un Token PAT en Seguridad & API.",
                code
            ));
        }
        Err(e) => return Err(format!("No se pudieron consultar las releases: {}", e)),
    };
    let releases: Vec<GitHubReleaseInfo> = if api_url.contains("gitlab.com/api/v4/") {
        #[derive(Deserialize)]
        struct GitLabLinks {
            #[serde(rename = "self")]
            self_url: Option<String>,
        }
        #[derive(Deserialize)]
        struct GitLabAssetLink {
            name: String,
            url: Option<String>,
            direct_asset_url: Option<String>,
        }
        #[derive(Deserialize)]
        struct GitLabAssets {
            #[serde(default)]
            links: Vec<GitLabAssetLink>,
        }
        #[derive(Deserialize)]
        struct GitLabRelease {
            tag_name: String,
            name: Option<String>,
            description: Option<String>,
            released_at: Option<String>,
            #[serde(default)]
            upcoming_release: bool,
            #[serde(rename = "_links")]
            links: Option<GitLabLinks>,
            assets: Option<GitLabAssets>,
        }
        let gl_releases: Vec<GitLabRelease> = serde_json::from_str(&response)
            .map_err(|e| format!("El servidor GitLab devolvió una respuesta de releases inesperada: {}", e))?;
        gl_releases
            .into_iter()
            .map(|r| {
                let page_url = r
                    .links
                    .and_then(|l| l.self_url)
                    .unwrap_or_else(|| repository_url.clone());
                let assets = r
                    .assets
                    .map(|a| {
                        a.links
                            .into_iter()
                            .filter_map(|link| {
                                let dl = link.direct_asset_url.or(link.url)?;
                                Some(GitHubReleaseAsset {
                                    name: link.name,
                                    size: 0,
                                    download_url: dl.clone(),
                                    digest: None,
                                })
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                GitHubReleaseInfo {
                    tag_name: r.tag_name,
                    name: r.name,
                    body: r.description,
                    url: page_url,
                    published_at: r.released_at,
                    prerelease: r.upcoming_release,
                    assets,
                }
            })
            .collect()
    } else {
        serde_json::from_str(&response)
            .map_err(|e| format!("El servidor devolvió una respuesta de releases inesperada: {}", e))?
    };
    let releases = releases_for_version_display(releases);

    let latest_version = releases.first().map(|release| release.tag_name.clone());
    let status = match (current_version.as_deref(), releases.first()) {
        (Some(current), Some(latest)) => {
            let semver_result = compare_semver_strings(&latest.tag_name, current);
            if semver_result != "comparison_unavailable" {
                semver_result
            } else {
                let normalize = |version: &str| {
                    version
                        .trim()
                        .trim_start_matches(|c| c == 'v' || c == 'V')
                        .to_ascii_lowercase()
                };
                let current_normalized = normalize(current);
                let latest_normalized = normalize(&latest.tag_name);
                if current_normalized == latest_normalized {
                    "up_to_date"
                } else if releases
                    .iter()
                    .filter(|release| release.prerelease == releases[0].prerelease)
                    .position(|release| normalize(&release.tag_name) == current_normalized)
                    .is_some_and(|position| position > 0)
                {
                    "update_available"
                } else {
                    "comparison_unavailable"
                }
            }
        }
        (Some(_), None) => "no_releases",
        (None, Some(_)) => "installed_version_unknown",
        (None, None) => "no_releases",
    };

    Ok(GitHubUpdateCheck {
        status: status.to_string(),
        current_version,
        latest_version,
        releases,
    })
}

#[tauri::command]
fn list_catalog_ports(state: State<AppState>) -> Result<Vec<CatalogPortDTO>, String> {
    let registry = EmbeddedSeedRegistry::new();
    let installed_project_ids: std::collections::HashSet<String> = state
        .db
        .lock()
        .map_err(|_| "No se pudo acceder a la biblioteca local".to_string())?
        .list_installations()
        .map_err(|e| format!("No se pudieron leer las instalaciones: {}", e))?
        .into_iter()
        .filter(|installation| {
            cfg!(target_os = "android") || Path::new(&installation.executable_path).exists()
        })
        .map(|installation| installation.project_id)
        .collect();

    let ports = registry
        .list_all_projects()
        // The explore view is a hosted-repository catalog, not a mirror of the
        // user's scanned library. Unknown/local games and ports without a
        // supported hosted repository stay in the library only.
        .into_iter()
        .filter(|project| {
            let repository_url = project.repository_url.as_deref().or_else(|| {
                project
                    .repository
                    .as_ref()
                    .map(|repository| repository.url.as_str())
            });
            is_explorable_port(&project.method, repository_url)
        })
        .map(|project| {
            let game = registry.find_game(&project.game_id);
            let repository_url = project.repository_url.clone().or_else(|| {
                project
                    .repository
                    .as_ref()
                    .map(|repository| repository.url.clone())
            });
            CatalogPortDTO {
                id: project.id.clone(),
                game_id: project.game_id,
                merge_group_id: project.merge_group_id,
                title: game
                    .as_ref()
                    .map(|item| item.title.clone())
                    .unwrap_or_else(|| project.name.clone()),
                original_platform: game
                    .as_ref()
                    .map(|item| item.original_platforms.join(" / "))
                    .unwrap_or_else(|| "Plataforma no especificada".to_string()),
                release_year: game.as_ref().and_then(|item| item.release_year),
                developer: game.as_ref().and_then(|item| item.developer.clone()),
                synopsis: game.as_ref().and_then(|item| item.synopsis.clone()),
                box_art_url: game.as_ref().and_then(|item| item.box_art_url.clone()),
                project_art_url: project.port_art_url.clone(),
                project_title: project.name,
                method: project.method,
                author: project.author,
                repository_url,
                features: project.features,
                supported_games: project.supported_games,
                technical_notes: project.technical_notes,
                supported_platforms: project.supported_platforms,
                supported_platforms_complete: project.supported_platforms_complete,
                installed: installed_project_ids.contains(&project.id),
            }
        })
        .collect();

    Ok(ports)
}

pub fn split_package_stem_and_ext(file_name: &str) -> Option<(&str, &str)> {
    const COMPOUND_EXTENSIONS: [&str; 4] = [".tar.gz", ".tar.xz", ".tar.zst", ".tar.bz2"];
    const SINGLE_EXTENSIONS: [&str; 15] = [
        ".zip",
        ".rar",
        ".7z",
        ".tgz",
        ".exe",
        ".msi",
        ".appimage",
        ".deb",
        ".rpm",
        ".apk",
        ".aab",
        ".dmg",
        ".pkg",
        ".flatpak",
        ".ipa",
    ];

    let lower = file_name.to_ascii_lowercase();
    for ext in COMPOUND_EXTENSIONS {
        if lower.ends_with(ext) && file_name.len() > ext.len() {
            let split_idx = file_name.len() - ext.len();
            return Some((&file_name[..split_idx], &ext[1..]));
        }
    }
    for ext in SINGLE_EXTENSIONS {
        if lower.ends_with(ext) && file_name.len() > ext.len() {
            let split_idx = file_name.len() - ext.len();
            return Some((&file_name[..split_idx], &ext[1..]));
        }
    }
    None
}

fn resolve_catalog_download_dir(
    project_id: &str,
    target_dir: Option<&str>,
) -> Result<PathBuf, String> {
    let safe_id = safe_path_component(project_id);
    if let Some(raw_root) = target_dir {
        let trimmed = raw_root.trim();
        if !trimmed.is_empty() {
            let expanded = expand_tilde_path(trimmed);
            let library_downloads = expanded.join("Descargas").join(&safe_id);
            if std::fs::create_dir_all(&library_downloads).is_ok() {
                return Ok(library_downloads);
            }
        }
    }
    let data_dir = get_portstation_data_dir()?;
    let fallback_dir = data_dir.join("downloads").join(&safe_id);
    std::fs::create_dir_all(&fallback_dir)
        .map_err(|e| format!("No se pudo crear la carpeta de descargas: {}", e))?;
    Ok(fallback_dir)
}

pub(crate) fn open_directory_in_os(directory: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(directory)
            .spawn()
            .map_err(|e| format!("No se pudo abrir el Explorador de archivos: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(directory)
            .spawn()
            .map_err(|e| format!("No se pudo abrir la carpeta: {}", e))?;
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        if std::process::Command::new("xdg-open")
            .arg(directory)
            .spawn()
            .is_err()
        {
            // Fallback for WSL2 where xdg-open is absent: convert path via wslpath and open Windows Explorer
            let wsl_win_path = std::process::Command::new("wslpath")
                .args(["-w", &directory.to_string_lossy()])
                .output()
                .ok()
                .filter(|o| o.status.success())
                .and_then(|o| String::from_utf8(o.stdout).ok())
                .map(|s| s.trim().to_string());
            if let Some(win_dir) = wsl_win_path {
                if std::process::Command::new("explorer.exe")
                    .arg(&win_dir)
                    .spawn()
                    .is_ok()
                {
                    return Ok(());
                }
            }
            return Err(format!(
                "No se pudo abrir el gestor gráfico. Ruta descargada: {}",
                directory.display()
            ));
        }
    }
    Ok(())
}

pub(crate) fn extract_https_host(url: &str) -> Option<String> {
    let trimmed = url.trim();
    let rest = trimmed.strip_prefix("https://")?;
    if rest.is_empty()
        || trimmed
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
    {
        return None;
    }
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if authority.is_empty() || authority.contains('@') {
        return None;
    }
    let host = authority.split(':').next().unwrap_or_default().to_ascii_lowercase();
    if host.is_empty()
        || host.starts_with('.')
        || host.ends_with('.')
        || host.contains("..")
        || !host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
    {
        return None;
    }
    Some(host)
}

pub fn validate_safe_external_https_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if extract_https_host(trimmed).is_none() {
        return Err("Solo se permiten enlaces externos HTTPS válidos.".to_string());
    }
    if trimmed.chars().any(|c| {
        matches!(
            c,
            '"' | '\'' | '`' | '$' | '|' | '<' | '>' | ';' | '^' | '\\'
        )
    }) {
        return Err("La URL contiene caracteres no permitidos por seguridad.".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn is_suspicious_dropper_filename(raw_name: &str, allowed_executables: &[String]) -> bool {
    let base = raw_name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(raw_name)
        .trim()
        .to_ascii_lowercase();
    if base.is_empty() {
        return false;
    }
    if allowed_executables
        .iter()
        .any(|allowed| allowed.trim().eq_ignore_ascii_case(&base))
    {
        return false;
    }
    const BLOCKED_EXTENSIONS: &[&str] = &[
        ".msi", ".bat", ".cmd", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".ps1", ".scr", ".hta",
        ".pif", ".com", ".reg", ".lnk",
    ];
    if BLOCKED_EXTENSIONS.iter().any(|ext| base.ends_with(ext)) {
        return true;
    }
    const DROPPER_PATTERNS: &[&str] = &[
        "installer-setup",
        "setup-instal",
        "setup_instal",
        "crack-setup",
        "keygen",
        "activator",
    ];
    DROPPER_PATTERNS.iter().any(|pat| base.contains(pat))
}

/// Scripts are common in legitimate ports (launchers, web assets, build helpers), so
/// inside a package they only raise a warning. Shortcuts, script-host formats and
/// known dropper names have no such use and still block the extraction.
fn is_script_file(raw_name: &str) -> bool {
    const SCRIPT_EXTENSIONS: &[&str] =
        &[".bat", ".cmd", ".ps1", ".js", ".reg", ".msi", ".com"];
    let lower = raw_name.trim().to_ascii_lowercase();
    SCRIPT_EXTENSIONS.iter().any(|ext| lower.ends_with(ext))
}

fn is_blocked_archive_entry(entry: &str, allowed_executables: &[String]) -> bool {
    if is_script_file(entry) {
        // Judge the name without its extension so "keygen.bat" is still rejected.
        let stem = entry.trim().rsplit_once('.').map_or(entry, |(stem, _)| stem);
        return is_suspicious_dropper_filename(stem, allowed_executables);
    }
    is_suspicious_dropper_filename(entry, allowed_executables)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedPackage {
    pub path: String,
    /// Script files (at most a few names) the user should know about.
    pub scripts: Vec<String>,
}

pub fn is_allowed_download_final_host(url: &str) -> bool {
    let Some(host) = extract_https_host(url) else {
        return false;
    };
    matches!(
        host.as_str(),
        "github.com"
            | "objects.githubusercontent.com"
            | "release-assets.githubusercontent.com"
            | "codeload.github.com"
            | "gitlab.com"
            | "git.magicbean.dev"
            | "git.eden-emu.dev"
    )
}

pub fn validate_archive_entry_path(
    raw_entry: &str,
    allowed_executables: &[String],
) -> Result<(), String> {
    let entry = raw_entry.trim();
    if entry.is_empty() {
        return Ok(());
    }
    if entry.contains('\0') {
        return Err("El archivo comprimido contiene caracteres nulos inválidos.".to_string());
    }
    if entry.starts_with('/') || entry.starts_with('\\') {
        return Err(format!(
            "Bloqueado por seguridad (Zip-Slip): ruta absoluta detectada en el paquete ({}).",
            entry
        ));
    }
    let bytes = entry.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(format!(
            "Bloqueado por seguridad (Zip-Slip): ruta con unidad de disco detectada ({}).",
            entry
        ));
    }
    for segment in entry.split(['/', '\\']) {
        if segment == ".." {
            return Err(format!(
                "Bloqueado por seguridad (Zip-Slip): recorrido de directorio '..' detectado ({}).",
                entry
            ));
        }
    }
    if is_blocked_archive_entry(entry, allowed_executables) {
        return Err(format!(
            "Bloqueado por seguridad (Anti-Dropper): el paquete contiene un archivo sospechoso ({}).",
            entry
        ));
    }
    Ok(())
}

fn collect_archive_scripts(
    listing: &str,
    allowed_executables: &[String],
) -> Result<Vec<String>, String> {
    const MAX_REPORTED: usize = 5;
    let mut scripts = Vec::new();
    for line in listing.lines() {
        validate_archive_entry_path(line, allowed_executables)?;
        if scripts.len() < MAX_REPORTED && is_script_file(line) {
            scripts.push(line.trim().to_string());
        }
    }
    Ok(scripts)
}

fn inspect_archive_safety(
    archive: &Path,
    lower_name: &str,
    allowed_executables: &[String],
) -> Result<Vec<String>, String> {
    let tar_bin = if cfg!(target_os = "windows") {
        "tar.exe"
    } else {
        "tar"
    };

    let verbose_res = hidden_command(tar_bin)
        .arg("-tvf")
        .arg(archive)
        .output();
    let list_res = hidden_command(tar_bin)
        .arg("-tf")
        .arg(archive)
        .output();

    if let (Ok(v_out), Ok(l_out)) = (verbose_res, list_res) {
        if v_out.status.success() && l_out.status.success() {
            let verbose_text = String::from_utf8_lossy(&v_out.stdout);
            for line in verbose_text.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if trimmed.starts_with('l')
                    || trimmed.starts_with('h')
                    || trimmed.contains(" -> ")
                {
                    return Err(
                        "Bloqueado por seguridad: el paquete contiene enlaces simbólicos o hardlinks no permitidos."
                            .to_string(),
                    );
                }
            }
            let list_text = String::from_utf8_lossy(&l_out.stdout);
            return collect_archive_scripts(&list_text, allowed_executables);
        }
    }

    #[cfg(not(target_os = "windows"))]
    if lower_name.ends_with(".zip") {
        let z_verbose = hidden_command("unzip")
            .arg("-Z")
            .arg(archive)
            .output();
        let z_list = hidden_command("unzip")
            .arg("-Z1")
            .arg(archive)
            .output();
        if let (Ok(v_out), Ok(l_out)) = (z_verbose, z_list) {
            if v_out.status.success() && l_out.status.success() {
                let verbose_text = String::from_utf8_lossy(&v_out.stdout);
                for line in verbose_text.lines() {
                    if line.trim_start().starts_with('l') {
                        return Err(
                            "Bloqueado por seguridad: el ZIP contiene enlaces simbólicos no permitidos."
                                .to_string(),
                        );
                    }
                }
                let list_text = String::from_utf8_lossy(&l_out.stdout);
                return collect_archive_scripts(&list_text, allowed_executables);
            }
        }
    }

    let _ = lower_name;
    Err("No se pudo inspeccionar el contenido del paquete antes de extraerlo; extracción cancelada por seguridad.".to_string())
}

fn validate_catalog_asset_download_internal(
    project_id: &str,
    asset_download_url: &str,
    asset_name: &str,
) -> Result<(crate::core::models::Project, String, String, String), String> {
    let registry = EmbeddedSeedRegistry::new();
    let project = registry
        .find_project(project_id)
        .ok_or_else(|| "El proyecto no está en el catálogo local".to_string())?;
    let repository_url = project
        .repository_url
        .clone()
        .or_else(|| {
            project
                .repository
                .as_ref()
                .map(|repository| repository.url.clone())
        })
        .ok_or_else(|| "El proyecto no tiene repositorio registrado".to_string())?;
    let allowed_prefix = catalog_release_download_prefix(&repository_url)?;
    let file_name = safe_path_component(asset_name);
    if is_suspicious_dropper_filename(&file_name, &project.detection.executables) {
        return Err(format!(
            "Descarga bloqueada por seguridad (Anti-Dropper): archivo sospechoso ({}).",
            file_name
        ));
    }
    let Some((stem, ext)) = split_package_stem_and_ext(&file_name) else {
        return Err("Solo se permiten paquetes válidos de releases del repositorio registrado (.zip, .7z, .tar.gz, .AppImage, .apk, etc.)".to_string());
    };

    if !asset_download_url.starts_with(&allowed_prefix)
        || asset_download_url.contains('?')
        || asset_download_url.contains('#')
        || asset_download_url.contains("..")
    {
        return Err(
            "La URL del asset no pertenece a las releases del repositorio registrado".to_string(),
        );
    }

    Ok((project, stem.to_string(), ext.to_string(), repository_url))
}

#[tauri::command]
fn validate_catalog_asset_download(
    project_id: String,
    asset_download_url: String,
    asset_name: String,
) -> Result<(), String> {
    let _ = validate_catalog_asset_download_internal(&project_id, &asset_download_url, &asset_name)?;
    Ok(())
}

#[tauri::command]
async fn download_catalog_zip(
    project_id: String,
    asset_download_url: String,
    asset_name: String,
    expected_sha256: Option<String>,
    target_dir: Option<String>,
) -> Result<DownloadedGitHubAsset, String> {
    tauri::async_runtime::spawn_blocking(move || {
        const MAX_DOWNLOAD_BYTES: u64 = 8 * 1024 * 1024 * 1024;

        let (project, stem, ext, _repository_url) =
            validate_catalog_asset_download_internal(&project_id, &asset_download_url, &asset_name)?;
        let download_dir = resolve_catalog_download_dir(&project_id, target_dir.as_deref())?;

        let response = download_agent()
            .get(&asset_download_url)
            .set("User-Agent", "PortStation")
            .call()
            .map_err(|e| format!("No se pudo descargar el archivo: {}", e))?;
        if !is_allowed_download_final_host(response.get_url()) {
            return Err(format!(
                "Descarga bloqueada por seguridad: redirección hacia dominio externo no autorizado ({}).",
                response.get_url()
            ));
        }
        if let Some(content_length) = response
            .header("Content-Length")
            .and_then(|value| value.parse::<u64>().ok())
        {
            if content_length > MAX_DOWNLOAD_BYTES {
                return Err("El archivo supera el límite de descarga de 8 GiB".to_string());
            }
        }

        let final_file_name = format!("{}.{}", stem, ext);
        let final_path = download_dir.join(&final_file_name);
        let partial_path = download_dir.join(format!("{}.part", final_file_name));
        let mut file = std::fs::File::create(&partial_path)
            .map_err(|e| format!("No se pudo crear el archivo temporal: {}", e))?;
        let mut limited_reader = response.into_reader().take(MAX_DOWNLOAD_BYTES + 1);
        let bytes = match std::io::copy(&mut limited_reader, &mut file) {
            Ok(bytes) => bytes,
            Err(error) => {
                drop(file);
                let _ = std::fs::remove_file(&partial_path);
                return Err(format!("Falló la escritura del archivo descargado: {}", error));
            }
        };
        drop(file);
        if bytes > MAX_DOWNLOAD_BYTES {
            let _ = std::fs::remove_file(&partial_path);
            return Err("El archivo supera el límite de descarga de 8 GiB".to_string());
        }

        let sha256 = crate::core::fingerprint::FingerprintInspector::compute_sha256(&partial_path)
            .map_err(|e| {
                let _ = std::fs::remove_file(&partial_path);
                format!("No se pudo verificar el archivo descargado: {}", e)
            })?;
        if let Some(expected) = expected_sha256 {
            let expected = expected.strip_prefix("sha256:").unwrap_or(&expected);
            if !expected.eq_ignore_ascii_case(&sha256) {
                let _ = std::fs::remove_file(&partial_path);
                return Err(
                    "El SHA-256 descargado no coincide con el digest publicado por GitHub"
                        .to_string(),
                );
            }
        }
        if final_path.exists() {
            let _ = std::fs::remove_file(&final_path);
        }
        std::fs::rename(&partial_path, &final_path).map_err(|e| {
            let _ = std::fs::remove_file(&partial_path);
            format!("No se pudo finalizar el archivo descargado: {}", e)
        })?;
        crate::virustotal::register_download(&final_path, &sha256);
        if final_file_name.to_ascii_lowercase().ends_with(".exe")
            || final_file_name.to_ascii_lowercase().ends_with(".appimage")
        {
            let _ = write_local_project_manifest(
                &download_dir,
                &project_id,
                Some(&project.game_id),
                None,
            );
        }

        Ok(DownloadedGitHubAsset {
            path: final_path.to_string_lossy().to_string(),
            bytes,
            sha256,
        })
    })
    .await
    .map_err(|e| format!("Falló la tarea de descarga: {}", e))?
}

#[tauri::command]
fn open_catalog_download_folder(
    project_id: String,
    target_dir: Option<String>,
) -> Result<(), String> {
    let safe_id = safe_path_component(&project_id);
    if let Some(ref raw_root) = target_dir {
        let trimmed = raw_root.trim();
        if !trimmed.is_empty() {
            let candidate = expand_tilde_path(trimmed).join("Descargas").join(&safe_id);
            if candidate.is_dir() {
                return open_directory_in_os(&candidate);
            }
        }
    }
    let data_dir = get_portstation_data_dir()?;
    let directory = data_dir.join("downloads").join(&safe_id);
    if !directory.is_dir() {
        return Err("Todavía no existe una carpeta de descarga para este port".to_string());
    }
    open_directory_in_os(&directory)
}

#[tauri::command]
fn open_game_folder(executable_path: String) -> Result<(), String> {
    let executable = Path::new(&executable_path);
    let directory = executable
        .parent()
        .filter(|path| path.is_dir())
        .ok_or_else(|| "No se encontró la carpeta del ejecutable asignado".to_string())?;
    open_directory_in_os(directory)
}

const LOCAL_PROJECT_MANIFEST_FILENAME: &str = ".portstation-project.json";
const LOCAL_EXE_LINKS_FILENAME: &str = ".portstation-links.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct LocalProjectManifest {
    project_id: String,
    #[serde(default)]
    game_id: Option<String>,
    #[serde(default)]
    version: Option<String>,
}

fn write_local_project_manifest(
    dir: &Path,
    project_id: &str,
    game_id: Option<&str>,
    version: Option<&str>,
) -> Result<(), String> {
    let manifest = LocalProjectManifest {
        project_id: project_id.to_string(),
        game_id: game_id.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
        version: version.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
    };
    let json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Error serializando manifiesto local: {}", e))?;
    std::fs::write(dir.join(LOCAL_PROJECT_MANIFEST_FILENAME), json)
        .map_err(|e| format!("No se pudo guardar {}: {}", LOCAL_PROJECT_MANIFEST_FILENAME, e))
}

fn write_local_exe_link(
    exe_path: &Path,
    project_id: &str,
    game_id: Option<&str>,
    version: Option<&str>,
) -> Result<(), String> {
    let parent = exe_path
        .parent()
        .ok_or_else(|| "La ruta del ejecutable no tiene una carpeta contenedora válida".to_string())?;
    let exe_name = exe_path
        .file_name()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "No se pudo obtener el nombre del ejecutable".to_string())?;
    if !parent.exists() {
        return Err(format!("La carpeta no existe: {}", parent.display()));
    }
    let links_path = parent.join(LOCAL_EXE_LINKS_FILENAME);
    let mut map: HashMap<String, LocalProjectManifest> = if links_path.is_file() {
        std::fs::read_to_string(&links_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    } else {
        HashMap::new()
    };
    map.insert(
        exe_name,
        LocalProjectManifest {
            project_id: project_id.to_string(),
            game_id: game_id.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
            version: version.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
        },
    );
    let json = serde_json::to_string_pretty(&map)
        .map_err(|e| format!("Error serializando vínculos locales: {}", e))?;
    std::fs::write(&links_path, json)
        .map_err(|e| format!("No se pudo guardar {}: {}", LOCAL_EXE_LINKS_FILENAME, e))
}

/// Manifests written before 0.1.9 used one project id for the whole CPS-1/CPS-2
/// collection; their game id still identifies the right entry.
fn resolve_manifest_project(
    registry: &EmbeddedSeedRegistry,
    manifest: &LocalProjectManifest,
) -> Option<crate::core::models::Project> {
    registry.find_project(&manifest.project_id).or_else(|| {
        let game_id = manifest.game_id.as_deref()?;
        registry
            .list_all_projects()
            .into_iter()
            .find(|project| project.game_id == game_id)
    })
}

fn find_local_project_manifest(
    candidate_path: &Path,
    root: &Path,
) -> Option<(LocalProjectManifest, PathBuf)> {
    let parent = candidate_path.parent()?;
    if let Some(exe_name) = candidate_path.file_name().and_then(|s| s.to_str()).map(|s| s.to_lowercase()) {
        let links_path = parent.join(LOCAL_EXE_LINKS_FILENAME);
        if links_path.is_file() {
            if let Ok(raw) = std::fs::read_to_string(&links_path) {
                if let Ok(map) = serde_json::from_str::<HashMap<String, LocalProjectManifest>>(&raw) {
                    if let Some(entry) = map.get(&exe_name) {
                        return Some((entry.clone(), parent.to_path_buf()));
                    }
                }
            }
        }
    }

    let canon_root = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let mut current = parent;
    loop {
        let canon_curr = std::fs::canonicalize(current).unwrap_or_else(|_| current.to_path_buf());
        if canon_curr == canon_root || !canon_curr.starts_with(&canon_root) {
            break;
        }
        let manifest_path = current.join(LOCAL_PROJECT_MANIFEST_FILENAME);
        if manifest_path.is_file() {
            if let Ok(raw) = std::fs::read_to_string(&manifest_path) {
                if let Ok(parsed) = serde_json::from_str::<LocalProjectManifest>(&raw) {
                    return Some((parsed, current.to_path_buf()));
                }
            }
        }
        current = current.parent()?;
    }
    None
}

#[tauri::command]
fn link_installation_to_project(
    executable_path: String,
    project_id: String,
    game_id: String,
    version: Option<String>,
    state: State<AppState>,
) -> Result<(), String> {
    let exe_path = Path::new(&executable_path);
    write_local_exe_link(exe_path, &project_id, Some(&game_id), version.as_deref())?;
    // The scanner keeps the executable stored in the library, so an explicit link has
    // to replace it or the previous one would win on the next scan.
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.save_installation(&Installation {
        id: project_id.clone(),
        game_id,
        project_id,
        executable_path: executable_path.clone(),
        working_dir: exe_path
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
        status: MatchStatus::USER_CONFIRMED,
        sha256: None,
        detected_version: version,
    })
    .map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn extract_catalog_package(
    archive_path: String,
    project_id: String,
    target_dir: Option<String>,
    game_id: Option<String>,
    version: Option<String>,
) -> Result<ExtractedPackage, String> {
    let archive = Path::new(&archive_path);
    if !archive.is_file() {
        return Err(format!("No se encontró el archivo descargado: {}", archive.display()));
    }

    let safe_id = safe_path_component(&project_id);
    let dest_dir = if let Some(trimmed) = target_dir.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        expand_tilde_path(trimmed).join(&safe_id)
    } else if let Some(parent) = archive.parent() {
        parent.join(&safe_id)
    } else {
        return Err("No se pudo determinar la carpeta de destino para extraer".to_string());
    };

    let lower = archive
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let allowed_executables = EmbeddedSeedRegistry::new()
        .find_project(&project_id)
        .map(|p| p.detection.executables)
        .unwrap_or_default();

    let extracted = |scripts: Vec<String>| {
        Ok(ExtractedPackage {
            path: dest_dir.to_string_lossy().to_string(),
            scripts,
        })
    };

    if lower.ends_with(".appimage") {
        std::fs::create_dir_all(&dest_dir)
            .map_err(|e| format!("No se pudo crear la carpeta de destino: {}", e))?;
        let fname = archive
            .file_name()
            .ok_or_else(|| "Nombre de AppImage inválido".to_string())?;
        let dest_file = dest_dir.join(fname);
        std::fs::copy(archive, &dest_file)
            .map_err(|e| format!("No se pudo copiar el AppImage a la biblioteca: {}", e))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut perms = std::fs::metadata(&dest_file)
                .map_err(|e| format!("No se pudieron leer permisos: {}", e))?
                .permissions();
            perms.set_mode(0o755);
            std::fs::set_permissions(&dest_file, perms)
                .map_err(|e| format!("No se pudieron aplicar permisos de ejecución: {}", e))?;
        }
        let _ = write_local_project_manifest(&dest_dir, &project_id, game_id.as_deref(), version.as_deref());
        return extracted(Vec::new());
    }

    if lower.ends_with(".zip") {
        let scripts = inspect_archive_safety(archive, &lower, &allowed_executables)?;
        std::fs::create_dir_all(&dest_dir)
            .map_err(|e| format!("No se pudo crear la carpeta de destino: {}", e))?;
        #[cfg(target_os = "windows")]
        {
            let tar_res = hidden_command("tar.exe")
                .arg("-xf")
                .arg(archive)
                .arg("-C")
                .arg(&dest_dir)
                .output();
            if let Ok(out) = tar_res {
                if out.status.success() {
                    let _ = write_local_project_manifest(&dest_dir, &project_id, game_id.as_deref(), version.as_deref());
                    return extracted(scripts);
                }
            }
            let ps_out = hidden_command("powershell.exe")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "Expand-Archive -LiteralPath $env:PORTSTATION_ARCHIVE -DestinationPath $env:PORTSTATION_DEST -Force -ErrorAction Stop",
                ])
                // `-Command` never fills $args; the environment also avoids quoting issues.
                .env("PORTSTATION_ARCHIVE", archive)
                .env("PORTSTATION_DEST", &dest_dir)
                .output()
                .map_err(|e| format!("No se pudo ejecutar PowerShell para extraer el ZIP: {}", e))?;
            if !ps_out.status.success() {
                let err_msg = String::from_utf8_lossy(&ps_out.stderr);
                return Err(format!("Error extrayendo ZIP: {}", err_msg.trim()));
            }
            let _ = write_local_project_manifest(&dest_dir, &project_id, game_id.as_deref(), version.as_deref());
            return extracted(scripts);
        }
        #[cfg(not(target_os = "windows"))]
        {
            let unzip_res = hidden_command("unzip")
                .arg("-o")
                .arg(archive)
                .arg("-d")
                .arg(&dest_dir)
                .output();
            if let Ok(out) = unzip_res {
                if out.status.success() {
                    let _ = write_local_project_manifest(&dest_dir, &project_id, game_id.as_deref(), version.as_deref());
                    return extracted(scripts);
                }
            }
            let tar_out = hidden_command("tar")
                .arg("-xf")
                .arg(archive)
                .arg("-C")
                .arg(&dest_dir)
                .output()
                .map_err(|e| format!("No se pudo extraer el ZIP (falta unzip/tar): {}", e))?;
            if !tar_out.status.success() {
                let err_msg = String::from_utf8_lossy(&tar_out.stderr);
                return Err(format!("Error extrayendo ZIP: {}", err_msg.trim()));
            }
            let _ = write_local_project_manifest(&dest_dir, &project_id, game_id.as_deref(), version.as_deref());
            return extracted(scripts);
        }
    }

    if lower.ends_with(".tar.gz")
        || lower.ends_with(".tgz")
        || lower.ends_with(".tar.xz")
        || lower.ends_with(".tar.bz2")
        || lower.ends_with(".tar.zst")
    {
        let scripts = inspect_archive_safety(archive, &lower, &allowed_executables)?;
        std::fs::create_dir_all(&dest_dir)
            .map_err(|e| format!("No se pudo crear la carpeta de destino: {}", e))?;
        let tar_bin = if cfg!(target_os = "windows") { "tar.exe" } else { "tar" };
        let tar_out = hidden_command(tar_bin)
            .arg("-xf")
            .arg(archive)
            .arg("-C")
            .arg(&dest_dir)
            .output()
            .map_err(|e| format!("No se pudo ejecutar tar para extraer el archivo: {}", e))?;
        if !tar_out.status.success() {
            let err_msg = String::from_utf8_lossy(&tar_out.stderr);
            return Err(format!("Error extrayendo paquete tar: {}", err_msg.trim()));
        }
        let _ = write_local_project_manifest(&dest_dir, &project_id, game_id.as_deref(), version.as_deref());
        return extracted(scripts);
    }

    Err("Formato no compatible para extracción automática (.7z, .rar o instaladores). Usa «Abrir carpeta» para extraerlo o instalarlo manualmente.".to_string())
}

pub fn expand_tilde_path(raw_path: &str) -> PathBuf {
    let trimmed = raw_path.trim();
    if trimmed == "~" {
        if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
            return PathBuf::from(home);
        }
    } else if let Some(rest) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix("~\\"))
    {
        if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(trimmed)
}

pub fn match_android_package_to_project(
    pkg_entry: &str,
    project: &crate::core::models::Project,
) -> bool {
    let (pkg_raw, label_raw) = pkg_entry.split_once('|').unwrap_or((pkg_entry, ""));
    let pkg = pkg_raw
        .trim()
        .trim_start_matches("package:")
        .to_ascii_lowercase();
    if pkg.is_empty()
        || pkg == "com.portstation.app"
        || pkg == "com.kraken.portstation"
        || pkg.starts_with("com.android.")
        || pkg.starts_with("com.google.")
        || pkg.starts_with("android.")
        || pkg.starts_with("com.qualcomm.")
        || pkg.starts_with("com.samsung.")
        || pkg.starts_with("com.sec.")
        || pkg.starts_with("com.miui.")
    {
        return false;
    }

    if !project
        .supported_platforms
        .iter()
        .any(|p| p.eq_ignore_ascii_case("android"))
    {
        return false;
    }

    let pkg_alnum: String = pkg.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    let segments: Vec<&str> = pkg.split('.').filter(|s| !s.is_empty()).collect();

    const IGNORED_SEGMENTS: [&str; 12] = [
        "com", "org", "net", "io", "github", "gitlab", "android", "app", "game", "port", "recomp",
        "libsdl",
    ];

    let mut project_tokens: Vec<String> = Vec::new();
    let clean_token = |raw: &str| -> String {
        raw.chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect::<String>()
            .to_ascii_lowercase()
    };

    let id_token = clean_token(
        project
            .id
            .trim_end_matches("-port")
            .trim_end_matches("-recomp"),
    );
    if id_token.len() >= 4 {
        project_tokens.push(id_token.clone());
    }

    let proj_name_token = clean_token(&project.name);
    if proj_name_token.len() >= 4 {
        project_tokens.push(proj_name_token.clone());
    }

    if let Some(repo_name) = project.repository.as_ref().and_then(|r| r.name.as_deref()) {
        let repo_token = clean_token(repo_name);
        if repo_token.len() >= 4 {
            project_tokens.push(repo_token);
        }
    }

    for exe in &project.detection.executables {
        let stem = exe
            .trim_end_matches(".exe")
            .trim_end_matches(".apk")
            .trim_end_matches(".AppImage");
        let exe_token = clean_token(stem);
        if exe_token.len() >= 3 && !IGNORED_SEGMENTS.contains(&exe_token.as_str()) {
            project_tokens.push(exe_token);
        }
    }

    let label_alnum = clean_token(label_raw);
    if label_alnum.len() >= 4 {
        if label_alnum == proj_name_token || label_alnum == id_token {
            return true;
        }
        if (proj_name_token.len() >= 6 && label_alnum.contains(&proj_name_token))
            || (id_token.len() >= 6 && label_alnum.contains(&id_token))
        {
            return true;
        }
    }

    for token in &project_tokens {
        if token.len() >= 6 && pkg_alnum.contains(token) {
            return true;
        }
        if segments.iter().any(|seg| {
            !IGNORED_SEGMENTS.contains(seg) && (*seg == token.as_str() || (token.len() >= 5 && seg.contains(token.as_str())))
        }) {
            return true;
        }
    }

    false
}

fn list_installed_android_packages() -> Vec<String> {
    let commands: [(&str, &[&str]); 3] = [
        ("pm", &["list", "packages", "-3"]),
        ("/system/bin/pm", &["list", "packages", "-3"]),
        ("cmd", &["package", "list", "packages", "-3"]),
    ];
    for (bin, args) in commands {
        if let Ok(output) = std::process::Command::new(bin).args(args).output() {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let pkgs: Vec<String> = stdout
                    .lines()
                    .filter_map(|line| line.trim().strip_prefix("package:"))
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect();
                if !pkgs.is_empty() {
                    return pkgs;
                }
            }
        }
    }
    Vec::new()
}

fn scan_android_installed_ports(
    registry: &EmbeddedSeedRegistry,
    state: &State<AppState>,
    extra_packages: Option<Vec<String>>,
) -> Vec<DetectedGameDTO> {
    let mut installed_pkgs = extra_packages.unwrap_or_default();
    for pkg in list_installed_android_packages() {
        if !installed_pkgs.iter().any(|existing| {
            existing.split('|').next().unwrap_or(existing).eq_ignore_ascii_case(&pkg)
        }) {
            installed_pkgs.push(pkg);
        }
    }
    let all_projects = registry.list_all_projects();
    let mut detected = Vec::new();

    for project in all_projects {
        if let Some(matched_entry) = installed_pkgs
            .iter()
            .find(|pkg| match_android_package_to_project(pkg, &project))
        {
            let clean_pkg = matched_entry
                .split('|')
                .next()
                .unwrap_or(matched_entry)
                .trim()
                .trim_start_matches("package:")
                .to_string();
            let game = registry.find_game(&project.game_id);
            let title = game
                .as_ref()
                .map(|g| g.title.clone())
                .unwrap_or_else(|| project.name.clone());
            let platform = game
                .as_ref()
                .map(|g| g.original_platforms.join(" / "))
                .unwrap_or_else(|| "Android".to_string());
            let year = game.as_ref().and_then(|g| g.release_year);
            let developer = game.as_ref().and_then(|g| g.developer.clone());
            let synopsis = game.as_ref().and_then(|g| g.synopsis.clone());
            let box_art_url = game.as_ref().and_then(|g| g.box_art_url.clone());
            let disc_art_url = game.as_ref().and_then(|g| g.disc_art_url.clone());
            let sub_games = game.as_ref().and_then(|g| g.sub_games.clone());

            if let Ok(db) = state.db.lock() {
                let inst = Installation {
                    id: project.id.clone(),
                    game_id: project.game_id.clone(),
                    project_id: project.id.clone(),
                    executable_path: clean_pkg.clone(),
                    working_dir: "Android APK Instalada".to_string(),
                    status: MatchStatus::VERIFIED,
                    sha256: None,
                    detected_version: None,
                };
                let _ = db.save_installation(&inst);
            }

            detected.push(DetectedGameDTO {
                id: project.game_id.clone(),
                title,
                original_platform: platform,
                release_year: year,
                developer,
                synopsis,
                box_art_url,
                disc_art_url,
                sub_games,
                project_title: project.name,
                method: project.method,
                status: MatchStatus::VERIFIED,
                author: project.author,
                author_avatar_url: project.author_avatar_url,
                port_art_url: project.port_art_url,
                repository_url: project.repository_url.or_else(|| {
                    project.repository.as_ref().map(|r| r.url.clone())
                }),
                features: project.features,
                technical_notes: project.technical_notes,
                executable_path: clean_pkg,
                install_path: "Android APK Instalada".to_string(),
                sha256: None,
                version: None,
            });
        }
    }
    detected
}

#[tauri::command(async)]
fn scan_and_match(
    root_path: String,
    android_packages: Option<Vec<String>>,
    windows_programs: Option<bool>,
    state: State<AppState>,
) -> Result<Vec<DetectedGameDTO>, String> {
    // On macOS and Linux the programs of Windows only appear when the user asks for them.
    let with_wine = windows_programs.unwrap_or(false);
    let registry = EmbeddedSeedRegistry::new();

    if cfg!(target_os = "android") || android_packages.is_some() {
        return Ok(scan_android_installed_ports(&registry, &state, android_packages));
    }

    let scanner = LocalFileScanner::new();
    let matcher = HeuristicMatcher::new(registry.list_all_projects());

    let root_buf = expand_tilde_path(&root_path);
    let root = root_buf.as_path();
    let self_exe_canon = std::env::current_exe().ok().and_then(|p| std::fs::canonicalize(p).ok());
    let candidates: Vec<CandidateFile> = scanner
        .scan_directory(root)?
        .into_iter()
        .filter(|cand| {
            if !port_scan::runs_here(&cand.filename, with_wine) {
                return false;
            }
            if let Some(ref self_exe) = self_exe_canon {
                if let Ok(c) = std::fs::canonicalize(&cand.path) {
                    if c == *self_exe {
                        return false;
                    }
                }
            }
            true
        })
        .collect();

    let mut best_matches: HashMap<String, (crate::core::matcher::MatchEvaluation, CandidateFile)> =
        HashMap::new();
    let mut manifest_versions: HashMap<String, Option<String>> = HashMap::new();

    for cand in &candidates {
        let cand_path = Path::new(&cand.path);
        let mut eval = if let Some((manifest, manifest_dir)) = find_local_project_manifest(cand_path, root) {
            if let Some(proj) = resolve_manifest_project(&registry, &manifest) {
                if manifest.version.is_some() {
                    manifest_versions.insert(proj.id.clone(), manifest.version.clone());
                }
                let in_root = cand_path.parent() == Some(manifest_dir.as_path());
                let score = if in_root { 105 } else { 95 };
                crate::core::matcher::MatchEvaluation {
                    status: MatchStatus::USER_CONFIRMED,
                    score,
                    matched_project_id: Some(proj.id),
                    matched_game_id: Some(proj.game_id),
                    evidence: vec!["Vinculado por manifiesto local .portstation-project.json".to_string()],
                }
            } else {
                matcher.evaluate_candidate(cand, None)
            }
        } else {
            matcher.evaluate_candidate(cand, None)
        };
        if eval.status == MatchStatus::UNKNOWN {
            eval = matcher.evaluate_candidate(cand, None);
        }
        if eval.status != MatchStatus::UNKNOWN {
            if let Some(proj_id) = &eval.matched_project_id {
                let should_replace = match best_matches.get(proj_id) {
                    Some((existing_eval, existing)) => {
                        (eval.score, port_scan::launch_rank(&cand.path))
                            > (existing_eval.score, port_scan::launch_rank(&existing.path))
                    }
                    None => true,
                };
                if should_replace {
                    best_matches.insert(proj_id.clone(), (eval, cand.clone()));
                }
            }
        }
    }

    // Mods and tools inside a recognized game match other projects by folder name alone.
    let game_dirs: Vec<PathBuf> = best_matches
        .values()
        .filter(|(eval, _)| eval.score >= 70)
        .filter_map(|(_, cand)| Path::new(&cand.path).parent().map(Path::to_path_buf))
        .filter(|dir| dir != root)
        .collect();
    best_matches.retain(|_, (eval, cand)| {
        eval.score >= 70 || !game_dirs.iter().any(|dir| Path::new(&cand.path).starts_with(dir))
    });

    let mut detected = Vec::new();

    for (proj_id, (eval, cand)) in &best_matches {
        if let Some(project) = registry.find_project(&proj_id) {
            let game = registry.find_game(&project.game_id);
            let title = game
                .as_ref()
                .map(|g| g.title.clone())
                .unwrap_or_else(|| project.name.clone());
            let platform = game
                .as_ref()
                .map(|g| g.original_platforms.join(" / "))
                .unwrap_or_else(|| "PC".to_string());
            let year = game.as_ref().and_then(|g| g.release_year);
            let developer = game.as_ref().and_then(|g| g.developer.clone());
            let synopsis = game.as_ref().and_then(|g| g.synopsis.clone());
            let box_art_url = game.as_ref().and_then(|g| g.box_art_url.clone());
            let disc_art_url = game.as_ref().and_then(|g| g.disc_art_url.clone());
            let sub_games = game.as_ref().and_then(|g| g.sub_games.clone());

            let exec_path = PathBuf::from(&cand.path);
            let mut final_exec_path = cand.path.clone();
            let mut final_working_dir = exec_path
                .parent()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|| root_path.clone());
            let mut final_status = eval.status.clone();
            let mut saved_version: Option<String> = None;

            // If an existing installation is saved with a valid executable, preserve it
            if let Ok(db) = state.db.lock() {
                if let Ok(saved_list) = db.list_installations() {
                    if let Some(existing) = saved_list.into_iter().find(|i| &i.id == proj_id) {
                        // An installer picked by an older scan gives way to the game itself.
                        // So does the build of another system when there is one for macOS.
                        let is_app = |path: &str| path.to_lowercase().ends_with(".app");
                        let keep = (existing.status == MatchStatus::USER_CONFIRMED
                            || port_scan::launch_rank(&existing.executable_path) > 0
                            || port_scan::launch_rank(&cand.path) == 0)
                            && (!is_app(&cand.path) || is_app(&existing.executable_path))
                            && port_scan::runs_here(&existing.executable_path, with_wine);
                        if keep && Path::new(&existing.executable_path).exists() {
                            final_exec_path = existing.executable_path;
                            final_working_dir = existing.working_dir;
                            final_status = existing.status;
                            saved_version = existing.detected_version;
                        }
                    }
                }
            }

            let detected_ver = manifest_versions
                .get(proj_id)
                .cloned()
                .flatten()
                .or(saved_version);

            let inst = Installation {
                id: proj_id.clone(),
                game_id: project.game_id.clone(),
                project_id: proj_id.clone(),
                executable_path: final_exec_path.clone(),
                working_dir: final_working_dir.clone(),
                status: final_status.clone(),
                sha256: None,
                detected_version: detected_ver.clone(),
            };

            // Persist to local SQLite
            if let Ok(db) = state.db.lock() {
                let _ = db.save_installation(&inst);
            }

            detected.push(DetectedGameDTO {
                id: project.game_id.clone(),
                title,
                original_platform: platform,
                release_year: year,
                developer,
                synopsis,
                box_art_url,
                disc_art_url,
                sub_games,
                project_title: project.name,
                method: project.method,
                status: final_status,
                author: project.author,
                author_avatar_url: project.author_avatar_url,
                port_art_url: project.port_art_url,
                repository_url: project.repository_url,
                features: project.features,
                technical_notes: project.technical_notes,
                executable_path: final_exec_path,
                install_path: final_working_dir,
                sha256: None,
                version: detected_ver,
            });
        }
    }

    // Identify unmatched folders containing candidate executables
    let recognized: Vec<PathBuf> =
        best_matches.values().map(|(_, cand)| PathBuf::from(&cand.path)).collect();
    let mut unmatched_by_folder: std::collections::BTreeMap<PathBuf, Vec<CandidateFile>> =
        Default::default();
    for cand in candidates {
        if let Some(folder) = port_scan::unrecognized_game(Path::new(&cand.path), root, &recognized) {
            unmatched_by_folder.entry(folder).or_default().push(cand);
        }
    }

    let saved_unmatched: HashMap<String, Installation> = state
        .db
        .lock()
        .ok()
        .and_then(|db| db.list_installations().ok())
        .unwrap_or_default()
        .into_iter()
        .filter(|inst| {
            inst.id.starts_with("unidentified-")
                && port_scan::runs_here(&inst.executable_path, with_wine)
                && Path::new(&inst.executable_path).exists()
        })
        .map(|inst| (inst.id.clone(), inst))
        .collect();

    let mut used_ids = std::collections::HashSet::new();
    let all_projects = registry.list_all_projects();
    for (folder, cands) in unmatched_by_folder {
        let folder_name = folder
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Desconocido")
            .to_string();

        let mut best_cand: Option<&CandidateFile> = None;
        let mut best_cand_score = 0;

        for c in &cands {
            let mut score = 10 + 25 * i32::from(port_scan::launch_rank(&c.path));
            let c_path = Path::new(&c.path);
            if c_path.parent() == Some(&folder) {
                score += 50; // Direct child of the game folder
            }
            let c_lower = c.filename.to_lowercase();
            let f_lower = folder_name.to_lowercase();
            let base_name = c_lower.replace(".exe", "").replace(".app", "");
            if base_name.len() > 3 && f_lower.contains(&base_name) {
                score += 30; // Matches folder name
            }
            if score > best_cand_score {
                best_cand_score = score;
                best_cand = Some(c);
            }
        }

        if let Some(chosen) = best_cand {
            let slug: String = folder_name
                .to_lowercase()
                .chars()
                .map(|c| if c.is_alphanumeric() { c } else { '-' })
                .collect();
            let mut unverified_id = format!("unidentified-{}", slug);
            let mut copy = 2;
            while !used_ids.insert(unverified_id.clone()) {
                unverified_id = format!("unidentified-{slug}-{copy}");
                copy += 1;
            }
            let title = if folder.is_file() || folder == Path::new(&chosen.path) {
                folder.file_stem().map(|n| n.to_string_lossy().to_string())
            } else {
                None
            }
            .unwrap_or_else(|| folder_name.clone());
            // The name of a catalogued game is enough for its cover, not to identify the port.
            let key = covers::title_key(&covers::clean_port_name(&title));
            let namesake = all_projects
                .iter()
                .filter_map(|project| registry.find_game(&project.game_id))
                .find(|game| key.len() >= 4 && covers::title_key(&game.title) == key);
            // Honor the executable the user picked by hand for this folder.
            let chosen_exe = saved_unmatched
                .get(&unverified_id)
                .map(|inst| inst.executable_path.clone())
                .unwrap_or_else(|| chosen.path.clone());
            let chosen_path = PathBuf::from(&chosen_exe);
            let working_dir = chosen_path
                .parent()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|| root_path.clone());

            detected.push(DetectedGameDTO {
                id: unverified_id,
                title,
                original_platform: "Sin Catalogar".to_string(),
                release_year: None,
                developer: None,
                synopsis: Some(match &namesake {
                    Some(game) => format!("Parece ser «{}», pero no se sabe qué port es. Puedes vincularlo a su ficha del catálogo.", game.title),
                    None => "Puerto nativo o ejecutable detectado en la carpeta de ports. Puedes vincularlo a un proyecto oficial o registrarlo en GitHub.".to_string(),
                }),
                box_art_url: namesake.and_then(|game| game.box_art_url),
                disc_art_url: None,
                sub_games: None,
                project_title: "Proyecto no catalogado".to_string(),
                method: PortMethod::UNKNOWN,
                status: MatchStatus::UNKNOWN,
                author: Some("Comunidad / No identificado".to_string()),
                author_avatar_url: None,
                port_art_url: None,
                repository_url: None,
                features: vec![
                    "Detectado por escaneo de binario".to_string(),
                    "Listo para vincular o registrar".to_string(),
                ],
                technical_notes: Some(format!("Ruta del ejecutable: {}", chosen_exe)),
                executable_path: chosen_exe,
                install_path: working_dir,
                sha256: None,
                version: None,
            });
        }
    }

    Ok(detected)
}

#[tauri::command]
fn list_saved_installations(state: State<AppState>) -> Result<Vec<Installation>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.list_installations().map_err(|e| e.to_string())
}

#[tauri::command]
fn update_game_executable(
    id: String,
    executable_path: String,
    state: State<AppState>,
) -> Result<(), String> {
    let p = Path::new(&executable_path);
    let working_dir = p
        .parent()
        .map(|d| d.to_string_lossy().to_string())
        .unwrap_or_default();

    let db = state.db.lock().map_err(|e| e.to_string())?;
    let updated = db
        .update_executable_path(&id, &executable_path, &working_dir)
        .map_err(|e| e.to_string())?;
    if updated > 0 {
        return Ok(());
    }
    // Games the scanner could not identify have no library row until now.
    db.save_installation(&Installation {
        id: id.clone(),
        game_id: id.clone(),
        project_id: id,
        executable_path,
        working_dir,
        status: MatchStatus::UNKNOWN,
        sha256: None,
        detected_version: None,
    })
    .map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn launch_game(
    app: tauri::AppHandle,
    executable_path: String,
    working_dir: String,
    launch_args: Option<Vec<String>>,
    use_wine: Option<bool>,
    wine_binary: Option<String>,
) -> Result<u32, String> {
    if cfg!(target_os = "android") {
        let pkg = executable_path
            .trim()
            .trim_start_matches("package:")
            .to_string();
        if pkg.is_empty()
            || !pkg
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
        {
            return Err(format!("Paquete de Android inválido: {}", executable_path));
        }
        let child = std::process::Command::new("monkey")
            .args(["-p", &pkg, "-c", "android.intent.category.LAUNCHER", "1"])
            .spawn()
            .or_else(|_| {
                std::process::Command::new("/system/bin/monkey")
                    .args(["-p", &pkg, "-c", "android.intent.category.LAUNCHER", "1"])
                    .spawn()
            })
            .map_err(|e| format!("No se pudo lanzar el APK {}: {}", pkg, e))?;
        let pid = child.id();
        let app_handle = app.clone();
        std::thread::spawn(move || {
            use tauri::Emitter;
            std::thread::sleep(std::time::Duration::from_secs(3));
            let _ = app_handle.emit("game-exited", pid);
        });
        return Ok(pid);
    }

    let runner = if use_wine.unwrap_or(false) {
        let bin = wine_binary
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("wine")
            .to_string();
        LaunchRunner::Wine {
            wine_binary: bin,
            prefix: None,
        }
    } else {
        LaunchRunner::Native
    };
    let args = launch_args.unwrap_or_default();

    padplus::start_before_game(&app);
    launch_and_watch(
        &app,
        Path::new(&executable_path),
        Path::new(&working_dir),
        &args,
        &runner,
    )
}

/// Starts a game, tells the interface when it closes and brings PortStation back.
pub(crate) fn launch_and_watch(
    app: &tauri::AppHandle,
    executable: &Path,
    working_dir: &Path,
    args: &[String],
    runner: &LaunchRunner,
) -> Result<u32, String> {
    use tauri::Emitter;

    let mut child = SafeProcessLauncher::new().launch_child(executable, working_dir, args, runner)?;
    let pid = child.id();
    let app_handle = app.clone();

    std::thread::spawn(move || {
        let started = std::time::Instant::now();
        let failed = child.wait().map_or(true, |status| !status.success());
        if failed && started.elapsed() < std::time::Duration::from_secs(8) {
            let _ = app_handle.emit("game-start-failed", pid);
        }
        let _ = app_handle.emit("game-exited", pid);
        #[cfg(desktop)]
        {
            use tauri::Manager;
            if let Some(window) = app_handle.get_webview_window("main") {
                let _ = window.set_focus();
            }
        }
    });

    Ok(pid)
}

#[tauri::command(async)]
fn pick_folder(
    app: tauri::AppHandle,
    default_path: Option<String>,
) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let mut builder = app.dialog().file();
        if let Some(ref d) = default_path {
            let expanded = expand_tilde_path(d);
            if expanded.is_dir() {
                builder = builder.set_directory(expanded);
            }
        }
        let res = builder.blocking_pick_folder();
        return Ok(res.map(|p| p.to_string()));
    }
    #[cfg(mobile)]
    {
        let _ = (app, default_path);
        Err("En Android puedes escribir o editar la ruta manualmente en Configuración → Carpetas de la Biblioteca.".to_string())
    }
}

#[tauri::command(async)]
fn pick_executable(
    app: tauri::AppHandle,
    default_path: Option<String>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    #[allow(unused_mut)]
    let mut builder = app.dialog().file();
    // On macOS a filter would leave the applications (.app) out.
    #[cfg(target_os = "macos")]
    {
        builder = builder.set_directory("/Applications");
    }
    #[cfg(not(target_os = "macos"))]
    {
        builder = builder
            .add_filter(
                "Ejecutables (*.exe, *.bat, *.cmd, *.AppImage, *.sh, *.elf)",
                &["exe", "bat", "cmd", "AppImage", "appimage", "sh", "bin", "elf"],
            )
            .add_filter("Todos los archivos (incluye binarios ELF sin extensión)", &["*"]);
    }
    #[cfg(desktop)]
    if let Some(ref d) = default_path {
        let expanded = expand_tilde_path(d);
        if expanded.is_dir() {
            builder = builder.set_directory(expanded);
        }
    }
    #[cfg(mobile)]
    let _ = default_path;
    let res = builder.blocking_pick_file();
    Ok(res.map(|p| p.to_string()))
}

#[tauri::command(async)]
fn pick_image_file(
    app: tauri::AppHandle,
    default_path: Option<String>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    #[allow(unused_mut)]
    let mut builder = app.dialog().file().add_filter(
        "Imágenes (*.png, *.jpg, *.jpeg, *.webp)",
        &["png", "jpg", "jpeg", "webp"],
    );
    #[cfg(desktop)]
    if let Some(ref d) = default_path {
        let expanded = expand_tilde_path(d);
        if expanded.is_dir() {
            builder = builder.set_directory(expanded);
        }
    }
    #[cfg(mobile)]
    let _ = default_path;
    let Some(picked) = builder.blocking_pick_file() else {
        return Ok(None);
    };
    match picked.as_path() {
        Some(path) => import_artwork(path).map(Some),
        None => Ok(Some(picked.to_string())),
    }
}

fn artwork_dir() -> Result<PathBuf, String> {
    let dir = get_portstation_data_dir()?.join("artwork");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear la carpeta de carátulas: {}", e))?;
    Ok(dir)
}

/// Copies a picked image into PortStation's own folder, the only one the web view is
/// allowed to read. The cover also survives if the original file is moved.
fn import_artwork(source: &Path) -> Result<String, String> {
    const MAX_ARTWORK_BYTES: u64 = 25 * 1024 * 1024;
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .filter(|e| matches!(e.as_str(), "png" | "jpg" | "jpeg" | "webp"))
        .ok_or_else(|| "Formato de imagen no compatible.".to_string())?;
    let size = std::fs::metadata(source).map_err(|e| e.to_string())?.len();
    if size > MAX_ARTWORK_BYTES {
        return Err("La imagen supera el límite de 25 MB.".to_string());
    }
    let target = artwork_dir()?.join(format!("{}.{}", compute_sha256_of_file(source)?, ext));
    if !target.exists() {
        std::fs::copy(source, &target)
            .map_err(|e| format!("No se pudo copiar la carátula: {}", e))?;
    }
    Ok(target.to_string_lossy().to_string())
}


#[tauri::command]
fn update_game_artwork(
    game_id: String,
    box_art_url: Option<String>,
    disc_art_url: Option<String>,
    port_art_url: Option<String>,
) -> Result<(), String> {
    let _catalog_guard = lock_catalog();
    let dir = get_portstation_data_dir()?;
    let file_path = dir.join("ports_db.json");

    if !file_path.exists() {
        let _ = std::fs::create_dir_all(&dir);
        let embedded = include_str!("../ports_db.json");
        let _ = std::fs::write(&file_path, embedded);
    }

    let content = std::fs::read_to_string(&file_path).map_err(|e| e.to_string())?;
    let mut parsed: serde_json::Value =
        serde_json::from_str(&content).map_err(|e| e.to_string())?;

    if let Some(games) = parsed.get_mut("games").and_then(|g| g.as_array_mut()) {
        for entry in games {
            if entry.get("id").and_then(|i| i.as_str()) == Some(&game_id) {
                if let Some(ref b) = box_art_url {
                    entry["box_art_url"] = if b.trim().is_empty() {
                        serde_json::Value::Null
                    } else {
                        serde_json::Value::String(b.trim().to_string())
                    };
                }
                if let Some(ref d) = disc_art_url {
                    entry["disc_art_url"] = if d.trim().is_empty() {
                        serde_json::Value::Null
                    } else {
                        serde_json::Value::String(d.trim().to_string())
                    };
                }
                if let Some(ref p) = port_art_url {
                    if let Some(proj) = entry.get_mut("project").and_then(|pr| pr.as_object_mut()) {
                        let val = if p.trim().is_empty() {
                            serde_json::Value::Null
                        } else {
                            serde_json::Value::String(p.trim().to_string())
                        };
                        proj.insert("port_art_url".to_string(), val);
                    }
                }
            }
        }
    }

    let updated_json = serde_json::to_string_pretty(&parsed).map_err(|e| e.to_string())?;
    write_catalog_file(&dir, &updated_json)
}

#[tauri::command]
fn update_game_metadata(
    game_id: String,
    title: String,
    project_title: String,
    original_platform: String,
    release_year: Option<u32>,
    developer: Option<String>,
    author: Option<String>,
    method: String,
    repository_url: Option<String>,
    synopsis: Option<String>,
    technical_notes: Option<String>,
    features: Option<Vec<String>>,
) -> Result<(), String> {
    // Unknown scanned games belong to the user's private library metadata,
    // persisted by the frontend, not to the shared Explore catalog. Only keep
    // an unidentified entry in the local catalog when it is a real community
    // port with a valid GitHub repository.
    let parsed_method = serde_json::from_str::<PortMethod>(&format!("\"{}\"", method))
        .unwrap_or(PortMethod::UNKNOWN);
    if game_id.starts_with("unidentified-")
        && !is_explorable_port(&parsed_method, repository_url.as_deref())
    {
        return Ok(());
    }

    let _catalog_guard = lock_catalog();
    let dir = get_portstation_data_dir()?;
    let file_path = dir.join("ports_db.json");

    if !file_path.exists() {
        let _ = std::fs::create_dir_all(&dir);
        let embedded = include_str!("../ports_db.json");
        let _ = std::fs::write(&file_path, embedded);
    }

    let content = std::fs::read_to_string(&file_path).map_err(|e| e.to_string())?;
    let mut parsed: serde_json::Value =
        serde_json::from_str(&content).map_err(|e| e.to_string())?;

    if let Some(games) = parsed.get_mut("games").and_then(|g| g.as_array_mut()) {
        let mut found = false;
        for entry in games.iter_mut() {
            if entry.get("id").and_then(|i| i.as_str()) == Some(&game_id) {
                found = true;
                entry["user_edited"] = serde_json::Value::Bool(true);
                entry["title"] = serde_json::Value::String(title.clone());
                entry["original_platforms"] = serde_json::json!([original_platform]);
                entry["release_year"] = match release_year {
                    Some(y) => serde_json::json!(y),
                    None => serde_json::Value::Null,
                };
                entry["developer"] = match &developer {
                    Some(d) => serde_json::Value::String(d.clone()),
                    None => serde_json::Value::Null,
                };
                entry["synopsis"] = match &synopsis {
                    Some(s) => serde_json::Value::String(s.clone()),
                    None => serde_json::Value::Null,
                };
                if let Some(proj) = entry.get_mut("project").and_then(|pr| pr.as_object_mut()) {
                    proj.insert(
                        "name".to_string(),
                        serde_json::Value::String(project_title.clone()),
                    );
                    proj.insert(
                        "method".to_string(),
                        serde_json::Value::String(method.clone()),
                    );
                    if let Some(ref a) = author {
                        proj.insert("author".to_string(), serde_json::Value::String(a.clone()));
                    }
                    if let Some(ref r) = repository_url {
                        let provider = if r.contains("github.com") {
                            "github"
                        } else {
                            "web"
                        };
                        proj.insert(
                            "repository".to_string(),
                            serde_json::json!({
                                "name": project_title,
                                "owner": author.as_deref().unwrap_or(""),
                                "provider": provider,
                                "url": r
                            }),
                        );
                    }
                    if let Some(ref t) = technical_notes {
                        proj.insert(
                            "technical_notes".to_string(),
                            serde_json::Value::String(t.clone()),
                        );
                    }
                    if let Some(ref f) = features {
                        proj.insert("features".to_string(), serde_json::json!(f));
                    }
                }
                break;
            }
        }

        if !found {
            let provider = if repository_url
                .as_deref()
                .unwrap_or("")
                .contains("github.com")
            {
                "github"
            } else {
                "web"
            };
            let new_entry = serde_json::json!({
                "id": game_id,
                "user_edited": true,
                "title": title,
                "original_platforms": [original_platform],
                "release_year": release_year,
                "developer": developer,
                "synopsis": synopsis,
                "box_art_url": null,
                "disc_art_url": null,
                "sub_games": null,
                "project": {
                    "id": game_id,
                    "name": project_title,
                    "method": method,
                    "repository": repository_url.as_ref().map(|url| serde_json::json!({
                        "name": project_title,
                        "owner": author.as_deref().unwrap_or(""),
                        "provider": provider,
                        "url": url
                    })),
                    "requires_original_assets": true,
                    "author": author,
                    "author_avatar_url": null,
                    "port_art_url": null,
                    "features": features.unwrap_or_default(),
                    "technical_notes": technical_notes,
                    "detection": {
                        "executables": [],
                        "folder_patterns": [format!("*{}*", title)],
                        "known_hashes": [],
                        "verified": false
                    }
                }
            });
            games.push(new_entry);
        }
    }

    let updated_json = serde_json::to_string_pretty(&parsed).map_err(|e| e.to_string())?;
    write_catalog_file(&dir, &updated_json)
}

/// Big Picture fills the screen. On Android the app already does.
#[tauri::command]
fn set_window_fullscreen(window: tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    #[cfg(desktop)]
    window.set_fullscreen(enabled).map_err(|e| e.to_string())?;
    #[cfg(not(desktop))]
    let _ = (window, enabled);
    Ok(())
}

#[tauri::command]
fn open_browser(url: String) -> Result<(), String> {
    let clean_url = validate_safe_external_https_url(&url)?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", &clean_url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&clean_url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "android")]
    {
        std::process::Command::new("am")
            .args(["start", "-a", "android.intent.action.VIEW", "-d", &clean_url])
            .spawn()
            .or_else(|_| {
                std::process::Command::new("/system/bin/am")
                    .args(["start", "-a", "android.intent.action.VIEW", "-d", &clean_url])
                    .spawn()
            })
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(
        not(target_os = "windows"),
        not(target_os = "macos"),
        not(target_os = "android")
    ))]
    {
        std::process::Command::new("xdg-open")
            .arg(&clean_url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command(async)]
fn fetch_external_api(url: String) -> Result<String, String> {
    let host = extract_https_host(&url)
        .ok_or_else(|| "Solo se permiten consultas HTTPS a APIs autorizadas.".to_string())?;
    if !matches!(host.as_str(), "www.arcadeartwork.org" | "arcadeartwork.org") {
        return Err(format!(
            "Dominio no autorizado para fetch_external_api: {}",
            host
        ));
    }
    ureq::get(url.trim())
        .set("User-Agent", "PortStation")
        .timeout(std::time::Duration::from_secs(6))
        .call()
        .map_err(|e| e.to_string())?
        .into_string()
        .map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn get_executable_sha256(executable_path: String) -> Result<String, String> {
    let path = Path::new(&executable_path);
    if !path.exists() {
        return Err(format!("El archivo no existe: {}", executable_path));
    }
    compute_sha256_of_file(&station::program_path(&executable_path))
}

pub fn get_platform_info_internal() -> PlatformInfo {
    let os = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "android") {
        "android"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else {
        "linux"
    };

    let arch = if cfg!(target_arch = "x86_64") {
        "x64"
    } else if cfg!(target_arch = "aarch64") {
        "arm64"
    } else if cfg!(target_arch = "arm") {
        "arm"
    } else {
        "x86"
    };

    let is_steam_deck = if os == "linux" {
        std::env::var("SteamDeck").is_ok()
            || std::fs::read_to_string("/etc/os-release")
                .map(|content| {
                    let lc = content.to_ascii_lowercase();
                    lc.contains("steamdeck") || lc.contains("steamos")
                })
                .unwrap_or(false)
    } else {
        false
    };

    let display_name = match (os, is_steam_deck, arch) {
        ("windows", _, "x64") => "Windows (x86_64)".to_string(),
        ("windows", _, "arm64") => "Windows on ARM (ARM64)".to_string(),
        ("windows", _, _) => "Windows (x86)".to_string(),
        ("linux", true, _) => "SteamOS / Steam Deck (x86_64)".to_string(),
        ("linux", false, "x64") => "Linux Desktop (x86_64)".to_string(),
        ("linux", false, "arm64") => "Linux (ARM64)".to_string(),
        ("linux", false, _) => "Linux".to_string(),
        ("android", _, "arm64") => "Android (ARM64-v8a)".to_string(),
        ("android", _, _) => "Android".to_string(),
        ("macos", _, "arm64") => "macOS (Apple Silicon)".to_string(),
        ("macos", _, _) => "macOS (Intel x64)".to_string(),
        (other, _, _) => other.to_string(),
    };

    PlatformInfo {
        os: os.to_string(),
        arch: arch.to_string(),
        is_steam_deck,
        display_name,
    }
}

pub fn classify_app_asset(name: &str) -> &'static str {
    let lower = name.to_ascii_lowercase();

    if lower.ends_with(".sha256")
        || lower.ends_with(".sha1")
        || lower.ends_with(".md5")
        || lower.ends_with(".sig")
        || lower.ends_with(".blockmap")
        || lower.ends_with(".pdb")
        || lower.ends_with(".json")
        || lower.ends_with(".yml")
        || lower.ends_with(".yaml")
        || lower.contains("checksum")
    {
        return "auxiliary";
    }

    if lower.ends_with(".apk") || lower.ends_with(".aab") || lower.contains("android") {
        return "android";
    }

    if lower.ends_with(".dmg")
        || lower.ends_with(".pkg")
        || lower.contains("darwin")
        || lower.contains("macos")
        || lower.contains("osx")
    {
        return "macos";
    }

    if lower.ends_with(".appimage")
        || lower.ends_with(".deb")
        || lower.ends_with(".rpm")
        || lower.ends_with(".flatpak")
        || lower.contains("linux")
        || lower.contains("steamos")
        || lower.contains("steamdeck")
        || lower.ends_with(".tar.gz")
        || lower.ends_with(".tar.xz")
    {
        return "linux";
    }

    if lower.ends_with(".exe")
        || lower.ends_with(".msi")
        || lower.contains("win64")
        || lower.contains("win32")
        || lower.contains("win-x64")
        || lower.contains("windows")
        || lower.contains("setup")
    {
        return "windows";
    }

    if lower.ends_with(".zip") || lower.ends_with(".7z") {
        return "windows";
    }

    "other"
}

pub fn score_app_asset(name: &str, target_os: &str, target_arch: &str) -> i32 {
    let lower = name.to_ascii_lowercase();
    let mut score = 0;

    match target_os {
        "windows" => {
            if lower.ends_with(".exe") {
                score += 30;
                if lower.contains("setup") || lower.contains("installer") {
                    score += 10;
                }
            } else if lower.ends_with(".msi") {
                score += 25;
            } else if lower.ends_with(".zip") {
                score += 15;
            }

            if target_arch == "x64"
                && (lower.contains("x64")
                    || lower.contains("win64")
                    || lower.contains("x86_64")
                    || lower.contains("amd64"))
            {
                score += 20;
            } else if target_arch == "arm64"
                && (lower.contains("arm64") || lower.contains("aarch64"))
            {
                score += 20;
            }
        }
        "linux" => {
            if lower.ends_with(".appimage") {
                score += 35;
            } else if lower.ends_with(".deb") {
                score += 20;
            } else if lower.ends_with(".tar.gz") || lower.ends_with(".tar.xz") {
                score += 15;
            }

            if target_arch == "x64"
                && (lower.contains("x86_64")
                    || lower.contains("amd64")
                    || lower.contains("x64"))
            {
                score += 20;
            } else if target_arch == "arm64"
                && (lower.contains("aarch64") || lower.contains("arm64"))
            {
                score += 20;
            }
        }
        "android" => {
            if lower.ends_with(".apk") {
                score += 30;
            } else if lower.ends_with(".aab") {
                score += 15;
            }

            if target_arch == "arm64"
                && (lower.contains("arm64")
                    || lower.contains("v8a")
                    || lower.contains("universal"))
            {
                score += 20;
            } else if lower.contains("universal") {
                score += 15;
            }
        }
        "macos" => {
            if lower.ends_with(".dmg") {
                score += 30;
            } else if lower.ends_with(".pkg") {
                score += 20;
            }

            if target_arch == "arm64"
                && (lower.contains("arm64")
                    || lower.contains("apple-silicon")
                    || lower.contains("universal"))
            {
                score += 20;
            } else if target_arch == "x64"
                && (lower.contains("x64")
                    || lower.contains("x86_64")
                    || lower.contains("universal"))
            {
                score += 20;
            }
        }
        _ => {}
    }

    score
}

pub fn pick_best_asset_index(
    assets: &[AppUpdateAsset],
    target_os: &str,
    target_arch: &str,
) -> Option<usize> {
    if assets.is_empty() {
        return None;
    }
    let mut best_idx = 0;
    let mut best_score = i32::MIN;

    for (idx, asset) in assets.iter().enumerate() {
        let s = score_app_asset(&asset.name, target_os, target_arch);
        if s > best_score {
            best_score = s;
            best_idx = idx;
        }
    }
    Some(best_idx)
}

/// Extracts a semantic version from a release tag such as `v0.2.0`,
/// `windows-v2.6.0` or `beta-2026.10.24-88e912f`. Missing minor/patch
/// components are padded so `v0.2` is read as `0.2.0`.
fn parse_release_version(raw: &str) -> Option<semver::Version> {
    let start = raw.find(|c: char| c.is_ascii_digit())?;
    let candidate = raw[start..].trim();
    let (core, rest) = match candidate.find(|c| c == '-' || c == '+') {
        Some(idx) => (&candidate[..idx], &candidate[idx..]),
        None => (candidate, ""),
    };
    let mut parts: Vec<&str> = core.split('.').collect();
    if parts.iter().any(|p| p.is_empty() || !p.chars().all(|c| c.is_ascii_digit())) {
        return None;
    }
    while parts.len() < 3 {
        parts.push("0");
    }
    parts.truncate(3);
    semver::Version::parse(&format!("{}{}", parts.join("."), rest)).ok()
}

/// Compares two release versions following SemVer precedence, so a
/// pre-release (`0.2.0-rc1`) is older than its final release (`0.2.0`).
/// Returns `comparison_unavailable` when either side is not a version.
/// Unparseable versions are never considered older.
fn is_older_version(candidate: &str, reference: &str) -> bool {
    match (parse_release_version(candidate), parse_release_version(reference)) {
        (Some(candidate), Some(reference)) => candidate < reference,
        _ => false,
    }
}

pub fn compare_semver_strings(latest: &str, current: &str) -> &'static str {
    match (parse_release_version(latest), parse_release_version(current)) {
        (Some(l), Some(c)) if l > c => "update_available",
        (Some(_), Some(_)) => "up_to_date",
        _ => "comparison_unavailable",
    }
}

#[tauri::command]
fn get_platform_info() -> Result<PlatformInfo, String> {
    Ok(get_platform_info_internal())
}

#[tauri::command(async)]
fn check_app_update(
    repository_url: Option<String>,
    auth_token: Option<String>,
) -> Result<AppUpdateCheckResult, String> {
    let repo_url = repository_url
        .filter(|url| !url.trim().is_empty())
        .unwrap_or_else(|| "https://github.com/arsdaemonia-design/PortStation".to_string());

    let platform = get_platform_info_internal();
    let current_version = env!("CARGO_PKG_VERSION").to_string();

    let api_url = match github_repo_api_url(&repo_url) {
        Ok(url) => url,
        Err(e) => {
            return Ok(AppUpdateCheckResult {
                status: "error".to_string(),
                current_version,
                latest_version: None,
                release_name: None,
                release_notes: Some(format!("URL de repositorio inválida: {}", e)),
                published_at: None,
                html_url: None,
                platform,
                recommended_asset: None,
                windows_assets: Vec::new(),
                linux_assets: Vec::new(),
                android_assets: Vec::new(),
                macos_assets: Vec::new(),
                other_assets: Vec::new(),
            });
        }
    };

    let mut req = ureq::get(&api_url)
        .set("User-Agent", "PortStation")
        .set("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(12));

    if let Some(token) = auth_token.filter(|t| !t.trim().is_empty()) {
        if extract_https_host(&api_url).as_deref() == Some("api.github.com") {
            req = req.set("Authorization", &format!("Bearer {}", token.trim()));
        }
    }

    let response = match req.call() {
        Ok(resp) => match resp.into_string() {
            Ok(s) => s,
            Err(e) => return Err(format!("No se pudo leer la respuesta de GitHub: {}", e)),
        },
        Err(e) => {
            return Ok(AppUpdateCheckResult {
                status: "no_releases".to_string(),
                current_version,
                latest_version: None,
                release_name: None,
                release_notes: Some(format!("No se encontraron releases publicadas o accesibles: {}", e)),
                published_at: None,
                html_url: Some(repo_url),
                platform,
                recommended_asset: None,
                windows_assets: Vec::new(),
                linux_assets: Vec::new(),
                android_assets: Vec::new(),
                macos_assets: Vec::new(),
                other_assets: Vec::new(),
            });
        }
    };

    let releases: Vec<GitHubReleaseInfo> = match serde_json::from_str(&response) {
        Ok(r) => releases_for_version_display(r),
        Err(_) => {
            return Ok(AppUpdateCheckResult {
                status: "no_releases".to_string(),
                current_version,
                latest_version: None,
                release_name: None,
                release_notes: Some("No se encontraron releases públicas en GitHub.".to_string()),
                published_at: None,
                html_url: Some(repo_url),
                platform,
                recommended_asset: None,
                windows_assets: Vec::new(),
                linux_assets: Vec::new(),
                android_assets: Vec::new(),
                macos_assets: Vec::new(),
                other_assets: Vec::new(),
            });
        }
    };

    if releases.is_empty() {
        return Ok(AppUpdateCheckResult {
            status: "no_releases".to_string(),
            current_version,
            latest_version: None,
            release_name: None,
            release_notes: Some("El repositorio no cuenta con releases públicas publicadas.".to_string()),
            published_at: None,
            html_url: Some(repo_url),
            platform,
            recommended_asset: None,
            windows_assets: Vec::new(),
            linux_assets: Vec::new(),
            android_assets: Vec::new(),
            macos_assets: Vec::new(),
            other_assets: Vec::new(),
        });
    }

    let latest_release = &releases[0];
    let latest_tag = latest_release.tag_name.clone();

    let normalize = |v: &str| {
        v.trim()
            .trim_start_matches(|c| c == 'v' || c == 'V')
            .to_ascii_lowercase()
    };
    let current_norm = normalize(&current_version);
    let latest_norm = normalize(&latest_tag);

    let status = if current_norm == latest_norm {
        "up_to_date"
    } else if releases
        .iter()
        .filter(|release| release.prerelease == releases[0].prerelease)
        .position(|r| normalize(&r.tag_name) == current_norm)
        .is_some_and(|pos| pos > 0)
    {
        "update_available"
    } else {
        compare_semver_strings(&latest_norm, &current_norm)
    };

    let mut windows_assets = Vec::new();
    let mut linux_assets = Vec::new();
    let mut android_assets = Vec::new();
    let mut macos_assets = Vec::new();
    let mut other_assets = Vec::new();

    for asset in &latest_release.assets {
        let platform_category = classify_app_asset(&asset.name);
        let item = AppUpdateAsset {
            name: asset.name.clone(),
            download_url: asset.download_url.clone(),
            size_bytes: asset.size,
            sha256: asset.digest.as_deref().and_then(|digest| {
                digest
                    .strip_prefix("sha256:")
                    .map(|hash| hash.to_ascii_lowercase())
            }),
            platform: platform_category.to_string(),
            is_recommended: false,
        };

        match platform_category {
            "windows" => windows_assets.push(item),
            "linux" => linux_assets.push(item),
            "android" => android_assets.push(item),
            "macos" => macos_assets.push(item),
            _ => other_assets.push(item),
        }
    }

    let mut recommended_asset: Option<AppUpdateAsset> = None;
    let target_list = match platform.os.as_str() {
        "windows" => &mut windows_assets,
        "linux" => &mut linux_assets,
        "android" => &mut android_assets,
        "macos" => &mut macos_assets,
        _ => &mut other_assets,
    };

    if !target_list.is_empty() {
        let best_idx = pick_best_asset_index(target_list, &platform.os, &platform.arch);
        if let Some(idx) = best_idx {
            target_list[idx].is_recommended = true;
            recommended_asset = Some(target_list[idx].clone());
        }
    }

    Ok(AppUpdateCheckResult {
        status: status.to_string(),
        current_version,
        latest_version: Some(latest_tag),
        release_name: latest_release.name.clone(),
        release_notes: latest_release.body.clone(),
        published_at: latest_release.published_at.clone(),
        html_url: Some(latest_release.url.clone()),
        platform,
        recommended_asset,
        windows_assets,
        linux_assets,
        android_assets,
        macos_assets,
        other_assets,
    })
}

#[tauri::command(async)]
fn install_app_update(
    app: tauri::AppHandle,
    repository_url: String,
    download_url: String,
    expected_sha256: String,
) -> Result<(), String> {
    #[cfg(not(windows))]
    {
        let _ = (app, repository_url, download_url, expected_sha256);
        return Err("La instalación asistida solo está disponible para Windows por ahora.".to_string());
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use sha2::Digest;

        const MAX_UPDATE_SIZE: u64 = 256 * 1024 * 1024;
        let repo_path = repository_url
            .trim()
            .strip_prefix("https://github.com/")
            .ok_or_else(|| "El repositorio de actualización debe estar en GitHub.".to_string())?;
        let mut repo_parts = repo_path.split('/');
        let owner = repo_parts.next().unwrap_or_default();
        let repo = repo_parts.next().unwrap_or_default().trim_end_matches(".git");
        if owner.is_empty()
            || repo.is_empty()
            || repo_parts.next().is_some()
            || owner.chars().any(|c| matches!(c, '?' | '#' | '@' | ':'))
            || repo.chars().any(|c| matches!(c, '?' | '#' | '@' | ':'))
        {
            return Err("La URL del repositorio de actualización no es válida.".to_string());
        }

        let allowed_prefix = format!(
            "https://github.com/{}/{}/releases/download/",
            owner, repo
        );
        if !download_url.starts_with(&allowed_prefix)
            || download_url.contains('?')
            || download_url.contains('#')
        {
            return Err("El archivo no pertenece a una release del repositorio configurado.".to_string());
        }

        let expected_sha256 = expected_sha256.trim().to_ascii_lowercase();
        if expected_sha256.len() != 64
            || !expected_sha256
                .chars()
                .all(|c| c.is_ascii_hexdigit())
        {
            return Err("GitHub no proporcionó un SHA-256 válido para este archivo.".to_string());
        }

        let target_path = std::env::current_exe()
            .map_err(|e| format!("No se pudo localizar PortStation.exe: {}", e))?;
        let target_name = target_path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_default();
        if !target_name.eq_ignore_ascii_case("PortStation.exe") {
            return Err("La instalación asistida requiere que la aplicación se llame PortStation.exe. Usa la descarga manual para esta copia.".to_string());
        }
        let target_directory = target_path
            .parent()
            .ok_or_else(|| "No se pudo localizar la carpeta de PortStation.".to_string())?;

        let write_probe = target_directory.join(format!(
            ".portstation-update-write-check-{}.tmp",
            std::process::id()
        ));
        let probe_file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&write_probe)
            .map_err(|e| format!(
                "No tengo permiso para actualizar esta carpeta ({}). Descarga el ZIP y reemplaza PortStation.exe manualmente.",
                e
            ))?;
        drop(probe_file);
        let _ = std::fs::remove_file(&write_probe);

        let update_directory = get_portstation_data_dir()?.join("updates");
        std::fs::create_dir_all(&update_directory)
            .map_err(|e| format!("No se pudo preparar la carpeta temporal de actualización: {}", e))?;
        let update_path = update_directory.join(format!(
            "PortStation-{}.update.exe",
            std::process::id()
        ));

        let download_result = (|| -> Result<(), String> {
            let response = download_agent()
                .get(&download_url)
                .set("User-Agent", "PortStation")
                .call()
                .map_err(|e| format!("No se pudo descargar la actualización: {}", e))?;
            if !is_allowed_download_final_host(response.get_url()) {
                return Err("La actualización redirige a un dominio no autorizado.".to_string());
            }
            if response
                .header("Content-Length")
                .and_then(|length| length.parse::<u64>().ok())
                .is_some_and(|length| length > MAX_UPDATE_SIZE)
            {
                return Err("El archivo de actualización supera el límite permitido.".to_string());
            }

            let mut reader = response.into_reader();
            let mut file = std::fs::File::create(&update_path)
                .map_err(|e| format!("No se pudo crear el archivo temporal: {}", e))?;
            let mut hasher = sha2::Sha256::new();
            let mut total_bytes = 0u64;
            let mut buffer = [0u8; 64 * 1024];
            loop {
                let bytes_read = reader
                    .read(&mut buffer)
                    .map_err(|e| format!("Error descargando el ejecutable: {}", e))?;
                if bytes_read == 0 {
                    break;
                }
                total_bytes = total_bytes.saturating_add(bytes_read as u64);
                if total_bytes > MAX_UPDATE_SIZE {
                    return Err("El archivo de actualización supera el límite permitido.".to_string());
                }
                hasher.update(&buffer[..bytes_read]);
                file.write_all(&buffer[..bytes_read])
                    .map_err(|e| format!("No se pudo guardar la actualización: {}", e))?;
            }
            file.sync_all()
                .map_err(|e| format!("No se pudo finalizar la descarga: {}", e))?;
            let actual_sha256 = format!("{:x}", hasher.finalize());
            if actual_sha256 != expected_sha256 {
                return Err("La verificación SHA-256 no coincide; no se instalará este archivo.".to_string());
            }
            Ok(())
        })();

        if let Err(error) = download_result {
            let _ = std::fs::remove_file(&update_path);
            return Err(error);
        }

        let script_path = update_directory.join("ApplyPortStationUpdate.ps1");
        std::fs::write(
            &script_path,
            include_str!("../resources/ApplyPortStationUpdate.ps1"),
        )
        .map_err(|e| format!("No se pudo preparar el actualizador auxiliar: {}", e))?;
        let log_path = update_directory.join("update.log");

        std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-File",
            ])
            .arg(&script_path)
            .arg("-ProcessId")
            .arg(std::process::id().to_string())
            .arg("-TargetPath")
            .arg(&target_path)
            .arg("-UpdatePath")
            .arg(&update_path)
            .arg("-LogPath")
            .arg(&log_path)
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| format!("No se pudo iniciar el actualizador auxiliar: {}", e))?;

        app.exit(0);
        Ok(())
    }
}

pub fn resolve_raw_catalog_url(repo_or_raw_url: Option<&str>, branch: Option<&str>) -> String {
    let branch = branch
        .map(str::trim)
        .filter(|b| {
            !b.is_empty()
                && !b.contains("..")
                && b.chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/'))
        })
        .unwrap_or("main");
    let fallback = format!(
        "https://github.com/arsdaemonia-design/PortStation/raw/refs/heads/{}/src-tauri/ports_db.json",
        branch
    );
    let Some(url) = repo_or_raw_url.map(str::trim).filter(|u| !u.is_empty()) else {
        return fallback;
    };
    if extract_https_host(url).as_deref() == Some("raw.githubusercontent.com")
        && url.ends_with(".json")
        && !url.contains("..")
        && !url.contains('?')
        && !url.contains('#')
    {
        return url.to_string();
    }
    if extract_https_host(url).as_deref() == Some("github.com") {
        if let Some(path) = url.strip_prefix("https://github.com/") {
            let mut parts = path.trim_end_matches('/').split('/');
            let owner = parts.next().unwrap_or_default();
            let repo = parts.next().unwrap_or_default().trim_end_matches(".git");
            let valid_seg = |s: &str| {
                !s.is_empty()
                    && !s.contains("..")
                    && !s.chars().any(|c| matches!(c, '?' | '#' | '@' | ':'))
            };
            if valid_seg(owner) && valid_seg(repo) && parts.next().is_none() {
                return format!(
                    "https://github.com/{}/{}/raw/refs/heads/{}/src-tauri/ports_db.json",
                    owner, repo, branch
                );
            }
        }
    }
    fallback
}

pub fn merge_remote_catalog_json(
    local_json: &str,
    remote_json: &str,
) -> Result<(String, usize, usize, usize, String, String), String> {
    let mut local_val: serde_json::Value = serde_json::from_str(local_json)
        .map_err(|e| format!("Error parseando catálogo local: {}", e))?;
    let remote_val: serde_json::Value = serde_json::from_str(remote_json)
        .map_err(|e| format!("Error parseando catálogo remoto: {}", e))?;

    let local_version = local_val
        .get("catalog_version")
        .and_then(|v| v.as_str())
        .unwrap_or("0.0.0")
        .to_string();
    let remote_version = remote_val
        .get("catalog_version")
        .and_then(|v| v.as_str())
        .unwrap_or(&local_version)
        .to_string();

    let remote_games = remote_val
        .get("games")
        .and_then(|g| g.as_array())
        .ok_or_else(|| "El catálogo remoto no contiene un array 'games'".to_string())?;

    let mut new_games_count = 0;
    let mut updated_games_count = 0;
    let total_projects;
    // Never let an older catalog roll back entries that are already newer.
    let remote_is_current = !is_older_version(&remote_version, &local_version);

    {
        let local_games = local_val
            .get_mut("games")
            .and_then(|g| g.as_array_mut())
            .ok_or_else(|| "El catálogo local no contiene un array 'games'".to_string())?;

        // Migrate old scanner-created UNKNOWN entries out of the catalog.
        // The original local file is backed up by sync_remote_catalog before
        // this merged JSON is written; personal metadata remains in the UI's
        // private custom-metadata store.
        local_games.retain(|game| {
            !is_legacy_local_only_entry(game)
                && !game
                    .get("id")
                    .and_then(serde_json::Value::as_str)
                    .is_some_and(|id| crate::core::registry::KNOWN_REMOVED_SEED_IDS.contains(&id))
        });

        for r_game in remote_games {
            let Some(r_id) = r_game.get("id").and_then(|v| v.as_str()) else {
                continue;
            };
            if is_legacy_local_only_entry(r_game)
                || crate::core::registry::KNOWN_REMOVED_SEED_IDS.contains(&r_id)
            {
                continue;
            }
            // Skip malformed remote entries so a bad push cannot corrupt local catalogs.
            let has_valid_shape = r_game.get("title").and_then(|v| v.as_str()).is_some()
                && r_game
                    .pointer("/project/id")
                    .and_then(|v| v.as_str())
                    .is_some()
                && r_game.pointer("/project/method").is_some()
                && r_game
                    .get("original_platforms")
                    .and_then(|v| v.as_array())
                    .is_some();
            if !has_valid_shape {
                continue;
            }

            if let Some(l_game) = local_games
                .iter_mut()
                .find(|g| g.get("id").and_then(|v| v.as_str()) == Some(r_id))
            {
                let mut game_updated = false;

                let local_verified = l_game
                    .pointer("/project/detection/verified")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let remote_verified = r_game
                    .pointer("/project/detection/verified")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);

                if !local_verified && remote_verified {
                    if let (Some(l_proj), Some(r_det)) = (
                        l_game.get_mut("project").and_then(|p| p.as_object_mut()),
                        r_game.pointer("/project/detection"),
                    ) {
                        l_proj.insert("detection".to_string(), r_det.clone());
                        game_updated = true;
                    }
                }

                let before_cover = (
                    l_game.get("box_art_url").cloned(),
                    l_game.pointer("/project/port_art_url").cloned(),
                );
                crate::core::registry::repair_known_bad_cover(l_game, r_game);
                if (
                    l_game.get("box_art_url").cloned(),
                    l_game.pointer("/project/port_art_url").cloned(),
                ) != before_cover
                {
                    game_updated = true;
                }

                if remote_is_current
                    && crate::core::registry::refresh_curated_fields(l_game, r_game)
                {
                    game_updated = true;
                }

                let before_repo = (
                    l_game.pointer("/project/repository").cloned(),
                    l_game.pointer("/project/repository_url").cloned(),
                );
                crate::core::registry::repair_moved_repository(l_game, r_game);
                if (
                    l_game.pointer("/project/repository").cloned(),
                    l_game.pointer("/project/repository_url").cloned(),
                ) != before_repo
                {
                    game_updated = true;
                }

                let local_repo_empty = l_game
                    .pointer("/project/repository")
                    .map_or(true, |v| v.is_null());
                if local_repo_empty {
                    if let (Some(l_proj), Some(r_repo)) = (
                        l_game.get_mut("project").and_then(|p| p.as_object_mut()),
                        r_game.pointer("/project/repository").filter(|v| !v.is_null()),
                    ) {
                        l_proj.insert("repository".to_string(), r_repo.clone());
                        game_updated = true;
                    }
                }

                if let Some(remote_merge_group_id) = r_game
                    .get("merge_group_id")
                    .and_then(serde_json::Value::as_str)
                {
                    let local_merge_group_id = l_game
                        .get("merge_group_id")
                        .and_then(serde_json::Value::as_str);
                    if local_merge_group_id != Some(remote_merge_group_id) {
                        if let Some(local_game) = l_game.as_object_mut() {
                            local_game.insert(
                                "merge_group_id".to_string(),
                                serde_json::Value::String(remote_merge_group_id.to_string()),
                            );
                            game_updated = true;
                        }
                    }
                }

                let local_platforms_empty = l_game
                    .pointer("/project/supported_platforms")
                    .and_then(serde_json::Value::as_array)
                    .map_or(true, |platforms| platforms.is_empty());
                let remote_platforms = r_game.pointer("/project/supported_platforms");
                let remote_platforms_known = remote_platforms
                    .and_then(serde_json::Value::as_array)
                    .is_some_and(|platforms| !platforms.is_empty());
                let remote_platforms_complete = r_game
                    .pointer("/project/supported_platforms_complete")
                    .and_then(serde_json::Value::as_bool)
                    == Some(true);
                if local_platforms_empty && remote_platforms_known {
                    if let (Some(local_project), Some(remote_platforms)) = (
                        l_game.get_mut("project").and_then(|project| project.as_object_mut()),
                        remote_platforms,
                    ) {
                        local_project.insert("supported_platforms".to_string(), remote_platforms.clone());
                        if let Some(complete) = r_game.pointer("/project/supported_platforms_complete") {
                            local_project.insert("supported_platforms_complete".to_string(), complete.clone());
                        }
                        game_updated = true;
                    }
                } else if remote_platforms_complete
                    && l_game
                        .pointer("/project/supported_platforms_complete")
                        .and_then(serde_json::Value::as_bool)
                        != Some(true)
                {
                    if let Some(local_project) =
                        l_game.get_mut("project").and_then(|project| project.as_object_mut())
                    {
                        if let Some(remote_platforms) = remote_platforms {
                            local_project.insert("supported_platforms".to_string(), remote_platforms.clone());
                        }
                        local_project.insert(
                            "supported_platforms_complete".to_string(),
                            serde_json::Value::Bool(true),
                        );
                        game_updated = true;
                    }
                }

                if game_updated {
                    updated_games_count += 1;
                }
            } else {
                local_games.push(r_game.clone());
                new_games_count += 1;
            }
        }
        total_projects = local_games
            .iter()
            .filter(|game| is_explorable_catalog_entry(game))
            .count();
    }

    if let Some(obj) = local_val.as_object_mut() {
        obj.insert(
            "catalog_version".to_string(),
            serde_json::Value::String(remote_version.clone()),
        );
    }
    let updated_json = serde_json::to_string_pretty(&local_val)
        .map_err(|e| format!("Error serializando catálogo actualizado: {}", e))?;

    Ok((
        updated_json,
        new_games_count,
        updated_games_count,
        total_projects,
        local_version,
        remote_version,
    ))
}

/// The catalog in use: the saved file plus whatever this version of the app brings.
/// Its version is the newer of the two, not the one written in the file.
fn describe_catalog(saved_json: Option<&str>, embedded_json: &str) -> (String, usize) {
    let version_of = |json: &str| {
        serde_json::from_str::<serde_json::Value>(json)
            .ok()?
            .get("catalog_version")?
            .as_str()
            .map(str::to_string)
    };
    let embedded_version = version_of(embedded_json).unwrap_or_default();
    let saved = saved_json.and_then(|json| Some((json, version_of(json)?)));
    let (version, catalog) = match saved {
        Some((json, saved_version)) => (
            if is_older_version(&saved_version, &embedded_version) { embedded_version } else { saved_version },
            crate::core::registry::merge_missing_seed_entries(json, embedded_json),
        ),
        None => (embedded_version, embedded_json.to_string()),
    };
    let total = serde_json::from_str::<serde_json::Value>(&catalog)
        .ok()
        .and_then(|parsed| {
            let games = parsed.get("games")?.as_array()?;
            Some(games.iter().filter(|game| is_explorable_catalog_entry(game)).count())
        })
        .unwrap_or(0);
    (version, total)
}

#[tauri::command]
fn get_catalog_info() -> Result<CatalogInfoDTO, String> {
    let saved = std::fs::read_to_string(get_portstation_data_dir()?.join("ports_db.json")).ok();
    let (catalog_version, total_projects) =
        describe_catalog(saved.as_deref(), include_str!("../ports_db.json"));

    Ok(CatalogInfoDTO {
        catalog_version,
        total_projects,
        official_repo_url: "https://github.com/arsdaemonia-design/PortStation".to_string(),
    })
}

#[tauri::command(async)]
fn sync_remote_catalog(
    repository_url: Option<String>,
    branch: Option<String>,
    auth_token: Option<String>,
) -> Result<CatalogSyncResult, String> {
    let url = resolve_raw_catalog_url(repository_url.as_deref(), branch.as_deref());

    let mut req = ureq::get(&url)
        .set("User-Agent", "PortStation")
        .set("Accept", "application/json, text/plain, */*")
        .set("Cache-Control", "no-cache")
        .set("Pragma", "no-cache")
        .timeout(std::time::Duration::from_secs(15));

    if let Some(token) = auth_token.filter(|t| !t.trim().is_empty()) {
        if matches!(
            extract_https_host(&url).as_deref(),
            Some("github.com") | Some("raw.githubusercontent.com")
        ) {
            req = req.set("Authorization", &format!("Bearer {}", token.trim()));
        }
    }

    let remote_json = req
        .call()
        .map_err(|e| format!("No se pudo descargar el catálogo remoto desde {}: {}", url, e))?
        .into_string()
        .map_err(|e| format!("Error leyendo respuesta del catálogo remoto: {}", e))?;

    let _catalog_guard = lock_catalog();
    let dir = get_portstation_data_dir()?;
    let file_path = dir.join("ports_db.json");

    let local_json = if file_path.exists() {
        std::fs::read_to_string(&file_path).map_err(|e| e.to_string())?
    } else {
        let _ = std::fs::create_dir_all(&dir);
        let embedded = include_str!("../ports_db.json");
        embedded.to_string()
    };

    let (merged_json, new_games, updated_games, total_projects, local_ver, remote_ver) =
        merge_remote_catalog_json(&local_json, &remote_json)?;

    let status = if new_games > 0 || updated_games > 0 || local_ver != remote_ver {
        "updated"
    } else {
        "already_up_to_date"
    };

    write_catalog_file(&dir, &merged_json)?;

    let message = if status == "updated" {
        format!(
            "Catálogo actualizado con éxito a la versión v{} (+{} nuevos, {} actualizados).",
            remote_ver, new_games, updated_games
        )
    } else {
        format!(
            "El catálogo remoto ya está actualizado en la versión v{}.",
            local_ver
        )
    };

    Ok(CatalogSyncResult {
        status: status.to_string(),
        local_version: local_ver,
        remote_version: remote_ver,
        new_games_count: new_games,
        updated_games_count: updated_games,
        total_projects_count: total_projects,
        message,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use tauri::Manager;

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(target_os = "android")]
            if let Ok(app_dir) = app.path().app_data_dir() {
                let _ = std::fs::create_dir_all(&app_dir);
                let _ = APP_DATA_DIR_OVERRIDE.set(app_dir);
            }

            let db_path = if let Ok(data_dir) = get_portstation_data_dir() {
                data_dir.join("library.db")
            } else if let Ok(app_dir) = app.path().app_data_dir() {
                let _ = std::fs::create_dir_all(&app_dir);
                let _ = APP_DATA_DIR_OVERRIDE.set(app_dir.clone());
                app_dir.join("library.db")
            } else {
                std::env::temp_dir().join("PortStation").join("library.db")
            };

            let db = DatabaseManager::open(&db_path).unwrap_or_else(|e| {
                eprintln!(
                    "Aviso: No se pudo abrir DB en disco ({}), usando memoria.",
                    e
                );
                DatabaseManager::open_in_memory().expect("Failed to initialize SQLite")
            });

            app.manage(AppState { db: Mutex::new(db) });

            if let Ok(dir) = artwork_dir() {
                if let Err(e) = app.asset_protocol_scope().allow_directory(&dir, false) {
                    eprintln!("Aviso: las carátulas locales no estarán disponibles ({}).", e);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_and_match,
            list_catalog_ports,
            validate_catalog_asset_download,
            download_catalog_zip,
            extract_catalog_package,
            link_installation_to_project,
            open_catalog_download_folder,
            open_game_folder,
            list_saved_installations,
            update_game_executable,
            update_game_artwork,
            update_game_metadata,
            launch_game,
            pick_folder,
            pick_executable,
            pick_image_file,
            open_browser,
            fetch_external_api,
            check_github_updates,
            get_executable_sha256,
            virustotal::check_virustotal_report,
            virustotal::submit_download_to_virustotal,
            virustotal::check_virustotal_analysis,
            get_platform_info,
            check_app_update,
            install_app_update,
            get_catalog_info,
            sync_remote_catalog,
            station::get_station,
            station::set_retroarch,
            station::add_rom_collection,
            station::set_system_folder,
            station::rescan_system,
            station::remove_system_folder,
            station::set_system_core,
            station::prepare_system,
            station::download_android_core,
            station::confirm_core,
            station::set_system_emulator,
            station::set_station_fullscreen,
            station::set_system_visible,
            station::detect_emulators,
            set_window_fullscreen,
            station::open_emulator,
            station::open_bios_folder,
            station::launch_emulated_game,
            covers::get_station_covers,
            covers::find_port_covers,
            padplus::get_padplus_status,
            padplus::set_padplus_path,
            padplus::set_padplus_auto_start,
            padplus::open_padplus
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, prerelease: bool) -> GitHubReleaseInfo {
        GitHubReleaseInfo {
            tag_name: tag.to_string(),
            name: Some(tag.to_string()),
            url: format!("https://github.com/owner/repo/releases/tag/{tag}"),
            published_at: None,
            prerelease,
            body: None,
            assets: Vec::new(),
        }
    }

    #[test]
    fn catalog_info_reports_the_version_in_use() {
        let game = |id: &str| serde_json::json!({"id": id, "title": id, "project": {"id": id, "method": "PORT",
            "repository_url": format!("https://github.com/owner/{id}")}});
        let catalog = |version: &str, ids: &[&str]| {
            serde_json::json!({"catalog_version": version, "games": ids.iter().map(|id| game(id)).collect::<Vec<_>>()}).to_string()
        };
        let embedded = catalog("2.25.0", &["a", "b"]);
        assert_eq!(describe_catalog(Some(&catalog("2.22.1", &["a"])), &embedded), ("2.25.0".to_string(), 2));
        assert_eq!(describe_catalog(Some(&catalog("2.26.0", &["a", "b", "c"])), &embedded), ("2.26.0".to_string(), 3));
        assert_eq!(describe_catalog(Some("roto"), &embedded), ("2.25.0".to_string(), 2));
        assert_eq!(describe_catalog(None, &embedded), ("2.25.0".to_string(), 2));
    }

    #[test]
    fn version_display_prefers_stable_releases_over_newer_test_builds() {
        let selected = releases_for_version_display(vec![
            release("macos-v2.6.0-apple-silicon-test1", true),
            release("windows-v2.6.0", false),
            release("v2.5.0", false),
        ]);
        let tags: Vec<_> = selected.iter().map(|release| release.tag_name.as_str()).collect();
        assert_eq!(tags, ["windows-v2.6.0", "v2.5.0", "macos-v2.6.0-apple-silicon-test1"]);
    }

    #[test]
    fn version_display_falls_back_to_prereleases_when_no_stable_release_exists() {
        let selected = releases_for_version_display(vec![
            release("nightly-2", true),
            release("nightly-1", true),
        ]);
        assert_eq!(selected.len(), 2);
        assert_eq!(selected[0].tag_name, "nightly-2");
    }

    #[test]
    fn explore_requires_a_known_port_method_and_supported_repository() {
        assert!(is_explorable_port(
            &PortMethod::STATIC_RECOMP,
            Some("https://github.com/owner/project")
        ));
        assert!(!is_explorable_port(
            &PortMethod::UNKNOWN,
            Some("https://github.com/owner/project")
        ));
        assert!(!is_explorable_port(&PortMethod::PORT, None));
        assert!(!is_explorable_port(
            &PortMethod::PORT,
            Some("https://example.com/project")
        ));
    }

    #[test]
    #[ignore = "reads developer-local E:/Games/Ports directory"]
    fn test_scan_real_ports_directory() {
        let ports_dir = Path::new("E:/Games/Ports");
        if !ports_dir.exists() {
            return;
        }

        let scanner = LocalFileScanner::new();
        let registry = EmbeddedSeedRegistry::new();
        let matcher = HeuristicMatcher::new(registry.list_all_projects());

        let candidates = scanner.scan_directory(ports_dir).expect("Scan failed");
        let mut matches = Vec::new();

        for cand in candidates {
            let eval = matcher.evaluate_candidate(&cand, None);
            if eval.status != MatchStatus::UNKNOWN {
                if let Some(proj_id) = eval.matched_project_id {
                    if !matches.contains(&proj_id) {
                        matches.push(proj_id);
                    }
                }
            }
        }

        println!("Detected projects in E:/Games/Ports: {:?}", matches);
        assert!(
            matches.contains(&"golden-balloon".to_string()),
            "Golden Balloon should be detected"
        );
        assert!(
            matches.contains(&"road-rash-64-recomp".to_string()),
            "Road Rash 64 should be detected"
        );
        assert!(
            matches.contains(&"ringout".to_string()),
            "RingOut should be detected"
        );
        assert!(
            matches.contains(&"strikers".to_string()),
            "Strikers should be detected"
        );
    }

    #[test]
    fn app_asset_classification_matches_all_target_platforms() {
        assert_eq!(classify_app_asset("PortStation_0.2.0_x64-setup.exe"), "windows");
        assert_eq!(classify_app_asset("PortStation_0.2.0_x64_en-US.msi"), "windows");
        assert_eq!(classify_app_asset("PortStation-windows-x64.zip"), "windows");

        assert_eq!(classify_app_asset("PortStation_0.2.0_amd64.AppImage"), "linux");
        assert_eq!(classify_app_asset("PortStation_0.2.0_amd64.deb"), "linux");
        assert_eq!(classify_app_asset("portstation_0.2.0_x86_64.tar.gz"), "linux");

        assert_eq!(classify_app_asset("PortStation-v0.2.0-arm64-v8a.apk"), "android");
        assert_eq!(classify_app_asset("PortStation-v0.2.0-universal.apk"), "android");
        assert_eq!(classify_app_asset("PortStation.apk"), "android");

        assert_eq!(classify_app_asset("PortStation_0.2.0_aarch64.dmg"), "macos");
        assert_eq!(classify_app_asset("PortStation_0.2.0_x64.dmg"), "macos");

        assert_eq!(classify_app_asset("PortStation.exe.blockmap"), "auxiliary");
        assert_eq!(classify_app_asset("checksums.sha256"), "auxiliary");
    }

    #[test]
    fn semver_comparison_detects_newer_app_releases() {
        assert_eq!(compare_semver_strings("0.2.0", "0.1.0"), "update_available");
        assert_eq!(compare_semver_strings("v0.2.0", "0.1.0"), "update_available");
        assert_eq!(compare_semver_strings("0.1.1", "0.1.0"), "update_available");
        assert_eq!(compare_semver_strings("0.1.0", "0.1.0"), "up_to_date");
        assert_eq!(compare_semver_strings("0.0.9", "0.1.0"), "up_to_date");
    }

    #[test]
    fn semver_orders_prereleases_before_final_releases() {
        // Previously `rc1` was read as an extra numeric component (0.2.0.1).
        assert_eq!(compare_semver_strings("0.2.0-rc1", "0.2.0"), "up_to_date");
        assert_eq!(compare_semver_strings("0.2.0", "0.2.0-rc1"), "update_available");
        assert_eq!(compare_semver_strings("0.2.0-rc2", "0.2.0-rc1"), "update_available");
        assert_eq!(compare_semver_strings("v0.10.0", "0.9.0"), "update_available");
        assert_eq!(compare_semver_strings("v0.2", "0.1.9"), "update_available");
        assert_eq!(compare_semver_strings("windows-v2.6.0", "2.5.0"), "update_available");
    }

    #[test]
    fn semver_reports_unavailable_for_non_version_tags() {
        assert_eq!(compare_semver_strings("nightly", "0.1.0"), "comparison_unavailable");
        assert_eq!(compare_semver_strings("0.2.0", "dev"), "comparison_unavailable");
    }

    #[test]
    fn platform_info_reports_valid_os_and_arch() {
        let platform = get_platform_info_internal();
        assert!(!platform.os.is_empty());
        assert!(!platform.arch.is_empty());
        assert!(!platform.display_name.is_empty());
    }

    #[test]
    fn test_resolve_raw_catalog_url() {
        assert_eq!(
            resolve_raw_catalog_url(None, None),
            "https://github.com/arsdaemonia-design/PortStation/raw/refs/heads/main/src-tauri/ports_db.json"
        );
        assert_eq!(
            resolve_raw_catalog_url(Some("https://github.com/arsdaemonia-design/PortStation"), Some("dev")),
            "https://github.com/arsdaemonia-design/PortStation/raw/refs/heads/dev/src-tauri/ports_db.json"
        );
        assert_eq!(
            resolve_raw_catalog_url(Some("https://raw.githubusercontent.com/custom/repo/main/ports_db.json"), None),
            "https://raw.githubusercontent.com/custom/repo/main/ports_db.json"
        );
    }

    #[test]
    fn test_merge_remote_catalog_json() {
        let local_json = r#"{
            "catalog_version": "2.5.0",
            "games": [
                {
                    "id": "existing-game",
                    "title": "My Custom Title",
                    "box_art_url": null,
                    "project": {
                        "method": "PORT",
                        "repository": { "url": "https://github.com/example/existing-game" },
                        "detection": {
                            "executables": [],
                            "folder_patterns": [],
                            "known_hashes": [],
                            "verified": false
                        }
                    }
                }
            ]
        }"#;

        let remote_json = r#"{
            "catalog_version": "2.5.3",
            "games": [
                { "id": "broken-entry" },
                {
                    "id": "existing-game",
                    "title": "Remote Title",
                    "original_platforms": ["PC"],
                    "box_art_url": "https://example.com/cover.jpg",
                    "project": {
                        "id": "existing-game",
                        "method": "PORT",
                        "detection": {
                            "executables": ["game.exe"],
                            "folder_patterns": ["*Game*"],
                            "known_hashes": [],
                            "verified": true
                        }
                    }
                },
                {
                    "id": "brand-new-game",
                    "title": "Brand New Game",
                    "original_platforms": ["PC"],
                    "project": {
                        "id": "brand-new-game",
                        "method": "PORT",
                        "repository": { "url": "https://github.com/example/brand-new-game" },
                        "detection": {
                            "executables": ["new.exe"],
                            "folder_patterns": ["*New*"],
                            "known_hashes": [],
                            "verified": true
                        }
                    }
                }
            ]
        }"#;

        let (merged, new_count, updated_count, total_count, local_ver, remote_ver) =
            merge_remote_catalog_json(local_json, remote_json).unwrap();

        assert_eq!(new_count, 1);
        assert_eq!(updated_count, 1);
        assert_eq!(total_count, 2);
        assert_eq!(local_ver, "2.5.0");
        assert_eq!(remote_ver, "2.5.3");

        let val: serde_json::Value = serde_json::from_str(&merged).unwrap();
        assert_eq!(val["catalog_version"], "2.5.3");

        let games = val["games"].as_array().unwrap();
        let existing = games.iter().find(|g| g["id"] == "existing-game").unwrap();
        // Preserves custom user title
        assert_eq!(existing["title"], "My Custom Title");
        // Populated missing cover
        assert_eq!(existing["box_art_url"], "https://example.com/cover.jpg");
        // Upgraded detection to verified
        assert_eq!(existing["project"]["detection"]["verified"], true);
        assert_eq!(existing["project"]["detection"]["executables"][0], "game.exe");

        // Added new game
        assert!(games.iter().any(|g| g["id"] == "brand-new-game"));
    }
    #[test]
    fn test_split_package_stem_and_ext() {
        assert_eq!(
            split_package_stem_and_ext("port-linux-x86_64.tar.gz"),
            Some(("port-linux-x86_64", "tar.gz"))
        );
        assert_eq!(
            split_package_stem_and_ext("release-v1.0.tar.xz"),
            Some(("release-v1.0", "tar.xz"))
        );
        assert_eq!(
            split_package_stem_and_ext("package.tar.zst"),
            Some(("package", "tar.zst"))
        );
        assert_eq!(
            split_package_stem_and_ext("archive.tar.bz2"),
            Some(("archive", "tar.bz2"))
        );
        assert_eq!(
            split_package_stem_and_ext("Game-Win64.zip"),
            Some(("Game-Win64", "zip"))
        );
        assert_eq!(
            split_package_stem_and_ext("Game-Linux.AppImage"),
            Some(("Game-Linux", "appimage"))
        );
        assert_eq!(
            split_package_stem_and_ext("installer.exe"),
            Some(("installer", "exe"))
        );
        assert_eq!(
            split_package_stem_and_ext("metroid-prime2-port-0.6.6-android-arm64.apk"),
            Some(("metroid-prime2-port-0.6.6-android-arm64", "apk"))
        );
        assert_eq!(
            split_package_stem_and_ext("Port-macOS.dmg"),
            Some(("Port-macOS", "dmg"))
        );
        assert_eq!(
            split_package_stem_and_ext("MetroidPrime2Port.flatpak"),
            Some(("MetroidPrime2Port", "flatpak"))
        );
        assert_eq!(split_package_stem_and_ext("readme.txt"), None);
        assert_eq!(split_package_stem_and_ext(".zip"), None);
    }

    #[test]
    fn test_semver_prefix_windows_v() {
        assert_eq!(
            compare_semver_strings("windows-v1.9.2", "1.9.0"),
            "update_available"
        );
    }

    #[test]
    fn test_match_android_package_to_project() {
        let registry = EmbeddedSeedRegistry::new();
        let mp2 = registry
            .find_project("metroid-prime-2-port")
            .expect("metroid-prime-2-port exists");
        assert!(match_android_package_to_project(
            "com.odrannnn.metroidprime2port",
            &mp2
        ));
        assert!(!match_android_package_to_project("com.portstation.app", &mp2));
        assert!(!match_android_package_to_project(
            "com.android.settings",
            &mp2
        ));
    }

    #[test]
    fn test_extract_catalog_package_validation() {
        let missing = extract_catalog_package(
            "non_existent_archive_12345.zip".to_string(),
            "test-port".to_string(),
            None,
            None,
            None,
        );
        assert!(missing.is_err());

        let dir = tempfile::tempdir().expect("tempdir");
        let rar_path = dir.path().join("sample.rar");
        std::fs::write(&rar_path, b"dummy").expect("write dummy");
        let unsupported = extract_catalog_package(
            rar_path.to_string_lossy().to_string(),
            "test-port".to_string(),
            Some(dir.path().to_string_lossy().to_string()),
            None,
            None,
        );
        assert!(unsupported.is_err());
        let msg = unsupported.unwrap_err();
        assert!(msg.contains("Formato no compatible"));
    }

    #[test]
    fn test_local_project_manifest_roundtrip() {
        let dir = tempfile::tempdir().expect("tempdir");
        let proj_dir = dir.path().join("my-port");
        let nested_dir = proj_dir.join("bin");
        std::fs::create_dir_all(&nested_dir).expect("create dirs");
        write_local_project_manifest(&proj_dir, "dusklight", Some("twilight-princess"), Some("v0.5.0"))
            .expect("write manifest");

        let candidate = nested_dir.join("custom_binary.exe");
        std::fs::write(&candidate, b"MZ").expect("write dummy exe");

        let (found, found_dir) = find_local_project_manifest(&candidate, dir.path())
            .expect("should locate manifest inside parent project folder");
        assert_eq!(found.project_id, "dusklight");
        assert_eq!(found.game_id.as_deref(), Some("twilight-princess"));
        assert_eq!(found.version.as_deref(), Some("v0.5.0"));
        assert_eq!(found_dir, proj_dir);
    }

    #[test]
    fn test_per_executable_link_does_not_affect_sibling_exes_in_root() {
        let dir = tempfile::tempdir().unwrap();
        let exe_a = dir.path().join("Alpha.exe");
        let exe_b = dir.path().join("Beta.exe");
        std::fs::write(&exe_a, b"").unwrap();
        std::fs::write(&exe_b, b"").unwrap();

        write_local_exe_link(&exe_a, "dusklight", Some("twilight-princess"), Some("v1.0.0")).unwrap();
        let (found_a, _) = find_local_project_manifest(&exe_a, dir.path())
            .expect("Alpha.exe should resolve its per-exe link");
        assert_eq!(found_a.project_id, "dusklight");
        assert!(find_local_project_manifest(&exe_b, dir.path()).is_none());

        // Even if a folder-level manifest exists at scan root, it must not hijack siblings
        write_local_project_manifest(dir.path(), "ghostship", Some("sm64"), None).unwrap();
        assert!(find_local_project_manifest(&exe_b, dir.path()).is_none());
    }

    #[test]
    fn test_gitlab_repo_url_parsing() {
        let url = "https://gitlab.com/shagg88/cogbox";
        assert_eq!(
            catalog_repo_api_url(url).unwrap(),
            "https://gitlab.com/api/v4/projects/shagg88%2Fcogbox/releases?per_page=20"
        );
        assert_eq!(
            catalog_release_download_prefix(url).unwrap(),
            "https://gitlab.com/shagg88/cogbox/-/"
        );
    }

    #[test]
    fn test_resolve_raw_catalog_url_blocks_untrusted_domains() {
        let fallback = "https://github.com/arsdaemonia-design/PortStation/raw/refs/heads/main/src-tauri/ports_db.json";
        assert_eq!(
            resolve_raw_catalog_url(Some("https://evil.com/ports_db.json"), None),
            fallback
        );
        assert_eq!(
            resolve_raw_catalog_url(Some("http://raw.githubusercontent.com/a/b/main/ports_db.json"), None),
            fallback
        );
        assert_eq!(
            resolve_raw_catalog_url(Some("https://raw.githubusercontent.com/a/b/../../evil.json"), None),
            fallback
        );
        assert_eq!(
            resolve_raw_catalog_url(Some("https://github.com/user/repo?foo=bar"), None),
            fallback
        );
    }

    #[test]
    fn test_validate_safe_external_https_url() {
        assert!(validate_safe_external_https_url("https://github.com/arsdaemonia-design/PortStation").is_ok());
        assert!(validate_safe_external_https_url("https://www.virustotal.com/gui/file/abc?x=1&y=2").is_ok());
        assert!(validate_safe_external_https_url("http://github.com/a/b").is_err());
        assert!(validate_safe_external_https_url("file:///C:/Windows/System32/calc.exe").is_err());
        assert!(validate_safe_external_https_url(r"\\attacker\share\payload.exe").is_err());
        assert!(validate_safe_external_https_url("ms-msdt:/id PCWDiagnostic").is_err());
        assert!(validate_safe_external_https_url("https://github.com/a/b\"|calc.exe").is_err());
        assert!(validate_safe_external_https_url("https://github.com/a/b\ncalc").is_err());
    }

    #[test]
    fn test_anti_dropper_and_archive_path_validation() {
        let allowed = vec!["soh.exe".to_string()];
        assert!(is_suspicious_dropper_filename("Installer-setup.exe", &allowed));
        assert!(is_suspicious_dropper_filename("setup-instaler.exe", &allowed));
        assert!(is_suspicious_dropper_filename("payload.bat", &allowed));
        assert!(is_suspicious_dropper_filename("dropper.ps1", &allowed));
        assert!(is_suspicious_dropper_filename("fake.msi", &allowed));
        assert!(!is_suspicious_dropper_filename("soh.exe", &allowed));
        assert!(!is_suspicious_dropper_filename("data/assets/readme.txt", &allowed));

        assert!(validate_archive_entry_path("../escape.exe", &allowed).is_err());
        assert!(validate_archive_entry_path("/etc/passwd", &allowed).is_err());
        assert!(validate_archive_entry_path(r"C:\Windows\evil.exe", &allowed).is_err());
        assert!(validate_archive_entry_path("folder/Installer-setup.exe", &allowed).is_err());
        assert!(validate_archive_entry_path("folder/soh.exe", &allowed).is_ok());

        // Scripts are reported instead of blocked, unless the name itself is suspicious.
        let listing = "port/install.bat\nport/web/app.js\nport/game.exe\n";
        assert_eq!(
            collect_archive_scripts(listing, &allowed).unwrap(),
            vec!["port/install.bat", "port/web/app.js"]
        );
        for blocked in ["keygen.bat", "a/run.lnk", "a/x.scr", "a/x.vbs", "a/x.hta"] {
            assert!(collect_archive_scripts(blocked, &allowed).is_err(), "{blocked}");
        }
    }

    #[test]
    fn extracts_zip_and_reports_scripts() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("src");
        std::fs::create_dir_all(&src).unwrap();
        std::fs::write(src.join("game.txt"), b"x").unwrap();
        std::fs::write(src.join("install.bat"), b"echo hi").unwrap();
        let archive = dir.path().join("port.tar.gz");
        let status = hidden_command(if cfg!(windows) { "tar.exe" } else { "tar" })
            .current_dir(&src)
            .args(["-czf", "../port.tar.gz", "game.txt", "install.bat"])
            .status()
            .unwrap();
        assert!(status.success());
        let library = dir.path().join("library");
        let result = extract_catalog_package(
            archive.to_string_lossy().to_string(),
            "some-port".to_string(),
            Some(library.to_string_lossy().to_string()),
            Some("some-game".to_string()),
            Some("v1".to_string()),
        )
        .unwrap();
        assert_eq!(result.scripts, vec!["install.bat"]);
        assert!(library.join("some-port").join("game.txt").is_file());
    }

    #[test]
    fn catalog_file_is_replaced_and_backed_up() {
        let dir = tempfile::tempdir().unwrap();
        write_catalog_file(dir.path(), "one").unwrap();
        write_catalog_file(dir.path(), "two").unwrap();
        let read = |name: &str| std::fs::read_to_string(dir.path().join(name)).unwrap();
        assert_eq!(read("ports_db.json"), "two");
        assert_eq!(read("ports_db.bak"), "one");
        assert!(!dir.path().join("ports_db.json.tmp").exists());
    }

    #[test]
    fn legacy_cps_manifest_resolves_by_game_id() {
        let registry = EmbeddedSeedRegistry::new();
        let manifest = LocalProjectManifest {
            project_id: "cps2recomp".to_string(),
            game_id: Some("cps2-street-fighter-alpha".to_string()),
            version: None,
        };
        assert_eq!(
            resolve_manifest_project(&registry, &manifest).unwrap().game_id,
            "cps2-street-fighter-alpha"
        );
    }

    #[test]
    fn sync_refreshes_curated_fields_but_respects_user_edits_and_newer_catalogs() {
        let local = |version: &str, edited: bool| {
            serde_json::json!({"catalog_version": version, "games": [{
                "id": "g", "title": "Mine", "original_platforms": ["PC"], "user_edited": edited,
                "project": {"id": "p", "name": "P", "method": "PORT", "technical_notes": "old",
                    "repository": {"url": "https://github.com/a/old"},
                    "detection": {"executables": ["old.exe"], "verified": true}}
            }]})
            .to_string()
        };
        let remote = serde_json::json!({"catalog_version": "2.0.0", "games": [{
            "id": "g", "title": "Remote", "original_platforms": ["PC"],
            "project": {"id": "p", "name": "P", "method": "PORT", "technical_notes": "new",
                "repository": {"url": "https://github.com/a/new"},
                "detection": {"executables": ["old.exe", "new.exe"], "verified": true}}
        }]})
        .to_string();
        let merge = |local: String| {
            let merged = merge_remote_catalog_json(&local, &remote).unwrap().0;
            serde_json::from_str::<serde_json::Value>(&merged).unwrap()["games"][0].clone()
        };

        let fresh = merge(local("1.0.0", false));
        assert_eq!(fresh["title"], "Mine");
        assert_eq!(fresh["project"]["technical_notes"], "new");
        assert_eq!(fresh["project"]["repository"]["url"], "https://github.com/a/new");
        assert_eq!(fresh["project"]["detection"]["executables"][1], "new.exe");

        let edited = merge(local("1.0.0", true));
        assert_eq!(edited["project"]["technical_notes"], "old");
        assert_eq!(edited["project"]["repository"]["url"], "https://github.com/a/old");
        assert_eq!(edited["project"]["detection"]["executables"][1], "new.exe");

        let newer = merge(local("3.0.0", false));
        assert_eq!(newer["project"]["technical_notes"], "old");
    }

    #[test]
    fn test_allowed_download_final_host() {
        assert!(is_allowed_download_final_host("https://objects.githubusercontent.com/github-production-release-asset/file.zip"));
        assert!(is_allowed_download_final_host("https://release-assets.githubusercontent.com/file.zip"));
        assert!(is_allowed_download_final_host("https://gitlab.com/shagg88/cogbox/-/releases/v1/downloads/a.zip"));
        assert!(is_allowed_download_final_host("https://git.eden-emu.dev/a/b/releases/download/v1/x.apk"));
        assert!(!is_allowed_download_final_host("https://evil-redirect.com/Installer-setup.exe"));
        assert!(!is_allowed_download_final_host("http://github.com/a/b/releases/download/v1/x.zip"));
    }

    #[test]
    fn test_merge_remote_catalog_prunes_removed_and_repairs_moved_and_bad_covers() {
        let local_json = r#"{
            "catalog_version": "2.24.0",
            "games": [
                {
                    "id": "zelda-oot-switch2-hookshot",
                    "title": "Old Duplicate",
                    "original_platforms": ["Nintendo Switch 2"],
                    "project": { "id": "hookshot", "method": "STATIC_RECOMP" }
                },
                {
                    "id": "cogbox-gears-collection",
                    "title": "COGBox",
                    "original_platforms": ["Xbox 360"],
                    "box_art_url": "https://thumbnails.libretro.com/broken.png",
                    "project": {
                        "id": "cogbox",
                        "method": "STATIC_RECOMP",
                        "repository": { "provider": "github", "url": "https://github.com/Shagg88/COGBox" },
                        "repository_url": "https://github.com/Shagg88/COGBox"
                    }
                }
            ]
        }"#;
        let remote_json = r#"{
            "catalog_version": "2.24.2",
            "games": [
                {
                    "id": "cogbox-gears-collection",
                    "title": "COGBox",
                    "original_platforms": ["Xbox 360"],
                    "box_art_url": "https://images.launchbox-app.com/fixed.jpg",
                    "project": {
                        "id": "cogbox",
                        "method": "STATIC_RECOMP",
                        "repository": { "provider": "gitlab", "url": "https://gitlab.com/shagg88/cogbox" },
                        "repository_url": "https://gitlab.com/shagg88/cogbox"
                    }
                }
            ]
        }"#;

        let (merged, _new_c, updated_c, _total, _lver, _rver) =
            merge_remote_catalog_json(local_json, remote_json).unwrap();
        let val: serde_json::Value = serde_json::from_str(&merged).unwrap();
        let games = val["games"].as_array().unwrap();
        assert_eq!(games.len(), 1);
        assert_eq!(updated_c, 1);
        assert_eq!(games[0]["id"], "cogbox-gears-collection");
        assert_eq!(games[0]["box_art_url"], "https://images.launchbox-app.com/fixed.jpg");
        assert_eq!(games[0]["project"]["repository"]["url"], "https://gitlab.com/shagg88/cogbox");
    }
}
