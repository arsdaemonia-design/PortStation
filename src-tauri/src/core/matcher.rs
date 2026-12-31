use crate::core::models::{CandidateFile, MatchStatus, Project};

#[derive(Debug, Clone)]
pub struct MatchEvaluation {
    pub status: MatchStatus,
    pub score: u32,
    pub matched_project_id: Option<String>,
    pub matched_game_id: Option<String>,
    pub evidence: Vec<String>,
}

pub trait Matcher {
    fn evaluate_candidate(
        &self,
        candidate: &CandidateFile,
        file_hash: Option<&str>,
    ) -> MatchEvaluation;
}

pub struct HeuristicMatcher {
    projects: Vec<Project>,
}

fn is_safe_partial_exe_match(candidate_stem: &str, rule_stem: &str) -> bool {
    if rule_stem.len() < 4 || candidate_stem == rule_stem {
        return false;
    }
    if rule_stem.len() >= 6 {
        return candidate_stem.contains(rule_stem);
    }
    for (idx, _) in candidate_stem.match_indices(rule_stem) {
        let before_ok = idx == 0
            || candidate_stem[..idx]
                .chars()
                .next_back()
                .is_some_and(|c| !c.is_ascii_alphanumeric());
        let after_idx = idx + rule_stem.len();
        let after_ok = after_idx == candidate_stem.len()
            || candidate_stem[after_idx..]
                .chars()
                .next()
                .is_some_and(|c| !c.is_ascii_alphanumeric());
        if before_ok && after_ok {
            return true;
        }
    }
    false
}

fn strip_executable_suffix(lower_name: &str) -> Option<&str> {
    for suffix in [".exe", ".appimage", ".elf", ".bin", ".sh", ".bat", ".cmd", ".command", ".app"] {
        if let Some(stem) = lower_name.strip_suffix(suffix) {
            return Some(stem);
        }
    }
    if !lower_name.contains('.') {
        return Some(lower_name);
    }
    None
}

fn strip_release_suffixes(raw: &str) -> String {
    let mut s = raw.trim().to_lowercase();
    for suffix in [
        "-windows-x86_64",
        "-windows-x64",
        "-win-x86_64",
        "-win-x64",
        "-win64",
        "-linux-x86_64",
        "-linux-x64",
        "-linux-aarch64",
        "-macos-arm64",
        "-macos-x64",
        "-android-arm64",
        "-portable",
        "-setup",
        "-release",
    ] {
        if let Some(stripped) = s.strip_suffix(suffix) {
            s = stripped.to_string();
        }
    }
    // Strip trailing version tags like -v1.4.0, _v0.2, -1.4.0
    if let Some(idx) = s.rfind(|c| c == '-' || c == '_') {
        let tail = s[idx + 1..].trim_start_matches('v');
        if !tail.is_empty()
            && tail.contains('.')
            && tail.chars().all(|c| c.is_ascii_digit() || c == '.')
        {
            s.truncate(idx);
        }
    }
    s
}

fn normalize_slug(raw: &str) -> String {
    let cleaned = strip_release_suffixes(raw.trim_matches('*'));
    cleaned
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

fn is_generic_slug(slug: &str) -> bool {
    slug.len() < 6
        || matches!(
            slug,
            "launcher"
                | "client"
                | "server"
                | "recomp"
                | "decomp"
                | "game"
                | "setup"
                | "install"
                | "release"
                | "portable"
                | "windows"
                | "android"
                | "linux"
                | "macos"
                | "ports"
                | "games"
                | "downloads"
                | "descargas"
                | "pokemon"
                | "zelda"
                | "mario"
                | "sonic"
                | "metroid"
                | "megaman"
        )
}

fn is_helper_executable_stem(lower_stem: &str) -> bool {
    ["updater", "probe", "unins", "crash", "redist", "vcredist", "dxsetup"]
        .iter()
        .any(|tok| lower_stem.contains(tok))
}

fn is_generic_executable_stem(stem: &str) -> bool {
    matches!(
        stem,
        "game" | "launcher" | "start" | "play" | "run" | "client" | "app" | "main"
    )
}

fn parent_folder_segments(path: &str) -> Vec<&str> {
    let mut parts: Vec<&str> = path.split(['/', '\\']).filter(|p| !p.is_empty()).collect();
    if !parts.is_empty() {
        parts.pop(); // remove filename
    }
    parts
}

impl HeuristicMatcher {
    pub fn new(projects: Vec<Project>) -> Self {
        Self { projects }
    }
}

impl Default for HeuristicMatcher {
    fn default() -> Self {
        let registry = crate::core::registry::EmbeddedSeedRegistry::new();
        Self::new(crate::core::registry::Registry::list_all_projects(
            &registry,
        ))
    }
}

impl Matcher for HeuristicMatcher {
    fn evaluate_candidate(
        &self,
        candidate: &CandidateFile,
        file_hash: Option<&str>,
    ) -> MatchEvaluation {
        let mut best_score = 0u32;
        let mut best_evidence = Vec::new();
        let mut matched_project_id = None;
        let mut matched_game_id = None;

        let lower_filename = candidate.filename.to_lowercase();
        let lower_path = candidate.path.to_lowercase();

        for proj in &self.projects {
            // Unverified catalog entries are not automatically matched by the scanner
            if !proj.detection.verified {
                continue;
            }

            let mut current_score = 0u32;
            let mut current_evidence = Vec::new();
            let mut is_match = false;

            // 1. Structural / Name checks against registered executables
            let candidate_stem_opt = if candidate.is_executable {
                strip_executable_suffix(&lower_filename)
            } else {
                None
            };

            for (idx, exe) in proj.detection.executables.iter().enumerate() {
                let lower_exe = exe.to_lowercase();
                let base_exe = lower_exe.strip_suffix(".exe").unwrap_or(&lower_exe);
                if lower_filename == lower_exe
                    || candidate_stem_opt
                        .is_some_and(|stem| !base_exe.is_empty() && stem == base_exe)
                {
                    let exe_score = if idx == 0 { 85 } else { 70 };
                    current_score += exe_score;
                    current_evidence
                        .push(format!("Exact executable match '{}' (+{})", exe, exe_score));
                    is_match = true;
                    break;
                } else if let Some(candidate_stem) = candidate_stem_opt {
                    if is_safe_partial_exe_match(candidate_stem, base_exe) {
                        current_score += 60;
                        current_evidence.push(format!("Partial executable match '{}' (+60)", exe));
                        is_match = true;
                        break;
                    }
                }
            }

            // 2. Folder patterns check
            if is_match {
                for pattern in &proj.detection.folder_patterns {
                    let clean_pat = pattern.trim_matches('*').to_lowercase();
                    let os_neutral_pat = clean_pat
                        .strip_suffix("-windows")
                        .or_else(|| clean_pat.strip_suffix("_windows"))
                        .filter(|s| s.len() >= 4);
                    if lower_path.contains(&clean_pat)
                        || os_neutral_pat.is_some_and(|neutral| lower_path.contains(neutral))
                    {
                        current_score += 15;
                        current_evidence.push(format!(
                            "Directory path matches folder pattern '{}' (+15)",
                            pattern
                        ));
                        break;
                    }
                }
            }

            // 3. Hash checks
            if let Some(hash) = file_hash {
                if proj.detection.known_hashes.contains(&hash.to_string()) {
                    current_score += 100;
                    current_evidence
                        .push("Exact SHA-256 match found in database (+100)".to_string());
                    is_match = true;
                }
            }

            if is_match && current_score > best_score {
                best_score = current_score;
                best_evidence = current_evidence;
                matched_project_id = Some(proj.id.clone());
                matched_game_id = Some(proj.game_id.clone());
            }
        }

        // Tier 2: Safe fallback by repository slug / folder pattern when Tier 1 did not reach 60
        if best_score < 60 {
            let candidate_stem_opt = if candidate.is_executable {
                strip_executable_suffix(&lower_filename)
            } else {
                None
            };
            let is_helper_exe = candidate_stem_opt.is_some_and(is_helper_executable_stem);
            if !is_helper_exe {
            let norm_exe_stem = candidate_stem_opt
                .map(normalize_slug)
                .filter(|s| !is_generic_slug(s));
            let is_generic_exe = candidate_stem_opt
                .is_some_and(is_generic_executable_stem);
            let folder_slugs: Vec<String> = parent_folder_segments(&candidate.path)
                .into_iter()
                .map(normalize_slug)
                .filter(|s| !is_generic_slug(s))
                .collect();

            // A repository shared by several games does not identify any of them.
            let mut repo_uses: std::collections::HashMap<String, usize> = Default::default();
            for proj in &self.projects {
                if let Some(name) = proj.repository.as_ref().and_then(|r| r.name.as_deref()) {
                    *repo_uses.entry(normalize_slug(name)).or_default() += 1;
                }
            }

            // The executables on record are those of Windows, so they say nothing about an
            // application of macOS; only the exact name of its folder does.
            let is_mac_app = lower_filename.ends_with(".app");

            for proj in &self.projects {
                let has_executables = proj.detection.verified && !proj.detection.executables.is_empty();
                if has_executables && !is_mac_app {
                    continue;
                }
                let mut rule_slugs: Vec<String> = Vec::new();
                for pat in &proj.detection.folder_patterns {
                    let s = normalize_slug(pat);
                    if !is_generic_slug(&s) && !rule_slugs.contains(&s) {
                        rule_slugs.push(s);
                    }
                }
                if let Some(repo_name) = proj.repository.as_ref().and_then(|r| r.name.as_deref()) {
                    let s = normalize_slug(repo_name);
                    let is_shared = repo_uses.get(&s).is_some_and(|uses| *uses > 1);
                    if !is_shared && !is_generic_slug(&s) && !rule_slugs.contains(&s) {
                        rule_slugs.push(s);
                    }
                }
                // The project id only counts as the whole name: many are common words.
                let id_slug = normalize_slug(&proj.id);
                let is_id = |slug: &str| !is_generic_slug(&id_slug) && slug == id_slug;

                let mut tier2_score = 0u32;
                let mut tier2_evidence = Vec::new();

                if let Some(ref exe_slug) = norm_exe_stem {
                    if let Some(matched) = rule_slugs
                        .iter()
                        .chain([&id_slug])
                        .find(|r| r.as_str() == exe_slug.as_str() && (is_id(r) || rule_slugs.contains(r)))
                    {
                        tier2_score = 70;
                        tier2_evidence.push(format!(
                            "Tier 2 executable slug match '{}' (+70)",
                            matched
                        ));
                    }
                }

                if tier2_score == 0 {
                    for fslug in &folder_slugs {
                        if let Some(matched) = rule_slugs
                            .iter()
                            .find(|r| fslug == *r || (!has_executables && r.len() >= 8 && fslug.starts_with(r.as_str())))
                            .or_else(|| is_id(fslug).then_some(&id_slug))
                        {
                            tier2_score = if is_generic_exe { 45 } else { 65 };
                            tier2_evidence.push(format!(
                                "Tier 2 folder slug match '{}' (+{})",
                                matched, tier2_score
                            ));
                            break;
                        }
                    }
                }

                if tier2_score > best_score {
                    best_score = tier2_score;
                    best_evidence = tier2_evidence;
                    matched_project_id = Some(proj.id.clone());
                    matched_game_id = Some(proj.game_id.clone());
                }
            }
            }
        }

        let status = if best_score >= 100 {
            MatchStatus::VERIFIED
        } else if best_score >= 60 {
            MatchStatus::RECOGNIZED
        } else if best_score >= 30 {
            MatchStatus::POSSIBLE_MATCH
        } else {
            MatchStatus::UNKNOWN
        };

        MatchEvaluation {
            status,
            score: best_score,
            matched_project_id,
            matched_game_id,
            evidence: best_evidence,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_matcher_recognizes_dusklight_by_name() {
        let matcher = HeuristicMatcher::default();
        let candidate = CandidateFile {
            path: "E:/Games/Dusklight.exe".to_string(),
            filename: "Dusklight.exe".to_string(),
            size: 15_000_000,
            is_executable: true,
        };

        let result = matcher.evaluate_candidate(&candidate, None);
        assert_eq!(result.status, MatchStatus::VERIFIED);
        assert_eq!(result.matched_project_id.as_deref(), Some("dusklight"));
    }

    /// Paths taken from the packages of each project, as they look once extracted.
    #[test]
    fn test_matcher_tells_the_fighting_games_apart() {
        let matcher = HeuristicMatcher::default();
        let cases = [
            ("SaintSeiyaDecomp/sstheh.exe", "saint-seiya-the-hades"),
            ("SaintSeiyaDecomp/SaintSeiyaDecomp-setup.exe", "saint-seiya-the-hades"),
            ("SaintSeiya_Recomp_v0.9.1/saintseiya.exe", "saint-seiya-the-sanctuary"),
            ("Tekken1/Tekken1Recompiled-0.2.4.exe", "tekken-1-recomp"),
            ("tekken-2-0.1.2-windows-x64/tekken_2.exe", "tekken-2-recomp"),
            ("Tekken3Recompiled-v0.1.4-Easy-Setup/Play Tekken 3.exe", "tekken-3-recompiled"),
            ("ttt-v0.2.1-windows-x86_64/ttt.exe", "tekken-tag-tournament"),
            ("Tekken4NativeRecomp-v0.3.0-win64/Tekken4Launcher.exe", "tekken-4-native-recomp"),
            ("Tekken5NativeRecomp-v0.2.0-Windows-x64/Tekken5Launcher.exe", "tekken-5-native-recomp"),
            ("T5DR-Online-1.2.5/T5DR Online.exe", "tekken-5-dark-resurrection-online"),
            ("TTT2-Recomp-0.2.26-Windows-x64/ttt2_setup.exe", "tekken-tag-tournament-2-recomp"),
            ("Release 0.5 Beta/SFxTLauncher.exe", "street-fighter-x-tekken-recomp"),
            ("3SX-0eac0cb-windows/bin/3sx.exe", "street-fighter-iii-3rd-strike-3sx"),
            ("SF3comp/sf3comp-launcher.exe", "street-fighter-iii-sf3comp"),
            ("sfa-0.2.16-windows-x64/Street_Fighter_Alpha_3__Recompiled.exe", "street-fighter-alpha-3-psx-recomp"),
            ("street-fighter-ex-plus-alpha-0.1.2-windows-x64/street_fighter_ex_plus_alpha.exe", "street-fighter-ex-plus-alpha-recomp"),
            ("ssf2t/ssf2t.exe", "super-street-fighter-ii-turbo-dos"),
            ("Voldorium-1.2.7-windows/Voldorium.exe", "soulcalibur-voldorium"),
            ("Soulcalibur2Recomp/soulcalibur2-launcher.exe", "soulcalibur-2-xbox-recomp"),
            ("SoulCaliburIII_Recomp/SC3 Launcher.exe", "soulcalibur-3-recomp"),
            ("VirtuaFighter/VirtuaFighter.exe", "virtua-fighter-recomp"),
            ("VirtuaFighter2/VirtuaFighter2.exe", "virtua-fighter-2-recomp"),
            ("VirtuaFighter3/VirtuaFighter3.exe", "virtua-fighter-3-recomp"),
            ("VirtuaFighter4/VirtuaFighter4.exe", "virtua-fighter-4-recomp"),
            ("UMK3-PC-0.8.6/UMK3-Launcher.exe", "ultimate-mortal-kombat-3-ios-port"),
            ("kigold-recomp-v0.4.1/kig.exe", "killer-instinct-gold-recompiled"),
            ("DBZ-Burst-Limit-Recompiled/burstlimit.exe", "dragon-ball-z-burst-limit-recomp"),
            ("dbfb-0.2.1-windows-x64/DBFinalBout_Recompiled.exe", "dragon-ball-gt-final-bout-recomp"),
            ("dragonballzultimatebattle22-0.1.4-windows-x64/Dragon_Ball_Z_Ultimate_Battle_22.exe", "dragon-ball-z-ultimate-battle-22-recomp"),
            ("naruto-rise-recomp-win-amd64/narutorise.exe", "naruto-rise-of-a-ninja-recomp"),
            ("broken-bond-recomp-win-amd64/broken_bond.exe", "naruto-the-broken-bond-recomp"),
            ("NarutoLauncher-Windows-x64-v1.7.2/NarutoLauncher.exe", "naruto-clash-of-ninja-recomp"),
            ("DOA1U-XBERecomp/DOA1U.exe", "dead-or-alive-1-ultimate-recomp"),
            ("DOA2U-XBERecomp/DOA2U.exe", "dead-or-alive-2-ultimate-recomp"),
            ("bloodyextreme/BloodyRoarExtreme.exe", "bloody-roar-extreme-recomp"),
            ("BR4_Windows/runtime/ps2EntryRunner.exe", "bloody-roar-4-recomp"),
            ("cvs2-windows-1.1.2/cvs2.exe", "capcom-vs-snk-2-native"),
            ("KOFXI_0.9.28_Windows_x64/KOFXI.exe", "king-of-fighters-xi-port"),
            ("rivalschools-0.2.0-windows-x64/Rival_Schools.exe", "rival-schools-recomp"),
            ("rival-schools-sjgnsn-0.2.0-windows-x64/Shiritsu_Justice_Gakuen__Nekketsu_Seishun_Nikki_2.exe", "rival-schools-2-nekketsu-seishun-nikki-2"),
        ];
        for (path, game_id) in cases {
            let result = matcher.evaluate_candidate(
                &CandidateFile {
                    path: format!("D:/Juegos/{path}"),
                    filename: path.rsplit('/').next().unwrap().to_string(),
                    size: 1,
                    is_executable: true,
                },
                None,
            );
            assert_eq!(result.matched_game_id.as_deref(), Some(game_id), "{path}: {:?}", result.evidence);
            assert!(result.score >= 60, "{path}: {}", result.score);
        }
    }

    #[test]
    fn test_matcher_catalogs_the_users_new_port_folders() {
        let matcher = HeuristicMatcher::default();
        let cases = [
            (
                "E:/Games/Ports/Bloodborne-Windows/bbport-windows/Bloodborne.exe",
                "Bloodborne.exe",
                "bloodborne-pc-windows",
                "bloodborne",
            ),
            (
                "E:/Games/Ports/BLACK-XBERecomp/BLACK.exe",
                "BLACK.exe",
                "black-xberecomp",
                "black-xbox-recomp",
            ),
            (
                "E:/Games/Ports/Tenkaichi3Decomp-windows-x64/Tenkaichi3Decomp/Tenkaichi3Decomp.exe",
                "Tenkaichi3Decomp.exe",
                "tenkaichi-3-decomp",
                "dragon-ball-z-budokai-tenkaichi-3",
            ),
            (
                "E:/Games/Ports/WindWakerHD-v0.3.0-devel/Wind Waker HD.exe",
                "Wind Waker HD.exe",
                "wind-waker-hd-recomp",
                "the-wind-waker-hd",
            ),
            (
                "E:/Games/Ports/CTR-NitroFueled-PC-portable-windows/CTR-NitroFueled-PC.exe",
                "CTR-NitroFueled-PC.exe",
                "ctr-nitro-fueled-pc",
                "crash-team-racing-nitro-fueled",
            ),
            (
                "E:/Games/Ports/spartanport-windows/spartanport-windows/SpartanPort.exe",
                "SpartanPort.exe",
                "spartanport-gow3",
                "god-of-war-iii-remastered",
            ),
            (
                "E:/Games/Ports/DEF JAM FNY/Install/DefJamLauncher.exe",
                "DefJamLauncher.exe",
                "def-jam-fight-for-ny-recompiled",
                "def-jam-fight-for-ny",
            ),
        ];

        for (path, filename, project_id, game_id) in cases {
            let result = matcher.evaluate_candidate(
                &CandidateFile {
                    path: path.to_string(),
                    filename: filename.to_string(),
                    size: 1,
                    is_executable: true,
                },
                None,
            );
            assert_eq!(result.status, MatchStatus::VERIFIED, "{path}");
            assert_eq!(result.matched_project_id.as_deref(), Some(project_id));
            assert_eq!(result.matched_game_id.as_deref(), Some(game_id));
        }
    }

    /// Paths below mirror the real contents of the GitHub release archives
    /// (inspected on 2026-10-25), so detection rules stay tied to actual files.
    #[test]
    fn test_matcher_recognizes_portsdr_releases_by_real_executables() {
        let matcher = HeuristicMatcher::default();
        let cases = [
            ("E:/Games/Ports/CoD3Recomp/CoD3SP_s.exe", "CoD3SP_s.exe", "cod3-recomp"),
            (
                "E:/Games/Ports/DragonsCrownProPC-v0.7.1-windows-x64/dragons_crown_pro.exe",
                "dragons_crown_pro.exe",
                "dragons-crown-pro-pc",
            ),
            (
                "E:/Games/Ports/tlg-windows-x86_64/The Last Guardian.exe",
                "The Last Guardian.exe",
                "tlg-pc",
            ),
            (
                "E:/Games/Ports/tlg-windows-x86_64/Play The Last Guardian.exe",
                "Play The Last Guardian.exe",
                "tlg-pc",
            ),
            (
                "E:/Games/Ports/infamous-windows-x86_64/inFAMOUS Second Son.exe",
                "inFAMOUS Second Son.exe",
                "infamous-second-son-pc",
            ),
            (
                "E:/Games/Ports/Killzone Shadow Fall/Killzone Shadow Fall.exe",
                "Killzone Shadow Fall.exe",
                "killzone-shadowfall-pc",
            ),
            (
                "E:/Games/Ports/Killzone Shadow Fall/bin/KillzoneShadowFall.exe",
                "KillzoneShadowFall.exe",
                "killzone-shadowfall-pc",
            ),
            ("E:/Games/Ports/Killzone/killzone.exe", "killzone.exe", "killzone-recomp"),
        ];

        for (path, filename, project_id) in cases {
            let result = matcher.evaluate_candidate(
                &CandidateFile {
                    path: path.to_string(),
                    filename: filename.to_string(),
                    size: 1,
                    is_executable: true,
                },
                None,
            );
            assert_eq!(
                result.matched_project_id.as_deref(),
                Some(project_id),
                "{path} -> {:?}",
                result.evidence
            );
            assert!(result.status != MatchStatus::UNKNOWN, "{path}");
        }
    }

    #[test]
    fn test_matcher_ignores_helper_executables_and_removed_entries() {
        let matcher = HeuristicMatcher::default();
        for (path, filename) in [
            ("E:/Games/Ports/tlg-windows-x86_64/out/tlg-probe.exe", "tlg-probe.exe"),
            ("E:/Games/Ports/DragonsCrownProPC-v0.7.1-windows-x64/trg-updater.exe", "trg-updater.exe"),
            // inFAMOUS 1 entry was removed: its repository does not exist.
            ("E:/Games/Ports/inFamous-PC-Enhanced/inFamous.exe", "inFamous.exe"),
        ] {
            let result = matcher.evaluate_candidate(
                &CandidateFile {
                    path: path.to_string(),
                    filename: filename.to_string(),
                    size: 1,
                    is_executable: true,
                },
                None,
            );
            assert_eq!(result.status, MatchStatus::UNKNOWN, "{path} -> {:?}", result.matched_project_id);
        }
    }
    #[test]
    fn test_short_executable_names_do_not_false_positive_on_unrelated_games() {
        let matcher = HeuristicMatcher::default();
        for (path, filename) in [
            ("E:/Games/Ports/BlackMesa/BlackMesa.exe", "BlackMesa.exe"),
            ("E:/Games/Ports/Pokemon/PokemonBlack.exe", "PokemonBlack.exe"),
            ("E:/Games/Ports/GBA/BanjoPilotGBA.exe", "BanjoPilotGBA.exe"),
        ] {
            let result = matcher.evaluate_candidate(
                &CandidateFile {
                    path: path.to_string(),
                    filename: filename.to_string(),
                    size: 1,
                    is_executable: true,
                },
                None,
            );
            assert_eq!(
                result.status,
                MatchStatus::UNKNOWN,
                "{path} -> {:?}",
                result.matched_project_id
            );
        }

        let valid_black = matcher.evaluate_candidate(
            &CandidateFile {
                path: "E:/Games/Ports/BLACK/BLACK-win64.exe".to_string(),
                filename: "BLACK-win64.exe".to_string(),
                size: 1,
                is_executable: true,
            },
            None,
        );
        assert_eq!(
            valid_black.matched_project_id.as_deref(),
            Some("black-xberecomp")
        );
    }

    #[test]
    fn test_matcher_recognizes_a_program_named_like_its_project() {
        let matcher = HeuristicMatcher::default();
        let evaluate = |path: &str| {
            let candidate = CandidateFile {
                path: path.to_string(),
                filename: path.rsplit('/').next().unwrap().to_string(),
                size: 1,
                is_executable: true,
            };
            matcher.evaluate_candidate(&candidate, None).matched_project_id
        };
        let spyro = evaluate("E:/Games/Ports/Windows/Spyro/openpete-spyro1.exe");
        assert_eq!(spyro.as_deref(), Some("openpete-spyro1"));
        assert_eq!(evaluate("E:/Games/Ports/Windows/Spyro/openpete-spyro1-tools.exe"), None);
    }

    #[test]
    fn test_matcher_recognizes_linux_elf_and_appimage_binaries() {
        let matcher = HeuristicMatcher::default();
        let elf_candidate = CandidateFile {
            path: "/home/deck/Games/Ports/SpartanPort/SpartanPort".to_string(),
            filename: "SpartanPort".to_string(),
            size: 10_000_000,
            is_executable: true,
        };
        let eval_elf = matcher.evaluate_candidate(&elf_candidate, None);
        assert_eq!(eval_elf.status, MatchStatus::VERIFIED);
        assert_eq!(
            eval_elf.matched_project_id.as_deref(),
            Some("spartanport-gow3")
        );

        let appimage_candidate = CandidateFile {
            path: "/home/deck/Games/Ports/Ghostship/Ghostship-x86_64.AppImage".to_string(),
            filename: "Ghostship-x86_64.AppImage".to_string(),
            size: 25_000_000,
            is_executable: true,
        };
        let eval_appimage = matcher.evaluate_candidate(&appimage_candidate, None);
        assert_eq!(
            eval_appimage.matched_project_id.as_deref(),
            Some("ghostship")
        );
    }

    #[test]
    fn test_matcher_recognizes_mac_apps_by_their_folder() {
        let matcher = HeuristicMatcher::default();
        let cases = [
            ("recarbon-macos/ReCarbon.app", "recarbon-macos"),
            ("demons-souls-recomp/Soulbrandt.app", "demons-souls-recomp"),
            ("def-jam-fight-for-ny-recompiled/Def Jam Recompiled.app", "def-jam-fight-for-ny-recompiled"),
            ("soulcalibur-2-xbox-recomp/Soulcalibur II Recomp.app", "soulcalibur-2-xbox-recomp"),
        ];
        for (path, project) in cases {
            let candidate = CandidateFile {
                path: format!("/Volumes/SSD/Games/Ports/Mac/{path}"),
                filename: path.rsplit('/').next().unwrap().to_string(),
                size: 0,
                is_executable: true,
            };
            let result = matcher.evaluate_candidate(&candidate, None);
            assert_eq!(result.matched_project_id.as_deref(), Some(project), "{path}");
            assert_eq!(result.status, MatchStatus::RECOGNIZED, "{path}");
        }
    }

    #[test]
    fn test_matcher_tier2_matches_by_folder_and_exe_slug_safely() {
        let matcher = HeuristicMatcher::default();

        let fifa_case = CandidateFile {
            path: "E:/Games/Ports/FIFA10Recomp/FIFA10.exe".to_string(),
            filename: "FIFA10.exe".to_string(),
            size: 10_000_000,
            is_executable: true,
        };
        let fifa_eval = matcher.evaluate_candidate(&fifa_case, None);
        assert_eq!(fifa_eval.matched_project_id.as_deref(), Some("fifa10recomp"));
        assert_ne!(fifa_eval.status, MatchStatus::UNKNOWN);

        let ct3_case = CandidateFile {
            path: "E:/Games/Ports/ClockTower3Recompiled-1.4.0-win-x64/Launcher.exe".to_string(),
            filename: "Launcher.exe".to_string(),
            size: 5_000_000,
            is_executable: true,
        };
        let ct3_eval = matcher.evaluate_candidate(&ct3_case, None);
        // Should evaluate as POSSIBLE_MATCH or RECOGNIZED once ClockTower3Recompiled is in catalog
        assert_eq!(
            ct3_eval.matched_project_id.as_deref(),
            Some("clock-tower-3-recompiled")
        );
        assert!(matches!(
            ct3_eval.status,
            MatchStatus::POSSIBLE_MATCH | MatchStatus::RECOGNIZED
        ));
    }
}