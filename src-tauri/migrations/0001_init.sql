PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  default_key TEXT NOT NULL DEFAULT 'C',
  default_bpm REAL NOT NULL DEFAULT 120.0,
  default_time_sig TEXT NOT NULL DEFAULT '4/4',
  capo INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  source_type TEXT NOT NULL DEFAULT 'chordpro'
    CHECK (source_type IN ('youtube', 'local_audio', 'chordpro', 'guitarpro', 'musicxml')),
  source_url TEXT NOT NULL DEFAULT '',
  audio_path TEXT NOT NULL DEFAULT '',
  audio_hash TEXT NOT NULL DEFAULT '',
  stems_dir TEXT NOT NULL DEFAULT '',
  analysis_status TEXT NOT NULL DEFAULT 'none'
    CHECK (analysis_status IN ('none', 'pending', 'done', 'error', 'cancelled')),
  last_analyzed_at TEXT,
  song_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_songs_updated_at ON songs(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_songs_audio_hash ON songs(audio_hash);

CREATE VIRTUAL TABLE IF NOT EXISTS songs_fts USING fts5(
  song_id UNINDEXED,
  title,
  artist,
  lyrics_text
);

CREATE TABLE IF NOT EXISTS chord_collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  frets_json TEXT NOT NULL,
  tuning_json TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS setlists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS setlist_items (
  id TEXT PRIMARY KEY,
  setlist_id TEXT NOT NULL REFERENCES setlists(id) ON DELETE CASCADE,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL DEFAULT 0,
  capo_override INTEGER,
  transpose_override INTEGER
);

CREATE INDEX IF NOT EXISTS idx_setlist_items_setlist ON setlist_items(setlist_id, order_index);

CREATE TABLE IF NOT EXISTS practice_logs (
  id TEXT PRIMARY KEY,
  date_str TEXT NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  song_id TEXT REFERENCES songs(id) ON DELETE SET NULL,
  drill_name TEXT NOT NULL DEFAULT '',
  journal_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_practice_logs_date ON practice_logs(date_str DESC);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
