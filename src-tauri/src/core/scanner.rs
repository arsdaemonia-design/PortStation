use crate::core::models::CandidateFile;
use std::path::Path;
use walkdir::WalkDir;

pub trait Scanner {
    fn scan_directory(&self, root_path: &Path) -> Result<Vec<CandidateFile>, String>;
}

pub struct LocalFileScanner;

impl LocalFileScanner {
    pub fn new() -> Self {
        Self
    }

    fn is_ignored_directory(entry_name: &str) -> bool {
        matches!(
            entry_name.to_lowercase().as_str(),
            ".git"
                | "node_modules"
                | "target"
                | "__pycache__"
                | "logs"
                | "saves"
                | "screenshots"
                | ".venv"
                | "venv"
                | "toolchain"
                | "busybox"
                | "mingw"
                | "clang"
                | "llvm"
                | "obj"
                | "debug"
                | "build"
                | "tools"
                | "redist"
                | "_commonredist"
                | "directx"
                | "vcredist"
                | "prerequisites"
                | "deps"
                | "dependencies"
                | "shaders"
                | "cache"
        )
    }

    fn is_ignored_executable_name(lower: &str) -> bool {
        lower.starts_with("unins")
            || lower.starts_with("portstation")
            || lower.starts_with("portcave")
            || lower.contains("crashpad")
            || lower.contains("xbcompress")
            || lower.contains("xbdecompress")
            || lower.contains("vcredist")
            || lower.contains("vc_redist")
            || lower.contains("dxsetup")
            || lower.starts_with("defjamsetup-")
            || matches!(
                lower,
                "tsc.exe"
                    | "7z.exe"
                    | "7za.exe"
                    | "7zr.exe"
                    | "xdelta.exe"
                    | "xdelta3.exe"
                    | "ffmpeg.exe"
                    | "ffprobe.exe"
                    | "cmake.exe"
                    | "ninja.exe"
                    | "adb.exe"
                    | "fastboot.exe"
            )
            || lower.starts_with("pip")
            || lower.starts_with("python")
            || lower.ends_with(".so")
            || lower.contains(".so.")
            || lower.ends_with(".dll")
            || lower.ends_with(".dylib")
    }

    pub fn has_elf_magic(header: &[u8]) -> bool {
        header.len() >= 4 && header[..4] == [0x7F, b'E', b'L', b'F']
    }

    fn is_candidate_executable(filename: &str) -> bool {
        let lower = filename.to_lowercase();
        if Self::is_ignored_executable_name(&lower) {
            return false;
        }

        lower.ends_with(".exe")
            || lower.ends_with(".bat")
            || lower.ends_with(".cmd")
            || lower.ends_with(".appimage")
            || lower.ends_with(".sh")
            || lower.ends_with(".elf")
            || lower.ends_with(".command")
    }

    /// An application of macOS is a folder, but it counts as one program.
    pub fn is_mac_app(path: &Path) -> bool {
        path.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("app"))
            && path.join("Contents/MacOS").is_dir()
    }

    /// Programs of macOS without a bundle; libraries and object files share the first bytes.
    pub fn has_mach_o_magic(header: &[u8]) -> bool {
        if header.len() < 16 {
            return false;
        }
        let word = |at: usize| [header[at], header[at + 1], header[at + 2], header[at + 3]];
        match word(0) {
            [0xCF, 0xFA, 0xED, 0xFE] => u32::from_le_bytes(word(12)) == 2,
            // Java classes start the same way, followed by a version of 45 or more.
            [0xCA, 0xFE, 0xBA, 0xBE] => (1..20).contains(&u32::from_be_bytes(word(4))),
            _ => false,
        }
    }

    #[cfg(unix)]
    fn is_unix_program(path: &Path, metadata: &std::fs::Metadata, filename: &str) -> bool {
        use std::io::Read;
        use std::os::unix::fs::PermissionsExt;

        let lower = filename.to_lowercase();
        if Self::is_ignored_executable_name(&lower) {
            return false;
        }
        if metadata.permissions().mode() & 0o111 == 0 {
            return false;
        }
        let Ok(mut file) = std::fs::File::open(path) else {
            return false;
        };
        let mut header = [0u8; 16];
        if file.read_exact(&mut header).is_err() {
            return false;
        }
        if cfg!(target_os = "macos") {
            Self::has_mach_o_magic(&header)
        } else {
            Self::has_elf_magic(&header)
        }
    }
}

impl Scanner for LocalFileScanner {
    fn scan_directory(&self, root_path: &Path) -> Result<Vec<CandidateFile>, String> {
        if !root_path.exists() {
            return Err(format!("Path does not exist: {}", root_path.display()));
        }

        let mut results = Vec::new();

        let mut walker = WalkDir::new(root_path)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| {
                if e.file_type().is_dir() {
                    !Self::is_ignored_directory(e.file_name().to_string_lossy().as_ref())
                } else {
                    true
                }
            });

        while let Some(entry) = walker.next() {
            let Ok(entry) = entry else {
                continue;
            };
            if entry.file_type().is_dir() && Self::is_mac_app(entry.path()) {
                // Its inner scripts and tools are not games.
                walker.skip_current_dir();
                let filename = entry.file_name().to_string_lossy().to_string();
                if cfg!(target_os = "macos")
                    && !Self::is_ignored_executable_name(&filename.to_lowercase())
                {
                    results.push(CandidateFile {
                        path: entry.path().to_string_lossy().to_string(),
                        filename,
                        size: 0,
                        is_executable: true,
                    });
                }
                continue;
            }
            if entry.file_type().is_file() {
                let path = entry.path();
                let fname = entry.file_name().to_string_lossy();
                let metadata = entry.metadata().map_err(|e| e.to_string())?;
                #[allow(unused_mut)]
                let mut is_exec = Self::is_candidate_executable(&fname);
                #[cfg(unix)]
                if !is_exec {
                    is_exec = Self::is_unix_program(path, &metadata, &fname);
                }

                if is_exec {
                    results.push(CandidateFile {
                        path: path.to_string_lossy().to_string(),
                        filename: entry.file_name().to_string_lossy().to_string(),
                        size: metadata.len(),
                        is_executable: true,
                    });
                }
            }
        }

        Ok(results)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{create_dir, File};
    use tempfile::tempdir;

    #[test]
    fn test_scanner_finds_executables_and_ignores_git() {
        let temp = tempdir().expect("Failed to create tempdir");
        let root = temp.path();

        // Create an executable candidate
        let fake_exe = root.join("game.exe");
        File::create(&fake_exe).expect("Failed to create fake exe");

        // Create ignored directory with an exe
        let git_dir = root.join(".git");
        create_dir(&git_dir).expect("Failed to create .git dir");
        let git_exe = git_dir.join("ignored.exe");
        File::create(&git_exe).expect("Failed to create ignored exe");

        let scanner = LocalFileScanner::new();
        let candidates = scanner.scan_directory(root).expect("Scan failed");

        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].filename, "game.exe");
    }

    #[test]
    fn test_scanner_does_not_treat_def_jam_setup_as_installed_game() {
        assert!(!LocalFileScanner::is_candidate_executable(
            "DefJamSetup-0.10.5-windows-x64.exe"
        ));
        assert!(LocalFileScanner::is_candidate_executable("DefJamFFNY.exe"));
        assert!(LocalFileScanner::is_candidate_executable(
            "DefJamLauncher.exe"
        ));
    }

    #[test]
    fn mac_apps_count_as_one_program() {
        let temp = tempdir().unwrap();
        let app = temp.path().join("recarbon-macos/ReCarbon.app");
        std::fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
        std::fs::create_dir_all(app.join("Contents/Resources")).unwrap();
        File::create(app.join("Contents/Resources/fetch.bat")).unwrap();
        File::create(app.join("Contents/Resources/setup.sh")).unwrap();

        let found = LocalFileScanner::new().scan_directory(temp.path()).unwrap();
        let names: Vec<&str> = found.iter().map(|file| file.filename.as_str()).collect();
        assert_eq!(names, if cfg!(target_os = "macos") { vec!["ReCarbon.app"] } else { vec![] });
    }

    #[test]
    fn mach_o_programs_are_told_apart_from_libraries_and_java() {
        let thin = |kind: u8| {
            [0xCF, 0xFA, 0xED, 0xFE, 12, 0, 0, 1, 0, 0, 0, 0, kind, 0, 0, 0]
        };
        assert!(LocalFileScanner::has_mach_o_magic(&thin(2)));
        assert!(!LocalFileScanner::has_mach_o_magic(&thin(6)));
        let shared = |count: u8| [0xCA, 0xFE, 0xBA, 0xBE, 0, 0, 0, count, 0, 0, 0, 0, 0, 0, 0, 0];
        assert!(LocalFileScanner::has_mach_o_magic(&shared(2)));
        assert!(!LocalFileScanner::has_mach_o_magic(&shared(61)));
    }

    #[test]
    fn test_elf_magic_and_shared_library_exclusion() {
        assert!(LocalFileScanner::has_elf_magic(b"\x7FELF\x02\x01\x01\x00"));
        assert!(!LocalFileScanner::has_elf_magic(b"MZ\x90\x00"));
        assert!(!LocalFileScanner::is_ignored_executable_name("crashbandicoot"));
        assert!(LocalFileScanner::is_ignored_executable_name("libvulkan.so"));
        assert!(LocalFileScanner::is_ignored_executable_name("libssl.so.3"));
    }

    #[test]
    fn test_scanner_ignores_portstation_and_tools_directory() {
        let temp = tempdir().expect("Failed to create tempdir");
        let root = temp.path();

        File::create(root.join("PortStation.exe")).unwrap();
        File::create(root.join("PortStation-windows-x64.exe")).unwrap();
        File::create(root.join("portstation-core.exe")).unwrap();
        File::create(root.join("Dusklight.exe")).unwrap();

        let tools_dir = root.join("tools");
        create_dir(&tools_dir).unwrap();
        File::create(tools_dir.join("helper.exe")).unwrap();

        let scanner = LocalFileScanner::new();
        let candidates = scanner.scan_directory(root).expect("Scan failed");
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].filename, "Dusklight.exe");
    }
}
