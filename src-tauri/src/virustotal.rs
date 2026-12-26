//! VirusTotal integration: hash lookups and uploads of packages that PortStation
//! itself downloaded from a catalog release.
//!
//! Files sent to VirusTotal are shared with its partners, so uploads are limited to
//! public release packages recorded by `register_download`. ROMs, saves or any other
//! file of the user can never be uploaded through these commands.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

const API_BASE: &str = "https://www.virustotal.com/api/v3";
/// Files above this size need a one-time upload URL.
const DIRECT_UPLOAD_LIMIT: u64 = 32 * 1024 * 1024;
const MAX_UPLOAD_BYTES: u64 = 650 * 1024 * 1024;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VirusTotalAuditResult {
    pub sha256: String,
    pub found: bool,
    pub malicious: u32,
    pub suspicious: u32,
    pub undetected: u32,
    pub total: u32,
    pub positives: u32,
    pub popular_threat_label: Option<String>,
    /// `None` means the engine gave no verdict, which is not the same as clean.
    pub defender_clean: Option<bool>,
    pub kaspersky_clean: Option<bool>,
    pub bitdefender_clean: Option<bool>,
    pub permalink: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VirusTotalAnalysis {
    /// "queued", "in-progress" or "completed".
    pub status: String,
    pub positives: u32,
    pub total: u32,
}

fn downloads() -> &'static Mutex<HashMap<PathBuf, String>> {
    static DOWNLOADS: OnceLock<Mutex<HashMap<PathBuf, String>>> = OnceLock::new();
    DOWNLOADS.get_or_init(Default::default)
}

/// Records a package downloaded in this session, making it eligible for upload.
pub fn register_download(path: &Path, sha256: &str) {
    if let (Ok(canonical), Ok(mut map)) = (std::fs::canonicalize(path), downloads().lock()) {
        map.insert(canonical, sha256.to_string());
    }
}

fn registered_sha256(path: &Path) -> Option<(PathBuf, String)> {
    let canonical = std::fs::canonicalize(path).ok()?;
    let sha256 = downloads().lock().ok()?.get(&canonical).cloned()?;
    Some((canonical, sha256))
}

fn require_key(api_key: Option<String>) -> Result<String, String> {
    api_key
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric()))
        .ok_or_else(|| "Configura una clave de VirusTotal válida en Seguridad & API.".to_string())
}

fn is_sha256(value: &str) -> bool {
    value.len() == 64 && value.chars().all(|c| c.is_ascii_hexdigit())
}

fn is_virustotal_url(url: &str) -> bool {
    crate::extract_https_host(url)
        .is_some_and(|host| host == "virustotal.com" || host.ends_with(".virustotal.com"))
}

/// Redirects stay disabled so the API key never leaves virustotal.com.
fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout_read(Duration::from_secs(90))
        .timeout_write(Duration::from_secs(60))
        .redirects(0)
        .build()
}

fn read_json(
    response: Result<ureq::Response, ureq::Error>,
) -> Result<Option<serde_json::Value>, String> {
    match response {
        Ok(res) => {
            let body = res
                .into_string()
                .map_err(|e| format!("Error leyendo respuesta de VirusTotal: {}", e))?;
            serde_json::from_str(&body)
                .map(Some)
                .map_err(|e| format!("Respuesta inesperada de VirusTotal: {}", e))
        }
        Err(ureq::Error::Status(404, _)) => Ok(None),
        Err(ureq::Error::Status(401 | 403, _)) => {
            Err("VirusTotal rechazó la clave de API. Revísala en Seguridad & API.".to_string())
        }
        Err(ureq::Error::Status(429, _)) => {
            Err("VT_RATE_LIMITED: se alcanzó el límite de tu clave de VirusTotal.".to_string())
        }
        Err(e) => Err(format!("Error consultando VirusTotal: {}", e)),
    }
}

fn count(stats: Option<&serde_json::Value>, key: &str) -> u32 {
    stats
        .and_then(|s| s.get(key))
        .and_then(serde_json::Value::as_u64)
        .unwrap_or(0) as u32
}

fn parse_report(sha256: &str, json: &serde_json::Value) -> VirusTotalAuditResult {
    let attributes = json.pointer("/data/attributes");
    let stats = attributes.and_then(|a| a.get("last_analysis_stats"));
    let malicious = count(stats, "malicious");
    let suspicious = count(stats, "suspicious");
    let undetected = count(stats, "undetected");
    let positives = malicious + suspicious;
    let engine_clean = |engine: &str| -> Option<bool> {
        match attributes?
            .get("last_analysis_results")?
            .get(engine)?
            .get("category")?
            .as_str()?
        {
            "malicious" | "suspicious" => Some(false),
            "undetected" | "harmless" => Some(true),
            _ => None,
        }
    };
    VirusTotalAuditResult {
        sha256: sha256.to_string(),
        // A record without any finished engine says nothing about the file.
        found: positives + undetected + count(stats, "harmless") > 0,
        malicious,
        suspicious,
        undetected,
        total: positives + undetected + count(stats, "harmless"),
        positives,
        popular_threat_label: attributes
            .and_then(|a| a.pointer("/popular_threat_classification/suggested_threat_label"))
            .and_then(serde_json::Value::as_str)
            .map(str::to_string),
        defender_clean: engine_clean("Microsoft"),
        kaspersky_clean: engine_clean("Kaspersky"),
        bitdefender_clean: engine_clean("BitDefender"),
        permalink: permalink(sha256),
    }
}

fn permalink(sha256: &str) -> String {
    format!("https://www.virustotal.com/gui/file/{}", sha256)
}

#[tauri::command(async)]
pub fn check_virustotal_report(
    sha256: String,
    api_key: Option<String>,
) -> Result<VirusTotalAuditResult, String> {
    let sha256 = sha256.trim().trim_start_matches("sha256:").to_ascii_lowercase();
    if !is_sha256(&sha256) {
        return Err("SHA-256 inválido.".to_string());
    }
    let unknown = VirusTotalAuditResult {
        permalink: permalink(&sha256),
        sha256: sha256.clone(),
        ..Default::default()
    };
    if api_key.as_deref().map_or(true, |k| k.trim().is_empty()) {
        return Ok(unknown);
    }
    let key = require_key(api_key)?;
    let response = agent()
        .get(&format!("{}/files/{}", API_BASE, sha256))
        .set("x-apikey", &key)
        .call();
    Ok(read_json(response)?
        .map(|json| parse_report(&sha256, &json))
        .unwrap_or(unknown))
}

fn multipart_envelope(boundary: &str, file_name: &str) -> (String, String) {
    let safe_name: String = file_name
        .chars()
        .map(|c| if c.is_control() || matches!(c, '"' | '\\') { '_' } else { c })
        .collect();
    (
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{safe_name}\"\r\nContent-Type: application/octet-stream\r\n\r\n"
        ),
        format!("\r\n--{boundary}--\r\n"),
    )
}

/// Uploads a package downloaded by PortStation and returns the analysis id.
#[tauri::command(async)]
pub fn submit_download_to_virustotal(
    file_path: String,
    api_key: Option<String>,
) -> Result<String, String> {
    let key = require_key(api_key)?;
    let (path, sha256) = registered_sha256(Path::new(&file_path)).ok_or_else(|| {
        "Solo se pueden enviar paquetes descargados por PortStation en esta sesión.".to_string()
    })?;
    let mut file = std::fs::File::open(&path)
        .map_err(|e| format!("No se pudo abrir el paquete descargado: {}", e))?;
    let size = file.metadata().map_err(|e| e.to_string())?.len();
    if size > MAX_UPLOAD_BYTES {
        return Err("VT_TOO_LARGE: el paquete supera los 650 MB que admite VirusTotal.".to_string());
    }
    if crate::compute_sha256_of_file(&path)? != sha256 {
        return Err("El paquete cambió desde que se descargó; vuelve a descargarlo.".to_string());
    }

    let agent = agent();
    let upload_url = if size > DIRECT_UPLOAD_LIMIT {
        let url = read_json(
            agent
                .get(&format!("{}/files/upload_url", API_BASE))
                .set("x-apikey", &key)
                .call(),
        )?
        .and_then(|json| json.get("data")?.as_str().map(str::to_string))
        .ok_or_else(|| "VirusTotal no devolvió una URL de subida.".to_string())?;
        if !is_virustotal_url(&url) {
            return Err("VirusTotal devolvió una URL de subida no reconocida.".to_string());
        }
        url
    } else {
        format!("{}/files", API_BASE)
    };

    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "package.bin".to_string());
    let boundary = format!("----PortStation{}", &sha256[..32]);
    let response = post_file(&agent, &upload_url, &key, &boundary, &file_name, &mut file, size);
    read_json(response)?
        .and_then(|json| json.pointer("/data/id")?.as_str().map(str::to_string))
        .ok_or_else(|| "VirusTotal no devolvió un identificador de análisis.".to_string())
}

/// Streams the file as multipart/form-data without loading it in memory.
fn post_file(
    agent: &ureq::Agent,
    url: &str,
    key: &str,
    boundary: &str,
    file_name: &str,
    file: &mut std::fs::File,
    size: u64,
) -> Result<ureq::Response, ureq::Error> {
    let (head, tail) = multipart_envelope(boundary, file_name);
    let length = head.len() as u64 + size + tail.len() as u64;
    let body = Cursor::new(head).chain(file.take(size)).chain(Cursor::new(tail));
    agent
        .post(url)
        .set("x-apikey", key)
        .set(
            "Content-Type",
            &format!("multipart/form-data; boundary={}", boundary),
        )
        .set("Content-Length", &length.to_string())
        .send(body)
}

fn parse_analysis(json: &serde_json::Value) -> VirusTotalAnalysis {
    let stats = json.pointer("/data/attributes/stats");
    let positives = count(stats, "malicious") + count(stats, "suspicious");
    VirusTotalAnalysis {
        status: json
            .pointer("/data/attributes/status")
            .and_then(serde_json::Value::as_str)
            .unwrap_or("queued")
            .to_string(),
        positives,
        total: positives + count(stats, "undetected") + count(stats, "harmless"),
    }
}

#[tauri::command(async)]
pub fn check_virustotal_analysis(
    analysis_id: String,
    api_key: Option<String>,
) -> Result<VirusTotalAnalysis, String> {
    let key = require_key(api_key)?;
    if analysis_id.is_empty()
        || !analysis_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '=' | '-' | '_'))
    {
        return Err("Identificador de análisis inválido.".to_string());
    }
    let response = agent()
        .get(&format!("{}/analyses/{}", API_BASE, analysis_id))
        .set("x-apikey", &key)
        .call();
    read_json(response)?
        .map(|json| parse_analysis(&json))
        .ok_or_else(|| "VirusTotal no encontró el análisis.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_engine_verdicts_are_unknown_instead_of_clean() {
        let json = serde_json::json!({"data": {"attributes": {
            "last_analysis_stats": {"malicious": 2, "suspicious": 1, "undetected": 60, "harmless": 0},
            "last_analysis_results": {
                "Kaspersky": {"category": "malicious"},
                "BitDefender": {"category": "timeout"}
            }
        }}});
        let report = parse_report(&"a".repeat(64), &json);
        assert!(report.found);
        assert_eq!((report.positives, report.total), (3, 63));
        assert_eq!(report.defender_clean, None);
        assert_eq!(report.kaspersky_clean, Some(false));
        assert_eq!(report.bitdefender_clean, None);

        let pending = serde_json::json!({"data": {"attributes": {"last_analysis_stats": {}}}});
        assert!(!parse_report(&"a".repeat(64), &pending).found);
    }

    #[test]
    fn only_registered_and_unmodified_downloads_can_be_uploaded() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("private-rom.zip");
        std::fs::write(&file, b"private").unwrap();
        let submit = || {
            submit_download_to_virustotal(
                file.to_string_lossy().to_string(),
                Some("abc123".to_string()),
            )
        };
        assert!(submit().unwrap_err().contains("descargados por PortStation"));

        register_download(&file, &"0".repeat(64));
        assert!(submit().unwrap_err().contains("cambió"));
    }

    #[test]
    fn upload_urls_and_file_names_are_sanitized() {
        assert!(is_virustotal_url("https://www.virustotal.com/_ah/upload/x"));
        assert!(!is_virustotal_url("https://virustotal.com.evil.test/x"));
        assert!(!is_virustotal_url("https://evilvirustotal.com/x"));
        assert!(!is_virustotal_url("http://www.virustotal.com/x"));

        let (head, tail) = multipart_envelope("B", "a\"\r\nX: y.zip");
        assert!(head.contains("filename=\"a___X: y.zip\""));
        assert!(tail.ends_with("--B--\r\n"));
    }

    #[test]
    fn upload_sends_a_well_formed_multipart_request() {
        use std::io::Write;
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/files", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut data = Vec::new();
            let mut buffer = [0u8; 8192];
            loop {
                let read = stream.read(&mut buffer).unwrap();
                assert!(read > 0, "connection closed before the final boundary");
                data.extend_from_slice(&buffer[..read]);
                if data.ends_with(b"--BOUNDARY--\r\n") {
                    break;
                }
            }
            let body = r#"{"data":{"id":"abc=="}}"#;
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            )
            .unwrap();
            data
        });

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("port.zip");
        let content: Vec<u8> = (0..200_000u32).map(|n| (n % 251) as u8).collect();
        std::fs::write(&path, &content).unwrap();
        let mut file = std::fs::File::open(&path).unwrap();
        let response = post_file(
            &agent(), &url, "key", "BOUNDARY", "port.zip", &mut file, content.len() as u64,
        );
        assert_eq!(read_json(response).unwrap().unwrap()["data"]["id"], "abc==");

        let request = server.join().unwrap();
        let split = request.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
        let headers = String::from_utf8_lossy(&request[..split]).to_lowercase();
        let body = &request[split + 4..];
        assert!(headers.contains("x-apikey: key"));
        assert!(headers.contains(&format!("content-length: {}", body.len())));
        assert!(!headers.contains("transfer-encoding"));
        assert!(body.windows(content.len()).any(|w| w == content.as_slice()));
    }

    #[test]
    fn analysis_status_is_parsed() {
        let json = serde_json::json!({"data": {"attributes": {
            "status": "completed", "stats": {"malicious": 1, "undetected": 70}
        }}});
        let analysis = parse_analysis(&json);
        assert_eq!(analysis.status, "completed");
        assert_eq!((analysis.positives, analysis.total), (1, 71));
    }
}
