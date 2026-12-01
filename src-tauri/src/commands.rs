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
pub fn check_media_tools() -> MediaToolStatus {
    youtube::check_media_tools()
}

#[tauri::command]
pub async fn import_youtube_song(
    app: AppHandle,
    url: String,
) -> KordoraResult<SongRecord> {
    let media_root: PathBuf = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?
        .join("media");

    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        let yt_state = app_clone.state::<YoutubeImportState>();
        youtube::import_youtube_song(&app_clone, &db, &yt_state, &media_root, &url)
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

fn extract_audio_metadata(audio_path: &Path) -> (Option<String>, Option<String>) {
    let mut cmd = std::process::Command::new("ffprobe");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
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

        let song_dir = app_data_dir.join("media").join(&song_id);
        std::fs::create_dir_all(&song_dir)?;
        let audio_path = song_dir.join(format!("audio.{ext}"));
        std::fs::write(&audio_path, &bytes)?;

        let (meta_title, meta_artist) = extract_audio_metadata(&audio_path);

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
                "audioHash": audio_hash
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
            Err(_) => saved,
        };
        Ok(final_record)
    })
    .await
    .map_err(|e| KordoraError::InvalidInput(format!("Local audio import error: {e}")))?
}
