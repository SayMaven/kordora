use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use crate::db::Database;
use crate::error::{KordoraError, KordoraResult};
use crate::models::{SaveSongInput, SongRecord};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaToolStatus {
    pub yt_dlp: bool,
    pub ffmpeg: bool,
    pub ffprobe: bool,
    pub ffmpeg_source: String,
    pub yt_dlp_version: String,
    pub yt_dlp_source: String,
    pub python: bool,
    pub python_version: String,
    pub python_source: String,
    pub ai_libs_ready: bool,
    pub uv: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeProgressEvent {
    pub stage: String,
    pub percent: u8,
    pub message: String,
}

#[derive(Default)]
pub struct YoutubeImportState {
    active_pid: Mutex<Option<u32>>,
    cancelled: AtomicBool,
}

impl YoutubeImportState {
    pub fn reset(&self) {
        self.cancelled.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.active_pid.lock() {
            *guard = None;
        }
    }

    pub fn set_pid(&self, pid: Option<u32>) {
        if let Ok(mut guard) = self.active_pid.lock() {
            *guard = pid;
        }
    }

    pub fn cancel(&self) -> bool {
        self.cancelled.store(true, Ordering::SeqCst);
        let pid = self.active_pid.lock().ok().and_then(|mut g| g.take());
        if let Some(pid) = pid {
            kill_process(pid);
            return true;
        }
        false
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }
}

#[derive(Debug, Deserialize)]
struct YtDlpMetadata {
    id: Option<String>,
    title: Option<String>,
    uploader: Option<String>,
    artist: Option<String>,
    duration: Option<f64>,
    webpage_url: Option<String>,
    thumbnail: Option<String>,
}

fn new_command(program: &str) -> Command {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new(program);
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd
    }
    #[cfg(not(target_os = "windows"))]
    {
        Command::new(program)
    }
}

fn kill_process(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        let _ = new_command("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = new_command("kill")
            .args(["-9", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

pub fn is_valid_youtube_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    lower.contains("youtube.com/") || lower.contains("youtu.be/")
}

fn local_tool_path(app_data_dir: Option<&Path>, tool: &str) -> Option<PathBuf> {
    let dir = app_data_dir?.join("bin");
    #[cfg(target_os = "windows")]
    let file = dir.join(format!("{tool}.exe"));
    #[cfg(not(target_os = "windows"))]
    let file = dir.join(tool);
    if file.is_file() {
        Some(file)
    } else {
        None
    }
}

pub(crate) fn extra_system_bin_dirs() -> Vec<PathBuf> {
    #[cfg(not(target_os = "windows"))]
    {
        let mut dirs = vec![
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from("/usr/local/bin"),
            PathBuf::from("/usr/bin"),
            PathBuf::from("/home/linuxbrew/.linuxbrew/bin"),
        ];
        if let Some(home) = std::env::var_os("HOME") {
            let home_path = PathBuf::from(home);
            dirs.push(home_path.join(".local").join("bin"));
            dirs.push(home_path.join(".cargo").join("bin"));
        }
        dirs.into_iter().filter(|p| p.is_dir()).collect()
    }
    #[cfg(target_os = "windows")]
    {
        Vec::new()
    }
}

pub fn resolve_tool_executable(app_data_dir: Option<&Path>, tool: &str) -> (String, &'static str) {
    if let Some(local) = local_tool_path(app_data_dir, tool) {
        return (local.to_string_lossy().to_string(), "app");
    }
    #[cfg(not(target_os = "windows"))]
    {
        for dir in extra_system_bin_dirs() {
            let candidate = dir.join(tool);
            if candidate.is_file() {
                return (candidate.to_string_lossy().to_string(), "system");
            }
        }
    }
    (tool.to_string(), "system")
}

pub(crate) fn new_tool_command(app_data_dir: Option<&Path>, tool: &str) -> Command {
    let (exe, _) = resolve_tool_executable(app_data_dir, tool);
    let mut cmd = new_command(&exe);
    let current_path = std::env::var_os("PATH").unwrap_or_default();
    let mut paths = std::env::split_paths(&current_path).collect::<Vec<_>>();
    if let Some(dir) = app_data_dir {
        let bin_dir = dir.join("bin");
        if bin_dir.exists() {
            paths.insert(0, bin_dir);
        }
    }
    for extra in extra_system_bin_dirs() {
        if !paths.contains(&extra) {
            paths.push(extra);
        }
    }
    if let Ok(joined) = std::env::join_paths(paths) {
        cmd.env("PATH", joined);
    }
    cmd
}

pub fn check_media_tools(app_data_dir: Option<&Path>) -> MediaToolStatus {
    let (_, src) = resolve_tool_executable(app_data_dir, "yt-dlp");
    let yt_out = new_tool_command(app_data_dir, "yt-dlp")
        .arg("--version")
        .output();
    let (yt_dlp, yt_dlp_version, yt_dlp_source) = match yt_out {
        Ok(out) if out.status.success() => (
            true,
            String::from_utf8_lossy(&out.stdout).trim().to_string(),
            src.to_string(),
        ),
        _ => (false, String::new(), "missing".to_string()),
    };

    let (_, ffmpeg_src) = resolve_tool_executable(app_data_dir, "ffmpeg");
    let ffmpeg = new_tool_command(app_data_dir, "ffmpeg")
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    let ffmpeg_source = if ffmpeg {
        ffmpeg_src.to_string()
    } else {
        "missing".to_string()
    };

    let ffprobe = new_tool_command(app_data_dir, "ffprobe")
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false);

    let py = crate::analyzer::inspect_python_status(app_data_dir);

    MediaToolStatus {
        yt_dlp,
        ffmpeg,
        ffprobe,
        ffmpeg_source,
        yt_dlp_version,
        yt_dlp_source,
        python: py.python,
        python_version: py.python_version,
        python_source: py.python_source,
        ai_libs_ready: py.ai_libs_ready,
        uv: py.uv,
    }
}

pub async fn download_yt_dlp(app_data_dir: &Path) -> KordoraResult<MediaToolStatus> {
    let bin_dir = app_data_dir.join("bin");
    std::fs::create_dir_all(&bin_dir)?;

    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    let (url, filename) = (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_arm64.exe",
        "yt-dlp.exe",
    );
    #[cfg(all(target_os = "windows", not(target_arch = "aarch64")))]
    let (url, filename) = (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe",
        "yt-dlp.exe",
    );
    #[cfg(target_os = "macos")]
    let (url, filename) = (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos",
        "yt-dlp",
    );
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos"), target_arch = "aarch64"))]
    let (url, filename) = (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux_aarch64",
        "yt-dlp",
    );
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos"), not(target_arch = "aarch64")))]
    let (url, filename) = (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux",
        "yt-dlp",
    );

    let dest_path = bin_dir.join(filename);
    let tmp_path = bin_dir.join(format!("{filename}.tmp"));

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .user_agent(concat!(
            "Kordora/",
            env!("CARGO_PKG_VERSION"),
            " (https://github.com/SayMaven/kordora)"
        ))
        .build()
        .map_err(|e| KordoraError::InvalidInput(format!("HTTP client error: {e}")))?;

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal mengunduh yt-dlp: {e}")))?;

    if !resp.status().is_success() {
        return Err(KordoraError::InvalidInput(format!(
            "Gagal mengunduh yt-dlp (HTTP {})",
            resp.status()
        )));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal membaca unduhan yt-dlp: {e}")))?;
    if bytes.len() < 100_000 {
        return Err(KordoraError::InvalidInput(
            "File unduhan yt-dlp tidak valid atau korup".to_string(),
        ));
    }

    std::fs::write(&tmp_path, &bytes)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o755));
    }
    if dest_path.exists() {
        let _ = std::fs::remove_file(&dest_path);
    }
    std::fs::rename(&tmp_path, &dest_path)?;

    Ok(check_media_tools(Some(app_data_dir)))
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct FfmpegDownloadAsset {
    url: &'static str,
    archive_name: &'static str,
    binaries: &'static [&'static str],
}

fn host_ffmpeg_target() -> (&'static str, &'static str) {
    let os = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else {
        "unknown"
    };
    let arch = if cfg!(target_arch = "aarch64") {
        "aarch64"
    } else if cfg!(target_arch = "x86_64") {
        "x86_64"
    } else {
        "unknown"
    };
    (os, arch)
}

fn ffmpeg_download_assets() -> KordoraResult<Vec<FfmpegDownloadAsset>> {
    let (os, arch) = host_ffmpeg_target();
    ffmpeg_download_assets_for(os, arch)
}

fn ffmpeg_download_assets_for(os: &str, arch: &str) -> KordoraResult<Vec<FfmpegDownloadAsset>> {
    match (os, arch) {
        ("windows", "x86_64") => Ok(vec![FfmpegDownloadAsset {
            url: "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-win64-gpl.zip",
            archive_name: "ffmpeg-download.zip",
            binaries: &["ffmpeg.exe", "ffprobe.exe"],
        }]),
        ("windows", "aarch64") => Ok(vec![FfmpegDownloadAsset {
            url: "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-winarm64-gpl.zip",
            archive_name: "ffmpeg-download.zip",
            binaries: &["ffmpeg.exe", "ffprobe.exe"],
        }]),
        ("linux", "x86_64") => Ok(vec![FfmpegDownloadAsset {
            url: "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-linux64-gpl.tar.xz",
            archive_name: "ffmpeg-download.tar.xz",
            binaries: &["ffmpeg", "ffprobe"],
        }]),
        ("linux", "aarch64") => Ok(vec![FfmpegDownloadAsset {
            url: "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-linuxarm64-gpl.tar.xz",
            archive_name: "ffmpeg-download.tar.xz",
            binaries: &["ffmpeg", "ffprobe"],
        }]),
        // evermeet.cx getrelease zips are not arch-specific. Intel runs them
        // natively; Apple Silicon runs them natively when the zip is universal,
        // otherwise via Rosetta 2.
        ("macos", "x86_64" | "aarch64") => Ok(vec![
            FfmpegDownloadAsset {
                url: "https://evermeet.cx/ffmpeg/getrelease/zip",
                archive_name: "ffmpeg-download.zip",
                binaries: &["ffmpeg"],
            },
            FfmpegDownloadAsset {
                url: "https://evermeet.cx/ffmpeg/getrelease/ffprobe/zip",
                archive_name: "ffprobe-download.zip",
                binaries: &["ffprobe"],
            },
        ]),
        _ => Err(KordoraError::InvalidInput(format!(
            "Unduhan FFmpeg otomatis belum tersedia untuk {os}/{arch}. Instal ffmpeg dan ffprobe secara manual."
        ))),
    }
}

fn find_file_recursive(dir: &Path, filename: &str) -> Option<PathBuf> {
    let entries = std::fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if let Some(found) = find_file_recursive(&path, filename) {
                return Some(found);
            }
        } else if path.file_name().and_then(|n| n.to_str()) == Some(filename) {
            return Some(path);
        }
    }
    None
}

fn extract_ffmpeg_archive(archive_path: &Path, extract_dir: &Path) -> KordoraResult<()> {
    if extract_dir.exists() {
        let _ = std::fs::remove_dir_all(extract_dir);
    }
    std::fs::create_dir_all(extract_dir)?;

    let tar_ok = new_command("tar")
        .args([
            "-xf",
            &archive_path.to_string_lossy(),
            "-C",
            &extract_dir.to_string_lossy(),
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false);

    #[cfg(target_os = "windows")]
    if !tar_ok {
        let ps_script = format!(
            "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
            archive_path.to_string_lossy().replace('\'', "''"),
            extract_dir.to_string_lossy().replace('\'', "''")
        );
        let ps_ok = new_command("powershell")
            .args(["-NoProfile", "-Command", &ps_script])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !ps_ok {
            return Err(KordoraError::InvalidInput(
                "Gagal mengekstrak arsip FFmpeg.".to_string(),
            ));
        }
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    if !tar_ok {
        return Err(KordoraError::InvalidInput(
            "Gagal mengekstrak arsip FFmpeg dengan tar. Pastikan 'tar' (dan 'xz-utils' untuk .tar.xz di Linux) sudah terpasang.".to_string(),
        ));
    }

    Ok(())
}

fn install_extracted_binary(source: &Path, dest: &Path) -> KordoraResult<()> {
    if dest.exists() {
        std::fs::remove_file(dest)?;
    }
    if std::fs::rename(source, dest).is_err() {
        std::fs::copy(source, dest)?;
        let _ = std::fs::remove_file(source);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(dest, std::fs::Permissions::from_mode(0o755));
    }
    Ok(())
}

fn emit_ffmpeg_progress(app: &AppHandle, stage: &str, percent: u8, message: impl Into<String>) {
    let _ = app.emit(
        "ffmpeg-download-progress",
        YoutubeProgressEvent {
            stage: stage.to_string(),
            percent,
            message: message.into(),
        },
    );
}

async fn download_archive_file(url: &str, dest: &Path) -> KordoraResult<()> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .user_agent(concat!(
            "Kordora/",
            env!("CARGO_PKG_VERSION"),
            " (https://github.com/SayMaven/kordora)"
        ))
        .build()
        .map_err(|e| KordoraError::InvalidInput(format!("HTTP client error: {e}")))?;

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal mengunduh FFmpeg: {e}")))?;
    if !resp.status().is_success() {
        return Err(KordoraError::InvalidInput(format!(
            "Gagal mengunduh FFmpeg (HTTP {})",
            resp.status()
        )));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal membaca unduhan FFmpeg: {e}")))?;
    if bytes.len() < 100_000 {
        return Err(KordoraError::InvalidInput(
            "File unduhan FFmpeg tidak valid atau korup".to_string(),
        ));
    }
    std::fs::write(dest, &bytes)?;
    Ok(())
}

pub async fn download_ffmpeg(app: &AppHandle, app_data_dir: &Path) -> KordoraResult<MediaToolStatus> {
    let assets = ffmpeg_download_assets()?;
    let bin_dir = app_data_dir.join("bin");
    std::fs::create_dir_all(&bin_dir)?;
    let extract_root = bin_dir.join(".ffmpeg-extract");
    if extract_root.exists() {
        let _ = std::fs::remove_dir_all(&extract_root);
    }
    std::fs::create_dir_all(&extract_root)?;

    emit_ffmpeg_progress(app, "download", 5, "Downloading FFmpeg...");

    let install_result: KordoraResult<()> = async {
        let mut found: Vec<(PathBuf, &str)> = Vec::new();
        let total = assets.len().max(1);
        for (index, asset) in assets.iter().enumerate() {
            let span = 70 / total as u8;
            let base = 10 + (index as u8).saturating_mul(span);
            let label = asset.binaries.join(", ");
            emit_ffmpeg_progress(
                app,
                "download",
                base,
                format!("Downloading {label}..."),
            );
            let archive_path = bin_dir.join(asset.archive_name);
            download_archive_file(asset.url, &archive_path).await?;

            emit_ffmpeg_progress(
                app,
                "extract",
                base.saturating_add(span / 2),
                format!("Extracting {label}..."),
            );
            let extract_dir = extract_root.join(asset.archive_name.replace('.', "_"));
            extract_ffmpeg_archive(&archive_path, &extract_dir)?;
            for binary in asset.binaries {
                let path = find_file_recursive(&extract_dir, binary).ok_or_else(|| {
                    KordoraError::InvalidInput(format!(
                        "Binary {binary} tidak ditemukan di dalam arsip FFmpeg."
                    ))
                })?;
                found.push((path, *binary));
            }
        }

        emit_ffmpeg_progress(app, "install", 88, "Installing ffmpeg and ffprobe...");
        for (source, name) in &found {
            install_extracted_binary(source, &bin_dir.join(name))?;
        }
        Ok(())
    }
    .await;

    for asset in &assets {
        let _ = std::fs::remove_file(bin_dir.join(asset.archive_name));
    }
    let _ = std::fs::remove_dir_all(&extract_root);
    install_result?;

    emit_ffmpeg_progress(app, "done", 100, "FFmpeg is ready.");
    Ok(check_media_tools(Some(app_data_dir)))
}

fn emit_progress(app: &AppHandle, stage: &str, percent: u8, message: impl Into<String>) {
    let _ = app.emit(
        "youtube-progress",
        YoutubeProgressEvent {
            stage: stage.to_string(),
            percent,
            message: message.into(),
        },
    );
}

fn compute_sha256(path: &Path) -> KordoraResult<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0_u8; 8192];
    loop {
        let read = file.read(&mut buf)?;
        if read == 0 {
            break;
        }
        hasher.update(&buf[..read]);
    }
    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}

fn find_downloaded_audio(media_dir: &Path) -> Option<PathBuf> {
    let entries = std::fs::read_dir(media_dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if matches!(ext.as_str(), "m4a" | "mp3" | "opus" | "webm" | "wav") {
                return Some(path);
            }
        }
    }
    None
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YoutubePreviewInfo {
    pub title: String,
    pub author: String,
    pub thumbnail_data_url: String,
}

#[derive(Debug, Deserialize)]
struct YoutubeOembedResponse {
    title: Option<String>,
    author_name: Option<String>,
    thumbnail_url: Option<String>,
}

pub async fn preview_youtube_info(url: &str) -> KordoraResult<YoutubePreviewInfo> {
    let clean_url = url.trim();
    if !is_valid_youtube_url(clean_url) {
        return Err(KordoraError::InvalidInput(
            "URL harus berasal dari youtube.com atau youtu.be".to_string(),
        ));
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;

    let oembed_resp = client
        .get("https://www.youtube.com/oembed")
        .query(&[("url", clean_url), ("format", "json")])
        .send()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal mengambil preview YouTube: {e}")))?;

    if !oembed_resp.status().is_success() {
        return Err(KordoraError::InvalidInput(format!(
            "Preview YouTube tidak tersedia (HTTP {})",
            oembed_resp.status()
        )));
    }

    let meta: YoutubeOembedResponse = oembed_resp
        .json()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal membaca preview YouTube: {e}")))?;

    let mut thumbnail_data_url = String::new();
    if let Some(thumb_url) = meta.thumbnail_url.as_deref()
        && let Ok(img_resp) = client.get(thumb_url).send().await
        && img_resp.status().is_success()
        && let Ok(bytes) = img_resp.bytes().await
        && bytes.len() > 128
        && bytes.len() <= 5 * 1024 * 1024
    {
        thumbnail_data_url = format!(
            "data:image/jpeg;base64,{}",
            crate::commands::encode_base64(&bytes)
        );
    }

    Ok(YoutubePreviewInfo {
        title: meta.title.unwrap_or_default(),
        author: meta.author_name.unwrap_or_default(),
        thumbnail_data_url,
    })
}

fn youtube_download_attempts() -> Vec<(&'static str, Vec<&'static str>)> {
    vec![
        (
            "m4a",
            vec![
                "-f",
                "bestaudio[ext=m4a]/bestaudio[protocol=https]/bestaudio/best",
                "-x",
                "--audio-format",
                "m4a",
                "--audio-quality",
                "0",
                "--no-playlist",
                "--no-part",
                "--no-warnings",
            ],
        ),
        (
            "hls",
            vec![
                "-f",
                "234/233/bestaudio[protocol^=m3u8]/bestaudio/best",
                "-x",
                "--audio-format",
                "m4a",
                "--audio-quality",
                "0",
                "--no-cache-dir",
                "--no-playlist",
                "--no-part",
                "--no-warnings",
            ],
        ),
        (
            "default-nocache",
            vec![
                "-x",
                "--audio-format",
                "m4a",
                "--audio-quality",
                "0",
                "--no-cache-dir",
                "--no-playlist",
                "--no-part",
                "--no-warnings",
            ],
        ),
    ]
}

fn remove_stale_audio_files(song_media_dir: &Path) {
    let Ok(entries) = std::fs::read_dir(song_media_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if path.is_file() && name.starts_with("audio.") {
            let _ = std::fs::remove_file(path);
        }
    }
}

fn download_youtube_thumbnail(url: &str, song_media_dir: &Path) -> String {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return String::new();
    }
    let result: Option<String> = tauri::async_runtime::block_on(async {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(10))
            .build()
            .ok()?;
        let resp = client.get(trimmed).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let ct = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();
        let ext = if ct.contains("webp") || trimmed.to_ascii_lowercase().contains(".webp") {
            "webp"
        } else if ct.contains("png") || trimmed.to_ascii_lowercase().contains(".png") {
            "png"
        } else {
            "jpg"
        };
        let bytes = resp.bytes().await.ok()?;
        if bytes.len() < 128 || bytes.len() > 10 * 1024 * 1024 {
            return None;
        }
        let dest = song_media_dir.join(format!("cover.{ext}"));
        std::fs::write(&dest, &bytes).ok()?;
        Some(dest.to_string_lossy().to_string())
    });
    result.unwrap_or_default()
}

pub fn import_youtube_song(
    app: &AppHandle,
    db: &Database,
    state: &YoutubeImportState,
    app_data_dir: &Path,
    media_root: &Path,
    url: &str,
) -> KordoraResult<SongRecord> {
    let clean_url = url.trim();
    if !is_valid_youtube_url(clean_url) {
        return Err(KordoraError::InvalidInput(
            "URL harus berasal dari youtube.com atau youtu.be".to_string(),
        ));
    }

    state.reset();
    emit_progress(app, "metadata", 10, "Mengambil informasi video YouTube...");

    let meta_child = new_tool_command(Some(app_data_dir), "yt-dlp")
        .args([
            "--dump-single-json",
            "--no-playlist",
            "--no-warnings",
            clean_url,
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal menjalankan yt-dlp: {e}")))?;

    state.set_pid(Some(meta_child.id()));
    let meta_output = meta_child.wait_with_output()?;
    state.set_pid(None);

    if state.is_cancelled() {
        return Err(KordoraError::InvalidInput(
            "Import YouTube dibatalkan oleh pengguna".to_string(),
        ));
    }

    if !meta_output.status.success() {
        let err_txt = String::from_utf8_lossy(&meta_output.stderr);
        return Err(KordoraError::InvalidInput(format!(
            "yt-dlp gagal membaca metadata: {}",
            err_txt.lines().last().unwrap_or("unknown error")
        )));
    }

    let meta: YtDlpMetadata = serde_json::from_slice(&meta_output.stdout)?;
    let yt_id = meta.id.unwrap_or_else(|| "track".to_string());
    let song_id = format!("yt-{yt_id}");
    let title = meta
        .title
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("YouTube {yt_id}"));
    let artist = meta
        .artist
        .or(meta.uploader)
        .unwrap_or_else(|| "YouTube".to_string());
    let duration_ms = meta.duration.map(|d| (d * 1000.0).round() as i64).unwrap_or(0);
    let source_url = meta.webpage_url.unwrap_or_else(|| clean_url.to_string());

    let song_media_dir = media_root.join(&song_id);
    std::fs::create_dir_all(&song_media_dir)?;

    let thumbnail_path = meta
        .thumbnail
        .as_deref()
        .map(|u| download_youtube_thumbnail(u, &song_media_dir))
        .unwrap_or_default();

    emit_progress(
        app,
        "downloading",
        40,
        format!("Mengunduh audio: {title}..."),
    );

    let output_tpl = song_media_dir.join("audio.%(ext)s");
    let output_tpl_str = output_tpl.to_string_lossy().to_string();
    let mut last_err = "unknown error".to_string();
    let mut downloaded = false;

    for (attempt_idx, (label, args)) in youtube_download_attempts().into_iter().enumerate() {
        if state.is_cancelled() {
            let _ = std::fs::remove_dir_all(&song_media_dir);
            return Err(KordoraError::InvalidInput(
                "Unduhan YouTube dibatalkan".to_string(),
            ));
        }

        if attempt_idx > 0 {
            remove_stale_audio_files(&song_media_dir);
        }

        let mut cmd = new_tool_command(Some(app_data_dir), "yt-dlp");
        cmd.args(args)
            .arg("-o")
            .arg(&output_tpl_str)
            .arg(clean_url)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let dl_child = cmd
            .spawn()
            .map_err(|e| KordoraError::InvalidInput(format!("Gagal menjalankan yt-dlp: {e}")))?;

        state.set_pid(Some(dl_child.id()));
        let wait_result = dl_child.wait_with_output();
        state.set_pid(None);

        if state.is_cancelled() {
            let _ = std::fs::remove_dir_all(&song_media_dir);
            return Err(KordoraError::InvalidInput(
                "Unduhan YouTube dibatalkan".to_string(),
            ));
        }

        let dl_output = wait_result?;
        if dl_output.status.success() {
            downloaded = true;
            break;
        }

        let err_txt = String::from_utf8_lossy(&dl_output.stderr);
        last_err = err_txt
            .lines()
            .last()
            .unwrap_or("unknown error")
            .to_string();
        eprintln!("[kordora] yt-dlp attempt '{label}' failed for {yt_id}: {last_err}");
    }

    if !downloaded {
        return Err(KordoraError::InvalidInput(format!(
            "yt-dlp gagal mengunduh audio: {last_err}"
        )));
    }

    emit_progress(app, "saving", 85, "Menyimpan metadata & hash lokal...");

    let audio_file = find_downloaded_audio(&song_media_dir).ok_or_else(|| {
        KordoraError::NotFound("File audio hasil unduhan tidak ditemukan".to_string())
    })?;
    let audio_hash = compute_sha256(&audio_file)?;
    let audio_path_str = audio_file.display().to_string();

    let song_json = serde_json::json!({
        "formatVersion": "1.0",
        "meta": {
            "title": title,
            "artist": artist,
            "defaultKey": "C",
            "defaultBpm": 120,
            "defaultTimeSig": "4/4",
            "capo": 0,
            "source": "youtube",
            "sourceUrl": source_url,
            "audioPath": audio_path_str,
            "audioHash": audio_hash,
            "thumbnailPath": thumbnail_path,
        },
        "tempoAndKeyMap": [
            { "startTime": 0, "bpm": 120, "timeSig": "4/4", "key": "C" }
        ],
        "timeline": [],
        "sections": [
            {
                "name": "Audio Track",
                "instrumental": true,
                "lines": [
                    {
                        "tokens": [
                            { "chord": "C", "lyric": "" },
                            { "chord": "G", "lyric": "" },
                            { "chord": "Am", "lyric": "" },
                            { "chord": "F", "lyric": "" }
                        ]
                    }
                ]
            }
        ]
    });

    let saved = db.save_song(&SaveSongInput {
        id: song_id.clone(),
        title,
        artist,
        default_key: "C".to_string(),
        default_bpm: 120.0,
        default_time_sig: "4/4".to_string(),
        capo: 0,
        duration_ms,
        source_type: "youtube".to_string(),
        source_url,
        audio_path: audio_path_str,
        audio_hash,
        stems_dir: String::new(),
        thumbnail_path,
        analysis_status: "pending".to_string(),
        last_analyzed_at: None,
        song_json: serde_json::to_string(&song_json)?,
        lyrics_text: String::new(),
    })?;

    emit_progress(app, "analyzing", 78, "Menganalisis BPM, Key & Chord...");
    let final_record = match crate::analyzer::analyze_and_update_song(
        app,
        db,
        app_data_dir,
        &song_id,
        false,
    ) {
        Ok(analyzed) => analyzed,
        Err(err) => {
            eprintln!("[kordora] YouTube post-import analysis failed for {song_id}: {err}");
            saved
        }
    };

    emit_progress(app, "done", 100, "Audio & chord siap di Song Studio!");
    Ok(final_record)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_youtube_urls_strictly() {
        assert!(is_valid_youtube_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ"));
        assert!(is_valid_youtube_url("https://youtu.be/dQw4w9WgXcQ"));
        assert!(!is_valid_youtube_url("https://example.com/audio.mp3"));
        assert!(!is_valid_youtube_url("file:///etc/passwd"));
        assert!(!is_valid_youtube_url("not-a-url"));
    }

    #[test]
    fn ffmpeg_download_assets_return_expected_binary_names() {
        let host = ffmpeg_download_assets().expect("host platform should have an FFmpeg asset");
        let host_names: Vec<&str> = host.iter().flat_map(|asset| asset.binaries.iter().copied()).collect();
        #[cfg(target_os = "windows")]
        assert_eq!(host_names, ["ffmpeg.exe", "ffprobe.exe"]);
        #[cfg(not(target_os = "windows"))]
        assert_eq!(host_names, ["ffmpeg", "ffprobe"]);

        let win64 = ffmpeg_download_assets_for("windows", "x86_64").unwrap();
        assert_eq!(win64.len(), 1);
        assert_eq!(
            win64[0].url,
            "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-win64-gpl.zip"
        );
        assert_eq!(win64[0].binaries, &["ffmpeg.exe", "ffprobe.exe"][..]);

        let win_arm = ffmpeg_download_assets_for("windows", "aarch64").unwrap();
        assert_eq!(
            win_arm[0].url,
            "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-winarm64-gpl.zip"
        );
        assert_eq!(win_arm[0].binaries, &["ffmpeg.exe", "ffprobe.exe"][..]);

        let linux64 = ffmpeg_download_assets_for("linux", "x86_64").unwrap();
        assert_eq!(
            linux64[0].url,
            "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-linux64-gpl.tar.xz"
        );
        assert_eq!(linux64[0].binaries, &["ffmpeg", "ffprobe"][..]);

        let linux_arm = ffmpeg_download_assets_for("linux", "aarch64").unwrap();
        assert_eq!(
            linux_arm[0].url,
            "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-linuxarm64-gpl.tar.xz"
        );
        assert_eq!(linux_arm[0].binaries, &["ffmpeg", "ffprobe"][..]);

        for arch in ["x86_64", "aarch64"] {
            let macos = ffmpeg_download_assets_for("macos", arch).unwrap();
            assert_eq!(macos.len(), 2);
            assert_eq!(macos[0].url, "https://evermeet.cx/ffmpeg/getrelease/zip");
            assert_eq!(macos[0].binaries, &["ffmpeg"][..]);
            assert_eq!(
                macos[1].url,
                "https://evermeet.cx/ffmpeg/getrelease/ffprobe/zip"
            );
            assert_eq!(macos[1].binaries, &["ffprobe"][..]);
        }

        assert!(ffmpeg_download_assets_for("freebsd", "x86_64").is_err());
    }

    #[test]
    fn youtube_download_attempts_prefer_m4a_then_hls() {
        let attempts = youtube_download_attempts();
        assert!(attempts.len() >= 2);
        assert_eq!(attempts[0].0, "m4a");
        assert!(attempts.iter().any(|(label, _)| *label == "hls"));

        let m4a_args = &attempts[0].1;
        assert!(m4a_args.windows(2).any(|pair| {
            pair == ["-f", "bestaudio[ext=m4a]/bestaudio[protocol=https]/bestaudio/best"]
        }));

        let hls_args = &attempts
            .iter()
            .find(|(label, _)| *label == "hls")
            .expect("hls attempt")
            .1;
        assert!(hls_args.windows(2).any(|pair| {
            pair == ["-f", "234/233/bestaudio[protocol^=m3u8]/bestaudio/best"]
        }));
    }
}
