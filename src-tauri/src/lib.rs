mod analyzer;
mod commands;
mod db;
mod error;
mod lyrics;
mod models;
mod romanization;
mod youtube;

use tauri::Manager;

use crate::db::Database;
use crate::youtube::YoutubeImportState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir()?;
            let db_path = app_data_dir.join("kordora.db");
            let database = Database::open(&db_path)?;
            let media_dir = analyzer::resolve_media_cache_dir(Some(&database), &app_data_dir);
            let _ = std::fs::create_dir_all(&media_dir);
            let _ = app.asset_protocol_scope().allow_directory(&media_dir, true);
            app.manage(database);
            app.manage(YoutubeImportState::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::list_songs,
            commands::search_songs,
            commands::get_song,
            commands::save_song,
            commands::delete_song,
            commands::list_chord_collections,
            commands::save_chord_collection,
            commands::delete_chord_collection,
            commands::list_setlists,
            commands::list_practice_logs,
            commands::add_practice_log,
            commands::get_settings,
            commands::save_setting,
            commands::check_media_tools,
            commands::download_yt_dlp,
            commands::download_ffmpeg,
            commands::setup_ai_runtime,
            commands::import_youtube_song,
            commands::cancel_youtube_import,
            commands::analyze_song_audio,
            commands::fetch_song_lyrics,
            commands::search_song_lyrics,
            commands::align_plain_lyrics,
            commands::export_chordpro_file,
            commands::import_local_audio,
            commands::get_storage_cache_info,
            commands::migrate_model_cache,
            commands::migrate_media_cache,
            commands::clear_cache_data,
            commands::open_folder_path,
            commands::download_ai_model,
            commands::delete_ai_model,
            commands::get_cached_instrumental_track,
            commands::prepare_instrumental_track,
            commands::read_song_thumbnail,
            commands::preview_youtube_info,
            commands::check_romanization_dict,
            commands::download_romanization_dict,
            commands::delete_romanization_dict,
            commands::check_pinyin_dict,
            commands::download_pinyin_dict,
            commands::delete_pinyin_dict,
            commands::romanize_lyric_lines,
            commands::romanize_token_lines,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kordora application");
}
