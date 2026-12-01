use std::path::PathBuf;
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
        .download_dir()
        .or_else(|_| app.path().document_dir())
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
    } else if sanitized.to_lowercase().ends_with(".cho") {
        sanitized
    } else {
        format!("{sanitized}.cho")
    };

    let target_path = base_dir.join(final_name);
    std::fs::write(&target_path, content.as_bytes())?;
    Ok(target_path.to_string_lossy().to_string())
}
