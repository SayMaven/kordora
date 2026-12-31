use std::path::{Path, PathBuf};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};

use crate::db::Database;
use crate::error::{KordoraError, KordoraResult};
use crate::models::{
    AddPracticeLogInput, AppInfo, AppSettingEntry, ChordCollectionItem, PracticeLogRecord,
    SaveChordCollectionInput, SaveSongInput, SetlistRecord, SongRecord, SongSummary,
};
use crate::lyrics::{self, LyricsCandidate, LyricsFetchResult};
use crate::youtube::{self, MediaToolStatus, YoutubeImportState};

#[tauri::command]
pub fn get_app_info(db: State<'_, Database>) -> AppInfo {
    AppInfo {
        name: "Kordora".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        storage_mode: "local-only".to_string(),
        db_path: db.db_path().to_string(),
    }
}

#[tauri::command]
pub fn list_songs(db: State<'_, Database>) -> KordoraResult<Vec<SongSummary>> {
    db.list_songs()
}

#[tauri::command]
pub fn search_songs(db: State<'_, Database>, query: String) -> KordoraResult<Vec<SongSummary>> {
    db.search_songs(&query)
}

#[tauri::command]
pub fn get_song(db: State<'_, Database>, id: String) -> KordoraResult<SongRecord> {
    db.get_song(&id)
}

#[tauri::command]
pub fn save_song(db: State<'_, Database>, input: SaveSongInput) -> KordoraResult<SongRecord> {
    db.save_song(&input)
}

#[tauri::command]
pub fn delete_song(db: State<'_, Database>, id: String) -> KordoraResult<()> {
    db.delete_song(&id)
}

#[tauri::command]
pub fn list_chord_collections(db: State<'_, Database>) -> KordoraResult<Vec<ChordCollectionItem>> {
    db.list_chord_collections()
}

#[tauri::command]
pub fn save_chord_collection(
    db: State<'_, Database>,
    input: SaveChordCollectionInput,
) -> KordoraResult<ChordCollectionItem> {
    db.save_chord_collection(&input)
}

#[tauri::command]
pub fn delete_chord_collection(db: State<'_, Database>, id: String) -> KordoraResult<()> {
    db.delete_chord_collection(&id)
}

#[tauri::command]
pub fn list_setlists(db: State<'_, Database>) -> KordoraResult<Vec<SetlistRecord>> {
    db.list_setlists()
}

#[tauri::command]
pub fn list_practice_logs(db: State<'_, Database>) -> KordoraResult<Vec<PracticeLogRecord>> {
    db.list_practice_logs()
}

#[tauri::command]
pub fn add_practice_log(
    db: State<'_, Database>,
    input: AddPracticeLogInput,
) -> KordoraResult<PracticeLogRecord> {
    db.add_practice_log(&input)
}

#[tauri::command]
pub fn get_settings(db: State<'_, Database>) -> KordoraResult<Vec<AppSettingEntry>> {
    db.get_settings()
}

#[tauri::command]
pub fn save_setting(
    db: State<'_, Database>,
    key: String,
    value_json: String,
) -> KordoraResult<()> {
    db.save_setting(&key, &value_json)
}

#[tauri::command]
pub async fn check_media_tools(app: AppHandle) -> KordoraResult<MediaToolStatus> {
    let app_data_dir = app.path().app_data_dir().ok();
    tauri::async_runtime::spawn_blocking(move || youtube::check_media_tools(app_data_dir.as_deref()))
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal memeriksa media tools: {e}")))
}

#[tauri::command]
pub async fn download_yt_dlp(app: AppHandle) -> KordoraResult<MediaToolStatus> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;
    youtube::download_yt_dlp(&app_data_dir).await
}

#[tauri::command]
pub async fn download_ffmpeg(app: AppHandle) -> KordoraResult<MediaToolStatus> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;
    youtube::download_ffmpeg(&app, &app_data_dir).await
}

#[tauri::command]
pub async fn setup_ai_runtime(app: AppHandle) -> KordoraResult<MediaToolStatus> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;
    crate::analyzer::setup_ai_runtime_with_uv(&app, &app_data_dir).await
}

#[tauri::command]
pub async fn import_youtube_song(
    app: AppHandle,
    url: String,
) -> KordoraResult<SongRecord> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;

    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        let yt_state = app_clone.state::<YoutubeImportState>();
        let media_root = crate::analyzer::resolve_media_cache_dir(Some(&db), &app_data_dir);
        let _ = app_clone.asset_protocol_scope().allow_directory(&media_root, true);
        youtube::import_youtube_song(
            &app_clone,
            &db,
            &yt_state,
            &app_data_dir,
            &media_root,
            &url,
        )
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Background task error: {e}")))?
}

#[tauri::command]
pub fn cancel_youtube_import(yt_state: State<'_, YoutubeImportState>) -> bool {
    yt_state.cancel()
}

#[tauri::command]
pub async fn analyze_song_audio(
    app: AppHandle,
    song_id: String,
    use_demucs: Option<bool>,
) -> KordoraResult<SongRecord> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;

    let app_clone = app.clone();
    let demucs_flag = use_demucs.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        crate::analyzer::analyze_and_update_song(
            &app_clone,
            &db,
            &app_data_dir,
            &song_id,
            demucs_flag,
        )
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Analysis task error: {e}")))?
}

#[tauri::command]
pub async fn fetch_song_lyrics(
    db: State<'_, Database>,
    song_id: String,
) -> KordoraResult<LyricsFetchResult> {
    let song = db.get_song(&song_id)?;
    lyrics::fetch_lyrics_waterfall(&song.title, &song.artist, &song.audio_path, song.duration_ms)
        .await
}

#[tauri::command]
pub async fn search_song_lyrics(
    db: State<'_, Database>,
    song_id: String,
    track_name: String,
    artist_name: String,
) -> KordoraResult<Vec<LyricsCandidate>> {
    let song = db.get_song(&song_id)?;
    let effective_track = if track_name.trim().is_empty() && artist_name.trim().is_empty() {
        song.title.clone()
    } else {
        track_name
    };
    let effective_artist = if effective_track == song.title && artist_name.trim().is_empty() {
        song.artist.clone()
    } else {
        artist_name
    };
    lyrics::search_lyrics_candidates(&effective_track, &effective_artist, song.duration_ms).await
}

#[tauri::command]
pub async fn align_plain_lyrics(
    app: AppHandle,
    db: State<'_, Database>,
    song_id: String,
    plain_lyrics: String,
    model: Option<String>,
    language: Option<String>,
    auto_separate_vocals: Option<bool>,
) -> KordoraResult<crate::analyzer::LyricAlignmentResult> {
    let song = db.get_song(&song_id)?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(format!("App data dir error: {e}")))?;
    let model_cache_dir = crate::analyzer::resolve_model_cache_dir(Some(&db), &app_data_dir);
    let audio_path = std::path::PathBuf::from(&song.audio_path);
    let model_name = model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("small")
        .to_string();
    let should_separate_vocals = auto_separate_vocals.unwrap_or(false);

    tauri::async_runtime::spawn_blocking(move || {
        crate::analyzer::run_python_aligner(
            &app,
            &app_data_dir,
            &model_cache_dir,
            &song_id,
            &audio_path,
            &plain_lyrics,
            crate::analyzer::AlignOptions {
                model: &model_name,
                language: language.as_deref(),
                auto_separate_vocals: should_separate_vocals,
            },
        )
    })
    .await
    .map_err(|e| crate::error::KordoraError::InvalidInput(format!("Alignment task error: {e}")))?
}

#[tauri::command]
pub fn export_chordpro_file(
    app: AppHandle,
    filename: String,
    content: String,
) -> KordoraResult<String> {
    let base_dir = app
        .path()
        .audio_dir()
        .map(|p| p.join("Kordora"))
        .or_else(|_| app.path().document_dir().map(|p| p.join("Kordora")))
        .or_else(|_| app.path().download_dir())
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal menemukan folder tujuan: {e}")))?;

    std::fs::create_dir_all(&base_dir)?;

    let sanitized: String = filename
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            _ => c,
        })
        .collect::<String>()
        .trim()
        .to_string();

    let final_name = if sanitized.is_empty() {
        "kordora-export.cho".to_string()
    } else if sanitized.to_lowercase().ends_with(".cho")
        || sanitized.to_lowercase().ends_with(".json")
    {
        sanitized
    } else {
        format!("{sanitized}.cho")
    };

    let target_path = base_dir.join(final_name);
    std::fs::write(&target_path, content.as_bytes())?;
    Ok(target_path.to_string_lossy().to_string())
}

fn percent_decode(input: &str) -> String {
    let mut out: Vec<u8> = Vec::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            )
        {
            out.push(((h << 4) | l) as u8);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn extract_audio_metadata(app_data_dir: &Path, audio_path: &Path) -> (Option<String>, Option<String>) {
    let mut cmd = crate::youtube::new_tool_command(Some(app_data_dir), "ffprobe");
    let Ok(output) = cmd
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
        ])
        .arg(audio_path)
        .output()
    else {
        return (None, None);
    };
    if !output.status.success() {
        return (None, None);
    }
    let Ok(json) = serde_json::from_slice::<serde_json::Value>(&output.stdout) else {
        return (None, None);
    };
    let Some(tags) = json.pointer("/format/tags").and_then(|v| v.as_object()) else {
        return (None, None);
    };
    let get_tag = |keys: &[&str]| -> Option<String> {
        for (k, v) in tags {
            if keys.iter().any(|target| k.eq_ignore_ascii_case(target))
                && let Some(s) = v.as_str()
            {
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
        }
        None
    };
    let meta_title = get_tag(&["title"]);
    let meta_artist = get_tag(&["artist", "album_artist", "albumartist", "performer"]);
    (meta_title, meta_artist)
}

fn extract_audio_cover_art(app_data_dir: &Path, audio_path: &Path, song_dir: &Path) -> String {
    let dest = song_dir.join("cover.jpg");
    let mut cmd = crate::youtube::new_tool_command(Some(app_data_dir), "ffmpeg");
    let Ok(output) = cmd
        .args(["-y", "-v", "quiet", "-i"])
        .arg(audio_path)
        .args([
            "-an",
            "-vcodec",
            "mjpeg",
            "-vf",
            "scale='min(360,iw)':-1",
            "-frames:v",
            "1",
        ])
        .arg(&dest)
        .output()
    else {
        return String::new();
    };
    if output.status.success()
        && dest.is_file()
        && dest.metadata().map(|m| m.len() > 128).unwrap_or(false)
    {
        return dest.to_string_lossy().to_string();
    }
    let _ = std::fs::remove_file(&dest);
    String::new()
}

#[tauri::command]
pub async fn import_local_audio(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> KordoraResult<SongRecord> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(data) => data.clone(),
        tauri::ipc::InvokeBody::Json(_) => {
            return Err(KordoraError::InvalidInput(
                "Payload audio harus dikirim sebagai raw binary.".to_string(),
            ));
        }
    };
    if bytes.is_empty() {
        return Err(KordoraError::InvalidInput(
            "File audio kosong atau gagal dibaca.".to_string(),
        ));
    }

    let header_str = |name: &str| -> String {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(percent_decode)
            .unwrap_or_default()
    };

    let filename = header_str("x-filename");
    let title_raw = header_str("x-title");
    let artist_raw = header_str("x-artist");
    let title = if title_raw.trim().is_empty() { None } else { Some(title_raw) };
    let artist = if artist_raw.trim().is_empty() { None } else { Some(artist_raw) };

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;

    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let audio_hash = format!("{:x}", hasher.finalize());
        let short_hash = &audio_hash[..10.min(audio_hash.len())];
        let song_id = format!("local-{short_hash}");

        let ext = Path::new(&filename)
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .filter(|e| !e.is_empty())
            .unwrap_or_else(|| "mp3".to_string());

        let media_root = crate::analyzer::resolve_media_cache_dir(Some(&db), &app_data_dir);
        let _ = app_clone.asset_protocol_scope().allow_directory(&media_root, true);
        let song_dir = media_root.join(&song_id);
        std::fs::create_dir_all(&song_dir)?;
        let audio_path = song_dir.join(format!("audio.{ext}"));
        std::fs::write(&audio_path, &bytes)?;

        let (meta_title, meta_artist) = extract_audio_metadata(&app_data_dir, &audio_path);
        let thumbnail_path = extract_audio_cover_art(&app_data_dir, &audio_path, &song_dir);

        let stem_title = Path::new(&filename)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Audio Lokal")
            .trim()
            .to_string();

        let clean_title = title
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .or(meta_title)
            .unwrap_or(stem_title);
        let clean_artist = artist
            .map(|a| a.trim().to_string())
            .filter(|a| !a.is_empty())
            .or(meta_artist)
            .unwrap_or_else(|| "Audio Lokal".to_string());

        let song_json = serde_json::json!({
            "formatVersion": "1.0",
            "meta": {
                "title": clean_title,
                "artist": clean_artist,
                "defaultKey": "C",
                "defaultBpm": 120,
                "defaultTimeSig": "4/4",
                "capo": 0,
                "source": "local_audio",
                "audioPath": audio_path.to_string_lossy().to_string(),
                "audioHash": audio_hash,
                "thumbnailPath": thumbnail_path
            },
            "tempoAndKeyMap": [{ "atSec": 0, "bpm": 120, "timeSig": "4/4", "key": "C" }],
            "timeline": [],
            "sections": []
        });

        let saved = db.save_song(&SaveSongInput {
            id: song_id.clone(),
            title: clean_title,
            artist: clean_artist,
            default_key: "C".to_string(),
            default_bpm: 120.0,
            default_time_sig: "4/4".to_string(),
            capo: 0,
            duration_ms: 0,
            source_type: "local_audio".to_string(),
            source_url: String::new(),
            audio_path: audio_path.to_string_lossy().to_string(),
            audio_hash,
            stems_dir: String::new(),
            thumbnail_path,
            analysis_status: "pending".to_string(),
            last_analyzed_at: None,
            song_json: serde_json::to_string(&song_json)?,
            lyrics_text: String::new(),
        })?;

        let final_record = match crate::analyzer::analyze_and_update_song(
            &app_clone,
            &db,
            &app_data_dir,
            &song_id,
            false,
        ) {
            Ok(analyzed) => analyzed,
            Err(err) => {
                eprintln!("[kordora] Local audio post-import analysis failed for {song_id}: {err}");
                saved
            }
        };
        Ok(final_record)
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Local audio import error: {e}")))?
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageCacheInfo {
    pub app_data_dir: String,
    pub model_cache_dir: String,
    pub media_cache_dir: String,
    pub huggingface_bytes: u64,
    pub torch_bytes: u64,
    pub whisper_bytes: u64,
    pub onnx_bytes: u64,
    pub model_cache_bytes: u64,
    pub media_bytes: u64,
    pub stems_bytes: u64,
    pub tmp_bytes: u64,
    pub db_bytes: u64,
    pub btc_installed: bool,
    pub crema_installed: bool,
    pub demucs_installed: bool,
    pub downloaded_whisper_models: Vec<String>,
}

fn has_non_empty_dir(path: &Path) -> bool {
    std::fs::read_dir(path)
        .map(|mut it| it.next().is_some())
        .unwrap_or(false)
}

fn dir_size_bytes(path: &Path) -> u64 {
    if !path.exists() {
        return 0;
    }
    if path.is_file() {
        return path.metadata().map(|m| m.len()).unwrap_or(0);
    }
    let mut total = 0u64;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                total += dir_size_bytes(&p);
            } else if let Ok(meta) = entry.metadata() {
                total += meta.len();
            }
        }
    }
    total
}

fn compute_stems_size_bytes(media_dir: &Path) -> u64 {
    if !media_dir.exists() {
        return 0;
    }
    let mut total = 0u64;
    if let Ok(entries) = std::fs::read_dir(media_dir) {
        for entry in entries.flatten() {
            let stems = entry.path().join("stems");
            if stems.exists() {
                total += dir_size_bytes(&stems);
            }
        }
    }
    total
}

fn list_whisper_models(whisper_dir: &Path) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(entries) = std::fs::read_dir(whisper_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file()
                && p.extension().and_then(|e| e.to_str()) == Some("pt")
                && let Some(stem) = p.file_stem().and_then(|s| s.to_str())
            {
                out.push(stem.to_string());
            }
        }
    }
    out.sort();
    out
}

fn build_storage_cache_info(db: &Database, app_data_dir: &Path) -> StorageCacheInfo {
    let model_cache_dir = crate::analyzer::resolve_model_cache_dir(Some(db), app_data_dir);
    let hf_bytes = dir_size_bytes(&model_cache_dir.join("huggingface"));
    let torch_bytes = dir_size_bytes(&model_cache_dir.join("torch"));
    let whisper_dir = model_cache_dir.join("whisper");
    let whisper_bytes = dir_size_bytes(&whisper_dir);
    let onnx_dir = model_cache_dir.join("onnx");
    let onnx_bytes = dir_size_bytes(&onnx_dir);
    let hf_hub = model_cache_dir.join("huggingface").join("hub");
    let btc_installed =
        has_non_empty_dir(&hf_hub.join("models--puar-playground--btc-chord").join("snapshots"));
    let crema_installed = onnx_dir.join("crema_chords.onnx").exists();
    let demucs_installed =
        has_non_empty_dir(&hf_hub.join("models--adefossez--HTDemucs").join("snapshots"))
            || has_non_empty_dir(&model_cache_dir.join("torch").join("hub").join("checkpoints"));
    let media_dir = crate::analyzer::resolve_media_cache_dir(Some(db), app_data_dir);
    let media_bytes = dir_size_bytes(&media_dir);
    let stems_bytes = compute_stems_size_bytes(&media_dir);
    let tmp_bytes = dir_size_bytes(&app_data_dir.join("tmp"));
    let db_bytes = dir_size_bytes(&app_data_dir.join("kordora.db"))
        + dir_size_bytes(&app_data_dir.join("kordora.db-wal"))
        + dir_size_bytes(&app_data_dir.join("kordora.db-shm"));

    StorageCacheInfo {
        app_data_dir: app_data_dir.to_string_lossy().to_string(),
        model_cache_dir: model_cache_dir.to_string_lossy().to_string(),
        media_cache_dir: media_dir.to_string_lossy().to_string(),
        huggingface_bytes: hf_bytes,
        torch_bytes,
        whisper_bytes,
        onnx_bytes,
        model_cache_bytes: hf_bytes + torch_bytes + whisper_bytes + onnx_bytes,
        media_bytes,
        stems_bytes,
        tmp_bytes,
        db_bytes,
        btc_installed,
        crema_installed,
        demucs_installed,
        downloaded_whisper_models: list_whisper_models(&whisper_dir),
    }
}

fn move_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    if !src.exists() {
        return Ok(());
    }
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());
        if src_path.is_dir() {
            move_dir_recursive(&src_path, &dst_path)?;
        } else {
            if dst_path.exists() {
                let _ = std::fs::remove_file(&dst_path);
            }
            if std::fs::rename(&src_path, &dst_path).is_err() {
                std::fs::copy(&src_path, &dst_path)?;
                let _ = std::fs::remove_file(&src_path);
            }
        }
    }
    let _ = std::fs::remove_dir_all(src);
    Ok(())
}

#[tauri::command]
pub async fn get_storage_cache_info(app: AppHandle) -> KordoraResult<StorageCacheInfo> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        build_storage_cache_info(&db, &app_data_dir)
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Gagal membaca info cache: {e}")))
}

#[tauri::command]
pub async fn migrate_model_cache(
    app: AppHandle,
    new_dir: String,
) -> KordoraResult<StorageCacheInfo> {
    let trimmed = new_dir.trim().to_string();
    if trimmed.is_empty() {
        return Err(KordoraError::InvalidInput(
            "Lokasi folder cache tidak boleh kosong".to_string(),
        ));
    }
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;
    let app_clone = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        let old_dir = crate::analyzer::resolve_model_cache_dir(Some(&db), &app_data_dir);
        let target_dir = std::path::PathBuf::from(&trimmed);
        std::fs::create_dir_all(&target_dir)?;

        if old_dir != target_dir {
            for sub in ["huggingface", "torch", "whisper", "onnx"] {
                let src = old_dir.join(sub);
                let dst = target_dir.join(sub);
                if src.exists() {
                    move_dir_recursive(&src, &dst)?;
                }
            }
        }

        let json_val = serde_json::to_string(&target_dir.to_string_lossy().to_string())?;
        db.save_setting("modelCacheDir", &json_val)?;
        Ok(build_storage_cache_info(&db, &app_data_dir))
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Gagal memindahkan cache: {e}")))?
}

#[tauri::command]
pub async fn migrate_media_cache(
    app: AppHandle,
    new_dir: String,
) -> KordoraResult<StorageCacheInfo> {
    let trimmed = new_dir.trim().to_string();
    if trimmed.is_empty() {
        return Err(KordoraError::InvalidInput(
            "Lokasi folder media tidak boleh kosong".to_string(),
        ));
    }
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;
    let app_clone = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        let old_dir = crate::analyzer::resolve_media_cache_dir(Some(&db), &app_data_dir);
        let target_dir = std::path::PathBuf::from(&trimmed);
        std::fs::create_dir_all(&target_dir)?;

        if old_dir != target_dir && old_dir.exists() {
            if let Ok(entries) = std::fs::read_dir(&old_dir) {
                for entry in entries.flatten() {
                    let src = entry.path();
                    let dst = target_dir.join(entry.file_name());
                    if src.is_dir() {
                        move_dir_recursive(&src, &dst)?;
                    } else {
                        if dst.exists() {
                            let _ = std::fs::remove_file(&dst);
                        }
                        if std::fs::rename(&src, &dst).is_err() {
                            std::fs::copy(&src, &dst)?;
                            let _ = std::fs::remove_file(&src);
                        }
                    }
                }
            }
            let _ = std::fs::remove_dir_all(&old_dir);
        }

        let _ = db.rewrite_media_paths(&old_dir, &target_dir)?;
        let default_app_media = app_data_dir.join("media");
        if default_app_media != old_dir && default_app_media != target_dir {
            let _ = db.rewrite_media_paths(&default_app_media, &target_dir)?;
        }

        let json_val = serde_json::to_string(&target_dir.to_string_lossy().to_string())?;
        db.save_setting("mediaCacheDir", &json_val)?;
        let _ = app_clone.asset_protocol_scope().allow_directory(&target_dir, true);
        Ok(build_storage_cache_info(&db, &app_data_dir))
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Gagal memindahkan folder lagu: {e}")))?
}

#[tauri::command]
pub async fn clear_cache_data(
    app: AppHandle,
    target: String,
) -> KordoraResult<StorageCacheInfo> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;
    let app_clone = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        let model_cache_dir = crate::analyzer::resolve_model_cache_dir(Some(&db), &app_data_dir);

        match target.as_str() {
            "models" | "all" => {
                for sub in ["huggingface", "torch", "whisper", "onnx"] {
                    let p = model_cache_dir.join(sub);
                    if p.exists() {
                        let _ = std::fs::remove_dir_all(&p);
                    }
                }
            }
            _ => {}
        }

        if target == "stems" || target == "all" {
            let media_dir = crate::analyzer::resolve_media_cache_dir(Some(&db), &app_data_dir);
            if let Ok(entries) = std::fs::read_dir(&media_dir) {
                for entry in entries.flatten() {
                    let stems = entry.path().join("stems");
                    if stems.exists() {
                        let _ = std::fs::remove_dir_all(&stems);
                    }
                }
            }
        }

        if target == "tmp" || target == "all" {
            let tmp_dir = app_data_dir.join("tmp");
            if tmp_dir.exists() {
                let _ = std::fs::remove_dir_all(&tmp_dir);
                let _ = std::fs::create_dir_all(&tmp_dir);
            }
        }

        Ok(build_storage_cache_info(&db, &app_data_dir))
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Gagal menghapus cache: {e}")))?
}

#[tauri::command]
pub fn open_folder_path(path: String) -> KordoraResult<()> {
    let target = Path::new(path.trim());
    if !target.exists() {
        std::fs::create_dir_all(target)?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(target)
            .spawn()
            .map_err(|e| KordoraError::InvalidInput(format!("Gagal membuka folder: {e}")))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(target).spawn()?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open").arg(target).spawn()?;
    }
    Ok(())
}

#[tauri::command]
pub async fn download_ai_model(
    app: AppHandle,
    model_key: String,
) -> KordoraResult<StorageCacheInfo> {
    let key = model_key.trim().to_string();
    if key.is_empty() {
        return Err(KordoraError::InvalidInput("Kunci model kosong".to_string()));
    }
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;
    let app_clone = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        let model_cache_dir = crate::analyzer::resolve_model_cache_dir(Some(&db), &app_data_dir);
        crate::analyzer::run_python_model_download(&app_clone, &app_data_dir, &model_cache_dir, &key)?;
        Ok(build_storage_cache_info(&db, &app_data_dir))
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Gagal mengunduh model: {e}")))?
}

#[tauri::command]
pub async fn delete_ai_model(
    app: AppHandle,
    model_key: String,
) -> KordoraResult<StorageCacheInfo> {
    let key = model_key.trim().to_string();
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;
    let app_clone = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        let model_cache_dir = crate::analyzer::resolve_model_cache_dir(Some(&db), &app_data_dir);
        let hf_hub = model_cache_dir.join("huggingface").join("hub");

        if key == "btc" {
            let p = hf_hub.join("models--puar-playground--btc-chord");
            if p.exists() {
                let _ = std::fs::remove_dir_all(p);
            }
        } else if key == "crema" {
            let p = model_cache_dir.join("onnx");
            if p.exists() {
                let _ = std::fs::remove_dir_all(p);
            }
        } else if key == "demucs" {
            let p = hf_hub.join("models--adefossez--HTDemucs");
            if p.exists() {
                let _ = std::fs::remove_dir_all(p);
            }
            let checkpoints = model_cache_dir.join("torch").join("hub").join("checkpoints");
            if checkpoints.exists() {
                let _ = std::fs::remove_dir_all(checkpoints);
            }
        } else if let Some(size) = key.strip_prefix("whisper:") {
            let pt = model_cache_dir.join("whisper").join(format!("{size}.pt"));
            if pt.exists() {
                let _ = std::fs::remove_file(pt);
            }
        }

        Ok(build_storage_cache_info(&db, &app_data_dir))
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Gagal menghapus model: {e}")))?
}

#[tauri::command]
pub fn get_cached_instrumental_track(
    db: State<'_, Database>,
    song_id: String,
) -> KordoraResult<Option<String>> {
    let song = db.get_song(&song_id)?;
    if song.audio_path.trim().is_empty() {
        return Ok(None);
    }
    let audio_path = Path::new(&song.audio_path);
    if let Some(parent) = audio_path.parent() {
        let cached = parent.join("stems").join("no_vocals.flac");
        if cached.exists()
            && cached.metadata().map(|m| m.len()).unwrap_or(0) > 10_000
        {
            return Ok(Some(cached.to_string_lossy().to_string()));
        }
    }
    Ok(None)
}

#[tauri::command]
pub async fn prepare_instrumental_track(
    app: AppHandle,
    db: State<'_, Database>,
    song_id: String,
) -> KordoraResult<crate::analyzer::InstrumentalTrackResult> {
    let song = db.get_song(&song_id)?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;
    let model_cache_dir = crate::analyzer::resolve_model_cache_dir(Some(&db), &app_data_dir);
    let audio_path = std::path::PathBuf::from(&song.audio_path);

    tauri::async_runtime::spawn_blocking(move || {
        crate::analyzer::run_python_karaoke_separation(
            &app,
            &app_data_dir,
            &model_cache_dir,
            &song_id,
            &audio_path,
        )
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Gagal memisahkan vokal: {e}")))?
}

pub(crate) fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[tauri::command]
pub fn read_song_thumbnail(
    db: State<'_, Database>,
    song_id: String,
) -> KordoraResult<Option<String>> {
    let song = db.get_song(&song_id)?;
    let raw = song.thumbnail_path.trim();
    if raw.is_empty() {
        return Ok(None);
    }
    let path = Path::new(raw);
    if !path.is_file() {
        return Ok(None);
    }
    let bytes = std::fs::read(path)?;
    if bytes.is_empty() || bytes.len() > 10 * 1024 * 1024 {
        return Ok(None);
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "webp" => "image/webp",
        _ => "image/jpeg",
    };
    Ok(Some(format!("data:{mime};base64,{}", encode_base64(&bytes))))
}

#[tauri::command]
pub async fn preview_youtube_info(url: String) -> KordoraResult<youtube::YoutubePreviewInfo> {
    youtube::preview_youtube_info(&url).await
}

fn model_cache_dir_for(app: &AppHandle) -> KordoraResult<PathBuf> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|err| KordoraError::InvalidInput(err.to_string()))?;
    let db = app.state::<Database>();
    Ok(crate::analyzer::resolve_model_cache_dir(Some(&db), &app_data_dir))
}

#[tauri::command]
pub fn check_romanization_dict(app: AppHandle) -> KordoraResult<crate::romanization::RomanizationDictStatus> {
    let cache_dir = model_cache_dir_for(&app)?;
    Ok(crate::romanization::dict_status(&cache_dir))
}

#[tauri::command]
pub async fn download_romanization_dict(app: AppHandle) -> KordoraResult<crate::romanization::RomanizationDictStatus> {
    let cache_dir = model_cache_dir_for(&app)?;
    crate::romanization::download_dict(&app, &cache_dir).await
}

#[tauri::command]
pub fn delete_romanization_dict(app: AppHandle) -> KordoraResult<crate::romanization::RomanizationDictStatus> {
    let cache_dir = model_cache_dir_for(&app)?;
    crate::romanization::delete_dict(&cache_dir)
}

#[tauri::command]
pub fn check_pinyin_dict(app: AppHandle) -> KordoraResult<crate::romanization::RomanizationDictStatus> {
    let cache_dir = model_cache_dir_for(&app)?;
    Ok(crate::romanization::pinyin_dict_status(&cache_dir))
}

#[tauri::command]
pub async fn download_pinyin_dict(app: AppHandle) -> KordoraResult<crate::romanization::RomanizationDictStatus> {
    let cache_dir = model_cache_dir_for(&app)?;
    crate::romanization::download_pinyin_dict(&app, &cache_dir).await
}

#[tauri::command]
pub fn delete_pinyin_dict(app: AppHandle) -> KordoraResult<crate::romanization::RomanizationDictStatus> {
    let cache_dir = model_cache_dir_for(&app)?;
    crate::romanization::delete_pinyin_dict(&cache_dir)
}

#[tauri::command]
pub fn romanize_lyric_lines(app: AppHandle, lines: Vec<String>) -> KordoraResult<Vec<String>> {
    let cache_dir = model_cache_dir_for(&app)?;
    Ok(crate::romanization::romanize_lines(&lines, &cache_dir))
}

#[tauri::command]
pub fn romanize_token_lines(
    app: AppHandle,
    lines: Vec<Vec<String>>,
) -> KordoraResult<Vec<Vec<String>>> {
    let cache_dir = model_cache_dir_for(&app)?;
    Ok(crate::romanization::romanize_token_lines(&lines, &cache_dir))
}
