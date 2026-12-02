use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub storage_mode: String,
    pub db_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SongSummary {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub default_key: String,
    pub default_bpm: f64,
    pub default_time_sig: String,
    pub capo: i64,
    pub duration_ms: i64,
    pub source_type: String,
    pub analysis_status: String,
    pub thumbnail_path: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SongRecord {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub default_key: String,
    pub default_bpm: f64,
    pub default_time_sig: String,
    pub capo: i64,
    pub duration_ms: i64,
    pub source_type: String,
    pub source_url: String,
    pub audio_path: String,
    pub audio_hash: String,
    pub stems_dir: String,
    pub thumbnail_path: String,
    pub analysis_status: String,
    pub last_analyzed_at: Option<String>,
    pub song_json: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSongInput {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub default_key: String,
    pub default_bpm: f64,
    pub default_time_sig: String,
    pub capo: i64,
    pub duration_ms: i64,
    pub source_type: String,
    pub source_url: String,
    pub audio_path: String,
    pub audio_hash: String,
    pub stems_dir: String,
    #[serde(default)]
    pub thumbnail_path: String,
    pub analysis_status: String,
    pub last_analyzed_at: Option<String>,
    pub song_json: String,
    pub lyrics_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChordCollectionItem {
    pub id: String,
    pub name: String,
    pub frets_json: String,
    pub tuning_json: String,
    pub notes: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveChordCollectionInput {
    pub id: String,
    pub name: String,
    pub frets_json: String,
    pub tuning_json: String,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetlistRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PracticeLogRecord {
    pub id: String,
    pub date_str: String,
    pub duration_sec: i64,
    pub song_id: Option<String>,
    pub drill_name: String,
    pub journal_note: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddPracticeLogInput {
    pub id: String,
    pub date_str: String,
    pub duration_sec: i64,
    pub song_id: Option<String>,
    pub drill_name: String,
    pub journal_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingEntry {
    pub key: String,
    pub value_json: String,
}
