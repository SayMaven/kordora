use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

use crate::db::Database;
use crate::error::{KordoraError, KordoraResult};
use crate::models::{
    AddPracticeLogInput, AppInfo, AppSettingEntry, ChordCollectionItem, PracticeLogRecord,
    SaveChordCollectionInput, SaveSongInput, SetlistRecord, SongRecord, SongSummary,
};
use crate::lyrics::{self, LyricsFetchResult};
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
pub async fn analyze_song_audio(app: AppHandle, song_id: String) -> KordoraResult<SongRecord> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| KordoraError::InvalidInput(e.to_string()))?;

    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let db = app_clone.state::<Database>();
        crate::analyzer::analyze_and_update_song(&db, &app_data_dir, &song_id)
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
