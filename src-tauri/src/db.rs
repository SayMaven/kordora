use std::path::Path;
use std::sync::Mutex;

use rusqlite::{Connection, OptionalExtension, params};

use crate::error::{KordoraError, KordoraResult};
use crate::models::{
    AddPracticeLogInput, AppSettingEntry, ChordCollectionItem, PracticeLogRecord,
    SaveChordCollectionInput, SaveSongInput, SetlistRecord, SongRecord, SongSummary,
};

const MIGRATION_0001: &str = include_str!("../migrations/0001_init.sql");

pub struct Database {
    conn: Mutex<Connection>,
    db_path: String,
}

impl Database {
    pub fn open(path: &Path) -> KordoraResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        let db = Self {
            conn: Mutex::new(conn),
            db_path: path.display().to_string(),
        };
        db.init()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> KordoraResult<Self> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Mutex::new(conn),
            db_path: ":memory:".to_string(),
        };
        db.init()?;
        Ok(db)
    }

    pub fn db_path(&self) -> &str {
        &self.db_path
    }

    fn init(&self) -> KordoraResult<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        conn.execute_batch(MIGRATION_0001)?;
        conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version) VALUES (1)",
            [],
        )?;
        let has_thumbnail_col: bool = {
            let mut stmt = conn.prepare("PRAGMA table_info(songs)")?;
            let cols = stmt.query_map([], |row| row.get::<_, String>(1))?;
            cols.flatten().any(|name| name == "thumbnail_path")
        };
        if !has_thumbnail_col {
            conn.execute(
                "ALTER TABLE songs ADD COLUMN thumbnail_path TEXT NOT NULL DEFAULT ''",
                [],
            )?;
        }
        conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version) VALUES (2)",
            [],
        )?;
        Ok(())
    }

    pub fn list_songs(&self) -> KordoraResult<Vec<SongSummary>> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        let mut stmt = conn.prepare(
            "SELECT id, title, artist, default_key, default_bpm, default_time_sig,
                    capo, duration_ms, source_type, analysis_status, thumbnail_path, updated_at
             FROM songs
             ORDER BY updated_at DESC, title ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(SongSummary {
                id: row.get(0)?,
                title: row.get(1)?,
                artist: row.get(2)?,
                default_key: row.get(3)?,
                default_bpm: row.get(4)?,
                default_time_sig: row.get(5)?,
                capo: row.get(6)?,
                duration_ms: row.get(7)?,
                source_type: row.get(8)?,
                analysis_status: row.get(9)?,
                thumbnail_path: row.get(10)?,
                updated_at: row.get(11)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn search_songs(&self, query: &str) -> KordoraResult<Vec<SongSummary>> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return self.list_songs();
        }
        let fts_query = sanitize_fts_query(trimmed);
        if fts_query.is_empty() {
            return self.list_songs();
        }

        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        let mut stmt = conn.prepare(
            "SELECT s.id, s.title, s.artist, s.default_key, s.default_bpm, s.default_time_sig,
                    s.capo, s.duration_ms, s.source_type, s.analysis_status, s.thumbnail_path, s.updated_at
             FROM songs s
             INNER JOIN songs_fts f ON f.song_id = s.id
             WHERE songs_fts MATCH ?1
             ORDER BY bm25(songs_fts), s.updated_at DESC",
        )?;
        let rows = stmt.query_map(params![fts_query], |row| {
            Ok(SongSummary {
                id: row.get(0)?,
                title: row.get(1)?,
                artist: row.get(2)?,
                default_key: row.get(3)?,
                default_bpm: row.get(4)?,
                default_time_sig: row.get(5)?,
                capo: row.get(6)?,
                duration_ms: row.get(7)?,
                source_type: row.get(8)?,
                analysis_status: row.get(9)?,
                thumbnail_path: row.get(10)?,
                updated_at: row.get(11)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn get_song(&self, id: &str) -> KordoraResult<SongRecord> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        let record = conn
            .query_row(
                "SELECT id, title, artist, default_key, default_bpm, default_time_sig,
                        capo, duration_ms, source_type, source_url, audio_path, audio_hash,
                        stems_dir, thumbnail_path, analysis_status, last_analyzed_at, song_json, created_at, updated_at
                 FROM songs WHERE id = ?1",
                params![id],
                |row| {
                    Ok(SongRecord {
                        id: row.get(0)?,
                        title: row.get(1)?,
                        artist: row.get(2)?,
                        default_key: row.get(3)?,
                        default_bpm: row.get(4)?,
                        default_time_sig: row.get(5)?,
                        capo: row.get(6)?,
                        duration_ms: row.get(7)?,
                        source_type: row.get(8)?,
                        source_url: row.get(9)?,
                        audio_path: row.get(10)?,
                        audio_hash: row.get(11)?,
                        stems_dir: row.get(12)?,
                        thumbnail_path: row.get(13)?,
                        analysis_status: row.get(14)?,
                        last_analyzed_at: row.get(15)?,
                        song_json: row.get(16)?,
                        created_at: row.get(17)?,
                        updated_at: row.get(18)?,
                    })
                },
            )
            .optional()?;
        record.ok_or_else(|| KordoraError::NotFound(format!("Song '{id}' not found")))
    }

    pub fn save_song(&self, input: &SaveSongInput) -> KordoraResult<SongRecord> {
        if input.id.trim().is_empty() {
            return Err(KordoraError::InvalidInput(
                "Song id must not be empty".to_string(),
            ));
        }
        if input.title.trim().is_empty() {
            return Err(KordoraError::InvalidInput(
                "Song title must not be empty".to_string(),
            ));
        }
        // Validate JSON payload before storing.
        let _: serde_json::Value = serde_json::from_str(&input.song_json)?;

        {
            let mut conn = self
                .conn
                .lock()
                .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
            let tx = conn.transaction()?;

            tx.execute(
                "INSERT INTO songs (
                    id, title, artist, default_key, default_bpm, default_time_sig,
                    capo, duration_ms, source_type, source_url, audio_path, audio_hash,
                    stems_dir, thumbnail_path, analysis_status, last_analyzed_at, song_json, created_at, updated_at
                 ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6,
                    ?7, ?8, ?9, ?10, ?11, ?12,
                    ?13, ?14, ?15, ?16, ?17, datetime('now'), datetime('now')
                 )
                 ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title,
                    artist = excluded.artist,
                    default_key = excluded.default_key,
                    default_bpm = excluded.default_bpm,
                    default_time_sig = excluded.default_time_sig,
                    capo = excluded.capo,
                    duration_ms = excluded.duration_ms,
                    source_type = excluded.source_type,
                    source_url = excluded.source_url,
                    audio_path = excluded.audio_path,
                    audio_hash = excluded.audio_hash,
                    stems_dir = excluded.stems_dir,
                    thumbnail_path = CASE
                        WHEN excluded.thumbnail_path != '' THEN excluded.thumbnail_path
                        ELSE songs.thumbnail_path
                    END,
                    analysis_status = excluded.analysis_status,
                    last_analyzed_at = excluded.last_analyzed_at,
                    song_json = excluded.song_json,
                    updated_at = datetime('now')",
                params![
                    input.id,
                    input.title.trim(),
                    input.artist.trim(),
                    input.default_key,
                    input.default_bpm,
                    input.default_time_sig,
                    input.capo,
                    input.duration_ms,
                    input.source_type,
                    input.source_url,
                    input.audio_path,
                    input.audio_hash,
                    input.stems_dir,
                    input.thumbnail_path,
                    input.analysis_status,
                    input.last_analyzed_at,
                    input.song_json,
                ],
            )?;

            tx.execute("DELETE FROM songs_fts WHERE song_id = ?1", params![input.id])?;
            tx.execute(
                "INSERT INTO songs_fts (song_id, title, artist, lyrics_text) VALUES (?1, ?2, ?3, ?4)",
                params![input.id, input.title.trim(), input.artist.trim(), input.lyrics_text],
            )?;

            tx.commit()?;
        }

        self.get_song(&input.id)
    }

    pub fn delete_song(&self, id: &str) -> KordoraResult<()> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM songs_fts WHERE song_id = ?1", params![id])?;
        let affected = tx.execute("DELETE FROM songs WHERE id = ?1", params![id])?;
        tx.commit()?;
        if affected == 0 {
            return Err(KordoraError::NotFound(format!("Song '{id}' not found")));
        }
        Ok(())
    }

    pub fn list_chord_collections(&self) -> KordoraResult<Vec<ChordCollectionItem>> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        let mut stmt = conn.prepare(
            "SELECT id, name, frets_json, tuning_json, notes, created_at
             FROM chord_collections
             ORDER BY created_at DESC, name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(ChordCollectionItem {
                id: row.get(0)?,
                name: row.get(1)?,
                frets_json: row.get(2)?,
                tuning_json: row.get(3)?,
                notes: row.get(4)?,
                created_at: row.get(5)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn save_chord_collection(
        &self,
        input: &SaveChordCollectionInput,
    ) -> KordoraResult<ChordCollectionItem> {
        if input.id.trim().is_empty() || input.name.trim().is_empty() {
            return Err(KordoraError::InvalidInput(
                "Chord id and name must not be empty".to_string(),
            ));
        }
        let _: serde_json::Value = serde_json::from_str(&input.frets_json)?;
        let _: serde_json::Value = serde_json::from_str(&input.tuning_json)?;

        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        conn.execute(
            "INSERT INTO chord_collections (id, name, frets_json, tuning_json, notes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               frets_json = excluded.frets_json,
               tuning_json = excluded.tuning_json,
               notes = excluded.notes",
            params![
                input.id,
                input.name.trim(),
                input.frets_json,
                input.tuning_json,
                input.notes
            ],
        )?;
        let item = conn.query_row(
            "SELECT id, name, frets_json, tuning_json, notes, created_at
             FROM chord_collections WHERE id = ?1",
            params![input.id],
            |row| {
                Ok(ChordCollectionItem {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    frets_json: row.get(2)?,
                    tuning_json: row.get(3)?,
                    notes: row.get(4)?,
                    created_at: row.get(5)?,
                })
            },
        )?;
        Ok(item)
    }

    pub fn delete_chord_collection(&self, id: &str) -> KordoraResult<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        let affected = conn.execute("DELETE FROM chord_collections WHERE id = ?1", params![id])?;
        if affected == 0 {
            return Err(KordoraError::NotFound(format!(
                "Chord collection '{id}' not found"
            )));
        }
        Ok(())
    }

    pub fn list_setlists(&self) -> KordoraResult<Vec<SetlistRecord>> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        let mut stmt = conn.prepare(
            "SELECT id, name, description, created_at, updated_at
             FROM setlists
             ORDER BY updated_at DESC, name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(SetlistRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                created_at: row.get(3)?,
                updated_at: row.get(4)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn list_practice_logs(&self) -> KordoraResult<Vec<PracticeLogRecord>> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        let mut stmt = conn.prepare(
            "SELECT id, date_str, duration_sec, song_id, drill_name, journal_note, created_at
             FROM practice_logs
             ORDER BY date_str DESC, created_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(PracticeLogRecord {
                id: row.get(0)?,
                date_str: row.get(1)?,
                duration_sec: row.get(2)?,
                song_id: row.get(3)?,
                drill_name: row.get(4)?,
                journal_note: row.get(5)?,
                created_at: row.get(6)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn add_practice_log(&self, input: &AddPracticeLogInput) -> KordoraResult<PracticeLogRecord> {
        if input.id.trim().is_empty() || input.date_str.trim().is_empty() {
            return Err(KordoraError::InvalidInput(
                "Practice log id and date must not be empty".to_string(),
            ));
        }
        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        conn.execute(
            "INSERT INTO practice_logs (id, date_str, duration_sec, song_id, drill_name, journal_note, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now'))",
            params![
                input.id,
                input.date_str,
                input.duration_sec.max(0),
                input.song_id,
                input.drill_name,
                input.journal_note
            ],
        )?;
        let record = conn.query_row(
            "SELECT id, date_str, duration_sec, song_id, drill_name, journal_note, created_at
             FROM practice_logs WHERE id = ?1",
            params![input.id],
            |row| {
                Ok(PracticeLogRecord {
                    id: row.get(0)?,
                    date_str: row.get(1)?,
                    duration_sec: row.get(2)?,
                    song_id: row.get(3)?,
                    drill_name: row.get(4)?,
                    journal_note: row.get(5)?,
                    created_at: row.get(6)?,
                })
            },
        )?;
        Ok(record)
    }

    pub fn get_settings(&self) -> KordoraResult<Vec<AppSettingEntry>> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        let mut stmt = conn.prepare("SELECT key, value_json FROM app_settings ORDER BY key ASC")?;
        let rows = stmt.query_map([], |row| {
            Ok(AppSettingEntry {
                key: row.get(0)?,
                value_json: row.get(1)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn save_setting(&self, key: &str, value_json: &str) -> KordoraResult<()> {
        if key.trim().is_empty() {
            return Err(KordoraError::InvalidInput(
                "Setting key must not be empty".to_string(),
            ));
        }
        let _: serde_json::Value = serde_json::from_str(value_json)?;
        let conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        conn.execute(
            "INSERT INTO app_settings (key, value_json, updated_at)
             VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
               value_json = excluded.value_json,
               updated_at = datetime('now')",
            params![key.trim(), value_json],
        )?;
        Ok(())
    }

    pub fn rewrite_media_paths(&self, old_dir: &Path, new_dir: &Path) -> KordoraResult<usize> {
        let rewrite = |raw: &str| -> Option<String> {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return None;
            }
            let p = Path::new(trimmed);
            if let Ok(rel) = p.strip_prefix(old_dir) {
                return Some(new_dir.join(rel).to_string_lossy().to_string());
            }
            let old_norm = old_dir
                .to_string_lossy()
                .replace('/', "\\")
                .trim_end_matches('\\')
                .to_lowercase();
            let raw_norm = trimmed.replace('/', "\\");
            if raw_norm.len() > old_norm.len()
                && raw_norm[..old_norm.len()].to_lowercase() == old_norm
                && (raw_norm.as_bytes()[old_norm.len()] == b'\\')
            {
                let rel_part = &raw_norm[old_norm.len() + 1..];
                return Some(new_dir.join(rel_part).to_string_lossy().to_string());
            }
            None
        };

        let mut conn = self
            .conn
            .lock()
            .map_err(|_| KordoraError::InvalidInput("Database mutex poisoned".to_string()))?;
        let tx = conn.transaction()?;
        let rows: Vec<(String, String, String, String, String)> = {
            let mut stmt =
                tx.prepare("SELECT id, audio_path, stems_dir, thumbnail_path, song_json FROM songs")?;
            let mapped = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })?;
            mapped.collect::<Result<Vec<_>, _>>()?
        };

        let mut updated = 0usize;
        for (id, audio_path, stems_dir, thumbnail_path, song_json_str) in rows {
            let next_audio = rewrite(&audio_path);
            let next_stems = rewrite(&stems_dir);
            let next_thumb = rewrite(&thumbnail_path);
            if next_audio.is_none() && next_stems.is_none() && next_thumb.is_none() {
                continue;
            }
            let final_audio = next_audio.clone().unwrap_or(audio_path);
            let final_stems = next_stems.unwrap_or(stems_dir);
            let final_thumb = next_thumb.unwrap_or(thumbnail_path);
            let mut final_json = song_json_str;
            if let Some(ref na) = next_audio
                && let Ok(mut parsed) = serde_json::from_str::<serde_json::Value>(&final_json)
            {
                if let Some(meta) = parsed.get_mut("meta").and_then(|m| m.as_object_mut()) {
                    meta.insert("audioPath".to_string(), serde_json::json!(na));
                }
                if let Ok(serialized) = serde_json::to_string(&parsed) {
                    final_json = serialized;
                }
            }
            tx.execute(
                "UPDATE songs SET audio_path = ?1, stems_dir = ?2, thumbnail_path = ?3, song_json = ?4, updated_at = datetime('now') WHERE id = ?5",
                params![final_audio, final_stems, final_thumb, final_json, id],
            )?;
            updated += 1;
        }
        tx.commit()?;
        Ok(updated)
    }
}

fn sanitize_fts_query(raw: &str) -> String {
    raw.split_whitespace()
        .filter_map(|token| {
            let clean: String = token
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '#')
                .collect();
            if clean.is_empty() {
                None
            } else {
                Some(format!("\"{clean}\"*"))
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_song_input(id: &str, title: &str, lyrics: &str) -> SaveSongInput {
        SaveSongInput {
            id: id.to_string(),
            title: title.to_string(),
            artist: "Kordora Demo".to_string(),
            default_key: "G".to_string(),
            default_bpm: 96.0,
            default_time_sig: "4/4".to_string(),
            capo: 0,
            duration_ms: 180_000,
            source_type: "chordpro".to_string(),
            source_url: String::new(),
            audio_path: String::new(),
            audio_hash: String::new(),
            stems_dir: String::new(),
            thumbnail_path: String::new(),
            analysis_status: "none".to_string(),
            last_analyzed_at: None,
            song_json: r#"{"formatVersion":"1.0"}"#.to_string(),
            lyrics_text: lyrics.to_string(),
        }
    }

    #[test]
    fn opens_in_memory_and_creates_all_core_tables() {
        let db = Database::open_in_memory().expect("in-memory db");
        let conn = db.conn.lock().expect("lock");
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
            .expect("prepare");
        let tables: Vec<String> = stmt
            .query_map([], |row| row.get(0))
            .expect("query")
            .collect::<Result<Vec<_>, _>>()
            .expect("collect");

        for expected in [
            "app_settings",
            "chord_collections",
            "practice_logs",
            "schema_migrations",
            "setlist_items",
            "setlists",
            "songs",
            "songs_fts",
        ] {
            assert!(tables.contains(&expected.to_string()), "missing {expected}");
        }
    }

    #[test]
    fn saves_searches_and_deletes_songs_with_fts5() {
        let db = Database::open_in_memory().expect("db");
        let saved = db
            .save_song(&sample_song_input(
                "song-1",
                "Senja di Studio",
                "Melangkah pelan menyusuri nada",
            ))
            .expect("save");
        assert_eq!(saved.title, "Senja di Studio");

        let by_lyric = db.search_songs("menyusuri").expect("search lyric");
        assert_eq!(by_lyric.len(), 1);
        assert_eq!(by_lyric[0].id, "song-1");

        let by_punctuated = db.search_songs("Senja - * \"").expect("sanitized search");
        assert_eq!(by_punctuated.len(), 1);

        db.delete_song("song-1").expect("delete");
        assert!(db.list_songs().expect("list").is_empty());
    }

    #[test]
    fn rejects_invalid_song_source_type_and_empty_title() {
        let db = Database::open_in_memory().expect("db");
        let empty_title = sample_song_input("song-2", "   ", "");
        assert!(matches!(
            db.save_song(&empty_title),
            Err(KordoraError::InvalidInput(_))
        ));

        let mut bad_source = sample_song_input("song-3", "Valid", "");
        bad_source.source_type = "invalid_source".to_string();
        assert!(matches!(
            db.save_song(&bad_source),
            Err(KordoraError::Db(_))
        ));
    }

    #[test]
    fn saves_chord_collections_practice_logs_and_settings() {
        let db = Database::open_in_memory().expect("db");
        let chord = db
            .save_chord_collection(&SaveChordCollectionInput {
                id: "chord-1".to_string(),
                name: "Cmaj7".to_string(),
                frets_json: r#"["x",3,2,0,0,0]"#.to_string(),
                tuning_json: r#"[40,45,50,55,59,64]"#.to_string(),
                notes: "Warm open voicing".to_string(),
            })
            .expect("save chord");
        assert_eq!(chord.name, "Cmaj7");
        assert_eq!(db.list_chord_collections().expect("list").len(), 1);

        let log = db
            .add_practice_log(&AddPracticeLogInput {
                id: "log-1".to_string(),
                date_str: "2026-11-30".to_string(),
                duration_sec: 900,
                song_id: None,
                drill_name: "CAGED transitions".to_string(),
                journal_note: "Clean barre on 3rd fret".to_string(),
            })
            .expect("add log");
        assert_eq!(log.duration_sec, 900);
        assert_eq!(db.list_practice_logs().expect("logs").len(), 1);

        db.save_setting("theme", r#""dark""#).expect("save setting");
        let settings = db.get_settings().expect("settings");
        assert_eq!(settings.len(), 1);
        assert_eq!(settings[0].key, "theme");
    }
}
