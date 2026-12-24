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
    }

    #[cfg(unix)]
    fn is_unix_elf_executable(path: &Path, metadata: &std::fs::Metadata, filename: &str) -> bool {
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
        let mut header = [0u8; 4];
        if file.read_exact(&mut header).is_err() {
            return false;
        }
        Self::has_elf_magic(&header)
    }
}

impl Scanner for LocalFileScanner {
    fn scan_directory(&self, root_path: &Path) -> Result<Vec<CandidateFile>, String> {
        if !root_path.exists() {
            return Err(format!("Path does not exist: {}", root_path.display()));
        }

        let mut results = Vec::new();

        let walker = WalkDir::new(root_path)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| {
                if e.file_type().is_dir() {
                    !Self::is_ignored_directory(e.file_name().to_string_lossy().as_ref())
                } else {
                    true
                }
            });

        for entry in walker.filter_map(|e| e.ok()) {
            if entry.file_type().is_file() {
                let path = entry.path();
                let fname = entry.file_name().to_string_lossy();
                let metadata = entry.metadata().map_err(|e| e.to_string())?;
                #[allow(unused_mut)]
                let mut is_exec = Self::is_candidate_executable(&fname);
                #[cfg(unix)]
                if !is_exec {
                    is_exec = Self::is_unix_elf_executable(path, &metadata, &fname);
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
