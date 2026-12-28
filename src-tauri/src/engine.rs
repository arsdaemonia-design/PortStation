//! Installs the emulation engine (RetroArch) and its cores already configured, in a
//! folder owned by PortStation. An existing RetroArch of the user is never modified.

use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

const BUILDBOT: &str = "https://buildbot.libretro.com";
/// Pinned release. The hash was published independently by the Scoop project, so a
/// tampered download server cannot deliver a different program.
const ENGINE_PATH: &str = "/stable/1.22.2/windows/x86_64/RetroArch.7z";
const ENGINE_SHA256: &str = "b2139b1d0f9d4526dc6b5ce23cbb3efdc766096fa6f2c3df016818b486ac6372";
const ENGINE_FOLDER: &str = "RetroArch-Win64";
const MAX_ENGINE_DOWNLOAD: u64 = 400 * 1024 * 1024;
const MAX_ENGINE_EXTRACTED: u64 = 3 * 1024 * 1024 * 1024;
const MAX_CORE_SIZE: u64 = 400 * 1024 * 1024;

pub const CAN_INSTALL_ENGINE: bool = cfg!(all(windows, target_arch = "x86_64"));

/// Receives a stage name and the bytes done out of the total (0 when unknown).
pub type Progress<'a> = &'a dyn Fn(&str, u64, u64);

pub struct EngineDirs {
    root: PathBuf,
}

impl EngineDirs {
    pub fn new(data_dir: &Path) -> Self {
        Self { root: data_dir.join("emulation") }
    }
    pub fn retroarch(&self) -> PathBuf {
        self.root.join("retroarch").join("retroarch.exe")
    }
    pub fn cores(&self) -> PathBuf {
        self.root.join("cores")
    }
    pub fn arcade_names(&self) -> PathBuf {
        self.root.join("arcade-names.json")
    }
    pub fn bios(&self) -> PathBuf {
        self.root.join("bios")
    }
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(20))
        .timeout_read(std::time::Duration::from_secs(60))
        .redirects(0)
        .build()
}

fn request(path: &str) -> Result<ureq::Response, String> {
    let response = agent()
        .get(&format!("{BUILDBOT}{path}"))
        .set("User-Agent", "PortStation")
        .call()
        .map_err(|e| format!("No se pudo descargar desde libretro: {}", e))?;
    if response.status() != 200 {
        return Err(format!("libretro respondió con el código {}.", response.status()));
    }
    Ok(response)
}

/// Copies with a size limit and returns the SHA-256 of what was written.
fn copy_limited(
    reader: &mut dyn Read,
    writer: &mut dyn Write,
    limit: u64,
    mut on_bytes: impl FnMut(u64),
) -> std::io::Result<(u64, String)> {
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 256 * 1024];
    let mut total = 0u64;
    loop {
        let count = reader.read(&mut buffer)?;
        if count == 0 {
            return Ok((total, hex::encode(hasher.finalize())));
        }
        total += count as u64;
        if total > limit {
            return Err(std::io::Error::other("el archivo supera el tamaño permitido"));
        }
        hasher.update(&buffer[..count]);
        writer.write_all(&buffer[..count])?;
        on_bytes(total);
    }
}

fn safe_relative_path(name: &str) -> Option<PathBuf> {
    let path = PathBuf::from(name.replace('\\', "/"));
    let safe = path
        .components()
        .all(|part| matches!(part, Component::Normal(value) if !value.to_string_lossy().contains(':')));
    (safe && path.components().next().is_some()).then_some(path)
}

/// Extracts the contents of the single top folder of the package into `destination`.
fn extract_engine(archive: &Path, destination: &Path, progress: Progress) -> Result<(), String> {
    let mut reader = sevenz_rust2::ArchiveReader::open(archive, sevenz_rust2::Password::empty())
        .map_err(|e| format!("No se pudo abrir el paquete de RetroArch: {}", e))?;
    let total: u64 = reader.archive().files.iter().map(|entry| entry.size()).sum();
    if total > MAX_ENGINE_EXTRACTED {
        return Err("El paquete de RetroArch es demasiado grande.".to_string());
    }
    let mut done = 0u64;
    let mut failure: Option<String> = None;
    let result = reader.for_each_entries(|entry, data| {
        let Some(path) = safe_relative_path(entry.name()) else {
            failure = Some(format!("El paquete contiene una ruta no permitida: {}", entry.name()));
            return Ok(false);
        };
        let Ok(relative) = path.strip_prefix(ENGINE_FOLDER) else {
            // A solid archive needs every entry to be read in order.
            std::io::copy(data, &mut std::io::sink())?;
            return Ok(true);
        };
        let target = destination.join(relative);
        if entry.is_directory() {
            std::fs::create_dir_all(&target)?;
            return Ok(true);
        }
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut file = std::fs::File::create(&target)?;
        let (written, _) = copy_limited(data, &mut file, MAX_ENGINE_EXTRACTED - done, |bytes| {
            progress("extract", done + bytes, total)
        })?;
        done += written;
        Ok(true)
    });
    if let Some(message) = failure {
        return Err(message);
    }
    result.map_err(|e| format!("No se pudo extraer RetroArch: {}", e))
}

/// Initial settings of the engine. The user can change them later from its own menu.
fn default_config(dirs: &EngineDirs) -> String {
    let path = |path: PathBuf| path.to_string_lossy().to_string();
    [
        ("libretro_directory", path(dirs.cores())),
        ("system_directory", path(dirs.bios())),
        ("savefile_directory", path(dirs.root.join("saves"))),
        ("savestate_directory", path(dirs.root.join("states"))),
        ("user_language", "3".to_string()),
        ("video_windowed_fullscreen", "true".to_string()),
        // L3 + R3 opens the menu; Start + Select (twice) closes the game.
        ("input_menu_toggle_gamepad_combo", "2".to_string()),
        ("input_quit_gamepad_combo", "4".to_string()),
        ("quit_press_twice", "true".to_string()),
    ]
    .iter()
    .map(|(key, value)| format!("{key} = \"{value}\"\n"))
    .collect()
}

fn create_data_folders(dirs: &EngineDirs) -> Result<(), String> {
    for folder in [dirs.cores(), dirs.bios(), dirs.root.join("saves"), dirs.root.join("states")] {
        std::fs::create_dir_all(&folder)
            .map_err(|e| format!("No se pudo crear {}: {}", folder.display(), e))?;
    }
    Ok(())
}

fn unpack_engine(archive: &Path, dirs: &EngineDirs, progress: Progress) -> Result<(), String> {
    let staging = dirs.root.join("retroarch.new");
    let _ = std::fs::remove_dir_all(&staging);
    let result = (|| {
        extract_engine(archive, &staging, progress)?;
        if !staging.join("retroarch.exe").is_file() {
            return Err("El paquete de RetroArch no contiene retroarch.exe.".to_string());
        }
        std::fs::write(staging.join("retroarch.cfg"), default_config(dirs)).map_err(|e| e.to_string())?;
        let folder = dirs.root.join("retroarch");
        if folder.exists() {
            // Only reached when retroarch.exe is missing: a broken copy made by PortStation.
            std::fs::rename(&folder, dirs.root.join(format!("retroarch.old-{}", std::process::id())))
                .map_err(|e| format!("No se pudo reemplazar la copia dañada: {}", e))?;
        }
        std::fs::rename(&staging, &folder).map_err(|e| format!("No se pudo instalar RetroArch: {}", e))
    })();
    if result.is_err() {
        let _ = std::fs::remove_dir_all(&staging);
    }
    result
}

pub fn install_engine(dirs: &EngineDirs, progress: Progress) -> Result<(), String> {
    if !CAN_INSTALL_ENGINE {
        return Err("En este sistema instala RetroArch desde su web o tu gestor de paquetes; PortStation lo detectará y añadirá los cores.".to_string());
    }
    create_data_folders(dirs)?;
    let archive = dirs.root.join("retroarch.7z.part");
    let result = (|| {
        let response = request(ENGINE_PATH)?;
        let total = response.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
        let mut file = std::fs::File::create(&archive).map_err(|e| e.to_string())?;
        let (_, sha256) = copy_limited(&mut response.into_reader(), &mut file, MAX_ENGINE_DOWNLOAD, |bytes| {
            progress("engine", bytes, total)
        })
        .map_err(|e| format!("Se interrumpió la descarga de RetroArch: {}", e))?;
        drop(file);
        if sha256 != ENGINE_SHA256 {
            return Err("La descarga de RetroArch no coincide con la versión verificada, así que no se instaló.".to_string());
        }
        unpack_engine(&archive, dirs, progress)
    })();
    let _ = std::fs::remove_file(&archive);
    result
}

/// Processors a macOS program or library was built for. Empty when it is not one.
fn mach_architectures(path: &Path) -> Vec<&'static str> {
    const MAX_SLICES: usize = 16;
    let mut header = Vec::new();
    let Ok(file) = std::fs::File::open(path) else {
        return Vec::new();
    };
    if file.take(8 + 32 * MAX_SLICES as u64).read_to_end(&mut header).is_err() {
        return Vec::new();
    }
    let word = |at: usize| header.get(at..at + 4).map(|bytes| [bytes[0], bytes[1], bytes[2], bytes[3]]);
    let name = |cpu: u32| match cpu {
        0x0100_0007 => Some("x86_64"),
        0x0100_000c => Some("aarch64"),
        _ => None,
    };
    let Some(magic) = word(0) else {
        return Vec::new();
    };
    // A universal file starts with a big-endian list; a plain one is little-endian.
    let entry_size = match u32::from_be_bytes(magic) {
        0xcafe_babe => 20,
        0xcafe_babf => 32,
        0xcffa_edfe => return word(4).and_then(|cpu| name(u32::from_le_bytes(cpu))).into_iter().collect(),
        _ => return Vec::new(),
    };
    let slices = word(4).map_or(0, u32::from_be_bytes) as usize;
    (0..slices.min(MAX_SLICES))
        .filter_map(|slice| name(u32::from_be_bytes(word(8 + slice * entry_size)?)))
        .collect()
}

/// Processor that the cores must be built for. An Intel RetroArch also runs on Apple
/// Silicon, but then it can only load Intel cores.
pub fn core_arch(retroarch: &Path) -> &'static str {
    let host = std::env::consts::ARCH;
    if !cfg!(target_os = "macos") {
        return host;
    }
    let supported = mach_architectures(retroarch);
    if supported.contains(&host) { host } else { supported.first().copied().unwrap_or(host) }
}

/// Whether a core can be loaded by a RetroArch running as `arch`.
pub fn core_matches(core: &Path, arch: &str) -> bool {
    if !cfg!(target_os = "macos") {
        return true;
    }
    let supported = mach_architectures(core);
    supported.is_empty() || supported.contains(&arch)
}

fn core_platform(arch: &str) -> Option<&'static str> {
    match (std::env::consts::OS, arch) {
        ("windows", "x86_64") => Some("windows/x86_64"),
        ("linux", "x86_64") => Some("linux/x86_64"),
        ("macos", "aarch64") => Some("apple/osx/arm64"),
        ("macos", "x86_64") => Some("apple/osx/x86_64"),
        _ => None,
    }
}

/// The index lists `date crc32 file.zip`; the checksum is that of the uncompressed core.
fn find_core_crc(index: &str, zip_name: &str) -> Option<u32> {
    index.lines().find_map(|line| {
        let mut fields = line.split_whitespace();
        let (_, crc, name) = (fields.next()?, fields.next()?, fields.next()?);
        (name == zip_name).then(|| u32::from_str_radix(crc, 16).ok())?
    })
}

fn unpack_core(zip_bytes: &[u8], file_name: &str, crc: u32) -> Result<Vec<u8>, String> {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(zip_bytes))
        .map_err(|e| format!("El paquete del core está dañado: {}", e))?;
    let entry = archive
        .by_name(file_name)
        .map_err(|_| "El paquete no contiene el core esperado.".to_string())?;
    let mut core = Vec::new();
    entry
        .take(MAX_CORE_SIZE + 1)
        .read_to_end(&mut core)
        .map_err(|e| format!("No se pudo extraer el core: {}", e))?;
    if core.len() as u64 > MAX_CORE_SIZE {
        return Err("El core supera el tamaño permitido.".to_string());
    }
    if crc32fast::hash(&core) != crc {
        return Err("El core descargado está incompleto o dañado. Inténtalo de nuevo.".to_string());
    }
    Ok(core)
}

/// `file_name` comes from the embedded system list, e.g. `snes9x_libretro.dll`.
pub fn install_core(dirs: &EngineDirs, file_name: &str, arch: &str, progress: Progress) -> Result<(), String> {
    let platform = core_platform(arch).ok_or("No hay cores oficiales para este sistema.")?;
    create_data_folders(dirs)?;
    download_core(platform, file_name, &dirs.cores(), progress)
}

/// Android processor names, as they appear in packages, for which libretro publishes cores.
const ANDROID_ABIS: [&str; 3] = ["arm64-v8a", "armeabi-v7a", "x86_64"];

/// Leaves a core where the RetroArch of Android can install it. Only RetroArch can do the rest.
pub fn download_android_core(abi: &str, file_name: &str, folder: &Path, progress: Progress) -> Result<(), String> {
    if !ANDROID_ABIS.contains(&abi) {
        return Err("No hay cores oficiales para este dispositivo.".to_string());
    }
    std::fs::create_dir_all(folder)
        .map_err(|_| "No se pudo escribir en la carpeta de RetroArch. Ábrelo una vez y revisa el permiso de archivos.".to_string())?;
    download_core(&format!("android/latest/{abi}"), file_name, folder, progress)
}

fn download_core(platform: &str, file_name: &str, folder: &Path, progress: Progress) -> Result<(), String> {
    let base = if platform.starts_with("android/") {
        format!("/nightly/{platform}")
    } else {
        format!("/nightly/{platform}/latest")
    };
    let zip_name = format!("{file_name}.zip");

    let mut index = String::new();
    request(&format!("{base}/.index-extended"))?
        .into_reader()
        .take(4 * 1024 * 1024)
        .read_to_string(&mut index)
        .map_err(|e| e.to_string())?;
    let crc = find_core_crc(&index, &zip_name).ok_or("libretro no publica este core para tu sistema.")?;

    let response = request(&format!("{base}/{zip_name}"))?;
    let total = response.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
    let mut zip_bytes = Vec::new();
    copy_limited(&mut response.into_reader(), &mut zip_bytes, MAX_CORE_SIZE, |bytes| {
        progress("core", bytes, total)
    })
    .map_err(|e| format!("Se interrumpió la descarga del core: {}", e))?;
    let core = unpack_core(&zip_bytes, file_name, crc)?;

    let temporary = folder.join(format!("{file_name}.part"));
    std::fs::write(&temporary, core)
        .and_then(|_| std::fs::rename(&temporary, folder.join(file_name)))
        .map_err(|e| {
            let _ = std::fs::remove_file(&temporary);
            format!("No se pudo guardar el core: {}", e)
        })
}

fn unpack_support_files(zip_bytes: &[u8], destination: &Path) -> Result<(), String> {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(zip_bytes))
        .map_err(|e| format!("Los archivos de apoyo están dañados: {}", e))?;
    let mut remaining = MAX_CORE_SIZE;
    for position in 0..archive.len() {
        let mut entry = archive.by_index(position).map_err(|e| e.to_string())?;
        let name = entry.name().map_err(|e| e.to_string())?.to_string();
        let relative = safe_relative_path(&name)
            .ok_or_else(|| format!("El paquete contiene una ruta no permitida: {name}"))?;
        let target = destination.join(relative);
        // The folder may belong to the user's own RetroArch: nothing is overwritten.
        if entry.is_dir() || target.exists() {
            continue;
        }
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut file = std::fs::File::create(&target).map_err(|e| e.to_string())?;
        let copied = copy_limited(&mut entry, &mut file, remaining, |_| {});
        drop(file);
        match copied {
            Ok((written, _)) => remaining -= written,
            Err(e) => {
                let _ = std::fs::remove_file(&target);
                return Err(format!("No se pudieron extraer los archivos de apoyo: {}", e));
            }
        }
    }
    Ok(())
}

/// Fonts, databases and similar data that some cores need. libretro publishes no checksum
/// for them, but they are data files; no program is run from here.
pub fn install_support_files(name: &str, destination: &Path, progress: Progress) -> Result<(), String> {
    let response = request(&format!("/assets/system/{name}.zip"))?;
    let total = response.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
    let mut zip_bytes = Vec::new();
    copy_limited(&mut response.into_reader(), &mut zip_bytes, MAX_CORE_SIZE, |bytes| {
        progress("support", bytes, total)
    })
    .map_err(|e| format!("Se interrumpió la descarga: {}", e))?;
    unpack_support_files(&zip_bytes, destination)
}

const ARCADE_LIST: &str = "https://raw.githubusercontent.com/libretro/FBNeo/master/dats/FinalBurn%20Neo%20(ClrMame%20Pro%20XML,%20Arcade%20only).dat";

fn unescape_xml(text: &str) -> String {
    text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

/// Reads `name` and `description` of every game. BIOS sets get an empty title.
fn parse_arcade_list(reader: impl std::io::BufRead) -> std::io::Result<HashMap<String, String>> {
    let mut names = HashMap::new();
    let mut current: Option<(String, bool)> = None;
    for line in reader.lines() {
        let line = line?;
        let line = line.trim();
        if line.starts_with("<game ") {
            let name = line.split(" name=\"").nth(1).and_then(|rest| rest.split('"').next());
            current = name.map(|name| (name.to_string(), line.contains("isbios=\"yes\"")));
        } else if let Some(text) = line.strip_prefix("<description>") {
            if let Some((name, is_bios)) = current.take() {
                let title = text.trim_end_matches("</description>");
                names.insert(name, if is_bios { String::new() } else { unescape_xml(title) });
            }
        }
    }
    Ok(names)
}

/// Titles of arcade games, whose files have names such as `sf2.zip`. Downloaded once.
pub fn arcade_names(dirs: &EngineDirs) -> Result<HashMap<String, String>, String> {
    let file = dirs.arcade_names();
    if let Some(names) = std::fs::read(&file).ok().and_then(|json| serde_json::from_slice(&json).ok()) {
        return Ok(names);
    }
    let response = agent().get(ARCADE_LIST).set("User-Agent", "PortStation").call().map_err(|e| e.to_string())?;
    let reader = std::io::BufReader::new(response.into_reader().take(64 * 1024 * 1024));
    let names = parse_arcade_list(reader).map_err(|e| e.to_string())?;
    if names.is_empty() {
        return Err("la lista de juegos arcade está vacía".to_string());
    }
    let _ = std::fs::create_dir_all(&dirs.root);
    if let Ok(json) = serde_json::to_vec(&names) {
        let _ = std::fs::write(&file, json);
    }
    Ok(names)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sevenz_rust2::{ArchiveEntry, ArchiveWriter};

    fn make_7z(path: &Path, files: &[(&str, &str)]) {
        let mut writer = ArchiveWriter::create(path).unwrap();
        for (name, body) in files {
            writer
                .push_archive_entry(ArchiveEntry::new_file(name), Some(body.as_bytes()))
                .unwrap();
        }
        writer.finish().unwrap();
    }

    #[test]
    fn support_files_never_overwrite_or_escape() {
        let make = |files: &[(&str, &str)]| {
            let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
            for (name, body) in files {
                writer.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                writer.write_all(body.as_bytes()).unwrap();
            }
            writer.finish().unwrap().into_inner()
        };
        let dir = tempfile::tempdir().unwrap();
        let system = dir.path().join("system");
        std::fs::create_dir_all(system.join("PPSSPP")).unwrap();
        std::fs::write(system.join("PPSSPP/a.txt"), "mine").unwrap();
        unpack_support_files(&make(&[("PPSSPP/a.txt", "new"), ("PPSSPP/b/c.txt", "c")]), &system).unwrap();
        assert_eq!(std::fs::read(system.join("PPSSPP/a.txt")).unwrap(), b"mine");
        assert_eq!(std::fs::read(system.join("PPSSPP/b/c.txt")).unwrap(), b"c");
        assert!(unpack_support_files(&make(&[("../evil.txt", "x")]), &system).is_err());
        assert!(!dir.path().join("evil.txt").exists());
    }

    #[test]
    fn arcade_list_gives_titles_and_marks_bios() {
        let xml = "<name>FinalBurn</name>\n<description>FinalBurn</description>\n\t<game name=\"sf2\" sourcefile=\"d.cpp\">\n\t\t<description>Street Fighter II &amp; Co (World)</description>\n<game isbios=\"yes\" name=\"neogeo\">\n<description>Neo Geo</description>\n";
        let names = parse_arcade_list(xml.as_bytes()).unwrap();
        assert_eq!(names.len(), 2);
        assert_eq!(names["sf2"], "Street Fighter II & Co (World)");
        assert_eq!(names["neogeo"], "");
    }

    #[test]
    fn engine_is_unpacked_with_its_own_configuration() {
        let dir = tempfile::tempdir().unwrap();
        let dirs = EngineDirs::new(dir.path());
        create_data_folders(&dirs).unwrap();
        let archive = dir.path().join("a.7z");
        make_7z(&archive, &[
            ("readme.txt", "ignored"),
            ("RetroArch-Win64/retroarch.exe", "engine"),
            ("RetroArch-Win64/assets/a.png", "png"),
        ]);
        unpack_engine(&archive, &dirs, &|_, _, _| {}).unwrap();
        assert_eq!(std::fs::read(dirs.retroarch()).unwrap(), b"engine");
        let folder = dirs.retroarch().parent().unwrap().to_path_buf();
        assert!(folder.join("assets/a.png").is_file() && !folder.join("readme.txt").exists());
        let config = std::fs::read_to_string(folder.join("retroarch.cfg")).unwrap();
        assert!(config.contains(&format!("libretro_directory = \"{}\"", dirs.cores().display())));
    }

    #[test]
    fn unsafe_or_incomplete_engine_packages_leave_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let dirs = EngineDirs::new(dir.path());
        create_data_folders(&dirs).unwrap();
        for files in [
            &[("RetroArch-Win64/retroarch.exe", "x"), ("RetroArch-Win64/../../../evil.exe", "x")][..],
            &[("RetroArch-Win64/other.exe", "x")][..],
        ] {
            let archive = dir.path().join("a.7z");
            make_7z(&archive, files);
            assert!(unpack_engine(&archive, &dirs, &|_, _, _| {}).is_err());
            assert!(!dirs.retroarch().exists() && !dirs.root.join("retroarch.new").exists());
            assert!(!dir.path().join("evil.exe").exists());
        }
        for bad in ["../a", "/etc/a", "C:\\a", "a/../../b", "a:b", ""] {
            assert!(safe_relative_path(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn mac_processors_are_read_from_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = |name: &str, words: &[[u8; 4]]| {
            let path = dir.path().join(name);
            std::fs::write(&path, words.concat()).unwrap();
            path
        };
        let (intel, arm) = (0x0100_0007u32, 0x0100_000cu32);
        let thin = |name: &str, cpu: u32| file(name, &[0xfeed_facfu32.to_le_bytes(), cpu.to_le_bytes()]);
        let slice = |cpu: u32| [cpu.to_be_bytes(), [0; 4], [0; 4], [0; 4], [0; 4]];
        let mut words = vec![0xcafe_babeu32.to_be_bytes(), 2u32.to_be_bytes()];
        words.extend(slice(intel));
        words.extend(slice(arm));
        let universal = file("universal", &words);
        let (intel, arm) = (thin("intel", intel), thin("arm", arm));

        assert_eq!(mach_architectures(&intel), ["x86_64"]);
        assert_eq!(mach_architectures(&arm), ["aarch64"]);
        assert_eq!(mach_architectures(&universal), ["x86_64", "aarch64"]);
        assert!(mach_architectures(&file("text", &[*b"text"])).is_empty());
        assert!(mach_architectures(&file("cut", &[0xcafe_babeu32.to_be_bytes(), [0xff; 4]])).is_empty());
        assert!(mach_architectures(&dir.path().join("missing")).is_empty());

        assert_eq!(core_arch(&universal), std::env::consts::ARCH);
        if cfg!(target_os = "macos") {
            assert_eq!(core_arch(&intel), "x86_64");
            assert!(core_matches(&intel, "x86_64") && core_matches(&universal, "x86_64"));
            assert!(!core_matches(&arm, "x86_64"));
        }
    }

    #[test]
    fn cores_are_checked_against_the_published_index() {
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        writer.start_file("snes9x_libretro.dll", zip::write::SimpleFileOptions::default()).unwrap();
        writer.write_all(b"core").unwrap();
        let bytes = writer.finish().unwrap().into_inner();

        let index = format!("2026-12-26 {:08x} snes9x_libretro.dll.zip\n2026-12-26 zz bad.zip\n", crc32fast::hash(b"core"));
        let crc = find_core_crc(&index, "snes9x_libretro.dll.zip").unwrap();
        assert_eq!(unpack_core(&bytes, "snes9x_libretro.dll", crc).unwrap(), b"core");
        assert!(unpack_core(&bytes, "snes9x_libretro.dll", crc ^ 1).is_err());
        assert!(unpack_core(&bytes, "other.dll", crc).is_err());
        assert!(find_core_crc(&index, "missing.zip").is_none());
        assert!(find_core_crc(&index, "bad.zip").is_none());
    }

    #[test]
    fn downloads_stop_at_the_size_limit() {
        let mut out = Vec::new();
        assert!(copy_limited(&mut &[0u8; 100][..], &mut out, 99, |_| {}).is_err());
        assert_eq!(copy_limited(&mut &b"abc"[..], &mut Vec::new(), 3, |_| {}).unwrap().1,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }
}
