use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone)]
pub enum LaunchRunner {
    Native,
    Wine {
        wine_binary: String,
        prefix: Option<String>,
    },
    Custom {
        command: String,
    },
}

pub trait Launcher {
    fn launch(
        &self,
        executable_path: &Path,
        working_dir: &Path,
        args: &[String],
        runner: &LaunchRunner,
    ) -> Result<u32, String>;
}

fn has_extension(path: &Path, options: &[&str]) -> bool {
    path.extension()
        .is_some_and(|extension| options.iter().any(|option| extension.eq_ignore_ascii_case(option)))
}

fn is_app(path: &Path) -> bool {
    has_extension(path, &["app"]) && path.is_dir()
}

fn is_windows_program(path: &Path) -> bool {
    has_extension(path, &["exe", "bat", "cmd"])
}

/// Some tools drop the execution permission when they unpack an application.
#[cfg(unix)]
fn allow_running(app: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let programs = std::fs::read_dir(app.join("Contents/MacOS")).into_iter().flatten().flatten();
    for program in programs {
        let Ok(metadata) = program.metadata() else {
            continue;
        };
        let mode = metadata.permissions().mode();
        if metadata.is_file() && mode & 0o111 == 0 {
            let allowed = std::fs::Permissions::from_mode(mode | 0o755);
            let _ = std::fs::set_permissions(program.path(), allowed);
        }
    }
}

#[cfg(not(unix))]
fn allow_running(_app: &Path) {}

pub struct SafeProcessLauncher;

impl SafeProcessLauncher {
    pub fn new() -> Self {
        Self
    }

    pub fn launch_child(
        &self,
        executable_path: &Path,
        working_dir: &Path,
        args: &[String],
        runner: &LaunchRunner,
    ) -> Result<std::process::Child, String> {
        if !executable_path.exists() {
            return Err(format!(
                "Executable not found at: {}",
                executable_path.display()
            ));
        }

        if !working_dir.exists() {
            return Err(format!(
                "Working directory not found at: {}",
                working_dir.display()
            ));
        }

        if cfg!(target_os = "macos")
            && matches!(runner, LaunchRunner::Native)
            && is_windows_program(executable_path)
        {
            return Err("es un programa de Windows. Descarga la versión para Mac desde Explorar o activa Wine en sus opciones de lanzamiento.".to_string());
        }

        let mut cmd = match runner {
            // macOS starts applications itself; "-W" waits until the game closes.
            LaunchRunner::Native if cfg!(target_os = "macos") && is_app(executable_path) => {
                allow_running(executable_path);
                let mut c = Command::new("/usr/bin/open");
                c.arg("-W").arg("-a").arg(executable_path);
                if !args.is_empty() {
                    c.arg("--args").args(args);
                }
                c
            }
            // These scripts talk to the user, so they need the window of Terminal.
            LaunchRunner::Native
                if cfg!(target_os = "macos") && has_extension(executable_path, &["command"]) =>
            {
                let mut c = Command::new("/usr/bin/open");
                c.arg(executable_path);
                c
            }
            LaunchRunner::Native => {
                let mut c = Command::new(executable_path);
                c.args(args);
                c
            }
            LaunchRunner::Wine {
                wine_binary,
                prefix,
            } => {
                let mut c = Command::new(wine_binary);
                if let Some(p) = prefix {
                    c.env("WINEPREFIX", p);
                }
                c.arg(executable_path);
                c.args(args);
                c
            }
            LaunchRunner::Custom { command } => {
                let mut c = Command::new(command);
                c.arg(executable_path);
                c.args(args);
                c
            }
        };

        // Strict working directory enforcement as required by spec
        cmd.current_dir(working_dir);

        cmd.spawn()
            .map_err(|e| format!("Failed to spawn process: {}", e))
    }
}

impl Launcher for SafeProcessLauncher {
    fn launch(
        &self,
        executable_path: &Path,
        working_dir: &Path,
        args: &[String],
        runner: &LaunchRunner,
    ) -> Result<u32, String> {
        let child = self.launch_child(executable_path, working_dir, args, runner)?;
        Ok(child.id())
    }
}
